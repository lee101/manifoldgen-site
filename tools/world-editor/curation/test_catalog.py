import io
import json
import struct
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory

from catalog import main
from PIL import Image
from taxonomy import plan


def triangle(external: bool = False) -> bytes:
    geometry = struct.pack("<9f", 0, 0, 0, 0, 1, 0, 1, 0, 0)
    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "buffers": [{"byteLength": 36}],
        "bufferViews": [{"buffer": 0, "byteLength": 36}],
        "accessors": [
            {
                "type": "VEC3",
                "count": 3,
                "bufferView": 0,
                "componentType": 5126,
                "min": [0, 0, 0],
                "max": [1, 1, 0],
            }
        ],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
    }
    if external:
        doc["images"] = [{"uri": "https://example.invalid/x"}]
    data = json.dumps(doc).encode()
    data += b" " * (-len(data) % 4)
    return (
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(data) + 36, len(data), b"JSON")
        + data
        + struct.pack("<I4s", 36, b"BIN\0")
        + geometry
    )


class TestCatalog(unittest.TestCase):
    def setUp(self) -> None:
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.store = root / "store"
        self.release = root / "dist"
        self.model = root / "model.glb"
        self.model.write_bytes(triangle())
        preview = root / "preview.webp"
        Image.frombytes("L", (64, 64), bytes(range(256)) * 16).save(preview)
        self.args = [
            "--name",
            "Gate",
            "--origin",
            "procedural",
            "--creator",
            "artist",
            "--rights",
            "original",
            "--source",
            "fixture",
            "--category",
            "architecture",
            "--style",
            "jade",
            "--glb",
            str(self.model),
            "--thumb",
            str(preview),
        ]

    def cli(self, *args: str) -> str:
        with redirect_stdout(io.StringIO()) as out:
            main(["--store", str(self.store), *args])
        return out.getvalue().strip()

    def test_plan(self) -> None:
        rows = list(plan(417))
        self.assertEqual(5000, len({r["id"] for r in rows}))
        self.assertEqual(5000, len({r["prompt"] for r in rows}))
        self.assertEqual(
            rows[1::100],
            [
                json.loads(line)
                for line in self.cli(
                    "plan", "--shards", "100", "--shard", "1"
                ).splitlines()
            ],
        )

    def test_review(self) -> None:
        revision = self.cli("ingest", "gate", *self.args)
        self.assertEqual(revision, self.cli("ingest", "gate", *self.args))
        with self.assertRaises(ValueError):
            self.cli("stage", str(self.release))
        with self.assertRaises(ValueError):
            self.cli(
                "review",
                "gate",
                revision,
                "--reviewer",
                "artist",
                "--approve",
                "--notes",
                "test",
            )
        self.cli(
            "review",
            "gate",
            revision,
            "--reviewer",
            "curator",
            "--approve",
            "--notes",
            "private",
        )
        revision = self.cli("ingest", "other", *self.args)
        self.cli(
            "review",
            "other",
            revision,
            "--reviewer",
            "curator",
            "--reject",
            "--notes",
            "duplicate",
        )
        self.cli("stage", str(self.release))
        [item] = json.loads((self.release / "index.json").read_text())
        self.assertEqual(item["id"], "gate")
        self.assertNotIn("notes", item)
        self.assertTrue((self.release / item["thumb"]).is_file())
        self.assertEqual((self.release / item["glb"]).read_bytes(), triangle())
        (self.store / item["sha256"]).write_bytes(b"changed")
        with self.assertRaises(ValueError):
            self.cli("stage", str(self.store / "new"))
        self.assertFalse((self.store / "new").exists())

    def test_provenance_changes_require_new_review(self) -> None:
        args = [
            "ingest",
            "gate",
            *self.args,
            "--origin",
            "generated",
            "--image-job",
            "image-a",
            "--model-job",
            "mesh-a",
            "--reference",
            self.args[-1],
            "--prompt",
        ]
        old = self.cli(*args, "original instructions")
        new = self.cli(*args, "updated instructions")
        self.assertNotEqual(old, new)
        rows = [json.loads(r) for r in self.cli("status").splitlines()]
        self.assertEqual({r["revision"] for r in rows}, {old, new})
        self.assertTrue(
            all(r["state"] == "pending" and r["reference_sha256"] for r in rows)
        )

    def test_bad_inputs(self) -> None:
        with self.assertRaises(ValueError):
            self.cli("ingest", "../gate", *self.args)
        with self.assertRaises(ValueError):
            self.cli("ingest", "gate", *self.args, "--origin", "generated")
        self.model.write_bytes(triangle(True))
        with self.assertRaises(ValueError):
            self.cli("ingest", "gate", *self.args)
        self.assertEqual(self.cli("status"), "")
