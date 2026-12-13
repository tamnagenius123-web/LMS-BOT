import hashlib
from pathlib import Path
import runpy
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "media_cache.py"


class MediaCache(unittest.TestCase):
    def restore(self, cached, manifest):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cache, archives = root / "cache", root / "archives"
            cache.mkdir()
            archives.mkdir()
            for name, contents in cached.items():
                (cache / name).write_bytes(contents)
            restore = runpy.run_path(str(SCRIPT))["restore_verified"]
            count = restore(cache, archives, manifest)
            return count, {p.name: p.read_bytes() for p in archives.iterdir()}

    def manifest(self, body=b"good", name="ffmpeg_7%3a1_amd64.deb"):
        digest = hashlib.sha256(body).hexdigest()
        return f"Reading package lists...\n'https://archive.ubuntu.com/{name}' {name} {len(body)} SHA256:{digest}\n"

    def test_reuses_only_a_package_matching_the_current_signed_index(self):
        name = "ffmpeg_7%3a1_amd64.deb"
        self.assertEqual(self.restore({name: b"good", "old.deb": b"old"}, self.manifest()),
                         (1, {name: b"good"}))

    def test_same_size_corruption_and_missing_cache_fall_back_to_download(self):
        self.assertEqual(self.restore({"ffmpeg_7%3a1_amd64.deb": b"evil"}, self.manifest()), (0, {}))
        self.assertEqual(self.restore({}, self.manifest()), (0, {}))

    def test_rejects_manifest_without_sha256_or_with_a_path_escape(self):
        with self.assertRaises(ValueError):
            self.restore({}, self.manifest().replace("SHA256:", "MD5Sum:"))
        with self.assertRaises(ValueError):
            self.restore({}, self.manifest(name="../escape.deb"))

    def test_does_not_restore_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cache, archives = root / "cache", root / "archives"
            cache.mkdir()
            archives.mkdir()
            (root / "outside").write_bytes(b"good")
            (cache / "ffmpeg_7%3a1_amd64.deb").symlink_to(root / "outside")
            restore = runpy.run_path(str(SCRIPT))["restore_verified"]
            self.assertEqual(restore(cache, archives, self.manifest()), 0)
            self.assertEqual(list(archives.iterdir()), [])
