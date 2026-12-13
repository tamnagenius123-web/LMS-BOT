"""Structure checker: runs from the trusted base checkout and reads the candidate as Git data only.

Decision-ledger rules (C-1, ratified 2026-11-30): decisions are recorded
as row files under decisions/rows/ (one stamped five-field row each);
decisions.tsv is a generated index of those files. The checker is
transition-aware so both ledger eras validate:

  * history is a multiset of recorded rows and may only grow — a row
    present at the base (in decisions.tsv, in decisions/rows/, or, for a
    generated index, in the row files it indexes) must still be present
    at the head. Editing or deleting a recorded row fails here, however
    it is disguised;
  * a decisions.tsv changed by the PR's own diff is valid only as a
    legacy append (the base text is a prefix, new rows are well-formed)
    or as exactly the generated index of the head's row files. A PR that
    does not touch it is not judged by it: PRs add row files only, and
    the decisions-index workflow regenerates the index on main;
  * once the index is in generated form, a newly added row file must use
    the YYYYMMDD-HHMM-NNN-slug.tsv naming scheme;
  * a code change must record at least one new decision row.

Board rule (issue #755): a change to the roadmap board
(docs/design/demo-snippets/roadmap/units.json) must leave every version
registered on the board with a matching `## v<version> — ` section in
docs/design/ROADMAP_VERSIONS.md. The roadmap telemetry generator
(scripts/roadmap-progress.py) fails closed on the first such version;
this gate reports all of them at registration time instead. Adding the
section in the same change satisfies the rule, because both files are
read at the head commit.
"""
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone

HEADER = ["시각", "결정", "이유", "주체", "근거"]
HEADER_LINE = "\t".join(HEADER)
GENERATED_LINES = [
    "# GENERATED — do not edit by hand. Source of truth: decisions/rows/ (one .tsv file per decision).",
    "# Regenerate: python3 scripts/decisions-index.py — format and write rules: decisions/README.md.",
]
CODE_SUFFIX = re.compile(r"\.(?:[cm]?[jt]sx?|py|sh|bash|sql|css|html|wasm)$", re.I)
CODE_ROOTS = ("src/", "apps/", "workers/", "packages/", "plugins/", "migrations/")
ROW_FILE = re.compile(r"decisions/rows/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.tsv$")
# New row files are content-addressed: YYYYMMDD-HHMM-<first 8 hex of the
# file's SHA-256>-slug.tsv. Concurrent lanes can never pick the same name,
# so no serial has to be allocated or renumbered (the former NNN = max + 1
# scheme collided whenever two PRs filed between merges). Landed legacy
# files keep their NNN names.
NEW_ROW_FILE = re.compile(r"decisions/rows/(\d{8}-\d{4})-([0-9a-f]{8})-[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.tsv$")
ROW_NAME_PARTS = re.compile(r"^(?:\d{8}-\d{4}-)?(?:\d{3}-|[0-9a-f]{8}-)?(.*?)(?:\.tsv)?$")
# ISO 8601 with an explicit offset, or the ledger's existing "YYYY-MM-DD HH:MM KST" form.
STAMP = re.compile(r"\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)| \d\d:\d\d KST)")
KST_STAMP = re.compile(r"(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) KST")
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
HEADING = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$")
BOARD_PATH = "docs/design/demo-snippets/roadmap/units.json"
VERSIONS_DOC_PATH = "docs/design/ROADMAP_VERSIONS.md"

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

def row_ok(line):
    row = next(csv.reader(io.StringIO(line), delimiter="\t", quoting=csv.QUOTE_NONE), [])
    return len(row) == 5 and all(x.strip() for x in row) and bool(STAMP.fullmatch(row[0]))

def appended_rows(before, after):
    old, new = before.splitlines(), after.splitlines()
    if not old or old[0].split("\t") != HEADER or new[:len(old)] != old:
        return None
    extra = new[len(old):]
    if any(not row_ok(line) for line in extra):
        return None
    return extra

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
    k = dt.astimezone(timezone(timedelta(hours=9)))
    return (k.year, k.month, k.day, k.hour, k.minute)

def sequence_of(name):
    m = re.search(r"-(\d{3})-", name)
    return int(m.group(1)) if m else 0

def row_digest8(text):
    """First 8 hex digits of the SHA-256 of a row file's exact bytes."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:8]

def expected_row_name(name, text):
    """The content-addressed name a new row file must carry: the row's own
    timestamp (KST), the content digest, and the slug from `name`."""
    y, mo, d, h, mi = stamp_key(text.split("\t", 1)[0])
    slug = ROW_NAME_PARTS.match(name).group(1) or "decision"
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,60}", slug):
        slug = re.sub(r"[^A-Za-z0-9._-]+", "-", slug).strip("-._")[:60] or "decision"
    return "%04d%02d%02d-%02d%02d-%s-%s.tsv" % (y, mo, d, h, mi, row_digest8(text), slug)

def generate_index(row_lines):
    """row_lines: {basename: row line} -> canonical decisions.tsv text."""
    def key(item):
        name, line = item
        return (stamp_key(line.split("\t", 1)[0]), sequence_of(name), name)
    lines = list(GENERATED_LINES) + [HEADER_LINE]
    lines += [line for _, line in sorted(row_lines.items(), key=key)]
    return "\n".join(lines) + "\n"

def is_generated(text):
    return text.startswith(GENERATED_LINES[0])

def tsv_rows(text):
    lines = text.splitlines()
    i = 0
    while i < len(lines) and lines[i].startswith("#"):
        i += 1
    if i >= len(lines) or lines[i].split("\t") != HEADER:
        return None
    return [line for line in lines[i + 1:] if line.strip()]

def decisions_of(tsv_text, row_lines):
    """The recorded decisions at one commit, as a multiset of row lines.

    Legacy form: rows live in decisions.tsv plus any row files.
    Generated form: decisions.tsv only indexes the row files, so the
    row files alone are the record (counting both would double-count).
    """
    rows = tsv_rows(tsv_text)
    if rows is None:
        return None
    if is_generated(tsv_text):
        return Counter(row_lines.values())
    return Counter(rows) + Counter(row_lines.values())

def parse_row_files(files, strict):
    rows, invalid = {}, []
    for name, text in files.items():
        lines = text.splitlines()
        if len(lines) == 1 and row_ok(lines[0]):
            rows[name] = lines[0]
        elif strict:
            invalid.append(name)
    return rows, invalid

def board_versions(board_text):
    """Distinct unit versions registered on the board, or None if unparsable."""
    try:
        data = json.loads(board_text)
    except ValueError:
        return None
    units = data.get("units") if isinstance(data, dict) else None
    if not isinstance(units, list):
        return None
    return sorted({u["version"] for u in units
                   if isinstance(u, dict) and isinstance(u.get("version"), str)})

def missing_version_sections(board_text, versions_text):
    """Board versions with no `## v<version> — ` section in the versions doc.

    Mirrors the heading rule of scripts/roadmap-progress.py, which raises
    on the first such version; returns None when the board is unparsable.
    """
    versions = board_versions(board_text)
    if versions is None:
        return None
    return [v for v in versions
            if not re.search(r"^## v" + re.escape(v) + r" — ", versions_text, re.M)]

def check(body, paths, before, after, base_row_files=None, head_row_files=None,
          head_board=None, head_versions=None):
    errors = []
    if not blast_radius(body):
        errors.append("missing nonempty ## Blast radius")
    if BOARD_PATH in paths and head_board is not None and head_versions is not None:
        missing = missing_version_sections(head_board, head_versions)
        if missing is None:
            errors.append("board change must keep " + BOARD_PATH + " parseable")
        for version in missing or []:
            errors.append(
                'board registers units for v%s but %s has no "## v%s — " section '
                "— add the section in this PR (roadmap telemetry fails closed "
                "without it)" % (version, VERSIONS_DOC_PATH, version))
    base_row_files = dict(base_row_files or {})
    head_row_files = dict(head_row_files or {})
    has_code = any(map(code_path, paths))
    ledger_active = (has_code or before != after or base_row_files or head_row_files
                     or any(p == "decisions.tsv" or p.startswith("decisions/") for p in paths))
    if not ledger_active:
        return errors
    head_rows, invalid = parse_row_files(head_row_files, strict=True)
    for name in invalid:
        errors.append("invalid decisions/rows file (one stamped five-field row): decisions/rows/" + name)
    for name in head_row_files:
        if not ROW_FILE.fullmatch("decisions/rows/" + name):
            errors.append("invalid decisions/rows file name: decisions/rows/" + name)
    base_rows, _ = parse_row_files(base_row_files, strict=False)
    if is_generated(after):
        for name, text in head_row_files.items():
            if name in base_row_files or name in invalid:
                continue
            m = NEW_ROW_FILE.fullmatch("decisions/rows/" + name)
            want = expected_row_name(name, text)
            if not m or m.group(2) != row_digest8(text) or m.group(1) != want[:13]:
                errors.append("new decisions/rows file must be content-addressed "
                              "(YYYYMMDD-HHMM-<sha256[:8]>-slug.tsv, see decisions/README.md): "
                              "decisions/rows/%s -> rename to decisions/rows/%s" % (name, want))
    base_dec = decisions_of(before, base_rows)
    head_dec = decisions_of(after, head_rows)
    if base_dec is None or head_dec is None:
        errors.append("decisions.tsv must keep its column header (시각/결정/이유/주체/근거)")
        return errors
    lost = base_dec - head_dec
    if lost:
        errors.append("decision history lost: %d recorded row(s) missing at head"
                      % sum(lost.values()))
    # Judge decisions.tsv only when the PR's own diff touches it. A PR that
    # adds row files only keeps its merge base's index, which may differ
    # from base's after main regenerated it — that is main's, not the PR's.
    if "decisions.tsv" in paths:
        legacy = appended_rows(before, after) is not None
        generated = after == generate_index(head_rows)
        if not legacy and not generated:
            errors.append("decisions.tsv must preserve header/history and append a row, "
                          "or equal the generated index of decisions/rows/")
    if has_code and not (head_dec - base_dec):
        errors.append("code change must record a decision "
                      "(add a decisions/rows file, or append decisions.tsv)")
    return errors

def git(*args):
    return subprocess.run(
        ["git", "--no-optional-locks", "--no-replace-objects", *args],
        check=True, capture_output=True,
    ).stdout

def row_files_at(sha):
    out = git("ls-tree", "-r", "--name-only", "-z", sha, "--", "decisions/rows").decode()
    files = {}
    for path in out.split("\0"):
        if path:
            files[path[len("decisions/rows/"):]] = git("show", sha + ":" + path).decode()
    return files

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
    fields = git("diff", "--name-status", "-z", "--no-ext-diff", "--no-textconv",
                 "--no-renames", ancestor, head, "--").decode().split("\0")
    if fields and fields[-1] == "":
        fields.pop()
    if len(fields) % 2:
        raise ValueError("incomplete diff")
    entries = list(zip(fields[0::2], fields[1::2]))
    paths = [path for _, path in entries]
    before = after = ""
    base_row_files = head_row_files = {}
    if any(map(code_path, paths)) or any(path == "decisions.tsv" or path.startswith("decisions/") for _, path in entries):
        # Judge the ledger against the merge base, the same commit the path
        # diff above uses. Rows main gained after the PR forked are not at
        # head yet, but the merge keeps them; only rows the merge base had
        # can be lost by this PR.
        before = git("show", ancestor + ":decisions.tsv").decode()
        after = git("show", head + ":decisions.tsv").decode()
        base_row_files = row_files_at(ancestor)
        head_row_files = row_files_at(head)
    head_board = head_versions = None
    if BOARD_PATH in paths:
        head_board = git("show", head + ":" + BOARD_PATH).decode()
        head_versions = git("show", head + ":" + VERSIONS_DOC_PATH).decode()
    errs = check(pr.get("body") or "", paths, before, after, base_row_files, head_row_files,
                 head_board=head_board, head_versions=head_versions)
    print(json.dumps(dict(checkerSource="base", checkerSha=base,
                          base=base, head=head, pr=event["number"], findings=errs)))
    return int(bool(errs))

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError):
        print("policy incomplete: invalid or unavailable fixed inputs", file=sys.stderr)
        sys.exit(1)
