"""Inspect Git objects without checking out the proposed branch or printing their contents."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

CONFIG = Path(__file__).resolve().with_name("gitleaks.toml")
SHA = re.compile(r"[0-9a-f]{40}")
PRIVATE_NAMES = re.compile(
    r"^(?:\.env(?:\..*)?|\.dev\.vars(?:\..*)?|.*\.har(?:\.gz)?|.*\.(?:sqlite3?|db)(?:-wal|-shm)?|"
    r"(?:storage[-_.]?state|cookies?|credentials?|service[-_]account)(?:[-_.].*)?\.json|"
    r"(?:cookies|login data)(?:\.txt)?|id_(?:rsa|ed25519|ecdsa)|.*\.(?:p12|pfx|key)|"
    r".*\.(?:srt|vtt)|(?:.*(?:학생명단|수강명단|출석부|시간표|roster|student[-_]export|timetable[-_]export)"
    r".*)\.(?:csv|tsv|xlsx?|jsonl?|zip|pdf))$", re.I)
TEMPLATES = {".env.example", ".env.sample", ".env.template", ".dev.vars.example", ".dev.vars.sample"}
PRIVATE_DIRS = {".auth", "playwright-report", "test-results", ".wrangler", "student-data", "private-exports"}


def git(*args):
    return subprocess.run(["git", "--no-replace-objects", *args], check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout


def private_path(raw):
    parts = os.fsdecode(raw).casefold().split("/")
    return (any(part in PRIVATE_DIRS for part in parts[:-1])
            or (parts[-1] not in TEMPLATES and bool(PRIVATE_NAMES.fullmatch(parts[-1]))))


def leaks(command, ignore, content=None):
    result = subprocess.run(
        [os.environ.get("GITLEAKS_BIN", "gitleaks"), *command,
         "--config", str(CONFIG), "--gitleaks-ignore-path", ignore, "--ignore-gitleaks-allow",
         "--no-banner", "--no-color", "--redact=100", "--exit-code=12"],
        input=content, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode not in (0, 12):
        raise ValueError("scanner unavailable")
    return result.returncode == 12


def scan(base, head, event_file):
    if not SHA.fullmatch(base) or not SHA.fullmatch(head):
        raise ValueError("full commit IDs required")
    for oid in (base, head):
        git("cat-file", "-e", oid + "^{commit}")
    revision = base + ".." + head
    logopts = ["--full-history", "-m", "--no-renames", "--no-ext-diff", "--no-textconv"]
    names = git("log", "--format=", "--name-only", "-z", "--diff-filter=AMT",
                *logopts, revision, "--").split(b"\0")
    messages = git("log", "--format=%B%x00%ae%x00%ce%x00", revision, "--")
    metadata = messages.replace(b"\0", b"\n") + b"\n" + b"\n".join(names)
    if event_file:
        pr = json.loads(Path(event_file).read_bytes())["pull_request"]
        metadata += ("\n" + (pr.get("title") or "") + "\n" + (pr.get("body") or "")).encode()
    findings = []
    if any(private_path(name) for name in names if name):
        findings.append("private file type or export location")
    with tempfile.TemporaryDirectory() as tmp:
        ignore = str(Path(tmp, "empty.ignore"))
        Path(ignore).touch()
        if leaks(["git", "--log-opts", " ".join([*logopts, revision]), "."], ignore):
            findings.append("credential or private record in committed changes")
        if metadata.strip(b"\0\n") and leaks(["stdin"], ignore, metadata):
            findings.append("credential or private record in commit/PR text or a path")
    for finding in findings:
        print("Blocked:", finding)
    if not findings:
        print("Privacy scan passed.")
    return int(bool(findings))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("head")
    parser.add_argument("--event-file")
    args = parser.parse_args()
    try:
        sys.exit(scan(args.base, args.head, args.event_file))
    except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError):
        print("Privacy scan incomplete. Check the Git range, event and scanner installation.", file=sys.stderr)
        sys.exit(2)
