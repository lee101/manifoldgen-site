"""Offline prefab curation. Never calls a provider or object store."""

import argparse
import io
import json
import re
import sqlite3
import struct
import tempfile
from contextlib import closing
from hashlib import sha256
from pathlib import Path

from PIL import Image
from taxonomy import STYLES, SUBJECTS, plan


def check(ok: object, message: str) -> None:
    if not ok:
        raise ValueError(message)


def read(path: Path, limit: int) -> bytes:
    check(
        path.is_file() and 0 < path.stat().st_size <= limit,
        f"Invalid file size: {path}",
    )
    with path.open("rb") as f:
        data = f.read(limit + 1)
    check(len(data) <= limit, "File grew while reading")
    return data


def inspect_glb(data: bytes) -> int:
    magic, version, size, length, tag = struct.unpack_from("<4sIII4s", data)
    check(
        (magic, version, size, tag) == (b"glTF", 2, len(data), b"JSON"),
        "Expected GLB 2",
    )
    doc = json.loads(data[20 : 20 + length])
    size, tag = struct.unpack_from("<I4s", data, 20 + length)
    check(tag == b"BIN\0" and size + 28 + length == len(data), "Invalid binary chunk")
    check(
        len(doc["buffers"]) == 1 and doc["buffers"][0]["byteLength"] <= size,
        "Bad buffer",
    )
    check(
        not any("uri" in item for item in doc["buffers"] + doc.get("images", [])),
        "External resources",
    )
    check(
        not any(doc.get(k) for k in ("skins", "animations", "extensionsRequired")),
        "Static core glTF only",
    )
    for view in doc["bufferViews"]:
        offset = view.get("byteOffset", 0)
        check(
            view["buffer"] == 0
            and offset >= 0
            and 0 < view["byteLength"] <= size - offset,
            "Invalid buffer view",
        )
    pixels = 0
    for item in doc.get("images", []):
        view = doc["bufferViews"][item["bufferView"]]
        start = 28 + length + view.get("byteOffset", 0)
        with Image.open(
            io.BytesIO(data[start : start + view["byteLength"]]),
            formats=("PNG", "JPEG"),
        ) as im:
            pixels += im.width * im.height
            check(
                max(im.size) <= 2048 and pixels <= 12 * 1024**2,
                "Texture budget exceeded",
            )
            im.verify()
    triangles = 0
    check(0 < len(doc["nodes"]) <= 256, "Node budget exceeded")
    for mesh in doc["meshes"]:
        for p in mesh["primitives"]:
            check(p.get("mode", 4) == 4 and not p.get("targets"), "Triangles only")
            pos = p["attributes"]["POSITION"]
            check(doc["accessors"][pos]["type"] == "VEC3", "Missing position")
            n = doc["accessors"][p.get("indices", pos)]["count"]
            check(n > 0 and n % 3 == 0, "Bad triangle count")
            triangles += n // 3
    check(0 < triangles <= 100000, "Triangle budget exceeded")
    return triangles


def ingest(db: sqlite3.Connection, root: Path, a: argparse.Namespace) -> None:
    check(re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", a.id), "Unsafe ID")
    check(re.fullmatch(r"[\w .'-]{1,80}", a.name) and a.name.strip(), "Invalid name")
    meta = {
        key: getattr(a, key)
        for key in (
            "id",
            "name",
            "category",
            "style",
            "creator",
            "origin",
            "source",
            "rights",
        )
    }
    check(all(v.strip() for v in meta.values()), "Missing provenance")
    if a.origin == "generated":
        check(
            a.image_job and a.model_job and a.reference and a.prompt,
            "Need image/model jobs, prompt and reference",
        )
        meta.update(
            image_job=a.image_job,
            model_job=a.model_job,
            prompt=a.prompt,
            reference_sha256=sha256(read(a.reference, 32_000_000)).hexdigest(),
        )
    model = read(a.glb, 8_000_000)
    thumb = read(a.thumb, 128_000)
    with Image.open(io.BytesIO(thumb), formats=("WEBP",)) as image:
        check(
            64 <= min(image.size) and max(image.size) <= 512 and image.n_frames == 1,
            "Thumbnail dimensions",
        )
        check(
            not any(image.info.get(k) for k in ("exif", "xmp")), "Strip metadata first"
        )
        if "A" in image.getbands():
            check(image.getchannel("A").getextrema()[1] > 0, "Invisible thumbnail")
        lo, hi = image.convert("L").getextrema()
        check(hi - lo > 10, "Blank thumbnail")
    meta.update(
        sha256=sha256(model).hexdigest(),
        thumb_sha256=sha256(thumb).hexdigest(),
        triangles=inspect_glb(model),
        bytes=len(model),
    )
    record = json.dumps(meta, sort_keys=True)
    rev = sha256(record.encode()).hexdigest()
    for blob, digest in [(model, meta["sha256"]), (thumb, meta["thumb_sha256"])]:
        path = root / digest
        if not path.exists():
            with tempfile.NamedTemporaryFile(dir=root, delete=False) as f:
                f.write(blob)
            Path(f.name).replace(path)
        check(read(path, len(blob)) == blob, "Corrupt store")
    db.execute(
        "INSERT OR IGNORE INTO queue(id,revision,record) VALUES (?,?,?)",
        (a.id, rev, record),
    )
    print(rev)


def review(db: sqlite3.Connection, a: argparse.Namespace) -> None:
    row = db.execute(
        "SELECT record FROM queue WHERE id=? AND revision=? AND state='pending'",
        (a.id, a.revision),
    ).fetchone()
    check(row, "Not a pending revision")
    meta = json.loads(row[0])
    check(
        a.reviewer.strip()
        and a.reviewer.casefold().strip() != meta["creator"].casefold().strip(),
        "Independent review required",
    )
    check(a.notes.strip(), "Review notes required")
    state = "approved" if a.approve else "rejected"
    db.execute(
        "UPDATE queue SET state=?, reviewer=?, notes=?, reviewed=CURRENT_TIMESTAMP WHERE revision=?",
        (state, a.reviewer, a.notes, a.revision),
    )


def stage(db: sqlite3.Connection, root: Path, out: Path) -> None:
    check(not out.exists(), "Use a fresh output path for each release")
    out.parent.mkdir(parents=True, exist_ok=True)
    entries = []
    seen = set()
    with tempfile.TemporaryDirectory(dir=out.parent) as folder:
        target = Path(folder)
        for (record,) in db.execute(
            "SELECT record FROM queue WHERE state='approved' ORDER BY id"
        ):
            meta = json.loads(record)
            check(meta["sha256"] not in seen, "Duplicate mesh")
            seen.add(meta["sha256"])
            item = {
                k: meta[k]
                for k in ("id", "name", "category", "style", "sha256", "bytes")
            }
            for key, digest, path in [
                ("glb", meta["sha256"], "models/{}.glb"),
                ("thumb", meta["thumb_sha256"], "thumbs/{}.webp"),
            ]:
                data = read(root / digest, 8_000_000)
                check(sha256(data).hexdigest() == digest, "Changed approved bytes")
                item[key] = path.format(digest)
                dest = target / item[key]
                dest.parent.mkdir(exist_ok=True)
                dest.write_bytes(data)
            entries.append(item)
        check(entries, "No approved assets")
        (target / "index.json").write_text(
            json.dumps(entries, separators=(",", ":")) + "\n"
        )
        target.rename(out)
    print(f"{len(entries)} approved")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--store", type=Path)
    cmd = parser.add_subparsers(dest="action", required=True)
    p = cmd.add_parser("plan")
    p.add_argument("--seed", type=int, default=417)
    p.add_argument("--shards", type=int, default=1)
    p.add_argument("--shard", type=int, default=0)
    p = cmd.add_parser("ingest")
    p.add_argument("id")
    for key in ("name", "creator", "rights", "source"):
        p.add_argument("--" + key, required=True)
    p.add_argument("--style", choices=STYLES, required=True)
    p.add_argument("--category", choices=SUBJECTS, required=True)
    p.add_argument("--origin", choices=["procedural", "generated"], required=True)
    p.add_argument("--glb", type=Path, required=True)
    p.add_argument("--thumb", type=Path, required=True)
    p.add_argument("--reference", type=Path)
    for key in ("prompt", "image-job", "model-job"):
        p.add_argument("--" + key)
    p = cmd.add_parser("review")
    p.add_argument("id")
    p.add_argument("revision")
    p.add_argument("--reviewer", required=True)
    p.add_argument("--notes", required=True)
    decision = p.add_mutually_exclusive_group(required=True)
    decision.add_argument("--approve", action="store_true")
    decision.add_argument("--reject", action="store_true")
    p = cmd.add_parser("stage")
    p.add_argument("out", type=Path)
    cmd.add_parser("status")
    a = parser.parse_args(argv)
    if a.action == "plan":
        check(0 <= a.shard < a.shards, "Bad shard")
        for i, item in enumerate(plan(a.seed)):
            if i % a.shards == a.shard:
                print(json.dumps(item))
        return
    if not a.store:
        parser.error("--store PATH required")
    root = a.store
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(sqlite3.connect(root / "reviews.db", timeout=30)) as db, db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS queue(
          id TEXT NOT NULL, revision TEXT PRIMARY KEY, record TEXT NOT NULL,
          state TEXT DEFAULT 'pending', reviewer TEXT, notes TEXT, reviewed TEXT);
        CREATE UNIQUE INDEX IF NOT EXISTS approved ON queue(id) WHERE state='approved';
        """)
        db.execute("BEGIN IMMEDIATE")
        if a.action == "ingest":
            ingest(db, root, a)
        elif a.action == "review":
            review(db, a)
        elif a.action == "stage":
            stage(db, root, a.out)
        else:
            for row in db.execute("SELECT * FROM queue ORDER BY id"):
                print(
                    json.dumps(
                        {
                            **json.loads(row[2]),
                            "revision": row[1],
                            "state": row[3],
                            "reviewer": row[4],
                            "notes": row[5],
                            "reviewed": row[6],
                        }
                    )
                )


if __name__ == "__main__":
    main()
