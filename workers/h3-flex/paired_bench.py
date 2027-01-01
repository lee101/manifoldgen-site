"""Render one bounded arm in a Flex worker or audit a pair offline."""

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
import time
from pathlib import Path

FIXTURES = Path(__file__).resolve().parents[2] / "results/h3-flex-bench"


def hardware(torch) -> dict:
    if torch.cuda.device_count() != 1 or torch.cuda.get_device_capability() != (9, 0):
        raise ValueError("expose one H100 or H200 to both arms")
    name = torch.cuda.get_device_name()
    uuid = getattr(torch.cuda.get_device_properties(0), "uuid", None)
    if not uuid or not re.search(r"\bH[12]00\b", name) or not torch.backends.cudnn.is_available():
        raise ValueError("need H100/H200 with a device UUID and cuDNN")
    return dict(gpu=name, gpu_uuid=str(uuid), torch=str(torch.__version__), cudnn=torch.backends.cudnn.version())


def timings(rows: list[dict], arm: str, seconds: float, packed: bool = False, mojo: str = "") -> dict:
    if mojo not in ("", "modulation", "ffn") or (mojo and packed):
        raise ValueError("invalid or combined trial")
    active = mojo if arm == "hopper" else ""
    expected = dict(scale=0, gate=0, ffn=0, fallback=0)
    if active == "modulation":
        expected.update(scale=100, gate=100)
    if active == "ffn":
        expected.update(ffn=50)
    if len(rows) != 6 or not all(
        row["layers"] == 50
        and row["default"] == "attention_comfy_kitchen_int8"
        and row["cudnn"] == (50 if arm == "hopper" and not mojo else 0)
        and row.get("mojo", None if mojo else expected) == expected
        and row.get("packed", 0) == (50 if packed and arm == "hopper" else 0)
        and 0 < row["dit_ms"] < math.inf
        for row in rows
    ):
        raise ValueError(f"{arm}: missing steps, cache reuse or backend fallback: {rows}")
    dit = sum(row["dit_ms"] for row in rows) / 1000
    if not dit <= seconds < math.inf:
        raise ValueError("inconsistent generation timing")
    return {"generation_s": seconds, "dit_s": round(dit, 3), "other_s": round(seconds - dit, 3)}


def render(root: Path, arm: str, packed: bool = False, mojo: str = "") -> None:
    import torch

    device = hardware(torch)
    device["packed_trial"] = packed
    device["mojo_trial"] = mojo
    target = root.resolve() / arm
    other = root / ("ck" if arm == "hopper" else "hopper") / "warmup.json"
    if other.exists():
        identity = json.loads(other.read_text())["identity"]
        if any(identity.get(key) != value for key, value in device.items()):
            raise ValueError("use the same card and runtime as the other arm")
    target.mkdir(parents=True, exist_ok=False)
    trace = target / "steps.jsonl"
    os.environ.update(
        H3_HOPPER_SDPA=str(int(arm == "hopper" and not mojo)),
        H3_MOJO_MODULATION=str(int(arm == "hopper" and mojo == "modulation")),
        H3_MOJO_FFN="fast" if arm == "hopper" and mojo == "ffn" else "",
        H3_HOPPER_PACKED=str(int(packed and arm == "hopper")),
        H3_DIT_TRACE=str(trace),
        H3_ATTENTION_BACKEND="ck",
        H3_ACCEL_PROFILE="pika-6",
        H3_TURBO_REMAP_STEPS="1",
        H3_MODEL_SET="fl2va,pika",
        H3_COMFY_VRAM_MODE="high",
        H3_FACE_REFINE_ENABLED="0",
        H3_TEXT_ENCODER="auto",
    )
    sys.path.insert(0, "/src")
    from h3_runtime import H3Runtime

    scenes = json.loads((FIXTURES / "scenes.json").read_text())
    runtime = H3Runtime()
    try:
        # A separate prompt and seed prevent Comfy graph hits on timed calls.
        for name, scene in [
            ("warmup", {"prompt": "A blue glass marble rolls.", "aspect": "16:9"}),
            *scenes.items(),
        ]:
            frame = FIXTURES / "frames" / scene["first"] if "first" in scene else None
            seed = 2 if name == "warmup" else 1
            trace.write_text("")
            start = time.monotonic()
            result = runtime.generate(
                prompt=scene["prompt"],
                aspect_ratio=scene["aspect"],
                size="native",
                duration=5,
                steps=20,
                seed=seed,
                include_audio=True,
                first_frame=frame,
                return_metrics=True,
                encode_quality=22,
            )
            wall = time.monotonic() - start
            m = result.metrics
            rows = [json.loads(line) for line in trace.read_text().splitlines()]
            timings(rows, arm, m["generation_seconds"], packed, mojo)
            video = target / f"{name}.webm"
            shutil.move(str(result.path), video)
            identity = {k: m[k] for k in ("steps", "seed", "frames", "width", "height", "quant")}
            identity.update(
                device,
                scene=scene,
                first_sha256=hashlib.sha256(frame.read_bytes()).hexdigest() if frame else None,
            )
            report = {
                "identity": identity,
                "wall_s": wall,
                "generation_s": m["generation_seconds"],
                "rows": rows,
            }
            report["sha256"] = hashlib.sha256(video.read_bytes()).hexdigest()
            (target / f"{name}.json").write_text(json.dumps(report, indent=2, allow_nan=False))
    finally:
        runtime.close()


def decoded_hashes(video: Path) -> dict:
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-threads", "2", "-i", str(video),
           "-map", "0:v:0", "-map", "0:a:0", "-c:v", "rawvideo", "-threads:v", "1",
           "-fps_mode", "passthrough", "-c:a", "pcm_f32le", "-f", "streamhash", "-hash", "sha256", "-"]
    output = subprocess.run(cmd, capture_output=True, text=True, check=True, timeout=120).stdout
    hashes = dict(re.findall(r"^\d+,([va]),SHA256=([a-f0-9]{64})$", output, re.MULTILINE))
    if hashes.keys() != {"v", "a"}:
        raise ValueError("missing decoded stream hashes")
    return hashes


def similarity(reference: Path, candidate: Path) -> dict:
    command = [
        "ffmpeg",
        "-hide_banner",
        "-nostdin",
        "-threads",
        "2",
        "-i",
        str(reference),
        "-threads",
        "2",
        "-i",
        str(candidate),
        "-filter_complex_threads",
        "2",
        "-filter_complex",
        "[0:v]split[a][b];[1:v]split[c][d];[a][c]psnr;[b][d]ssim",
        "-an",
        "-f",
        "null",
        "-",
    ]
    log = subprocess.run(command, capture_output=True, text=True, check=True, timeout=120).stderr
    psnr = re.search(r"average:([0-9.]+|inf)", log)
    ssim = re.search(r"All:([0-9.]+)", log)
    if not psnr or not ssim:
        raise ValueError("ffmpeg did not report both retention metrics")
    return {"psnr": min(99.0, float(psnr[1])), "ssim": float(ssim[1])}


def retention(ref: dict, test: dict, similarity_scores: dict) -> list[str]:
    reasons = []
    if not (
        ref["audio_samples_16k"] == test["audio_samples_16k"] > 0
        and ref["audio_db"] is not None
        and test["audio_db"] is not None
        and abs(ref["audio_db"] - test["audio_db"]) <= 6
    ):
        reasons.append("audio level or duration")
    if not (
        test["black_fraction"] <= 0.05
        and test["frozen_fraction"] <= 0.15
        and 0 < 0.65 * ref["motion"] <= test["motion"] <= 1.5 * ref["motion"]
        and test["jumps"] <= ref["jumps"] + 2
        and test["sharp"] >= 0.8 * ref["sharp"]
    ):
        reasons.append("motion, exposure or detail")
    if "first_psnr" in ref and test.get("first_psnr", 0) < ref["first_psnr"] - 3:
        reasons.append("first-frame conditioning")
    if not (similarity_scores["psnr"] >= 20 and 0.75 <= similarity_scores["ssim"] <= 1):
        reasons.append("visual retention")
    return reasons


def audit(root: Path) -> bool:
    sys.path.insert(0, str(FIXTURES.parents[1] / "tools/qualitybench"))
    import qualitybench

    qualitybench.cv2.setNumThreads(1)
    report = {}
    ratios = []
    for name, scene in json.loads((FIXTURES / "scenes.json").read_text()).items():
        runs, rows = {}, []
        first = FIXTURES / "frames" / scene["first"] if "first" in scene else None
        first_hash = hashlib.sha256(first.read_bytes()).hexdigest() if first else None
        resolution = (768, 1344) if scene["aspect"] == "9:16" else (1344, 768)
        for arm in ("ck", "hopper"):
            data = json.loads((root / arm / f"{name}.json").read_text())
            video = root / arm / f"{name}.webm"
            if hashlib.sha256(video.read_bytes()).hexdigest() != data["sha256"]:
                raise ValueError(f"{video}: artifact mismatch")
            if arm == "ck":
                baseline = data["identity"]
            if (
                data["identity"] != baseline
                or not baseline.get("gpu_uuid")
                or not re.search(r"\bH[12]00\b", baseline.get("gpu", ""))
                or baseline["steps"] != 6
                or baseline["seed"] != 1
                or baseline["scene"] != scene
                or baseline["frames"] != 124
                or (baseline["width"], baseline["height"]) != resolution
                or baseline["first_sha256"] != first_hash
                or not data["generation_s"] <= data["wall_s"] < math.inf
            ):
                raise ValueError(f"{name}: mismatched arms")
            run = timings(data["rows"], arm, data["generation_s"], baseline.get("packed_trial", False),
                          baseline.get("mojo_trial", ""))
            metrics, picks = qualitybench.metrics(video, FIXTURES / "frames", name)
            if (
                not metrics
                or metrics["frames"] != baseline["frames"]
                or metrics["fps"] != 24
                or metrics["res"] != f"{baseline['width']}x{baseline['height']}"
            ):
                raise ValueError(f"{video}: wrong duration or resolution")
            runs[arm] = dict(run, wall_s=data["wall_s"], metrics=metrics)
            if baseline.get("mojo_trial"):
                runs[arm]["decoded"] = decoded_hashes(video)
            rows.append((arm, metrics, [p.copy() for p in picks], run["generation_s"]))
            del picks
        qualitybench.sheet(rows, root / f"{name}.jpg")
        scores = similarity(root / "ck" / f"{name}.webm", root / "hopper" / f"{name}.webm")
        reasons = retention(runs["ck"]["metrics"], runs["hopper"]["metrics"], scores)
        if runs["ck"].get("decoded") != runs["hopper"].get("decoded"):
            reasons.append("Mojo decoded video or audio differs")
        speedup = runs["ck"]["wall_s"] / runs["hopper"]["wall_s"]
        ratios.append(speedup)
        report[name] = dict(runs, identity=baseline, speedup=speedup, **scores, reasons=reasons)
        print(name, f"{speedup:.3f}x", scores, reasons)
    speedup = statistics.median(ratios)
    passed = not any(row["reasons"] for row in report.values()) and speedup >= 1.03 and min(ratios) >= 0.95
    result = {"scenes": report, "median_speedup": speedup, "automated_pass": passed}
    (root / "audit.json").write_text(json.dumps(result, indent=2, allow_nan=False))
    print(f"median paired wall speedup: {speedup:.3f}x; automated pass: {passed}")
    return passed


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--render", choices=("ck", "hopper"), help="worker only; five clips per arm")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--packed", action="store_true", help="require packed QKV on the Hopper arm")
    mode.add_argument("--mojo", choices=("modulation", "ffn"), default="", help="keep CK, test one Mojo path")
    args = parser.parse_args()
    if args.render:
        render(args.root, args.render, args.packed, args.mojo)
    elif args.packed or args.mojo:
        parser.error("trial options apply to rendering; audit reads the trial identity")
    else:
        sys.exit(0 if audit(args.root) else 1)
