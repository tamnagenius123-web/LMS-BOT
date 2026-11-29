import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from bootstrap import check

BODY = "## Blast radius\nGateway contract; synthetic tests."
HEADER = "시각\t결정\t이유\t주체\t근거\n"
ROW = "2026-11-29T00:00Z\tfixture\tbecause\tfixture\tchecks\n"
KST_ROW = "2026-11-29 15:34 KST\tfixture\tbecause\tfixture\tchecks\n"

class Policy(unittest.TestCase):
    def test_structural_cases(self):
        self.assertEqual(check(BODY, ["workers/gateway/src/index.ts"], HEADER, HEADER + ROW), [])
        self.assertEqual(check(BODY, ["docs/example.md"], "", ""), [])
        self.assertEqual(check(BODY, ["packages/a.ts"], HEADER + KST_ROW, HEADER + KST_ROW + ROW + KST_ROW), [])
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER, HEADER + KST_ROW.replace(" KST", "")))
        for body in ("", "## Blast radius\n## Other\ntext", "```md\n"+BODY+"\n```", "<!--\n"+BODY+"\n-->"):
            self.assertTrue(check(body, [], "", ""))
        for path in ("src/old.ts", "plugins/local/index.mts", "migrations/0001.sql"):
            for blob in (HEADER, ROW, HEADER + ROW.replace("Z", ""), HEADER + ROW.replace("because", "")):
                self.assertTrue(check(BODY, [path], HEADER, blob))
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER + ROW, HEADER + ROW.replace("because", "edited") + ROW))
        self.assertEqual(check(BODY, ["packages/a.ts"], HEADER, HEADER, added_rows=[ROW]), [])
        self.assertEqual(check(BODY, ["packages/a.ts"], HEADER + ROW, HEADER + ROW, added_rows=[KST_ROW]), [])
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER, HEADER))
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER, HEADER, added_rows=["nope\n"]))
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER, HEADER, added_rows=[ROW], row_files_ok=False))
        self.assertTrue(check(BODY, ["docs/example.md"], HEADER + ROW, HEADER))

    def test_entrypoint_runs_base_checker_on_exact_head(self):
        entry = Path(__file__).with_name("bootstrap.py").resolve()
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            def git(*args):
                return subprocess.check_output(["git", "-C", td, *args], stderr=subprocess.PIPE).decode().strip()
            def commit():
                git("add", ".")
                git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture")
                return git("rev-parse", "HEAD")
            git("init", "-q")
            ledger = root / "decisions.tsv"
            ledger.write_text(HEADER)
            base = commit()
            (root / "src").mkdir()
            (root / "src" / "a.ts").write_text("export {};")
            ledger.write_text(HEADER + ROW)
            head = commit()
            event = root / ".git" / "event.json"
            def run(base_sha, head_sha, body=BODY, event_name="pull_request_target"):
                event.write_text(json.dumps({"number": 1, "pull_request": {"body": body, "base":{"sha":base_sha}, "head":{"sha":head_sha}}}))
                return subprocess.run([sys.executable, str(entry)], cwd=td, capture_output=True, text=True,
                    env=dict(os.environ, GITHUB_EVENT_PATH=str(event), GITHUB_EVENT_NAME=event_name))
            (root / "src" / "b.ts").write_text("export {};")
            later = commit()

            git("checkout", "--detach", base)
            git("fetch", "--no-tags", ".", head)
            trusted = run(base, head)
            self.assertEqual(trusted.returncode, 0, trusted.stderr)
            evidence = json.loads(trusted.stdout)
            self.assertEqual(evidence["checkerSource"], "base")
            self.assertEqual(evidence["checkerSha"], base)
            self.assertEqual(evidence["head"], head)
            self.assertEqual(run(base, head, "").returncode, 1)
            self.assertEqual(run(base, later).returncode, 1)  # fetched objects are not the event's head
            self.assertEqual(run(head, head).returncode, 1)  # checker is not the base checkout
            self.assertEqual(run(base, head, event_name="pull_request").returncode, 1)
            self.assertFalse((root / "src" / "a.ts").exists())
