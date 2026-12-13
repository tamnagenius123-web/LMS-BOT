"""Restore archives only after matching apt's freshly authenticated package metadata."""
import hashlib
from pathlib import Path
import re
import shlex
import shutil
import sys


def restore_verified(cache, archives, manifest):
    restored = 0
    for line in manifest.splitlines():
        if not line.startswith("'"):
            continue
        fields = shlex.split(line)
        if len(fields) != 4:
            raise ValueError("unexpected apt package manifest")
        _, name, size, digest = fields
        if (Path(name).name != name or not name.endswith(".deb")
                or not re.fullmatch(r"SHA256:[0-9a-f]{64}", digest) or not size.isdecimal()):
            raise ValueError("apt manifest must contain a package basename, size and SHA256")
        source = cache / name
        if source.is_symlink() or not source.is_file() or source.stat().st_size != int(size):
            continue
        if hashlib.sha256(source.read_bytes()).hexdigest() != digest.removeprefix("SHA256:"):
            continue
        shutil.copyfile(source, archives / name)
        restored += 1
    return restored


if __name__ == "__main__":
    count = restore_verified(Path(sys.argv[1]), Path(sys.argv[2]), sys.stdin.read())
    print(f"Reused {count} verified media packages")
