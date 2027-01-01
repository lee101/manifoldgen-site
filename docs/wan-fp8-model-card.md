---
license: apache-2.0
base_model: Wan-AI/Wan2.2-Animate-2-14B-Distilled-Diffusers
library_name: diffusers
tags:
- torchao
- fp8
- image-to-video
---

# Wan-Animate-2 distilled transformer - dynamic FP8

This is an unofficial, prequantized **transformer only**, not a complete pipeline.
The original [Wan-AI checkpoint](https://huggingface.co/Wan-AI/Wan2.2-Animate-2-14B-Distilled-Diffusers/tree/36b185201c469c756601cb0779f6597dda1d6c01)
supplies the remaining components. Original work by the Wan team; distributed
under Apache 2.0. Modification: TorchAO dynamic FP8 activation / FP8 weight,
per-tensor scaling (float8_e4m3fn). Not INT8 and not numerically equivalent
to the original BF16 checkpoint. No additional training or merging.

The four PyTorch binary shards are a Diffusers WanAnimate2Transformer3DModel
save, not safetensors; the serialized config records Diffusers 0.40.0.dev0.
They require compatible Diffusers, PyTorch, TorchAO and FP8-capable hardware.
Pin a reviewed revision and verify SHA256SUMS before loading. Only deserialize
files from a trusted source. Do not disable safe loading to work around an
incompatible stack. The original cache path in config.json is informational.

This archive preserves a runtime optimization. It does not establish cross-device
parity, generation speed, or quality. Follow the upstream model card, obtain
permission for source media and respect likeness and privacy rights.
