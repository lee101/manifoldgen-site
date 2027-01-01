"""Optional MiniMax H3 DiT attention for the single-executor Comfy worker."""

import functools
import json
import logging
import os
import re

NODE_CLASS_MAPPINGS = {}
LOG = logging.getLogger("h3.hopper")


def supported_gpu(torch) -> bool:
    return (
        torch.cuda.is_available()
        and torch.cuda.get_device_capability() == (9, 0)
        and bool(re.search(r"\bH[12]00\b", torch.cuda.get_device_name()))
        and torch.backends.cudnn.is_available()
        and hasattr(torch.nn.attention.SDPBackend, "CUDNN_ATTENTION")
    )


def dispatch(torch, original, counts: dict):
    disabled = False

    @functools.wraps(original)
    def attention(q, k, v, heads, *args, **kwargs):
        nonlocal disabled
        options = kwargs.get("transformer_options") or {}
        if (
            disabled
            or args
            or heads != 56
            or not kwargs.get("skip_reshape")
            or kwargs.get("mask") is not None
            or "optimized_attention_override" in options
            or kwargs.keys() - {"skip_reshape", "skip_output_reshape", "mask", "transformer_options"}
        ):
            return original(q, k, v, heads, *args, **kwargs)

        # Keep Comfy containers intact until success: CK can consume them on fallback.
        tensors = tuple(x.peek() if hasattr(x, "peek") else x for x in (q, k, v))
        query = tensors[0]
        if (
            not query.is_cuda
            or query.dtype != torch.bfloat16
            or query.ndim != 4
            or query.shape[:2] != (1, heads)
            or query.shape[2] < 4096
            or query.shape[3] != 128
            or any(
                x.shape != query.shape or x.dtype != query.dtype or x.device != query.device
                for x in tensors[1:]
            )
        ):
            return original(q, k, v, heads, *args, **kwargs)
        try:
            with torch.nn.attention.sdpa_kernel(torch.nn.attention.SDPBackend.CUDNN_ATTENTION):
                out = torch.nn.functional.scaled_dot_product_attention(*tensors)
        except RuntimeError as exc:
            if isinstance(exc, torch.cuda.OutOfMemoryError) or not any(
                msg in str(exc).lower()
                for msg in (
                    "no available kernel",
                    "no viable backend",
                    "no execution plans",
                    "no valid execution plans",
                    "not_supported",
                    "not supported",
                )
            ):
                raise
            disabled = True
            LOG.warning("H3 cuDNN unsupported; reverting to %s: %s", original.__name__, exc)
        if disabled:
            del query, tensors
            return original(q, k, v, heads, *args, **kwargs)
        for x in (q, k, v):
            if hasattr(x, "peek"):
                x.take()
        counts["cudnn"] += 1
        if counts["cudnn"] == 1:
            LOG.info("H3 DiT cuDNN active: %s", tuple(query.shape))
        if kwargs.get("skip_output_reshape"):
            return out
        return out.transpose(1, 2).reshape(1, -1, heads * 128)

    return attention


def packed_dispatch(torch, counts: dict):
    def unsupported(*args, **kwargs):
        return None

    attempt = dispatch(torch, unsupported, counts)

    def packed(q, k, v, heads, options):
        if (not torch.is_inference_mode_enabled() or heads != 56
                or any(type(x) is not torch.Tensor or x.ndim != 3
                       or x.stride() != (3 * 7168, 128, 1) for x in (q, k, v))):
            return None
        out = attempt(*(x.transpose(0, 1).unsqueeze(0) for x in (q, k, v)),
                      heads, skip_reshape=True, transformer_options=options)
        if out is not None:
            counts["packed"] += 1
        return out

    return packed


def instrument(torch, forward, counts: dict, trace: str, backend: str, module=None):
    def snapshot():
        mod = getattr(module, "_h3_mod_counts", {})
        ffn = getattr(module, "_h3_ffn_counts", {})
        return {"scale": mod.get("scale", 0), "gate": mod.get("gate", 0),
                "ffn": ffn.get("used", 0), "fallback": mod.get("fallback", 0) + ffn.get("fallback", 0)}

    @functools.wraps(forward)
    def timed(model, *args, **kwargs):
        start = torch.cuda.Event(enable_timing=True)
        end = torch.cuda.Event(enable_timing=True)
        before = counts["cudnn"]
        packed_before = counts.get("packed", 0)
        targets = getattr(module, "_h3_ffn_targets", None)
        if targets is not None:
            # The token refiner shares the MLP class but isn't a DiT layer.
            targets.clear()
            targets.update(id(block.mlp) for block in model.blocks)
        mojo_before = snapshot()
        start.record()
        try:
            result = forward(model, *args, **kwargs)
        finally:
            if targets is not None:
                targets.clear()
        end.record()
        end.synchronize()
        row = {
            "dit_ms": start.elapsed_time(end),
            "cudnn": counts["cudnn"] - before,
            "packed": counts.get("packed", 0) - packed_before,
            "mojo": {key: value - mojo_before[key] for key, value in snapshot().items()},
            "layers": len(model.blocks),
            "default": backend,
        }
        with open(trace, "a", encoding="utf-8") as stream:
            print(json.dumps(row), file=stream)
        return result

    return timed


def install() -> None:
    enabled = os.getenv("H3_HOPPER_SDPA") == "1"
    trace = os.getenv("H3_DIT_TRACE")
    if not enabled and not trace:
        return
    import torch.nn.attention
    from comfy.ldm.minimax import model

    original = model.optimized_attention
    counts = {"cudnn": 0, "packed": 0}
    if enabled and supported_gpu(torch):
        model.optimized_attention = dispatch(torch, original, counts)
        if os.getenv("H3_HOPPER_PACKED") == "1" and hasattr(model, "_h3_packed"):
            model._h3_packed = packed_dispatch(torch, counts)
    if trace:
        cls = model.MiniMaxH3Model
        cls.forward = instrument(torch, cls.forward, counts, trace, original.__name__, model)


install()
