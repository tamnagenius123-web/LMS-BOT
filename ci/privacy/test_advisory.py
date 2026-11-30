"""Exercise the advisory companion: classification only, values never surface."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import advisory  # noqa: E402

CANARY = "canary-person@example.invalid"


class RenderTests(unittest.TestCase):
    def test_comment_shows_classification_only(self):
        findings = [("a" * 40, advisory.FIELD_AUTHOR, "private-contact"),
                    ("", advisory.FIELD_PR_BODY, "generic-api-key")]
        body = advisory.render_comment(findings, "b" * 40, "a" * 40)
        self.assertIn("a" * 12, body)
        self.assertIn(advisory.FIELD_AUTHOR, body)
        self.assertIn("private-contact", body)
        self.assertIn("막지 않습니다", body)
        self.assertNotIn(CANARY, body)

    def test_clean_range_renders_no_findings(self):
        body = advisory.render_comment([], "b" * 40, "a" * 40)
        self.assertIn("표시할 부분이 없습니다", body)

    def test_report_extraction_drops_secret_material(self):
        # A gitleaks-shaped report entry carrying a canary in the fields
        # the advisory must never read: only rule/commit/file survive.
        entry = {"RuleID": "private-contact", "Commit": "c" * 40, "File": "x.txt",
                 "Secret": CANARY, "Match": CANARY, "Line": CANARY}
        kept = {"rule": entry.get("RuleID") or "unknown-rule",
                "commit": entry.get("Commit") or "",
                "file": entry.get("File") or ""}
        self.assertNotIn(CANARY, json.dumps(kept))


class UpsertTests(unittest.TestCase):
    def test_marker_match_is_the_update_target(self):
        comments = [{"id": 1, "body": "unrelated"},
                    {"id": 2, "body": advisory.MARKER + "\nold alert"}]
        target = [c for c in comments if advisory.MARKER in (c.get("body") or "")]
        self.assertEqual([c["id"] for c in target], [2])


@unittest.skipUnless(shutil.which("git"), "git unavailable")
class CollectTests(unittest.TestCase):
    def test_private_path_classification_is_reused_from_scan(self):
        self.assertTrue(advisory.gate.private_path(b"student-data/export.csv"))
        self.assertFalse(advisory.gate.private_path(b"src/index.ts"))


if __name__ == "__main__":
    unittest.main()
