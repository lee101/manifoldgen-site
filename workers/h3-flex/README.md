# H3 Flex attention canary

This is a thin overlay on the Flex image in `config/runpod-h3.json`. Build
from this directory with `docker build -t h3-flex-canary .` in an authorized
worker environment. Keep `H3_ATTENTION_BACKEND=ck` and the normal Pika-6
configuration. With no new settings the custom node does nothing.

`H3_HOPPER_SDPA=1` selects cuDNN only for long, unmasked H3 BF16 DiT
attention on H100/H200, not the VAE or text encoder. The single-executor
worker retains its original backend on other hardware, graph overrides and
unsupported kernel plans. OOM and unexpected CUDA errors propagate. Unset
the switch and recycle the canary to revert. Do not infer the effective DiT
backend from the Comfy launcher flag, which still describes the fallback.

## Isolated memory and Mojo trials

For a packed QKV trial build this overlay with `--build-arg PACKED_QKV=1`.
The patch requires the reviewed MiniMax Attention.forward source and fails
the build on drift. Add `--packed` to **both** render commands below, in
a fresh results directory. Inference only: H3_HOPPER_PACKED=1 together
with H3_HOPPER_SDPA=1 tries cuDNN on the original QKV views before the
value clone. Unsupported inputs/plans retain the clone and fallback.
At 30,720 rows the block proxy saved 105 MiB but lost 0.7% vs cloned
cuDNN with Mojo; do not enable as a blanket speed optimization.

For Mojo use the ordinary Flex overlay as BASE for the sibling
`omniserve-native-mojo/Dockerfile.canary` after its pinned PTX build.
Add `--mojo modulation` or `--mojo ffn` to **both** render commands;
the hopper directory denotes the candidate, not a change to cuDNN.
Both arms keep CK. Each trial isolates one feature. The trace requires
100 scale and 100 gate calls or 50 DiT FFN calls per step with no fallback;
quantized/offloaded FFNs are not eligible. The token refiner isn't counted.
Run audit without trial flags: it checks matching identities and requires
identical decoded video and float PCM hashes on Mojo trials in addition
to the usual gates. This compares decoded streams, not intermediate latents.

## Matched check

Run only with an approved budget, weights and eligible location. No command
here provisions a GPU. Mount this site checkout read-only at `/site`, the
normal model volume, and a fresh writable results directory at `/out`.
Use the same exclusive card and immutable image/weights for both arms.
Instead of the serving entrypoint, run one command per fresh container:

```sh
python /site/workers/h3-flex/paired_bench.py /out --render ck
python /site/workers/h3-flex/paired_bench.py /out --render hopper
```

Each arm runs one distinct warm-up plus four 5 s native clips, seed 1:
dancer, fox, tram and potter. The benchmark sets `H3_DIT_TRACE` to a
private file shared with its Comfy subprocess; this synchronizes a CUDA
event per forward, so leave tracing **off** in service. A missing step,
cache shortcut or incomplete cuDNN dispatch invalidates the run. Generation
minus DiT time is a residual, not a VAE measurement. Wall time includes
the final encode and checks, not model initialization.

On the analysis host, from the site root with ffmpeg/ffprobe, NumPy, Pillow
and OpenCV, run `python workers/h3-flex/paired_bench.py /path/to/out`.
Inspect `audit.json`, paired JPEGs and both full clips. The automated screen
requires at least 1.03x median wall speedup and no scene below 0.95x.
It checks the artifact and conditioning hashes, settings, decoded frame
count, audio length/level, motion, detail, conditioning, PSNR and SSIM.
These thresholds are provisional; compare repeated controls in reverse
order before changing defaults. They do not grade meaning. Review the leap
and landing, fox pounce, one moving tram, potter identity, hands, exact
spoken line and lip sync. Do not extrapolate to other sizes or models.

CPU checks: `python -m pytest -q workers/h3-flex`. Replaying the archived
PCIe fox against itself passed retention. A different scene failed, and
the same fox on the workstation failed pixel retention (16.35 dB, 0.694
SSIM). This tests the screen only, not a cuDNN render or speedup.
