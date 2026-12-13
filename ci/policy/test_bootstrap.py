import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from bootstrap import check, expected_row_name, generate_index

BODY = "## Blast radius\nGateway contract; synthetic tests."
HEADER = "시각\t결정\t이유\t주체\t근거\n"
ROW = "2026-11-29T00:00Z\tfixture\tbecause\tfixture\tchecks\n"
KST_ROW = "2026-11-29 15:34 KST\tfixture\tbecause\tfixture\tchecks\n"
TSV = "decisions.tsv"
GEN_ROW_A = "2026-11-30 01:00 KST\t결정 A\t이유\t주체\t근거"
GEN_ROW_B = "2026-11-30 02:00 KST\t결정 B\t이유\t주체\t근거"
GEN_FILES = {"20261130-0100-001-a.tsv": GEN_ROW_A, "20261130-0200-002-b.tsv": GEN_ROW_B}
GENERATED = generate_index(GEN_FILES)
GENERATED_TEXTS = {name: line + "\n" for name, line in GEN_FILES.items()}

class Policy(unittest.TestCase):
    def test_structural_cases(self):
        # Legacy era: tsv append, row-file-only, and mixed recording all pass.
        # A fixture whose head decisions.tsv differs from base models a PR
        # that edits it, so decisions.tsv is in its diff paths.
        self.assertEqual(check(BODY, ["workers/gateway/src/index.ts", TSV], HEADER, HEADER + ROW), [])
        self.assertEqual(check(BODY, ["docs/example.md"], "", ""), [])
        self.assertEqual(check(BODY, ["packages/a.ts", TSV], HEADER + KST_ROW, HEADER + KST_ROW + ROW + KST_ROW), [])
        self.assertEqual(check(BODY, ["packages/a.ts"], HEADER, HEADER,
                               head_row_files={"note.tsv": ROW}), [])
        self.assertEqual(check(BODY, ["packages/a.ts"], HEADER + ROW, HEADER + ROW,
                               base_row_files={"note.tsv": ROW},
                               head_row_files={"note.tsv": ROW, "more.tsv": KST_ROW}), [])
        # Malformed appends and history edits fail.
        self.assertTrue(check(BODY, ["packages/a.ts", TSV], HEADER, HEADER + KST_ROW.replace(" KST", "")))
        for body in ("", "## Blast radius\n## Other\ntext", "```md\n"+BODY+"\n```", "<!--\n"+BODY+"\n-->"):
            self.assertTrue(check(body, [], "", ""))
        for path in ("src/old.ts", "plugins/local/index.mts", "migrations/0001.sql"):
            for blob in (HEADER, ROW, HEADER + ROW.replace("Z", ""), HEADER + ROW.replace("because", "")):
                self.assertTrue(check(BODY, [path, TSV], HEADER, blob))
        self.assertTrue(check(BODY, ["packages/a.ts", TSV], HEADER + ROW, HEADER + ROW.replace("because", "edited") + ROW))
        # A code change with no recorded decision fails; so do bad row files.
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER, HEADER))
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER, HEADER, head_row_files={"note.tsv": "nope\n"}))
        self.assertTrue(check(BODY, ["packages/a.ts"], HEADER, HEADER,
                              head_row_files={"note.tsv": ROW + KST_ROW}))
        self.assertTrue(check(BODY, ["docs/example.md", TSV], HEADER + ROW, HEADER))
        # Deleting a row file loses history even when decisions.tsv is untouched.
        self.assertTrue(check(BODY, ["docs/example.md"], HEADER + ROW, HEADER + ROW,
                              base_row_files={"note.tsv": KST_ROW}, head_row_files={}))

    def test_generated_era(self):
        # The migration shape: legacy base, generated head whose row files
        # carry every base row (plus new ones) passes with no code change.
        legacy = HEADER + GEN_ROW_A + "\n"
        migrated = {expected_row_name(k, v): v for k, v in GENERATED_TEXTS.items()}
        self.assertEqual(check(BODY, ["docs/example.md", TSV], legacy, GENERATED,
                               head_row_files=migrated), [])
        # A code change in the generated era records its decision as a row file.
        more = dict(GEN_FILES)
        row_c = "2026-11-30 03:00 KST\t결정 C\t이유\t주체\t근거"
        more[expected_row_name("c.tsv", row_c + "\n")] = row_c
        self.assertEqual(check(BODY, ["packages/a.ts", TSV], GENERATED, generate_index(more),
                               base_row_files=GENERATED_TEXTS,
                               head_row_files={k: v + "\n" for k, v in more.items()}), [])
        # Hand-editing the generated index fails: it equals neither a legacy
        # append nor the generated index of the row files.
        self.assertTrue(check(BODY, ["docs/example.md", TSV], GENERATED,
                              GENERATED.replace("결정 A", "결정 A (edited)"),
                              base_row_files=GENERATED_TEXTS, head_row_files=GENERATED_TEXTS))
        # An orphan row appended to the generated index fails the same way.
        orphan = "2026-11-30 04:00 KST\t고아\t이유\t주체\t근거\n"
        self.assertTrue(check(BODY, ["docs/example.md", TSV], GENERATED, GENERATED + orphan,
                              base_row_files=GENERATED_TEXTS, head_row_files=GENERATED_TEXTS))
        # New row files in the generated era must follow the naming scheme.
        self.assertTrue(check(BODY, ["docs/example.md"], GENERATED, GENERATED,
                              base_row_files=GENERATED_TEXTS,
                              head_row_files={**GENERATED_TEXTS, "loose.tsv": orphan}))
        # Dropping a row file (and regenerating to match) still loses history.
        shrunk = {"20261130-0200-002-b.tsv": GEN_ROW_B}
        self.assertTrue(check(BODY, ["docs/example.md", TSV], GENERATED, generate_index(shrunk),
                              base_row_files=GENERATED_TEXTS,
                              head_row_files={k: v + "\n" for k, v in shrunk.items()}))

    def test_rows_only_pr_ignores_index_regenerated_on_main(self):
        # The PR adds a row file and leaves decisions.tsv as it was at its
        # merge base. Meanwhile main merged the decisions-index regeneration,
        # so base's decisions.tsv differs from the head's. The PR did not
        # touch the index, so the index is not the PR's to answer for.
        row_c = "2026-11-30 03:00 KST\t결정 C\t이유\t주체\t근거\n"
        row_d = "2026-11-30 04:00 KST\t결정 D\t이유\t주체\t근거\n"
        landed = {**GENERATED_TEXTS, expected_row_name("c.tsv", row_c): row_c}
        name_d = expected_row_name("d.tsv", row_d)
        regenerated_on_main = generate_index({k: v.rstrip("\n") for k, v in landed.items()})
        self.assertNotEqual(regenerated_on_main, GENERATED)
        self.assertEqual(check(BODY, ["packages/a.ts", "decisions/rows/" + name_d],
                               regenerated_on_main, GENERATED,
                               base_row_files=landed,
                               head_row_files={**landed, name_d: row_d}), [])

    def test_content_addressed_row_names(self):
        # New row files carry the row's KST time and the digest of their bytes;
        # names derived from content cannot collide across concurrent lanes.
        row = "2026-11-30 22:30 KST\t결정 D\t이유\t주체\t근거\n"
        good = expected_row_name("d.tsv", row)
        self.assertRegex(good, r"^20261130-2230-[0-9a-f]{8}-d\.tsv$")
        def run(name, text=row):
            head = {k: v + "\n" for k, v in GEN_FILES.items()}
            head[name] = text
            rows = {k: v.rstrip("\n") for k, v in head.items()}
            return check(BODY, ["packages/a.ts"], GENERATED, generate_index(rows),
                         base_row_files=GENERATED_TEXTS, head_row_files=head)
        self.assertEqual(run(good), [])
        for bad in ("20261130-2230-389-d.tsv",                       # legacy serial
                    good.replace(good[14:22], "00000000"),             # wrong digest
                    "20261130-2231" + good[13:]):                      # time differs from the row
            errors = run(bad)
            self.assertEqual(len(errors), 1, bad)
            self.assertIn("rename to decisions/rows/" + good, errors[0])
        other = "2026-11-30 22:30 KST\t결정 E\t이유\t주체\t근거\n"
        self.assertNotEqual(expected_row_name("d.tsv", other), good, "same minute and slug, different rows")
        # Landed legacy names stay valid: only new files are checked.
        self.assertEqual(check(BODY, ["docs/example.md"], GENERATED, GENERATED,
                               base_row_files=GENERATED_TEXTS, head_row_files=GENERATED_TEXTS), [])

    def test_board_version_sections(self):
        board_path = "docs/design/demo-snippets/roadmap/units.json"
        versions_path = "docs/design/ROADMAP_VERSIONS.md"
        board = json.dumps({"units": [{"unit_id": "X01", "version": "1.6.0"}]})
        doc_without = "## v1.5.0 — Backend binding and scenario integration\n"
        doc_with = doc_without + "\n## v1.6.0 — Next stage\n"
        # Registering units for a section-less version fails, naming the section.
        errs = check(BODY, [board_path], "", "", head_board=board, head_versions=doc_without)
        self.assertTrue(any("## v1.6.0 — " in e for e in errs), errs)
        # A board whose versions all have sections passes.
        self.assertEqual(check(BODY, [board_path], "", "",
                               head_board=board, head_versions=doc_with), [])
        # Adding the section in the same change passes.
        self.assertEqual(check(BODY, [board_path, versions_path], "", "",
                               head_board=board, head_versions=doc_with), [])
        # Only the missing version is named when several are registered.
        board2 = json.dumps({"units": [{"unit_id": "X01", "version": "1.5.0"},
                                        {"unit_id": "X02", "version": "1.6.0"}]})
        errs = check(BODY, [board_path], "", "", head_board=board2, head_versions=doc_without)
        self.assertTrue(any("for v1.6.0" in e for e in errs), errs)
        self.assertFalse(any("for v1.5.0" in e for e in errs), errs)
        # The guard stays silent when the board is not part of the change.
        self.assertEqual(check(BODY, ["docs/example.md"], "", "",
                               head_board=board, head_versions=doc_without), [])
        # An unparsable board fails closed.
        self.assertTrue(check(BODY, [board_path], "", "",
                              head_board="{nope", head_versions=doc_with))

    def test_entrypoint_keeps_rows_main_gained_after_the_fork(self):
        # A PR that branched before main gained another lane's row file has
        # not lost that row: the merge keeps it. History loss is judged
        # against the merge base, not against main's tip.
        entry = Path(__file__).with_name("bootstrap.py").resolve()
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            rows = root / "decisions" / "rows"
            def git(*args):
                return subprocess.check_output(["git", "-C", td, *args], stderr=subprocess.PIPE).decode().strip()
            def commit():
                git("add", "-A")
                git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture")
                return git("rev-parse", "HEAD")
            def add_row(line, slug):
                path = rows / slug
                path.write_text(line + "\n")
                path.rename(rows / expected_row_name(slug, line + "\n"))
            git("init", "-q")
            rows.mkdir(parents=True)
            for name, text in GENERATED_TEXTS.items():
                (rows / name).write_text(text)
            (root / TSV).write_text(GENERATED)
            fork = commit()
            (root / "src").mkdir()
            (root / "src" / "a.ts").write_text("export {};")
            add_row("2026-11-30 03:00 KST\t결정 C\t이유\t주체\t근거", "c.tsv")
            head = commit()
            git("checkout", "-q", "--detach", fork)
            add_row("2026-11-30 04:00 KST\t결정 D\t이유\t주체\t근거", "d.tsv")
            base = commit()
            event = root / ".git" / "event.json"
            event.write_text(json.dumps({"number": 1, "pull_request": {"body": BODY, "base": {"sha": base}, "head": {"sha": head}}}))
            git("fetch", "-q", "--no-tags", ".", head)
            run = subprocess.run([sys.executable, str(entry)], cwd=td, capture_output=True, text=True,
                env=dict(os.environ, GITHUB_EVENT_PATH=str(event), GITHUB_EVENT_NAME="pull_request_target"))
            self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
            self.assertEqual(json.loads(run.stdout)["findings"], [])
            # Deleting a row the merge base had is still history loss.
            git("checkout", "-q", "--detach", head)
            for f in rows.iterdir():
                if f.read_text().startswith("2026-11-30 01:00 KST"):
                    f.unlink()
            dropped = commit()
            git("checkout", "-q", "--detach", base)
            git("fetch", "-q", "--no-tags", ".", dropped)
            event.write_text(json.dumps({"number": 1, "pull_request": {"body": BODY, "base": {"sha": base}, "head": {"sha": dropped}}}))
            run = subprocess.run([sys.executable, str(entry)], cwd=td, capture_output=True, text=True,
                env=dict(os.environ, GITHUB_EVENT_PATH=str(event), GITHUB_EVENT_NAME="pull_request_target"))
            self.assertEqual(run.returncode, 1, run.stdout + run.stderr)
            self.assertIn("decision history lost: 1 recorded row(s) missing at head", run.stdout)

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
