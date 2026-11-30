#!/usr/bin/env python3
"""Deterministic LMS-BOT OKF graph builder and snapshot impact analyzer."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from common import NORMATIVE, RELATIONS, canonical_json, inventory, sha256, write_json
from validate import validate_bundle

SCHEMA = "lms-okf-graph/1"
# Frontmatter keys that are not compared as metadata: identity and relations
# are compared on their own (stable ID; edge_added/edge_removed). Every other
# key — including x-lms-status, x-lms-profile and unknown extension keys — is
# semantic, so a change to it is a metadata_changed cause (OKF audit D2;
# orchestration blank B17 default: conservative, only declared keys excluded).
NONSEMANTIC_METADATA = frozenset({"x-lms-id", "x-lms-relations"})
LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)")

def snapshot(root: Path) -> dict[str, Any]:
    docs, unmigrated = inventory(root)
    nodes, parse_errors = {}, []
    for doc in docs:
        if doc.get("parse_error"):
            parse_errors.append({"path":doc["path"],"message":doc["parse_error"]})
            continue
        fm = doc["frontmatter"]
        ident = fm.get("x-lms-id")
        if not isinstance(ident, str):
            parse_errors.append({"path":doc["path"],"message":"missing stable ID"})
            continue
        rels = []
        for rel in fm.get("x-lms-relations") or []:
            if isinstance(rel, dict) and rel.get("kind") in RELATIONS and isinstance(rel.get("target"), str):
                rels.append({k:rel[k] for k in ("kind","target","source_section","target_section") if k in rel})
        body_links = []
        for target in LINK_RE.findall(doc.get("body","")):
            if target.startswith(("http:", "https:", "mailto:", "#", "//")):
                continue
            body_links.append(target)
        # Canonical, JSON-safe semantic metadata (YAML dates and the like are
        # rendered as strings so the comparison is deterministic).
        metadata = {str(k): json.loads(json.dumps(v, ensure_ascii=False, sort_keys=True, default=str))
                    for k, v in fm.items() if str(k) not in NONSEMANTIC_METADATA}
        nodes[ident] = {"id":ident,"path":doc["path"],"type":fm.get("type"),
            "title":fm.get("title") or Path(doc["path"]).stem,
            "description":fm.get("description") or "",
            "tags":sorted(fm.get("tags") if isinstance(fm.get("tags"),list) else ([fm.get("tags")] if isinstance(fm.get("tags"),str) else [])),
            "status":fm.get("x-lms-status"),"body_sha256":doc["body_sha256"],
            "metadata":dict(sorted(metadata.items())),
            "relations":sorted(rels,key=lambda x:(x["kind"],x["target"],x.get("source_section",""),x.get("target_section",""))),
            "body_links":sorted(set(body_links))}
    path_to_id = {node["path"]: ident for ident, node in nodes.items()}
    for ident, node in nodes.items():
        resolved_links = []
        for target in node["body_links"]:
            parsed = urlsplit(target)
            if parsed.scheme or target.startswith("//"):
                continue
            raw = unquote(parsed.path)
            if not raw:
                continue
            resolved = raw.lstrip("/") if raw.startswith("/") else (Path(node["path"]).parent / raw).as_posix()
            target_id = path_to_id.get(resolved)
            if target_id:
                resolved_links.append(target_id)
        node["body_link_targets"] = sorted(set(resolved_links))
    tree_entries = []
    for p in sorted(root.rglob("*")):
        if p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root.resolve()):
            rel=p.relative_to(root).as_posix()
            if any(part.startswith(".") for part in Path(rel).parts):
                continue
            tree_entries.append({"path":rel,"sha256":sha256(p.read_bytes())})
    tree_sha = sha256(canonical_json(tree_entries))
    return {"nodes":nodes,"unmigrated":sorted(set(unmigrated)),
            "parse_errors":sorted(parse_errors,key=lambda x:x["path"]),
            "tree_sha256":tree_sha,"tree":tree_entries}

def edges(snap):
    result=set()
    for ident,node in snap["nodes"].items():
        for rel in node["relations"]:
            result.add((ident,rel["kind"],rel["target"],rel.get("source_section"),rel.get("target_section")))
    return result

def tarjan(nodes, adj):
    index=0; stack=[]; on=set(); idx={}; low={}; out=[]
    def visit(v):
        nonlocal index
        idx[v]=low[v]=index; index+=1; stack.append(v); on.add(v)
        for w in sorted(adj.get(v,())):
            if w not in idx:
                visit(w); low[v]=min(low[v],low[w])
            elif w in on: low[v]=min(low[v],idx[w])
        if low[v]==idx[v]:
            comp=[]
            while True:
                w=stack.pop(); on.remove(w); comp.append(w)
                if w==v: break
            if len(comp)>1 or v in adj.get(v,set()):
                out.append(sorted(comp))
    for v in sorted(nodes):
        if v not in idx: visit(v)
    return sorted(out)

def impact(base, head):
    b,h=base["nodes"],head["nodes"]
    be,he=edges(base),edges(head)
    ids=set(b)|set(h)
    changes=[]
    for ident in sorted(ids):
        if ident not in b: changes.append({"id":ident,"cause":"added","old_path":None,"new_path":h[ident]["path"]})
        elif ident not in h: changes.append({"id":ident,"cause":"deleted","old_path":b[ident]["path"],"new_path":None})
        else:
            old,new=b[ident],h[ident]
            if old["path"] != new["path"]:
                changes.append({"id":ident,"cause":"renamed" if Path(old["path"]).name != Path(new["path"]).name else "moved",
                    "old_path":old["path"],"new_path":new["path"]})
            if old["body_sha256"] != new["body_sha256"]:
                changes.append({"id":ident,"cause":"body_changed","old_path":old["path"],"new_path":new["path"]})
            # A metadata-only change (draft -> active, superseded, a new type or
            # scope) changes what dependants may rely on: never "no impact".
            om, nm = old.get("metadata", {}), new.get("metadata", {})
            fields = {k: {"old": om.get(k), "new": nm.get(k)} for k in sorted(set(om) | set(nm)) if om.get(k) != nm.get(k)}
            if fields:
                changes.append({"id":ident,"cause":"metadata_changed","old_path":old["path"],
                    "new_path":new["path"],"fields":fields})
    for edge in sorted(he-be):
        changes.append({"id":edge[0],"cause":"edge_added","edge":{"source":edge[0],"kind":edge[1],"target":edge[2]}})
    for edge in sorted(be-he):
        changes.append({"id":edge[0],"cause":"edge_removed","edge":{"source":edge[0],"kind":edge[1],"target":edge[2]}})
    # Reverse adjacency from both snapshots. Normative edges propagate target -> source.
    rev=defaultdict(set); ref=defaultdict(set); supersedes=defaultdict(set)
    for snap in (base,head):
        for source,node in snap["nodes"].items():
            for rel in node["relations"]:
                target,kind=rel["target"],rel["kind"]
                if kind in NORMATIVE: rev[target].add(source)
                elif kind=="supersedes": supersedes[target].add(source)
                elif kind=="cites": ref[target].add(source)
            for body_target in node.get("body_link_targets", []):
                ref[body_target].add(source)
    changed={c["id"] for c in changes}
    records=[]
    for cause in changes:
        start=cause["id"]; queue=deque([(start,[start],0)]); best={start:0}
        while queue:
            node,path,d=queue.popleft()
            if d and node != start:
                records.append({"cause":cause,"impact_id":node,"impact_path":path,"distance":d,
                    "sections":[],"base_tree_sha256":base["tree_sha256"],"head_tree_sha256":head["tree_sha256"]})
            for nxt in sorted(rev.get(node,())):
                if nxt not in best or d+1<best[nxt]:
                    best[nxt]=d+1; queue.append((nxt,path+[nxt],d+1))
        # cites are a single hop and never recursively propagated.
        for nxt in sorted(ref.get(start,())):
            records.append({"cause":cause,"impact_id":nxt,"impact_path":[start,nxt],"distance":1,
                "sections":[],"base_tree_sha256":base["tree_sha256"],"head_tree_sha256":head["tree_sha256"],
                "reference_only":True})
    replacements=[]
    for old_id,new_ids in sorted(supersedes.items()):
        if old_id in changed or any(n in changed for n in new_ids):
            for new_id in sorted(new_ids):
                replacements.append({"old_id":old_id,"new_id":new_id,
                    "old_path":(h.get(old_id) or b.get(old_id) or {}).get("path"),
                    "new_path":(h.get(new_id) or b.get(new_id) or {}).get("path"),
                    "old_id_references":[x for x in sorted(set(b)|set(h))
                        if any(r["target"]==old_id for r in (b.get(x) or h.get(x) or {}).get("relations",[]))]})
    union_nodes=set(b)|set(h)
    adj=defaultdict(set)
    for snap in (base,head):
        for source,node in snap["nodes"].items():
            for rel in node["relations"]:
                if rel["kind"] != "supersedes" and rel["target"] in union_nodes:
                    adj[source].add(rel["target"])
    scc=tarjan(union_nodes,adj)
    incomplete=bool(base["unmigrated"] or head["unmigrated"] or base["parse_errors"] or head["parse_errors"])
    return {"schema":"lms-okf-impact/1","analysis_status":"incomplete" if incomplete else "complete",
        "base_tree_sha256":base["tree_sha256"],"head_tree_sha256":head["tree_sha256"],
        "changes":changes,"impacts":sorted(records,key=lambda r:(r["cause"]["id"],r["cause"]["cause"],r["distance"],r["impact_id"])),
        "replacement_reviews":replacements,"strongly_connected_components":scc,
        "unmigrated":{"base":base["unmigrated"],"head":head["unmigrated"],
                      "parse_errors_base":base["parse_errors"],"parse_errors_head":head["parse_errors"]},
        "note":"No supersedes auto-relinking; body links are non-normative."}

def make_index(nodes):
    lines=["# LMS-BOT design knowledge graph","","Generated from document frontmatter. Source Markdown remains authoritative.",""]
    groups=defaultdict(list)
    for node in nodes.values(): groups[node["type"]].append(node)
    for typ in sorted(groups):
        lines += [f"## {typ}",""]
        for n in sorted(groups[typ],key=lambda x:(x["title"].casefold(),x["id"])):
            lines.append(f"- [{n['title']}]({n['path']}) — {n['description']} `{n['id']}`")
        lines.append("")
    return ("\n".join(lines).rstrip()+"\n").encode("utf-8")

def build(root:Path,out:Path,base_root:Path|None=None,head_root:Path|None=None):
    errors,unmigrated=validate_bundle(root)
    fatal=[e for e in errors if e["severity"]=="error"]
    if fatal:
        raise ValueError("validation failed: "+"; ".join(e["message"] for e in fatal))
    current=snapshot(root)
    graph={"schema":SCHEMA,"okf_version":"0.3","profile_version":"1",
        "tree_sha256":current["tree_sha256"],"nodes":[current["nodes"][k] for k in sorted(current["nodes"])],
        "edges":[{"source":e[0],"kind":e[1],"target":e[2],"source_section":e[3],"target_section":e[4]}
                 for e in sorted(edges(current))]}
    from common import EXCLUDED_PREFIXES, INVENTORY_ONLY_PREFIXES
    inventory_only = sorted(x["path"] for x in current["tree"]
                            if any(x["path"].startswith(prefix) for prefix in INVENTORY_ONLY_PREFIXES))
    coverage={"schema":"lms-okf-coverage/1","total_markdown_candidates":sum(1 for x in current["tree"] if x["path"].endswith(".md")),
        "registered_concepts":len(current["nodes"]),"unmigrated_count":len(current["unmigrated"]),
        "unmigrated":current["unmigrated"],"parse_errors":current["parse_errors"],
        "inventory_only":inventory_only,"excluded_prefixes":list(EXCLUDED_PREFIXES)}
    if base_root and head_root:
        report=impact(snapshot(base_root),snapshot(head_root))
    else:
        report={"schema":"lms-okf-impact/1","analysis_status":"not_requested",
                "changes":[],"impacts":[],"replacement_reviews":[]}
    out.mkdir(parents=True,exist_ok=True)
    write_json(out/"graph.json",graph)
    (out/"index.md").write_bytes(make_index(current["nodes"]))
    write_json(out/"coverage.json",coverage)
    write_json(out/"impact.json",report)
    summary=["# Change impact summary","",f"Analysis: **{report['analysis_status']}**","",
             f"Changes: {len(report.get('changes',[]))}",f"Impacted documents: {len({x['impact_id'] for x in report.get('impacts',[])})}",
             f"Replacement reviews: {len(report.get('replacement_reviews',[]))}",""]
    (out/"impact-summary.md").write_text("\n".join(summary),encoding="utf-8",newline="\n")
    # Receipt is intentionally outside the deterministic output set.
    receipt={"started_at":datetime.now(timezone.utc).isoformat(),
        "base_commit":os.environ.get("OKF_BASE_SHA"),"head_commit":os.environ.get("OKF_HEAD_SHA"),
        "output_set":["graph.json","index.md","coverage.json","impact.json","impact-summary.md"]}
    write_json(out/"build-receipt.json",receipt)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--root",type=Path,required=True)
    ap.add_argument("--out",type=Path,required=True)
    ap.add_argument("--base-root",type=Path)
    ap.add_argument("--head-root",type=Path)
    a=ap.parse_args()
    if bool(a.base_root)!=bool(a.head_root): ap.error("--base-root and --head-root must be supplied together")
    try: build(a.root.resolve(),a.out.resolve(),a.base_root,a.head_root)
    except Exception as exc:
        print(f"ERROR: {exc}",file=sys.stderr); return 1
    return 0

if __name__=="__main__": sys.exit(main())
