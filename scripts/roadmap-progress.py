#!/usr/bin/env python3
"""Roadmap progress telemetry for LMS-BOT.

Generates the burn-up and activity charts embedded in README.md and
docs/design/ROADMAP_VERSIONS.md from real records only:

  inputs   docs/design/demo-snippets/roadmap/units.json (unit -> observation.pr)
           GitHub PR list (merged_at timeline), fetched from the public API
           (set GITHUB_TOKEN to raise the rate limit) or from a snapshot
           file with --prs prs.json for offline reruns.
  outputs  docs/design/roadmap-progress/burn-up.svg   cumulative merged units
           docs/design/roadmap-progress/activity.svg  PR merges per hour (KST)
           docs/design/roadmap-progress/stats.json    every number the docs quote

Honesty rules baked in: a unit enters the burn-up only when its observation
names a PR and that PR has a merged_at timestamp; anything else is counted in
stats.json as excluded, never backdated. Blocked-source clusters are grouped
by keyword signature over the recorded block reasons — a grouping of the
records, not an editorial claim.

Usage: python3 scripts/roadmap-progress.py [--prs snapshot.json]
"""
import json, os, re, sys, urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
UNITS = os.path.join(ROOT, "docs/design/demo-snippets/roadmap/units.json")
OUTDIR = os.path.join(ROOT, "docs/design/roadmap-progress")
KST = timezone(timedelta(hours=9))
REPO_API = "https://api.github.com/repos/tamnagenius123-web/LMS-BOT/pulls?state=all&per_page=100&page={}"

BLANK_SIGNATURES = [
    ("INORI canonical grade material", ("INORI",)),
    ("Live-caption requirement unestablished", ("live-caption",)),
    ("GPT-Live maximum billable exposure", ("GPT-Live",)),
    ("Decider exact-route conformance", ("Decider",)),
    ("Live SSU observation blanks", ("Live SSU", "BA11's observed", "school selectors")),
    ("'Sign in with ChatGPT' capabilities", ("ChatGPT",)),
    ("BAZE product-use / pricing profile", ("BAZE",)),
    ("Embedding conformance", ("Embedding", "Qwen")),
    ("Cloudflare facets GA", ("facets",)),
]

def fetch_prs(snapshot):
    if snapshot:
        return json.load(open(snapshot))
    prs, page = [], 1
    while True:
        req = urllib.request.Request(REPO_API.format(page), headers={"Accept": "application/vnd.github+json"})
        tok = os.environ.get("GITHUB_TOKEN")
        if tok:
            req.add_header("Authorization", f"Bearer {tok}")
        with urllib.request.urlopen(req, timeout=60) as r:
            batch = json.load(r)
        if not batch:
            return prs
        prs.extend(batch)
        page += 1

def parse(ts):
    return datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc) if ts else None

def svg_header(w, h, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
            f'font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif">'
            f'<rect width="{w}" height="{h}" fill="#ffffff"/>'
            f'<text x="16" y="24" font-size="15" font-weight="600" fill="#24292f">{title}</text>')

def burnup_svg(events, total, longest_gap, path):
    """events: sorted [(datetime, unit_id)] cumulative step line, y to total."""
    W, H, L, R, T, B = 880, 420, 56, 16, 44, 40
    t0, t1 = events[0][0], events[-1][0]
    span = max((t1 - t0).total_seconds(), 3600.0)
    x = lambda t: L + (W - L - R) * (t - t0).total_seconds() / span
    y = lambda v: T + (H - T - B) * (1 - v / total)
    s = [svg_header(W, H, f"Roadmap burn-up — merged units of {total} (2026-11-29, KST)")]
    for gv in (0, 25, 50, 75, 100, total):
        s.append(f'<line x1="{L}" y1="{y(gv):.1f}" x2="{W-R}" y2="{y(gv):.1f}" stroke="#d8dee4" stroke-width="1"/>')
        s.append(f'<text x="{L-6}" y="{y(gv)+4:.1f}" font-size="10" fill="#57606a" text-anchor="end">{gv}</text>')
    s.append(f'<line x1="{L}" y1="{y(total):.1f}" x2="{W-R}" y2="{y(total):.1f}" stroke="#8250df" stroke-width="1.5" stroke-dasharray="5 4"/>')
    s.append(f'<text x="{W-R-4}" y="{y(total)-6:.1f}" font-size="10" fill="#8250df" text-anchor="end">roadmap total {total}</text>')
    # hour gridlines + labels
    t = t0.replace(minute=0, second=0, microsecond=0)
    while t <= t1:
        s.append(f'<line x1="{x(t):.1f}" y1="{T}" x2="{x(t):.1f}" y2="{H-B}" stroke="#eef1f4"/>')
        s.append(f'<text x="{x(t):.1f}" y="{H-B+16}" font-size="10" fill="#57606a" text-anchor="middle">{t.astimezone(KST):%H:%M}</text>')
        t += timedelta(hours=1)
    # longest flat stretch shading
    (g0, g1, _) = longest_gap
    s.append(f'<rect x="{x(g0):.1f}" y="{T}" width="{max(x(g1)-x(g0),1):.1f}" height="{H-T-B}" fill="#fff4d6"/>')
    s.append(f'<text x="{(x(g0)+x(g1))/2:.1f}" y="{T+12}" font-size="10" fill="#9a6700" text-anchor="middle">longest flat stretch</text>')
    pts, cum = [(L, y(0))], 0
    for ts, _uid in events:
        pts.append((x(ts), y(cum)))
        cum += 1
        pts.append((x(ts), y(cum)))
    pts.append((W - R, y(cum)))
    s.append('<polyline fill="none" stroke="#0969da" stroke-width="2" points="' +
             " ".join(f"{px:.1f},{py:.1f}" for px, py in pts) + '"/>')
    s.append(f'<circle cx="{x(events[-1][0]):.1f}" cy="{y(cum):.1f}" r="3.5" fill="#0969da"/>')
    s.append(f'<text x="{x(events[-1][0])-6:.1f}" y="{y(cum)-8:.1f}" font-size="11" font-weight="600" fill="#0969da" text-anchor="end">{cum} merged</text>')
    s.append("</svg>")
    open(path, "w").write("".join(s))

def activity_svg(buckets, path):
    """buckets: [(label, count)] bars."""
    W, H, L, R, T, B = 880, 300, 44, 16, 44, 34
    peak = max(c for _, c in buckets) or 1
    bw = (W - L - R) / len(buckets)
    s = [svg_header(W, H, "PR merges per hour — all pull requests (2026-11-29, KST)")]
    for gv in range(0, peak + 1, max(1, peak // 4)):
        yy = T + (H - T - B) * (1 - gv / peak)
        s.append(f'<line x1="{L}" y1="{yy:.1f}" x2="{W-R}" y2="{yy:.1f}" stroke="#d8dee4"/>')
        s.append(f'<text x="{L-6}" y="{yy+4:.1f}" font-size="10" fill="#57606a" text-anchor="end">{gv}</text>')
    for i, (lab, c) in enumerate(buckets):
        bh = (H - T - B) * c / peak
        bx, by = L + i * bw + 3, H - B - bh
        s.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw-6:.1f}" height="{bh:.1f}" fill="#2da44e"/>')
        s.append(f'<text x="{bx+(bw-6)/2:.1f}" y="{by-4:.1f}" font-size="10" fill="#24292f" text-anchor="middle">{c}</text>')
        s.append(f'<text x="{bx+(bw-6)/2:.1f}" y="{H-B+15}" font-size="10" fill="#57606a" text-anchor="middle">{lab}</text>')
    s.append("</svg>")
    open(path, "w").write("".join(s))

def main():
    snapshot = sys.argv[sys.argv.index("--prs") + 1] if "--prs" in sys.argv else None
    units_doc = json.load(open(UNITS))
    units = {u["unit_id"]: u for u in units_doc["units"]}
    prs = {p["number"]: p for p in fetch_prs(snapshot)}
    merged_prs = {n: parse(p["merged_at"]) for n, p in prs.items() if p.get("merged_at")}

    # burn-up events: unit -> observation.pr -> merged_at
    events, excluded = [], []
    for uid, u in units.items():
        if u["state"] != "merged":
            continue
        prn = (u.get("observation") or {}).get("pr")
        if prn and merged_prs.get(prn):
            events.append((merged_prs[prn], uid))
        else:
            excluded.append(uid)
    events.sort()

    # flat stretches between consecutive unit completions
    gaps = []
    for (ta, ua), (tb, ub) in zip(events, events[1:]):
        gaps.append((ta, tb, (tb - ta).total_seconds() / 60.0, ua, ub))
    longest = max(gaps, key=lambda g: g[2]) if gaps else None

    # activity: all merged PRs per KST hour
    hours = Counter(parse(p["merged_at"]).astimezone(KST).strftime("%H:00") for p in prs.values() if p.get("merged_at"))
    buckets = sorted(hours.items())

    # trunks: non-merged descendants of a unit (reverse reachability)
    children = defaultdict(set)
    for uid, u in units.items():
        for p in u.get("predecessors") or []:
            children[p].add(uid)
    def descendants(root):
        seen, stack = set(), [root]
        while stack:
            for c in children[stack.pop()]:
                if c not in seen:
                    seen.add(c)
                    stack.append(c)
        return seen
    trunks = {}
    for head in ("BA02", "MY01"):
        desc = descendants(head)
        trunks[head] = {"state": units[head]["state"],
                        "descendants_total": len(desc),
                        "descendants_not_merged": sum(1 for d in desc if units[d]["state"] != "merged")}

    # ready set: unclaimed, all predecessors merged
    ready = sorted(uid for uid, u in units.items()
                   if u["state"] == "unclaimed" and all(units[p]["state"] == "merged" for p in (u.get("predecessors") or [])))

    # blocked clusters by blank signature
    clusters = Counter()
    for u in units.values():
        if u["state"] != "blocked_source":
            continue
        reason = (u.get("block") or {}).get("reason", "")
        for name, keys in BLANK_SIGNATURES:
            if any(k.lower() in reason.lower() for k in keys):
                clusters[name] += 1
                break
        else:
            clusters["(ungrouped)"] += 1

    os.makedirs(OUTDIR, exist_ok=True)
    burnup_svg(events, len(units), (longest[0], longest[1], longest[2]), os.path.join(OUTDIR, "burn-up.svg"))
    activity_svg(buckets, os.path.join(OUTDIR, "activity.svg"))
    stats = {
        "generated_from": "units.json revision %s + GitHub PR merged_at timeline" % units_doc["revision"],
        "total_units": len(units),
        "states": dict(Counter(u["state"] for u in units.values())),
        "merged_units_on_curve": len(events),
        "merged_units_excluded_no_timestamp": excluded,
        "first_unit_merge_kst": events[0][0].astimezone(KST).isoformat(),
        "last_unit_merge_kst": events[-1][0].astimezone(KST).isoformat(),
        "merged_prs_total": len(merged_prs),
        "pr_merges_per_hour_kst": dict(buckets),
        "longest_flat_stretch": {"minutes": round(longest[2], 1),
                                 "from_unit": longest[3], "to_unit": longest[4],
                                 "start_kst": longest[0].astimezone(KST).isoformat(),
                                 "end_kst": longest[1].astimezone(KST).isoformat()} if longest else None,
        "trunks": trunks,
        "ready_to_start": ready,
        "blocked_clusters": dict(clusters.most_common()),
    }
    json.dump(stats, open(os.path.join(OUTDIR, "stats.json"), "w"), ensure_ascii=False, indent=2)
    print(json.dumps(stats, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
