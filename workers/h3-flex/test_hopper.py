import hashlib
import json
import sys
from contextlib import nullcontext
from types import SimpleNamespace as NS
from unittest.mock import Mock

import paired_bench
import pytest
from hopper_attention import dispatch, instrument, packed_dispatch, supported_gpu
from patch_packed import patch
from paired_bench import retention, timings


class Container:
    def __init__(self):
        self.tensor = NS(is_cuda=True, dtype="bf16", device=0, ndim=4, shape=(1, 56, 40000, 128))

    def peek(self):
        assert self.tensor is not None
        return self.tensor

    def take(self):
        self.tensor = None


@pytest.fixture
def torch():
    return NS(
        cuda=NS(
            is_available=lambda: True,
            get_device_capability=lambda: (9, 0),
            get_device_name=lambda: "NVIDIA H100 PCIe",
            OutOfMemoryError=MemoryError,
        ),
        backends=NS(cudnn=NS(is_available=lambda: True)),
        bfloat16="bf16",
        nn=NS(
            attention=NS(SDPBackend=NS(CUDNN_ATTENTION=3), sdpa_kernel=Mock(return_value=nullcontext())),
            functional=NS(scaled_dot_product_attention=Mock()),
        ),
    )


def test_packed_view_guards_and_fallback(torch):
    class View:
        ndim = 3

        def stride(self):
            return (21504, 128, 1)

        def transpose(self, a, b):
            return NS(unsqueeze=lambda axis: Container().peek())

    torch.Tensor = View
    torch.is_inference_mode_enabled = lambda: True
    counts = {"packed": 0, "cudnn": 0}
    packed = packed_dispatch(torch, counts)
    x = View()
    sdpa = torch.nn.functional.scaled_dot_product_attention
    assert packed(x, x, x, 56, {"optimized_attention_override": True}) is None
    assert packed(x, x, object(), 56, {}) is None
    sdpa.assert_not_called()
    assert packed(x, x, x, 56, {}) is not None
    assert counts == {"packed": 1, "cudnn": 1}
    sdpa.side_effect = RuntimeError("no viable backend")
    assert packed(x, x, x, 56, {}) is None
    assert packed(x, x, x, 56, {}) is None
    assert sdpa.call_count == 2


def test_unreviewed_source_rejected():
    with pytest.raises(ValueError, match="unreviewed"):
        patch("class Attention:\n    def forward(self):\n        v = v.clone()")


def test_packed_timing_gate():
    row = dict(layers=50, default="attention_comfy_kitchen_int8", cudnn=50, packed=50, dit_ms=1)
    timings([row] * 6, "hopper", 1, packed=True)
    with pytest.raises(ValueError):
        timings([row] * 6, "hopper", 1)
    with pytest.raises(ValueError):
        timings([row] * 5 + [dict(row, packed=49)], "hopper", 1, packed=True)


def test_mixed_pool(torch):
    assert supported_gpu(torch)
    torch.cuda.get_device_name = lambda: "NVIDIA H200"
    assert supported_gpu(torch)
    torch.cuda.get_device_capability = lambda: (10, 0)
    assert not supported_gpu(torch)
    torch.cuda.get_device_name = lambda: "NVIDIA RTX PRO 6000 Blackwell"
    assert not supported_gpu(torch)


def test_render_checks_card_before_starting_runtime(torch, tmp_path, monkeypatch):
    torch.__version__ = "test"
    torch.backends.cudnn.version = lambda: 9000
    torch.cuda.device_count = lambda: 1
    torch.cuda.get_device_properties = lambda i: NS(uuid="card-one")
    device = paired_bench.hardware(torch)
    (tmp_path / "ck").mkdir()
    (tmp_path / "ck" / "warmup.json").write_text(json.dumps({"identity": device}))
    monkeypatch.setitem(sys.modules, "torch", torch)
    torch.cuda.get_device_properties = lambda i: NS(uuid="card-two")
    with pytest.raises(ValueError, match="same card"):
        paired_bench.render(tmp_path, "hopper")
    assert not (tmp_path / "hopper").exists()
    torch.cuda.device_count = lambda: 2
    with pytest.raises(ValueError, match="expose one"):
        paired_bench.render(tmp_path, "ck")


def test_dispatch(torch):
    counts = {"cudnn": 0}
    attn = dispatch(torch, lambda *a, **kw: "original", counts)
    args = [Container() for _ in range(3)]
    assert attn(*args, 56, skip_reshape=True, mask=True) == "original"
    assert (
        attn(*args, 56, skip_reshape=True, transformer_options={"optimized_attention_override": 1})
        == "original"
    )
    tensors = [c.peek() for c in args]
    result = attn(*args, 56, skip_reshape=True)
    torch.nn.attention.sdpa_kernel.assert_called_once_with(3)
    sdpa = torch.nn.functional.scaled_dot_product_attention
    sdpa.assert_called_once_with(*tensors)
    sdpa.return_value.transpose.assert_called_once_with(1, 2)
    sdpa.return_value.transpose.return_value.reshape.assert_called_once_with(1, -1, 7168)
    assert result is sdpa.return_value.transpose.return_value.reshape.return_value
    assert counts["cudnn"] == 1 and all(c.tensor is None for c in args)


def test_unsupported_plan_demotes_without_consuming_inputs(torch):
    attn = dispatch(torch, lambda q, *a, **kw: q.peek(), {"cudnn": 0})
    sdpa = torch.nn.functional.scaled_dot_product_attention
    sdpa.side_effect = RuntimeError("CUDA illegal address")
    args = [Container() for _ in range(3)]
    with pytest.raises(RuntimeError, match="illegal address"):
        attn(*args, 56, skip_reshape=True)
    sdpa.side_effect = RuntimeError("No available kernel")
    for _ in range(2):
        assert attn(*args, 56, skip_reshape=True) is args[0].peek()
    assert sdpa.call_count == 2


def test_dont_credit_cached_or_fallback_steps():
    rows = [
        {"layers": 50, "dit_ms": 100, "cudnn": 50, "default": "attention_comfy_kitchen_int8"}
        for _ in range(6)
    ]
    assert timings(rows, "hopper", 1)["other_s"] == 0.4
    with pytest.raises(ValueError):
        timings(rows[:5], "hopper", 1)
    rows[-1]["cudnn"] -= 1
    with pytest.raises(ValueError):
        timings(rows, "hopper", 1)


def test_trace_counts_each_forward_separately(torch, tmp_path):
    trace = tmp_path / "trace.jsonl"
    events = [Mock() for _ in range(4)]
    for event in events:
        event.elapsed_time.return_value = 55
    torch.cuda.Event = Mock(side_effect=events)
    counts = {"cudnn": 10}
    module = NS(_h3_ffn_counts={"used": 4}, _h3_ffn_targets=set())

    def step(model, value):
        assert len(module._h3_ffn_targets) == 50
        counts["cudnn"] += value
        module._h3_ffn_counts["used"] += value
        return value

    timed = instrument(torch, step, counts, str(trace), "ck", module)
    model = NS(blocks=[NS(mlp=object()) for _ in range(50)])
    assert [timed(model, n) for n in (50, 1)] == [50, 1]
    assert not module._h3_ffn_targets
    reports = [json.loads(line) for line in trace.read_text().splitlines()]
    assert [row["cudnn"] for row in reports] == [50, 1]
    assert [row["mojo"]["ffn"] for row in reports] == [50, 1]
    assert all(row["layers"] == 50 and row["dit_ms"] == 55 for row in reports)


@pytest.mark.parametrize("trial", ["modulation", "ffn"])
def test_mojo_no_fallback_or_mixed_backend(trial):
    counts = dict(scale=0, gate=0, ffn=0, fallback=0)
    row = dict(layers=50, default="attention_comfy_kitchen_int8", cudnn=0, dit_ms=5, mojo=counts)
    timings([row] * 6, "ck", 1, mojo=trial)
    if trial == "modulation":
        counts.update(scale=100, gate=100)
    else:
        counts.update(ffn=50)
    timings([row] * 6, "hopper", 1, mojo=trial)
    with pytest.raises(ValueError):
        timings([dict(row, cudnn=50)] * 6, "hopper", 1, mojo=trial)
    counts["fallback"] = 1
    with pytest.raises(ValueError):
        timings([row] * 6, "hopper", 1, mojo=trial)


def test_silent_audio_and_frozen_video_fail_even_with_good_ssim():
    ref = {
        "audio_db": -21,
        "audio_samples_16k": 80000,
        "black_fraction": 0,
        "motion": 4,
        "jumps": 1,
        "sharp": 20,
        "first_psnr": 34,
        "frozen_fraction": 0,
    }
    scores = {"psnr": 22, "ssim": 0.83}
    assert not retention(ref, ref, scores)
    test = dict(ref, audio_db=None, frozen_fraction=0.8, first_psnr=20)
    assert len(retention(ref, test, scores)) == 3


def test_paired_gate_requires_matched_hardware_and_wall_gain(tmp_path, monkeypatch):
    scene = {"aspect": "16:9", "prompt": "test"}
    (tmp_path / "scenes.json").write_text(json.dumps({"sample": scene}))
    monkeypatch.setattr(paired_bench, "FIXTURES", tmp_path)
    metrics = {
        "frames": 124,
        "fps": 24,
        "res": "1344x768",
        "audio_samples_16k": 82000,
        "audio_db": -20,
        "black_fraction": 0,
        "frozen_fraction": 0,
        "motion": 4,
        "jumps": 0,
        "sharp": 30,
    }
    quality = NS(cv2=Mock(), metrics=Mock(return_value=(metrics, [])), sheet=Mock())
    monkeypatch.setitem(sys.modules, "qualitybench", quality)
    monkeypatch.setattr(paired_bench, "similarity", lambda *args: {"psnr": 22, "ssim": 0.83})
    for arm in ("ck", "hopper"):
        folder = tmp_path / arm
        folder.mkdir()
        (folder / "sample.webm").write_bytes(b"fixture")
        step = {
            "layers": 50,
            "dit_ms": 10,
            "cudnn": 50 if arm == "hopper" else 0,
            "default": "attention_comfy_kitchen_int8",
        }
        record = {
            "sha256": hashlib.sha256(b"fixture").hexdigest(),
            "rows": [step] * 6,
            "wall_s": 1.1 if arm == "ck" else 1.0,
            "generation_s": 0.8,
            "identity": {
                "steps": 6,
                "seed": 1,
                "scene": scene,
                "frames": 124,
                "width": 1344,
                "height": 768,
                "first_sha256": None,
                "gpu": "H100",
                "gpu_uuid": "card-one",
            },
        }
        meta = folder / "sample.json"
        meta.write_text(json.dumps(record))
    assert paired_bench.audit(tmp_path)
    record["wall_s"] = 1.2
    meta.write_text(json.dumps(record))
    assert not paired_bench.audit(tmp_path)
    record["identity"]["gpu"] = "RTX 5090"
    meta.write_text(json.dumps(record))
    with pytest.raises(ValueError, match="mismatched arms"):
        paired_bench.audit(tmp_path)
