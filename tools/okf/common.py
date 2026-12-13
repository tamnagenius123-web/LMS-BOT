#!/usr/bin/env python3
"""Shared contracts and parsing for the LMS-BOT OKF profile."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path, PurePosixPath
from typing import Any

import yaml

PROFILE = "1"
RELATIONS = {"depends_on", "implements", "validates", "supersedes", "cites"}
NORMATIVE = {"depends_on", "implements", "validates"}
STATUSES = {"draft", "active", "superseded", "archived"}
ID_RE = re.compile(r"^lms\.[a-z0-9][a-z0-9._-]{0,61}$")
ANCHOR_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
SKIP_DIRS = {".git", ".github", "__pycache__"}
INVENTORY_ONLY_PREFIXES = ("audit/", "ui-research/", "sk03-design/", "ui/")
EXCLUDED_PREFIXES = (
    "original/",
    "astra-round4-original/",
    "astra-sk03-original/",
    "demo-snippets/",
    "roadmap-progress/",
    *INVENTORY_ONLY_PREFIXES,
)

class DuplicateKeyError(ValueError):
    pass

class StrictLoader(yaml.SafeLoader):
    pass

def _mapping(loader: StrictLoader, node: yaml.MappingNode, deep: bool = False):
    out = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if not isinstance(key, (str, int, float, bool)):
            raise DuplicateKeyError("mapping keys must be scalar")
        if key in out:
            raise DuplicateKeyError(f"duplicate YAML key: {key}")
        out[key] = loader.construct_object(value_node, deep=deep)
    return out

StrictLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _mapping)

def canonical_json(value: Any) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")

def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def parse_document(path: Path, relpath: str) -> dict[str, Any]:
    raw = path.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        raise ValueError("UTF-8 BOM is not permitted")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError(f"not UTF-8: {exc}") from exc
    lines = text.splitlines()
    if not lines or lines[0] != "---":
        return {"path": relpath, "raw": raw, "concept": False, "reason": "missing frontmatter"}
    try:
        end = lines.index("---", 1)
    except ValueError:
        raise ValueError("frontmatter closing delimiter not found")
    fm_text = "\n".join(lines[1:end])
    try:
        fm = yaml.load(fm_text, Loader=StrictLoader)
    except Exception as exc:
        raise ValueError(f"frontmatter YAML parse failed: {exc}") from exc
    if fm is None:
        fm = {}
    if not isinstance(fm, dict):
        raise ValueError("frontmatter must be a YAML mapping")
    body = "\n".join(lines[end + 1:])
    return {"path": relpath, "raw": raw, "frontmatter": fm, "body": body,
            "concept": bool(fm.get("type")), "body_sha256": sha256(body.encode("utf-8"))}

def heading_anchors(body: str) -> set[str]:
    counts: dict[str, int] = {}
    result = set()
    for line in body.splitlines():
        m = re.match(r"^#{1,6}\s+(.+?)\s*#*\s*$", line)
        if not m:
            continue
        text = re.sub(r"`([^`]*)`", r"\1", m.group(1)).lower()
        text = re.sub(r"[^\w\s-]", "", text, flags=re.UNICODE)
        slug = re.sub(r"[\s]+", "-", text).strip("-")
        n = counts.get(slug, 0)
        counts[slug] = n + 1
        result.add(slug if n == 0 else f"{slug}-{n}")
    return result

def validate_frontmatter(doc: dict[str, Any], bundle_root: Path) -> list[dict[str, str]]:
    if not doc.get("concept"):
        return []
    fm, path = doc["frontmatter"], doc["path"]
    errors = []
    def issue(code: str, message: str, severity: str = "error"):
        errors.append({"severity": severity, "code": code, "path": path, "message": message})
    if not isinstance(fm.get("type"), str) or not fm["type"].strip():
        issue("OKF001", "type must be a non-empty string")
    for key in ("title", "description"):
        if key in fm and fm[key] is not None and not isinstance(fm[key], str):
            issue("OKF002", f"{key} must be a string")
    tags = fm.get("tags", [])
    if isinstance(tags, str):
        tags = [tags]
    if tags is not None and (not isinstance(tags, list) or any(not isinstance(x, str) for x in tags)):
        issue("OKF003", "tags must be a string or list of strings")
    sources = fm.get("sources", [])
    if isinstance(sources, dict):
        sources = [sources]
    if sources is not None:
        if not isinstance(sources, list):
            issue("OKF004", "sources must be a mapping or list of mappings")
        else:
            for i, source in enumerate(sources):
                if not isinstance(source, dict) or not isinstance(source.get("resource"), str) or not source["resource"]:
                    issue("OKF005", f"sources[{i}].resource is required and must be a non-empty string")
    if fm.get("x-lms-profile") != PROFILE:
        issue("LMS001", 'x-lms-profile must equal "1"')
    ident = fm.get("x-lms-id")
    if not isinstance(ident, str) or not ID_RE.fullmatch(ident):
        issue("LMS002", "x-lms-id must match lms.<lowercase-alphanumeric>[a-z0-9._-], 5..66 chars")
    status = fm.get("x-lms-status")
    if status not in STATUSES:
        issue("LMS003", "x-lms-status must be draft|active|superseded|archived")
    relations = fm.get("x-lms-relations", [])
    if relations is None:
        relations = []
    if not isinstance(relations, list):
        issue("LMS004", "x-lms-relations must be a list")
    else:
        for i, rel in enumerate(relations):
            if not isinstance(rel, dict):
                issue("LMS005", f"x-lms-relations[{i}] must be a mapping")
                continue
            if rel.get("kind") not in RELATIONS:
                issue("LMS006", f"x-lms-relations[{i}].kind must be one of {','.join(sorted(RELATIONS))}")
            if not isinstance(rel.get("target"), str) or not ID_RE.fullmatch(rel.get("target", "")):
                issue("LMS007", f"x-lms-relations[{i}].target must be a stable LMS ID")
            for section in ("source_section", "target_section"):
                value = rel.get(section)
                if value is not None and (not isinstance(value, str) or not ANCHOR_RE.fullmatch(value)):
                    issue("LMS008", f"x-lms-relations[{i}].{section} must be a lowercase heading slug")
                elif section == "source_section" and value is not None and value not in heading_anchors(doc.get("body", "")):
                    issue("LMS015", f"x-lms-relations[{i}].source_section anchor #{value} not found")
    if "okf_version" in fm:
        issue("OKF006", "okf_version is bundle-root index metadata, not concept frontmatter")
    return errors

def inventory(root: Path) -> tuple[list[dict[str, Any]], list[str]]:
    docs, unmigrated = [], []
    root_real = root.resolve()
    for path in sorted(root.rglob("*.md")):
        if path.is_symlink() or not path.resolve().is_relative_to(root_real):
            continue
        rel = path.relative_to(root).as_posix()
        if any(part.startswith(".") for part in PurePosixPath(rel).parts) or any(rel.startswith(p) for p in EXCLUDED_PREFIXES):
            continue
        if path.name in {"index.md", "log.md"}:
            continue
        try:
            doc = parse_document(path, rel)
            if not doc.get("concept"):
                unmigrated.append(rel)
            else:
                docs.append(doc)
        except ValueError as exc:
            unmigrated.append(rel)
            docs.append({"path": rel, "parse_error": str(exc), "concept": False})
    return docs, unmigrated

def write_json(path: Path, value: Any):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(canonical_json(value))
