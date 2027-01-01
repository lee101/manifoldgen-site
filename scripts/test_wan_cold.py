import hashlib
from pathlib import Path
import os
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import wan_cold as cold


class ColdTests(unittest.TestCase):
    def test_manifest(self):
        for name, count, size in [("files", 27, 45947575382), ("fp8", 6, 16959777068)]:
            files = cold.SPEC[name]
            self.assertEqual(len(files), count)
            self.assertEqual(sum(v[0] for v in files.values()), size)
            for key, (_, digest) in files.items():
                self.assertNotIn("..", Path(key).parts)
                self.assertFalse(Path(key).is_absolute())
                self.assertRegex(digest, "^[a-f0-9]{64}$")

    def test_local_tamper(self):
        with tempfile.TemporaryDirectory() as d:
            dest = Path(d)
            files = {"shard": [3, hashlib.sha256(b"abc").hexdigest()]}
            p = dest / "shard"
            p.write_bytes(b"abc")
            cold.verify_local(dest, files)
            p.write_bytes(b"bad")
            with self.assertRaises(ValueError):
                cold.verify_local(dest, files)
            p.unlink()
            (dest / "other").write_bytes(b"abc")
            p.symlink_to("other")
            with self.assertRaises(ValueError):
                cold.verify_local(dest, files)

    def test_public_and_one_byte_range_not_enough(self):
        rev = "a" * 40
        sha = "b" * 64
        doc = {"sha": rev, "private": False, "gated": False,
               "siblings": [{"rfilename": "a", "lfs": {"sha256": sha}, "size": 2048}]}
        with patch("requests.Session") as cls:
            client = cls.return_value.__enter__.return_value
            metadata = MagicMock()
            metadata.json.return_value = doc
            obj = MagicMock()
            r = obj.__enter__.return_value
            r.status_code = 206
            r.headers = {"Content-Range": "bytes 0-15/2048"}
            r.content = b"x" * 16

            def run():
                client.get.side_effect = [metadata, obj]
                cold.verify_public("owner/model", rev, {"a": [2048, sha]})

            run()
            r.content = b"x"
            with self.assertRaises(ValueError):
                run()
            doc["private"] = True
            with self.assertRaisesRegex(ValueError, "not an ungated"):
                run()
            doc["private"] = False
            doc["siblings"][0]["lfs"]["sha256"] = "c" * 64
            with self.assertRaisesRegex(ValueError, "LFS"):
                run()

    def test_atomic_restore(self):
        with tempfile.TemporaryDirectory() as d, patch.object(cold, "verify_public"), \
                patch("huggingface_hub.snapshot_download") as download:
            target = Path(d) / "out"
            files = {"shard": [3, hashlib.sha256(b"abc").hexdigest()]}

            def mock_fetch(repo, **kwargs):
                folder = kwargs["local_dir"]
                folder.mkdir()
                (folder / "shard").write_bytes(data)

            download.side_effect = mock_fetch
            data = b"bad"
            with self.assertRaises(ValueError):
                cold.restore(target, "owner/model", "b" * 40, files)
            self.assertFalse(target.exists())
            data = b"abc"
            cold.restore(target, "owner/model", "b" * 40, files)
            self.assertEqual((target / "shard").read_bytes(), b"abc")
            with self.assertRaises(FileExistsError):
                cold.restore(target, "owner/model", "b" * 40, files)

    def test_publication_is_explicit_and_allowlisted(self):
        with patch("huggingface_hub.HfApi") as cls, patch("huggingface_hub.CommitOperationAdd") as add, \
                patch.object(cold, "verify_public") as public, patch.object(cold, "verify_local") as local, \
                patch.dict(os.environ, {"HF_TOKEN": "mock"}):
            api = cls.return_value
            api.whoami.return_value = {"name": "other"}
            with self.assertRaises(ValueError):
                cold.publish_fp8(Path("/example"))
            api.create_repo.assert_not_called()
            api.whoami.return_value = {"name": "lee101"}
            api.create_commit.return_value.oid = "1" * 40
            cold.publish_fp8(Path("/example"))
            api.create_repo.assert_called_once_with(cold.SPEC["fp8_repo"], private=False, exist_ok=False)
            local.assert_called_once_with(Path("/example"), cold.SPEC["fp8"])
            self.assertEqual({call.kwargs["path_in_repo"] for call in add.call_args_list},
                             set(cold.SPEC["fp8"]) | {"LICENSE", "README.md", "SHA256SUMS"})
            public.assert_called_once_with(cold.SPEC["fp8_repo"], "1" * 40, cold.SPEC["fp8"])
