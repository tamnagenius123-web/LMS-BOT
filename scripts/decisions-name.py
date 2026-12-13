#!/usr/bin/env python3
"""Print (or apply) the content-addressed name of a decision row file.

New decision rows are named YYYYMMDD-HHMM-<sha256[:8]>-slug.tsv: the row's
own timestamp in KST, the first 8 hex digits of the SHA-256 of the file's
exact bytes, and a short ASCII slug (decisions/README.md). Because the name
is derived from the content, two lanes filing at the same time can never
pick the same name — there is no serial to reserve or renumber. The rule
itself lives in ci/policy/bootstrap.py (expected_row_name); this helper
imports it, so the helper and the policy check cannot disagree.

Usage:
  python3 scripts/decisions-name.py decisions/rows/<draft>.tsv            print the name
  python3 scripts/decisions-name.py decisions/rows/<draft>.tsv --rename   rename in place

Write the row first (one stamped five-field line ending in a newline), then
name it. Editing the row afterwards changes its digest: run it again.
"""
import os
import sys
from pathlib import Path

ROOT = Path(os.path.dirname(os.path.abspath(__file__))).parent
sys.path.insert(0, str(ROOT / "ci" / "policy"))
from bootstrap import expected_row_name, row_ok  # noqa: E402


def main(argv):
    if not argv or argv[0].startswith("-"):
        print(__doc__.strip().split("\n\n")[2], file=sys.stderr)
        return 2
    path = Path(argv[0])
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    if len(lines) != 1 or not row_ok(lines[0]) or not text.endswith("\n"):
        print(f"{path}: need exactly one stamped five-field row ending in a newline", file=sys.stderr)
        return 1
    name = expected_row_name(path.name, text)
    if "--rename" in argv[1:] and name != path.name:
        target = path.with_name(name)
        if target.exists():
            print(f"{target} already exists", file=sys.stderr)
            return 1
        path.rename(target)
    print(name)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
