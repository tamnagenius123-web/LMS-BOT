"""Round-trip proof for the decisions index generator (scripts/decisions-index.py).

Runs in ci.yml's bootstrap structural suites. Proves on synthetic data:
regenerate(row files) == decisions.tsv (byte for byte), and that a
hand-edited index, an orphan index row, and a deleted row file are all
caught by the check.
"""
import importlib.util
from pathlib import Path
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location(
    "decisions_index", Path(__file__).resolve().parents[2] / "scripts" / "decisions-index.py")
gen = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(gen)

ROW_A = "2026-11-30 01:00 KST\t결정 A\t이유\t주체\t근거"
ROW_B = "2026-11-30 02:00 KST\t결정 B\t이유\t주체\t근거"
ROWS = {"20261130-0200-002-b.tsv": ROW_B, "20261130-0100-001-a.tsv": ROW_A}


def fixture(root, rows):
    rows_dir = root / "decisions" / "rows"
    rows_dir.mkdir(parents=True)
    for name, line in rows.items():
        (rows_dir / name).write_text(line + "\n", encoding="utf-8")
    (root / "decisions.tsv").write_text(
        gen.generate_index(gen.read_row_files(rows_dir)), encoding="utf-8")
    return root


class DecisionsIndex(unittest.TestCase):
    def test_round_trip_is_byte_stable(self):
        with tempfile.TemporaryDirectory() as td:
            root = fixture(Path(td), ROWS)
            self.assertEqual(gen.check(root), 0)
            before = (root / "decisions.tsv").read_bytes()
            gen.regenerate(root)
            self.assertEqual((root / "decisions.tsv").read_bytes(), before)

    def test_hand_edit_is_caught(self):
        with tempfile.TemporaryDirectory() as td:
            root = fixture(Path(td), ROWS)
            index = root / "decisions.tsv"
            index.write_text(index.read_text(encoding="utf-8").replace("결정 A", "결정 A (edited)"),
                             encoding="utf-8")
            self.assertEqual(gen.check(root), 1)

    def test_orphan_row_is_caught(self):
        with tempfile.TemporaryDirectory() as td:
            root = fixture(Path(td), ROWS)
            index = root / "decisions.tsv"
            with index.open("a", encoding="utf-8") as fh:
                fh.write("2026-11-30 03:00 KST\t고아 행\t이유\t주체\t근거\n")
            self.assertEqual(gen.check(root), 1)

    def test_deleted_row_file_is_caught(self):
        with tempfile.TemporaryDirectory() as td:
            root = fixture(Path(td), ROWS)
            (root / "decisions" / "rows" / "20261130-0200-002-b.tsv").unlink()
            self.assertEqual(gen.check(root), 1)

    def test_malformed_row_file_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            root = fixture(Path(td), ROWS)
            (root / "decisions" / "rows" / "20261130-0300-003-c.tsv").write_text(
                "not a row\n", encoding="utf-8")
            with self.assertRaises(SystemExit):
                gen.check(root)


if __name__ == "__main__":
    unittest.main()
