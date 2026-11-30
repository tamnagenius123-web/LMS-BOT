"""Read the generator workflows as text. This bootstrap suite runs before dependency installation."""
from pathlib import Path
import re
import unittest


WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"


def section(lines, key, depth):
    """Return entries of one block-mapping key in these checked-in workflows."""
    label = " " * depth + key + ":"
    [start] = [i for i, line in enumerate(lines) if line == label]
    end = next((i for i in range(start + 1, len(lines)) if len(lines[i]) - len(lines[i].lstrip()) <= depth), len(lines))
    return lines[start + 1:end]


def workflow(name):
    return [line.rstrip() for line in (WORKFLOWS / (name + ".yml")).read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.lstrip().startswith("#")]


class GeneratorPermissions(unittest.TestCase):
    def test_only_main_push_and_main_manual_dispatch_can_write(self):
        for name in ("decisions-index", "roadmap-telemetry"):
            with self.subTest(workflow=name):
                lines = workflow(name)
                self.assertEqual(section(lines, "permissions", 0), ["  contents: read"])
                triggers = section(lines, "on", 0)
                events = {line.strip()[:-1] for line in triggers if re.fullmatch(r"  [\w-]+:", line)}
                expected = {"push", "workflow_dispatch"}
                if name == "decisions-index":
                    expected.add("pull_request")
                    self.assertIn("    branches: [main]", section(triggers, "pull_request", 2))
                self.assertEqual(events, expected)
                self.assertIn("    branches: [main]", section(triggers, "push", 2))
                jobs = section(lines, "jobs", 0)
                for job in (line.strip()[:-1] for line in jobs if re.fullmatch(r"  [\w-]+:", line)):
                    if job != "regenerate":
                        block = section(jobs, job, 2)
                        if any(line.startswith("    permissions:") for line in block):
                            self.assertEqual(section(block, "permissions", 4), ["      contents: read"])
                writer = section(jobs, "regenerate", 2)
                self.assertCountEqual(section(writer, "permissions", 4),
                                      ["      contents: write", "      pull-requests: write"])
                [guard] = [line.strip()[4:] for line in writer if line.startswith("    if: ")]
                # Only the two named events may reach the writer, and both require the main ref.
                match = re.fullmatch(r"github\.ref == '([^']+)' && \(github\.event_name == '([^']+)' \|\| github\.event_name == '([^']+)'\)", guard)
                self.assertIsNotNone(match, "expected an explicit ref and event allowlist")
                main, push, dispatch = match.groups()
                for event in ("pull_request", "pull_request_target", "push", "workflow_dispatch", "workflow_run"):
                    for ref in ("refs/heads/main", "refs/heads/topic", "refs/tags/main", "refs/pull/1/merge"):
                        allowed = ref == main and event in (push, dispatch)
                        self.assertEqual(allowed, ref == "refs/heads/main" and event in ("push", "workflow_dispatch"),
                                         (name, event, ref))

    def test_decisions_pr_verifier_keeps_read_only_checkout(self):
        lines = workflow("decisions-index")
        verify = section(section(lines, "jobs", 0), "verify", 2)
        self.assertIn("    if: github.event_name == 'pull_request'", verify)
        steps = section(verify, "steps", 4)
        self.assertEqual(sum("uses: actions/checkout@" in line for line in steps), 1)
        self.assertIn("          persist-credentials: false", steps)
        self.assertIn("          ref: ${{ github.event.pull_request.head.sha }}", steps)
        self.assertFalse(any("secrets" in line.lower() or "github.token" in line.lower() or "token:" in line.lower()
                             for line in verify))
        self.assertIn("        run: python3 scripts/decisions-index.py --self-test", steps)
        self.assertIn("        run: python3 scripts/decisions-index.py --check", steps)
