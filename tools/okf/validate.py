#!/usr/bin/env python3
"""Standalone validator for the LMS-BOT OKF v1 profile."""
from __future__ import annotations
import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import unquote, urlsplit

from common import (NORMATIVE, RELATIONS, STATUSES, inventory, parse_document,
                    validate_frontmatter, heading_anchors)

LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)")

def validate_bundle(root: Path) -> tuple[list[dict[str, str]], list[str]]:
    docs, unmigrated = inventory(root)
    errors: list[dict[str, str]] = []
    parsed = []
    ids: dict[str, str] = {}
    for doc in docs:
        if doc.get("parse_error"):
            errors.append({"severity":"error","code":"OKF007","path":doc["path"],
                           "message":f"frontmatter parse failure: {doc['parse_error']}"})
            continue
        errors.extend(validate_frontmatter(doc, root))
        fm = doc["frontmatter"]
        ident = fm.get("x-lms-id")
        if isinstance(ident, str):
            if ident in ids:
                errors.append({"severity":"error","code":"LMS009","path":doc["path"],
                               "message":f"duplicate x-lms-id {ident}; first seen at {ids[ident]}"})
            else:
                ids[ident] = doc["path"]
        parsed.append(doc)
    # Bundle root metadata is mandatory for this profile.
    index = root / "index.md"
    try:
        root_doc = parse_document(index, "index.md")
        version = root_doc.get("frontmatter", {}).get("okf_version")
        if version != "0.3":
            errors.append({"severity":"error","code":"OKF008","path":"index.md",
                           "message":f'okf_version mismatch: expected "0.3", got {version!r}'})
    except (OSError, ValueError) as exc:
        errors.append({"severity":"error","code":"OKF008","path":"index.md",
                       "message":f'bundle index missing or invalid; expected okf_version "0.3": {exc}'})
    # Stable-ID lookup and edge target validation.
    by_id = {d["frontmatter"].get("x-lms-id"): d for d in parsed
             if isinstance(d["frontmatter"].get("x-lms-id"), str)}
    supersedes = defaultdict(set)
    for doc in parsed:
        fm = doc["frontmatter"]
        source_id = fm.get("x-lms-id")
        for rel in fm.get("x-lms-relations") or []:
            if not isinstance(rel, dict):
                continue
            target = rel.get("target")
            kind = rel.get("kind")
            if target not in by_id:
                severity = "error" if kind in NORMATIVE and fm.get("x-lms-status") == "active" else "warning"
                code = "LMS010" if severity == "error" else "LMS011"
                errors.append({"severity":severity,"code":code,"path":doc["path"],
                               "message":f"unresolved {kind} target {target!r}"})
            elif isinstance(rel.get("target_section"), str):
                if rel["target_section"] not in heading_anchors(by_id[target].get("body", "")):
                    errors.append({"severity":"error","code":"LMS016","path":doc["path"],
                                   "message":f"target_section anchor #{rel['target_section']} not found in {target}"})
            if kind == "supersedes" and isinstance(target, str):
                supersedes[source_id].add(target)
                old = by_id.get(target)
                if old and old["frontmatter"].get("x-lms-status") != "superseded":
                    errors.append({"severity":"error","code":"LMS012","path":doc["path"],
                                   "message":f"supersedes target {target} must have x-lms-status: superseded"})
    # Any supersedes cycle is fatal.
    visiting, visited = set(), set()
    def visit(node):
        if node in visiting:
            return True
        if node in visited:
            return False
        visiting.add(node)
        cyc = any(visit(n) for n in sorted(supersedes.get(node, ())))
        visiting.remove(node)
        visited.add(node)
        return cyc
    for ident in sorted(supersedes):
        if visit(ident):
            errors.append({"severity":"error","code":"LMS013","path":by_id.get(ident, {}).get("path",""),
                           "message":"supersedes cycle detected"})
            break
    # Body links are navigational only; broken links warn and are never promoted.
    known_paths = {d["path"] for d in parsed}
    for doc in parsed:
        for target in LINK_RE.findall(doc.get("body","")):
            parsed_url = urlsplit(target)
            if parsed_url.scheme or target.startswith("#") or target.startswith("//"):
                continue
            raw = unquote(parsed_url.path)
            if not raw:
                continue
            resolved = (Path(doc["path"]).parent / raw).as_posix()
            if raw.startswith("/"):
                resolved = raw.lstrip("/")
            if resolved not in known_paths and not (root / resolved).exists():
                errors.append({"severity":"warning","code":"LMS014","path":doc["path"],
                               "message":f"broken body link {target!r}; body links are non-normative"})
    return errors, unmigrated

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, required=True)
    args = ap.parse_args()
    errors, unmigrated = validate_bundle(args.root.resolve())
    for item in errors:
        print(f"{item['severity'].upper()} {item['code']} {item['path']}: {item['message']}")
    print(f"validated; errors={sum(x['severity']=='error' for x in errors)} warnings={sum(x['severity']=='warning' for x in errors)} unmigrated={len(unmigrated)}")
    return 1 if any(x["severity"] == "error" for x in errors) else 0

if __name__ == "__main__":
    sys.exit(main())
