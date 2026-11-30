"""Advisory (non-blocking) companion to scan.py.

Runs the same privacy rules as the old blocking gate over a PR range,
but never blocks anything: it prints and posts a classification-only
alert. A finding is reported as (commit, field class, rule) — the
flagged VALUES are never read into the report, printed, or posted.
scan.py is unchanged and remains the source of the path rules and the
gitleaks configuration; this module only adds per-commit attribution
and the PR comment.

Operating model (owner directive 2026-12-01): the scanner runs as a
GitHub Actions notification only. A human reads the alert on the PR
and, if they judge a flagged part to be a problem, directs its
removal. Nothing is auto-blocked and nothing is auto-removed.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scan as gate  # noqa: E402  (ci/privacy/scan.py — path rules + gitleaks config)

MARKER = "<!-- privacy-advisory -->"
FIELD_AUTHOR = "commit author"
FIELD_COMMITTER = "commit committer"
FIELD_MESSAGE = "commit message"
FIELD_PATH = "path"
FIELD_CHANGES = "committed changes"
FIELD_PR_TITLE = "PR title"
FIELD_PR_BODY = "PR body"
RULE_PRIVATE_PATH = "private-path"


def git(*args):
    return subprocess.run(["git", "--no-replace-objects", *args], check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout


def gitleaks_report(command, content=None):
    """Run gitleaks like scan.py does, plus a JSON report; return the
    report entries reduced to (rule, commit, file) — every other field,
    including any secret material, is dropped here and never propagates."""
    with tempfile.TemporaryDirectory() as tmp:
        report = Path(tmp, "report.json")
        ignore = Path(tmp, "empty.ignore")
        ignore.touch()
        result = subprocess.run(
            [os.environ.get("GITLEAKS_BIN", "gitleaks"), *command,
             "--config", str(gate.CONFIG), "--gitleaks-ignore-path", str(ignore),
             "--ignore-gitleaks-allow", "--no-banner", "--no-color", "--redact=100",
             "--report-format", "json", "--report-path", str(report), "--exit-code", "0"],
            input=content, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if result.returncode != 0 or not report.exists():
            return []
        entries = json.loads(report.read_text(encoding="utf-8"))
        return [{"rule": e.get("RuleID") or "unknown-rule",
                 "commit": e.get("Commit") or "",
                 "file": e.get("File") or ""} for e in entries]


def stdin_rules(content):
    """Rule ids gitleaks matches in one blob of text (no values kept)."""
    if not content or not content.strip(b"\0\n "):
        return []
    return sorted({e["rule"] for e in gitleaks_report(["stdin"], content)})


def commit_fields(commit):
    """(field class, bytes) for one commit's metadata, scan.py-style."""
    out = git("log", "-1", "--format=%ae%x00%ce%x00%B", commit).split(b"\x00")
    author = out[0] if len(out) > 0 else b""
    committer = out[1] if len(out) > 1 else b""
    message = out[2] if len(out) > 2 else b""
    return [(FIELD_AUTHOR, author), (FIELD_COMMITTER, committer), (FIELD_MESSAGE, message)]


def commit_paths(commit):
    try:
        git("cat-file", "-e", commit + "^^{commit}")
        rng = commit + "^.." + commit
        return git("log", "--format=", "--name-only", "-z", "--diff-filter=AMT",
                   "--no-renames", rng, "--").split(b"\0")
    except subprocess.SubprocessError:
        return git("log", "--format=", "--name-only", "-z", "--diff-filter=AMT",
                   "--no-renames", "--root", commit, "--").split(b"\0")


def collect_findings(base, head, event_file):
    """Classification-only findings for base..head (+ PR text)."""
    findings = set()

    def add(commit, field, rule):
        findings.add((commit, field, rule))

    commits = git("rev-list", "--reverse", base + ".." + head).decode().split()
    logopts = ["--full-history", "-m", "--no-renames", "--no-ext-diff", "--no-textconv"]
    for entry in gitleaks_report(["git", "--log-opts", " ".join([*logopts, base + ".." + head]), "."]):
        add(entry["commit"] or head, FIELD_CHANGES, entry["rule"])
    for commit in commits:
        if any(gate.private_path(name) for name in commit_paths(commit) if name):
            add(commit, FIELD_PATH, RULE_PRIVATE_PATH)
        for field, blob in commit_fields(commit):
            for rule in stdin_rules(blob):
                add(commit, field, rule)
    if event_file:
        pr = json.loads(Path(event_file).read_bytes())["pull_request"]
        for field, text in ((FIELD_PR_TITLE, pr.get("title") or ""), (FIELD_PR_BODY, pr.get("body") or "")):
            for rule in stdin_rules(text.encode()):
                add("", field, rule)
    return sorted(findings, key=lambda f: (f[0], f[1], f[2]))


def render_comment(findings, base, head):
    lines = [MARKER, "## 개인정보 스캐너 알림 (비차단 · advisory)", ""]
    if not findings:
        lines += ["이번 검사 범위에서 표시할 부분이 없습니다.", ""]
    else:
        lines += [
            "이 PR에 아래 부분들이 표시됐습니다. **이 알림은 머지를 막지 않습니다.**",
            "사람이 보고 문제라고 판단하면 그 내용을 빼는 방향으로 처리합니다. 자동 차단·자동 삭제는 없습니다.",
            "표시된 값 자체는 이 댓글 어디에도 적지 않습니다 — 커밋, 필드 분류, 규칙만 표시합니다.",
            "",
            "| 커밋 | 필드 분류 | 규칙 |",
            "|---|---|---|",
        ]
        for commit, field, rule in findings:
            where = "`" + commit[:12] + "`" if commit else "(PR)"
            lines.append(f"| {where} | {field} | `{rule}` |")
        lines.append("")
    lines += [
        f"검사 범위: `{base[:12]}..{head[:12]}` · 규칙: `ci/privacy/gitleaks.toml` (스캐너: `ci/privacy/scan.py`와 동일 규칙, 알림 전용 실행)",
    ]
    return "\n".join(lines) + "\n"


def upsert_comment(repo, pr_number, body, token, api_url):
    base_url = api_url.rstrip("/") + "/repos/" + repo
    headers = {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json"}

    def call(method, url, payload=None):
        data = json.dumps(payload).encode() if payload is not None else None
        request = urllib.request.Request(url, data=data, method=method, headers=headers)
        with urllib.request.urlopen(request) as response:
            return json.loads(response.read() or b"{}")

    comments = call("GET", f"{base_url}/issues/{pr_number}/comments?per_page=100")
    for comment in comments:
        if MARKER in (comment.get("body") or ""):
            call("PATCH", f"{base_url}/issues/comments/{comment['id']}", {"body": body})
            return "updated"
    call("POST", f"{base_url}/issues/{pr_number}/comments", {"body": body})
    return "created"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("head")
    parser.add_argument("--event-file")
    parser.add_argument("--pr", type=int)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", ""))
    parser.add_argument("--dry-run", action="store_true",
                        help="print the comment body instead of posting it")
    args = parser.parse_args()
    try:
        findings = collect_findings(args.base, args.head, args.event_file)
    except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError) as err:
        # Advisory only: an incomplete scan is reported, never raised.
        print(f"privacy advisory incomplete ({type(err).__name__}); no alert posted", file=sys.stderr)
        return 0
    body = render_comment(findings, args.base, args.head)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        Path(summary).write_text(body, encoding="utf-8")
    if args.dry_run or not args.pr:
        print(body)
        return 0
    token = os.environ.get("GITHUB_TOKEN", "")
    api_url = os.environ.get("GITHUB_API_URL", "https://api.github.com")
    try:
        action = upsert_comment(args.repo, args.pr, body, token, api_url)
        print(f"privacy advisory comment {action} on PR #{args.pr} ({len(findings)} findings)")
    except (OSError, KeyError, TypeError, ValueError) as err:
        print(f"privacy advisory comment failed ({type(err).__name__}); alert kept in run summary", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
