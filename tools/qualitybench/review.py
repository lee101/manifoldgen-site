"""Private, offline review index for short generated video and audio fixtures."""
import argparse
import hashlib
import html
import json
import math
from pathlib import Path
import shutil
import subprocess

import numpy as np


def signal(samples: np.ndarray, rate: int) -> dict:
    if not samples.size or not np.isfinite(samples).all():
        raise ValueError("empty or nonfinite audio")
    rms = float(np.sqrt(np.mean(samples.astype(np.float64) ** 2)))
    db = round(20 * math.log10(max(1e-9, rms)), 2)
    rail = round(float(np.mean(np.abs(samples) >= 0.999)), 6)
    flags = []
    if db < -50:
        flags.append("very quiet")
    if rail > 0.001:
        flags.append("possible clipping")
    elif np.max(np.abs(samples)) > 1:
        flags.append("decoded peak exceeds full scale")
    return dict(seconds=round(samples.shape[0] / rate, 3), rms_dbfs=db,
                peak=round(float(np.max(np.abs(samples))), 5), rail_fraction=rail, flags=flags)


def inspect(path: Path) -> dict:
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file",
           "-threads", "2", "-filter_threads", "1", "-i", str(path), "-t", "61"]
    raw = subprocess.run(cmd + ["-map", "0:a:0", "-ac", "2", "-ar", "48000", "-f", "f32le", "-"],
                         stdout=subprocess.PIPE, check=True, timeout=90).stdout
    metrics = signal(np.frombuffer(raw, dtype="<f4").reshape(-1, 2), 48000)
    if metrics["seconds"] > 60:
        raise ValueError("review requires short clips")
    if path.suffix != ".wav":
        frames = subprocess.run(cmd + ["-an", "-vf", "fps=4,scale=96:96", "-pix_fmt", "gray",
                                       "-f", "rawvideo", "-"], stdout=subprocess.PIPE,
                                check=True, timeout=90).stdout
        y = np.frombuffer(frames, dtype=np.uint8).reshape(-1, 96, 96).astype(np.float32)
        if not 2 <= len(y) <= 240:
            raise ValueError("unexpected video length")
        frozen = float(np.mean(np.abs(np.diff(y, axis=0)).mean(axis=(1, 2)) < 0.25))
        black = float(np.mean(y.mean(axis=(1, 2)) < 2))
        metrics.update(video_samples=len(y), frozen_fraction=round(frozen, 4), black_fraction=round(black, 4))
        if frozen > 0.15 or black > 0.05:
            metrics["flags"].append("check motion/exposure")
        if abs(len(y) / 4 - metrics["seconds"]) > 0.4:
            metrics["flags"].append("check audio duration")
    return metrics


def build(root: Path, lane: str, paths: list[Path]) -> None:
    if lane not in ("sfw", "nsfw", "unclassified"):
        raise ValueError("unknown lane")
    out = root / lane
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    rows = []
    page = ['<meta charset="utf-8"><title>Private review</title>',
            f'<h1>Private review: {lane}</h1><p>Automated checks only. Watch and listen before approval.</p>']
    for path in paths:
        if (path.suffix not in (".webm", ".mp4", ".wav") or not path.is_file() or path.is_symlink()
                or not 0 < path.stat().st_size <= 128 << 20):
            raise ValueError("expected a local short WebM, MP4 or WAV")
        copy = out / f"{len(rows):04d}{path.suffix}"
        shutil.copyfile(path, copy)
        with copy.open("rb") as f:
            digest = hashlib.file_digest(f, "sha256").hexdigest()
        metrics = inspect(copy)
        rows.append(dict(file=copy.name, label=path.stem, sha256=digest, lane=lane,
                         metrics=metrics, human_review="pending"))
        tag = "audio" if path.suffix == ".wav" else "video"
        page.append(f'<h2>{html.escape(path.stem)}</h2><{tag} controls preload="none" width="520" '
                    f'src="{copy.name}"></{tag}><pre>{html.escape(json.dumps(metrics, indent=2))}</pre>')
    (out / "index.json").write_text(json.dumps(rows, indent=2, allow_nan=False) + "\n")
    (out / "index.html").write_text("\n".join(page))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--lane", required=True, choices=["sfw", "nsfw", "unclassified"])
    parser.add_argument("files", type=Path, nargs="+")
    args = parser.parse_args()
    build(args.out, args.lane, args.files)
