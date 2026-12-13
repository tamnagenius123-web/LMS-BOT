#!/usr/bin/env python3
"""Decisions index generator for LMS-BOT.

The decision ledger's source of truth is decisions/rows/: one .tsv file
per decision, each holding exactly one five-field row (시각, 결정, 이유,
주체, 근거). decisions.tsv at the repo root is a generated, read-only
index of those files — never edit it by hand.

Canonical generation (ci/policy/bootstrap.py enforces the same rules
from the trusted base side; decisions/README.md states them for humans):

  * banner: the two GENERATED_LINES below, verbatim;
  * then the column header line (시각/결정/이유/주체/근거);
  * then every row, sorted by (timestamp, sequence, filename), where the
    timestamp is the row's first field normalized to KST wall time and
    the sequence is the NNN embedded in a legacy row file's name (new,
    content-addressed names carry none and sort as 0);
  * LF line endings, exactly one trailing newline. Byte-stable: the same
    rows/ directory always produces the same decisions.tsv.

Fail-closed behavior, in the roadmap-progress.py tradition:

  * a malformed row file (not exactly one stamped five-field row) stops
    the run and names the file;
  * regeneration refuses to run while decisions.tsv is still in its
    pre-migration legacy form (no GENERATED banner): this script
    maintains the index, it does not migrate the ledger;
  * before overwriting, every data row in the current decisions.tsv must
    exist in decisions/rows/ — a row with no row-file source is an
    ORPHAN and stops the run loudly instead of being silently dropped.

Usage:
  python3 scripts/decisions-index.py            regenerate decisions.tsv
  python3 scripts/decisions-index.py --check    verify decisions.tsv is current
  python3 scripts/decisions-index.py --self-test  synthetic round-trip/failure proof
"""
import csv
import io
import os
import re
import sys
import tempfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ROWS_DIR = ROOT / "decisions" / "rows"
INDEX = ROOT / "decisions.tsv"

HEADER = ["시각", "결정", "이유", "주체", "근거"]
HEADER_LINE = "\t".join(HEADER)
GENERATED_LINES = [
    "# GENERATED — do not edit by hand. Source of truth: decisions/rows/ (one .tsv file per decision).",
    "# Regenerate: python3 scripts/decisions-index.py — format and write rules: decisions/README.md.",
]
STAMP = re.compile(r"\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)| \d\d:\d\d KST)")
KST_STAMP = re.compile(r"(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) KST")
KST = timezone(timedelta(hours=9))


def row_ok(line):
    row = next(csv.reader(io.StringIO(line), delimiter="\t", quoting=csv.QUOTE_NONE), [])
    return len(row) == 5 and all(x.strip() for x in row) and bool(STAMP.fullmatch(row[0]))


def stamp_key(stamp):
    m = KST_STAMP.fullmatch(stamp)
    if m:
        return tuple(int(x) for x in m.groups())
    try:
        dt = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except ValueError:
        return (9999, 12, 31, 23, 59)
    if dt.tzinfo is None:
        return (9999, 12, 31, 23, 59)
    k = dt.astimezone(KST)
    return (k.year, k.month, k.day, k.hour, k.minute)


def sequence_of(name):
    m = re.search(r"-(\d{3})-", name)
    return int(m.group(1)) if m else 0


def sort_key(item):
    name, line = item
    return (stamp_key(line.split("\t", 1)[0]), sequence_of(name), name)


def read_row_files(rows_dir):
    """Return {basename: row line}. Fail closed on any malformed file."""
    files = {}
    problems = []
    for path in sorted(rows_dir.glob("*.tsv")):
        text = path.read_text(encoding="utf-8")
        lines = text.splitlines()
        if len(lines) != 1 or not row_ok(lines[0]):
            problems.append(path.name)
        else:
            files[path.name] = lines[0]
    if problems:
        raise SystemExit("malformed decisions/rows file(s) (need exactly one stamped "
                         "five-field row): " + ", ".join(problems))
    return files


def generate_index(row_files):
    lines = list(GENERATED_LINES) + [HEADER_LINE]
    lines += [line for _, line in sorted(row_files.items(), key=sort_key)]
    return "\n".join(lines) + "\n"


def is_generated(text):
    return text.startswith(GENERATED_LINES[0])


def index_rows(text):
    """Data rows of a decisions.tsv text, or None if the header is missing."""
    lines = text.splitlines()
    i = 0
    while i < len(lines) and lines[i].startswith("#"):
        i += 1
    if i >= len(lines) or lines[i].split("\t") != HEADER:
        return None
    return [line for line in lines[i + 1:] if line.strip()]


def orphans(current_text, row_files):
    """Rows present in the current index but with no source in decisions/rows/."""
    rows = index_rows(current_text)
    if rows is None:
        return None
    return Counter(rows) - Counter(row_files.values())


def regenerate(root):
    rows_dir = root / "decisions" / "rows"
    index = root / "decisions.tsv"
    row_files = read_row_files(rows_dir)
    current = index.read_text(encoding="utf-8") if index.exists() else ""
    if not is_generated(current):
        raise SystemExit("decisions.tsv is not in generated form (no GENERATED banner): "
                         "this script maintains the index but does not migrate the "
                         "legacy ledger — refusing to overwrite history")
    orph = orphans(current, row_files)
    if orph is None:
        raise SystemExit("decisions.tsv has no recognisable column header; refusing to overwrite")
    if orph:
        for line, count in sorted(orph.items()):
            print(f"ORPHAN x{count}: {line}", file=sys.stderr)
        raise SystemExit(f"{sum(orph.values())} decisions.tsv row(s) have no source in "
                         "decisions/rows/ — record each as a row file first; "
                         "refusing to drop recorded decisions")
    new = generate_index(row_files)
    if new == current:
        print(f"decisions.tsv already current ({len(row_files)} row files)")
        return
    tmp = index.with_suffix(".tsv.tmp")
    tmp.write_text(new, encoding="utf-8")
    tmp.replace(index)
    print(f"regenerated decisions.tsv from {len(row_files)} row files")


def check(root):
    rows_dir = root / "decisions" / "rows"
    index = root / "decisions.tsv"
    row_files = read_row_files(rows_dir)
    current = index.read_text(encoding="utf-8") if index.exists() else ""
    if not is_generated(current):
        print(f"legacy ledger form: {len(row_files)} row files present; "
              "migration to the generated index is still pending")
        return 0
    orph = orphans(current, row_files)
    if orph:
        for line, count in sorted(orph.items()):
            print(f"ORPHAN x{count}: {line}", file=sys.stderr)
        print("check failed: decisions.tsv holds rows with no decisions/rows/ source",
              file=sys.stderr)
        return 1
    expected = generate_index(row_files)
    if current != expected:
        want, got = Counter(index_rows(expected) or []), Counter(index_rows(current) or [])
        for line, count in sorted((want - got).items()):
            print(f"MISSING FROM INDEX x{count}: {line}", file=sys.stderr)
        for line, count in sorted((got - want).items()):
            print(f"STALE IN INDEX x{count}: {line}", file=sys.stderr)
        print("check failed: decisions.tsv is not the generated index of decisions/rows/ "
              "(run python3 scripts/decisions-index.py)", file=sys.stderr)
        return 1
    print(f"decisions.tsv is the current generated index ({len(row_files)} row files)")
    return 0


def _fixture_root(td, rows):
    root = Path(td)
    (root / "decisions" / "rows").mkdir(parents=True)
    for name, line in rows.items():
        (root / "decisions" / "rows" / name).write_text(line + "\n", encoding="utf-8")
    return root


def self_test():
    row_a = "2026-11-30 01:00 KST\t결정 A\t이유\t주체\t근거"
    row_b = "2026-11-30 02:00 KST\t결정 B\t이유\t주체\t근거"
    rows = {"20261130-0200-002-b.tsv": row_b, "20261130-0100-001-a.tsv": row_a}
    failures = []

    with tempfile.TemporaryDirectory() as td:
        root = _fixture_root(td, rows)
        index = root / "decisions.tsv"
        index.write_text(generate_index(read_row_files(root / "decisions" / "rows")),
                         encoding="utf-8")
        if check(root) != 0:
            failures.append("round-trip: regenerate -> check must pass")

    with tempfile.TemporaryDirectory() as td:
        root = _fixture_root(td, rows)
        index = root / "decisions.tsv"
        good = generate_index(read_row_files(root / "decisions" / "rows"))
        index.write_text(good.replace("결정 A", "결정 A (hand edit)"), encoding="utf-8")
        if check(root) == 0:
            failures.append("hand-edited index must fail the check")

    with tempfile.TemporaryDirectory() as td:
        root = _fixture_root(td, rows)
        index = root / "decisions.tsv"
        orphan = "2026-11-30 03:00 KST\t고아 행\t이유\t주체\t근거"
        index.write_text(generate_index(read_row_files(root / "decisions" / "rows"))
                         + orphan + "\n", encoding="utf-8")
        if check(root) == 0:
            failures.append("orphan index row (no row-file source) must fail the check")

    with tempfile.TemporaryDirectory() as td:
        root = _fixture_root(td, rows)
        index = root / "decisions.tsv"
        index.write_text(generate_index(read_row_files(root / "decisions" / "rows")),
                         encoding="utf-8")
        (root / "decisions" / "rows" / "20261130-0200-002-b.tsv").unlink()
        if check(root) == 0:
            failures.append("index row whose row file was deleted must fail the check")

    if failures:
        for failure in failures:
            print("SELF-TEST FAIL:", failure, file=sys.stderr)
        return 1
    print("self-test: round-trip, hand-edit, orphan and deletion cases all behave")
    return 0


def main():
    args = sys.argv[1:]
    if args == ["--check"]:
        return check(ROOT)
    if args == ["--self-test"]:
        return self_test()
    if args:
        print(__doc__)
        return 2
    regenerate(ROOT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
