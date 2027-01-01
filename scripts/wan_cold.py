"""Verify or materialize the archived Wan cache. Never starts a pod or unmutes a lane."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SPEC = json.loads((ROOT / "config/wan-animate-cold.json").read_text())
HUB = "https://huggingface.co"


def verify_local(folder: Path, files: dict) -> None:
    for name, (size, digest) in files.items():
        p = folder / name
        if (p.is_symlink() or not p.is_file() or not p.resolve().is_relative_to(folder.resolve())
                or p.stat().st_size != size):
            raise ValueError(f"missing or invalid file: {name}")
        with p.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                raise ValueError(f"checksum mismatch: {name}")


def verify_public(repo: str, rev: str, files: dict) -> None:
    import requests

    if not re.fullmatch(r"[0-9a-f]{40}", rev):
        raise ValueError("an immutable Hub commit is required")
    with requests.Session() as client:
        client.trust_env = False
        info = client.get(f"{HUB}/api/models/{repo}/revision/{rev}?blobs=true", timeout=20)
        info.raise_for_status()
        data = info.json()
        if data["sha"] != rev or data["private"] or data["gated"]:
            raise ValueError("not an ungated public revision")
        entries = {v["rfilename"]: v for v in data["siblings"]}
        for name, (size, digest) in files.items():
            obj = entries[name]
            if obj["size"] != size:
                raise ValueError(f"wrong size: {name}")
            url = f"{HUB}/{repo}/resolve/{rev}/{name}"
            if "lfs" in obj:
                if obj["lfs"]["sha256"] != digest:
                    raise ValueError(f"wrong LFS SHA-256: {name}")
                with client.get(url, headers={"Range": "bytes=0-15"}, timeout=20, stream=True) as r:
                    if (r.status_code != 206 or r.headers.get("Content-Range") != f"bytes 0-15/{size}"
                            or len(r.content) != 16):
                        raise ValueError(f"unreadable object: {name}")
            else:
                r = client.get(url, timeout=20)
                r.raise_for_status()
                if hashlib.sha256(r.content).hexdigest() != digest:
                    raise ValueError(f"wrong Git file SHA-256: {name}")


def restore(dest: Path, repo: str, rev: str, files: dict) -> None:
    from huggingface_hub import snapshot_download

    if dest.exists() or dest.is_symlink():
        raise FileExistsError(dest)
    verify_public(repo, rev, files)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        folder = Path(tmp) / "weights"
        snapshot_download(repo, revision=rev, endpoint=HUB, token=False,
                          allow_patterns=list(files), local_dir=folder, max_workers=2)
        verify_local(folder, files)
        if dest.exists() or dest.is_symlink():
            raise FileExistsError(dest)
        folder.rename(dest)


def publish_fp8(folder: Path) -> str:
    """One-off publication to a NEW repo only. No recursive upload or cache metadata."""
    from huggingface_hub import CommitOperationAdd, HfApi

    api = HfApi(endpoint=HUB, token=os.environ["HF_TOKEN"])
    if api.whoami()["name"] != "lee101":
        raise ValueError("expected lee101")
    files = SPEC["fp8"]
    verify_local(folder, files)
    repo = SPEC["fp8_repo"]
    sums = "".join(f"{v[1]}  {k}\n" for k, v in files.items())
    operations = [CommitOperationAdd(path_in_repo=name, path_or_fileobj=folder / name)
                  for name in files]
    operations.extend([
        CommitOperationAdd(path_in_repo="README.md", path_or_fileobj=(
            ROOT / "docs/wan-fp8-model-card.md").read_bytes()),
        CommitOperationAdd(path_in_repo="LICENSE", path_or_fileobj=(
            ROOT.parent / "wan-animate-cog/LICENSE").read_bytes()),
        CommitOperationAdd(path_in_repo="SHA256SUMS", path_or_fileobj=sums.encode()),
    ])
    api.create_repo(repo, private=False, exist_ok=False)
    commit = api.create_commit(repo, operations=operations, num_threads=2,
                              commit_message="Publish derived TorchAO FP8 transformer and checksums")
    verify_public(repo, commit.oid, files)
    return commit.oid


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fp8-revision", help="published transformer commit; otherwise original pipeline")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--check", action="store_true", help="anonymous Hub verification without downloading shards")
    group.add_argument("--restore", type=Path, help="new directory for verified files")
    group.add_argument("--verify-local-fp8", type=Path)
    group.add_argument("--publish-public-fp8", type=Path, help="explicit public upload to lee101")
    args = parser.parse_args()
    if args.fp8_revision and not (args.check or args.restore):
        parser.error("--fp8-revision applies to --check or --restore")
    if args.verify_local_fp8:
        verify_local(args.verify_local_fp8, SPEC["fp8"])
        print("local FP8 verified")
        return
    if args.publish_public_fp8:
        print("public FP8 verified:", publish_fp8(args.publish_public_fp8))
        return
    repo, rev, files = SPEC["repo"], SPEC["revision"], SPEC["files"]
    if args.fp8_revision:
        repo, rev, files = SPEC["fp8_repo"], args.fp8_revision, SPEC["fp8"]
    if args.restore:
        restore(args.restore, repo, rev, files)
    else:
        verify_public(repo, rev, files)
    print("verified", repo, rev, len(files), sum(v[0] for v in files.values()))


if __name__ == "__main__":
    main()
