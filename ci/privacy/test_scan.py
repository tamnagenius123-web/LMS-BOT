"""Exercise the privacy gate against real Git objects using ephemeral canaries."""

import json
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
import unittest


SCANNER = Path(__file__).with_name("scan.py").resolve()


def token():
    return "gh" + "p_" + secrets.token_hex(18)


class PrivacyGateTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.repo = Path(directory.name)
        self.git("init", "--quiet")
        self.git("config", "user.name", "Privacy test")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("config", "commit.gpgsign", "false")
        self.git("config", "core.hooksPath", ".git/unused-hooks")
        self.git("config", "core.excludesFile", ".git/unused-excludes")
        self.base = self.commit("base")

    def git(self, *args):
        result = subprocess.run(["git", *args], cwd=self.repo, capture_output=True)
        self.assertEqual(result.returncode, 0, "fixture Git command failed: " + args[0])
        return result.stdout.decode().strip()

    def commit(self, message):
        self.git("add", "-A", "-f")
        self.git("commit", "--allow-empty", "--quiet", "-m", message)
        return self.git("rev-parse", "HEAD")

    def scan(self, head, *, blocked, private=(), metadata=None):
        command = [sys.executable, "-B", str(SCANNER), self.base, head]
        if metadata is not None:
            event = self.repo / ".git" / "event.json"
            event.write_text(json.dumps({"pull_request": metadata}), encoding="utf-8")
            command.extend(["--event-file", str(event)])
        result = subprocess.run(command, cwd=self.repo, capture_output=True)
        output = result.stdout + result.stderr
        # Never include the private canary or subprocess output in test failure logs.
        protected = all(value.encode() not in output for value in private)
        self.assertTrue(protected, "scanner copied private input to its output")
        self.assertEqual(result.returncode, 1 if blocked else 0)

    def test_clean_example_and_template(self):
        (self.repo / ".env.example").write_text("API_KEY=\n", encoding="utf-8")
        (self.repo / "config.ts").write_text(
            "const key = process.env.API_KEY;\n"
            "const studentId = process.env.TEST_STUDENT_ID;\n",
            encoding="utf-8",
        )
        self.scan(self.commit("document configuration"), blocked=False)

    def test_token_removed_from_latest_tree_is_still_blocked(self):
        private = token()
        file = self.repo / "record.txt"
        file.write_text("token=" + private, encoding="utf-8")
        self.commit("add a record")
        file.unlink()
        self.scan(self.commit("remove record"), blocked=True, private=[private])

    def test_candidate_scanner_configuration_cannot_suppress_credential(self):
        private = token()
        (self.repo / ".gitleaks.toml").write_text(
            'title = "candidate configuration"\n', encoding="utf-8"
        )
        (self.repo / "fixture.py").write_text("key='" + private + "'", encoding="utf-8")
        self.scan(self.commit("change candidate config"), blocked=True, private=[private])

    def test_private_file_types_even_when_content_is_binary(self):
        for name in [".env", "student-trace.har", "storageState.json"]:
            with self.subTest(name=name):
                path = self.repo / name
                path.write_bytes(b"\x00\xff\x00\x10")
                self.scan(self.commit("add captured file"), blocked=True)
                path.unlink()
                self.base = self.commit("remove captured file")

    def test_numeric_student_identifier_and_school_email(self):
        school_mail = "test-" + secrets.token_hex(6) + "@" + "ssu.ac.kr"
        student_id = str(20_200_000 + secrets.randbelow(10_000))
        for key, value in [("studentId", student_id), ("email", school_mail)]:
            with self.subTest(field=key):
                path = self.repo / "record.json"
                path.write_text(json.dumps({key: value}), encoding="utf-8")
                self.scan(self.commit("add record"), blocked=True, private=[value])
                path.unlink()
                self.base = self.commit("remove record")

    def test_secret_in_commit_message(self):
        private = token()
        self.scan(self.commit("test " + private), blocked=True, private=[private])

    def test_student_session_cookie_in_log(self):
        private = secrets.token_hex(16) + "_" + secrets.token_hex(32)
        path = self.repo / "request.txt"
        path.write_text("Cookie: __Host-lms-session=" + private, encoding="utf-8")
        self.scan(self.commit("add request"), blocked=True, private=[private])

    def test_env_example_with_a_real_shaped_value(self):
        private = token()
        (self.repo / ".env.example").write_text("API_KEY=" + private, encoding="utf-8")
        self.scan(self.commit("example config"), blocked=True, private=[private])

    def test_roster_csv_with_a_nondescriptive_filename(self):
        # Purely synthetic content with no separate identifier or contact match.
        (self.repo / "sample.csv").write_text("학번,성명,수강과목\n", encoding="utf-8")
        self.scan(self.commit("add csv"), blocked=True)

    def test_private_ai_references(self):
        links = [
            ("https://chatgpt.com/c/", secrets.token_hex(16)),
            ("https://chatgpt.com/library?file_id=libfile_", secrets.token_hex(18)),
            ("https://claude.ai/code/session_", secrets.token_hex(16)),
        ]
        for prefix, opaque in links:
            with self.subTest(host=prefix.split("/")[2]):
                path = self.repo / "research.md"
                path.write_text(prefix + opaque, encoding="utf-8")
                self.scan(self.commit("add reference"), blocked=True, private=[opaque])
                path.unlink()
                self.base = self.commit("remove reference")

    def test_pre_push_accepts_clean_branch_and_blocks_divergent_secret(self):
        # Exercise Git's actual pre-push protocol with a filesystem-only remote.
        bare = tempfile.TemporaryDirectory()
        self.addCleanup(bare.cleanup)
        self.git("init", "--bare", bare.name)
        self.git("remote", "add", "origin", Path(bare.name).as_posix())
        shutil.copytree(SCANNER.parent, self.repo / "ci" / "privacy",
                        ignore=shutil.ignore_patterns("test_*", "__pycache__"))
        baseline = self.commit("install scanner")
        self.git("push", "--no-verify", "origin", baseline + ":refs/heads/main")
        self.git("config", "core.hooksPath", (SCANNER.parents[2] / ".githooks").as_posix())
        clean = self.commit("clean branch")
        self.git("push", "origin", clean + ":refs/heads/topic")
        self.git("switch", "--detach", baseline)
        private = token()
        (self.repo / "opaque.txt").write_text("TOKEN=" + private, encoding="utf-8")
        dirty = self.commit("divergent record")
        result = subprocess.run(
            ["git", "push", "--force", "origin", dirty + ":refs/heads/topic"],
            cwd=self.repo, capture_output=True,
        )
        self.assertNotEqual(result.returncode, 0)
        output = result.stdout + result.stderr
        self.assertTrue(private.encode() not in output)
        self.assertIn(b"Blocked:", output)
        self.assertEqual(self.git("ls-remote", "origin", "refs/heads/topic").split()[0], clean)

    def test_secret_in_pr_title_or_body(self):
        head = self.commit("clean change")
        for field in ["title", "body"]:
            with self.subTest(field=field):
                private = token()
                event = {"title": "change", "body": "test"}
                event[field] += " " + private
                self.scan(head, blocked=True, private=[private], metadata=event)


if __name__ == "__main__":
    unittest.main()
