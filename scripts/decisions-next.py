#!/usr/bin/env python3
"""Print the next free decision-row sequence number (NNN).

Read-only helper for the check-then-file protocol in decisions/README.md:
scan decisions/rows/ in this checkout for names matching
YYYYMMDD-HHMM-NNN-slug.tsv and print max(NNN) + 1 on stdout.

The number reflects THIS checkout only. Another lane may have filed a
higher number on main since this checkout was taken, so re-check against
main immediately before filing — a number that collides fails the policy
check and is renumbered, never forced. This script writes nothing.

Usage:
  python3 scripts/decisions-next.py    print the next free NNN
"""
import os
import re
import sys
from pathlib import Path

ROOT = Path(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ROWS_DIR = ROOT / "decisions" / "rows"
ROW_NAME = re.compile(r"\d{8}-\d{4}-(\d{3})-[A-Za-z0-9]")

def next_number(rows_dir):
    highest = 0
    for name in os.listdir(rows_dir):
        m = ROW_NAME.match(name)
        if m:
            highest = max(highest, int(m.group(1)))
    return highest + 1

def main():
    if not ROWS_DIR.is_dir():
        print("decisions/rows not found in this checkout", file=sys.stderr)
        return 1
    print(f"{next_number(ROWS_DIR):03d}")
    print("note: computed from this checkout's decisions/rows only — "
          "re-check the max NNN on main immediately before filing "
          "(decisions/README.md, check-then-file protocol).", file=sys.stderr)
    return 0

if __name__ == "__main__":
    sys.exit(main())
