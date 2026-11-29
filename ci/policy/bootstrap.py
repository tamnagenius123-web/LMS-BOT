"""Structure checker: runs from the trusted base checkout and reads the candidate as Git data only."""
import csv
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys

HEADER = ["시각", "결정", "이유", "주체", "근거"]
CODE_SUFFIX = re.compile(r"\.(?:[cm]?[jt]sx?|py|sh|bash|sql|css|html|wasm)$", re.I)
CODE_ROOTS = ("src/", "apps/", "workers/", "packages/", "plugins/", "migrations/")
# ISO 8601 with an explicit offset, or the ledger's existing "YYYY-MM-DD HH:MM KST" form.
STAMP = re.compile(r"\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)| \d\d:\d\d KST)")
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
HEADING = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$")

def blast_radius(body):
    fence = None
    in_section = False
    comment = False
    for raw in body.splitlines():
        line = raw
        if comment or "<!--" in line:
            line = re.sub(r"<!--.*?-->", "", line)
            if comment:
                if "-->" not in line:
                    continue
                line = line.split("-->", 1)[1]
                comment = False
            if "<!--" in line:
                line = line.split("<!--", 1)[0]
                comment = True
        marker = FENCE.match(line)
        if fence:
            if marker and marker[1][0] == fence[0] and len(marker[1]) >= len(fence) and not marker[2].strip():
                fence = None
            continue
        if marker:
            fence = marker[1]
            continue
        heading = HEADING.match(line)
        if heading:
            if len(heading[1]) <= 2:
                in_section = heading[1] == "##" and (heading[2] or "").strip() == "Blast radius"
            continue
        if in_section and any(ch.isalnum() for ch in line):
            return True
    return False

def code_path(path):
    return bool(CODE_SUFFIX.search(path) or (
        path.startswith(CODE_ROOTS)
        and not path.endswith((".md", ".gitkeep"))
    ) or Path(path).name in {"package.json", "pnpm-lock.yaml", "tsconfig.json"})

def check(body, paths, before, after):
    errors = []
    if not blast_radius(body):
        errors.append("missing nonempty ## Blast radius")
    if any(map(code_path, paths)):
        old = before.splitlines()
        new = after.splitlines()
        if not old or old[0].split("\t") != HEADER or new[:len(old)] != old or len(new) <= len(old):
            errors.append("decisions.tsv must preserve header/history and append a row")
        else:
            for line in new[len(old):]:
                row = next(csv.reader(io.StringIO(line), delimiter="\t", quoting=csv.QUOTE_NONE), [])
                if len(row) != 5 or not all(x.strip() for x in row) or not STAMP.fullmatch(row[0]):
                    errors.append("invalid appended decision row (five fields and timezone required)")
                    break
    return errors

def git(*args):
    return subprocess.run(
        ["git", "--no-optional-locks", "--no-replace-objects", *args],
        check=True, capture_output=True,
    ).stdout

def main():
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    if os.environ["GITHUB_EVENT_NAME"] != "pull_request_target":
        raise ValueError("unsupported policy event")
    pr = event["pull_request"]
    base, head = pr["base"]["sha"], pr["head"]["sha"]
    if any(not re.fullmatch(r"[a-f0-9]{40}", sha) for sha in (base, head)):
        raise ValueError("full SHA required")
    if git("rev-parse", "HEAD").decode().strip() != base:
        raise ValueError("checker must run from the base checkout")
    if git("rev-parse", "FETCH_HEAD").decode().strip() != head:
        raise ValueError("candidate does not match immutable event SHA")
    ancestor = git("merge-base", base, head).decode().strip()
    paths = git("diff", "--name-only", "-z", "--no-ext-diff", "--no-textconv",
                "--no-renames", ancestor, head, "--").decode().split("\0")
    before = after = ""
    if any(map(code_path, paths)):
        before = git("show", base + ":decisions.tsv").decode()
        after = git("show", head + ":decisions.tsv").decode()
    errs = check(pr.get("body") or "", paths, before, after)
    print(json.dumps(dict(checkerSource="base", checkerSha=base,
                          base=base, head=head, pr=event["number"], findings=errs)))
    return int(bool(errs))

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError):
        print("policy incomplete: invalid or unavailable fixed inputs", file=sys.stderr)
        sys.exit(1)
