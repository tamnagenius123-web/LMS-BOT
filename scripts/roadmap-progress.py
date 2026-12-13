#!/usr/bin/env python3
"""Roadmap progress telemetry for LMS-BOT.

Generates every roadmap number the docs quote, from real records only:

  inputs   docs/design/demo-snippets/roadmap/units.json (unit -> observation.pr)
           GitHub PR list (merged_at timeline), fetched from the public API
           (set GITHUB_TOKEN to raise the rate limit) or from a snapshot
           file with --prs prs.json for offline reruns.
  outputs  docs/design/roadmap-progress/burn-up.svg   cumulative merged units
           docs/design/roadmap-progress/activity.svg  PR merges per hour (KST)
           docs/design/roadmap-progress/stats.json    every number the docs quote
           README.md            the <!-- roadmap-telemetry --> block
           docs/design/ROADMAP_VERSIONS.md
                                the <!-- roadmap-ladder -->, <!-- roadmap-graph -->
                                and <!-- roadmap-telemetry --> blocks, plus each
                                version section's **Units.** line

The doc blocks are marker-delimited and rewritten wholesale on every run, so
no total in the docs is ever written by hand again. If a marker is missing
the script fails closed instead of guessing where numbers belong. The
roadmap-telemetry GitHub Actions workflow runs this script whenever
units.json changes on main and opens the regeneration PR.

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
README = os.path.join(ROOT, "README.md")
VERSIONS_DOC = os.path.join(ROOT, "docs/design/ROADMAP_VERSIONS.md")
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

# Version themes are presentation labels fixed by the version-ladder landing
# (PR #84); they are names, not numbers. A version with no label here renders
# as the bare version string.
LADDER_THEMES = {
    "0.1.0": "Foundation",
    "0.2.0": "Collection core",
    "0.3.0": "Media pipeline",
    "0.4.0": "Digest & study",
    "0.6.0": "Browser runtime core",
    "0.7.0": "BYOK & Decider routes",
    "0.8.0": "Browser agent completion",
    "0.9.0": "Learner memory & RSI",
    "0.10.0": "Retrieval (hybrid + sparse)",
    "0.11.0": "Python kernel & refinable tools",
    "0.12.0": "Ontology, feedback, experiments, automation",
    "0.13.0": "Voice & INORI grades",
    "1.0.0": "Completion — formal verification & release",
    "1.1.0": "Task orchestration and durable execution",
    "1.2.0": "Thinking policy and effort-aware model routing",
    "1.3.0": "Executor routing and parallel orchestration",
    "1.4.0": "Artifact productivity, skills, progressive delivery and caching",
    "1.5.0": "Backend binding and scenario integration",
}
GRAPH_THEMES = dict(LADDER_THEMES, **{
    "0.10.0": "Retrieval",
    "1.0.0": "Completion — formal verification",
    "1.1.0": "Orchestration",
    "1.2.0": "Effort and model routing",
    "1.3.0": "Executors and parallel orchestration",
    "1.4.0": "Productivity and quality",
    "1.5.0": "Backend and scenarios",
})
MVP_VERSION = "0.5.0"
MVP_THEME = "MVP — the demo runs live"
STATE_ORDER = ("merged", "claimed", "unclaimed", "blocked_source")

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

def semver(v):
    return tuple(int(x) for x in v.split("."))

def svg_header(w, h, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
            f'font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif">'
            f'<rect width="{w}" height="{h}" fill="#ffffff"/>'
            f'<text x="16" y="24" font-size="15" font-weight="600" fill="#24292f">{title}</text>')

def date_label(dts):
    """KST date (or date range) covering the given datetimes, for chart titles."""
    days = sorted({d.astimezone(KST).date() for d in dts})
    if len(days) == 1:
        return days[0].isoformat()
    return f"{days[0].isoformat()} → {days[-1].isoformat()}"

def burnup_svg(events, total, longest_gap, path):
    """events: sorted [(datetime, unit_id)] cumulative step line, y to total."""
    W, H, L, R, T, B = 880, 420, 56, 16, 44, 40
    t0, t1 = events[0][0], events[-1][0]
    span = max((t1 - t0).total_seconds(), 3600.0)
    x = lambda t: L + (W - L - R) * (t - t0).total_seconds() / span
    y = lambda v: T + (H - T - B) * (1 - v / total)
    s = [svg_header(W, H, f"Roadmap burn-up — merged units of {total} ({date_label([t for t, _ in events])}, KST)")]
    grid = sorted({0, 25, 50, 75, 100, total})
    for gv in grid:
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

def activity_svg(buckets, pr_dts, path):
    """buckets: [(label, count)] bars in chronological order."""
    W, H, L, R, T, B = 880, 300, 44, 16, 44, 34
    peak = max(c for _, c in buckets) or 1
    bw = (W - L - R) / len(buckets)
    s = [svg_header(W, H, f"PR merges per hour — all pull requests ({date_label(pr_dts)}, KST)")]
    for gv in range(0, peak + 1, max(1, peak // 4)):
        yy = T + (H - T - B) * (1 - gv / peak)
        s.append(f'<line x1="{L}" y1="{yy:.1f}" x2="{W-R}" y2="{yy:.1f}" stroke="#d8dee4"/>')
        s.append(f'<text x="{L-6}" y="{yy+4:.1f}" font-size="10" fill="#57606a" text-anchor="end">{gv}</text>')
    for i, (lab, c) in enumerate(buckets):
        bh = (H - T - B) * c / peak
        bx, by = L + i * bw + 3, H - B - bh
        s.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw-6:.1f}" height="{bh:.1f}" fill="#2da44e"/>')
        s.append(f'<text x="{bx+(bw-6)/2:.1f}" y="{by-4:.1f}" font-size="10" fill="#24292f" text-anchor="middle">{c}</text>')
        s.append(f'<text x="{bx+(bw-6)/2:.1f}" y="{H-B+15}" font-size="9" fill="#57606a" text-anchor="middle">{lab}</text>')
    s.append("</svg>")
    open(path, "w").write("".join(s))

# ---------- doc block regeneration ----------

def replace_block(text, name, content, path):
    start = f"<!-- {name}:start -->"
    end = f"<!-- {name}:end -->"
    if text.count(start) != 1 or text.count(end) != 1:
        raise SystemExit(f"marker block {name} missing or duplicated in {path}; refusing to guess")
    i = text.index(start) + len(start)
    j = text.index(end)
    return text[:i] + "\n" + content.rstrip() + "\n" + text[j:]

def state_summary(states, short_blocked=False):
    parts = []
    for st in STATE_ORDER:
        n = states.get(st, 0)
        if n:
            label = "blocked" if (short_blocked and st == "blocked_source") else st
            parts.append(f"{label} {n}")
    return " · ".join(parts)

def trunk_line(stats_trunk, head):
    t = stats_trunk[head]
    return {"state": t["state"], "total": t["descendants_total"], "not_merged": t["descendants_not_merged"],
            "merged": t["descendants_total"] - t["descendants_not_merged"]}

def readme_block(stats, units_doc):
    st = stats["states"]
    total = stats["total_units"]
    lf = stats["longest_flat_stretch"]
    peak_label, peak_count = stats["pr_peak_hour_kst"], stats["pr_peak_count"]
    ba, my = trunk_line(stats["trunks"], "BA02"), trunk_line(stats["trunks"], "MY01")
    def trunk_ko(name, t):
        if t["state"] == "merged":
            return (f"- **{name} 간선**: 머지 완료 — 후손 {t['total']}개 중 {t['merged']}개가 머지됐고 "
                    f"{t['not_merged']}개가 남았다.")
        return (f"- **{name} 간선**: 아직 머지되지 않아 후손 {t['total']}개 중 {t['not_merged']}개가 이 단위를 기다린다.")
    clusters = " · ".join(f"{name} {n}" for name, n in stats["blocked_clusters"].items())
    ready = stats["ready_to_start"]
    lines = [
        "![로드맵 번업 — 누적 머지 단위](docs/design/roadmap-progress/burn-up.svg)",
        "",
        (f"현재(units.json revision {units_doc['revision']} 기준, 자동 생성): "
         f"**{total}단위 중 merged {st.get('merged', 0)} · claimed {st.get('claimed', 0)} · "
         f"unclaimed {st.get('unclaimed', 0)} · blocked_source {st.get('blocked_source', 0)}.** "
         f"지금까지 PR {stats['merged_prs_total']}건이 머지됐고(시간대별 최대 {peak_count}건, {peak_label}), "
         f"단위 완료 구간은 {stats['first_unit_merge_kst'][11:16]}–{stats['last_unit_merge_kst'][11:16]} KST다. "
         "차트와 통계는 `scripts/roadmap-progress.py`가 units.json 관측 기록과 GitHub PR 머지 시각만으로 생성한다 — "
         "units.json이 바뀔 때마다 `roadmap-telemetry` 워크플로가 재생성 PR을 자동으로 연다."),
        "",
        "병목도 같은 데이터에서 읽은 값이다.",
        "",
        (f"- **가장 긴 정체 구간 {lf['minutes']}분** ({lf['start_kst'][11:16]}→{lf['end_kst'][11:16]} KST, "
         f"{lf['from_unit']} 완료 후 {lf['to_unit']} 완료까지) — 설계·감사 국면에서는 단위 완료가 멈춘다."),
        trunk_ko("BA02", ba),
        trunk_ko("MY01", my),
        (f"- 지금 바로 시작 가능한 단위 {len(ready)}개: {' · '.join(ready) if ready else '없음'} "
         "(선행 단위가 전부 머지된 미선점 단위)."),
        f"- **blocked_source {st.get('blocked_source', 0)}개**는 빈칸별로 묶인다: {clusters}.",
        "",
        "자세한 버전별 노트와 병목 근거는 [ROADMAP_VERSIONS.md](docs/design/ROADMAP_VERSIONS.md)의 텔레메트리 절에 있다.",
    ]
    return "\n".join(lines)

def ladder_block(stats):
    rows = ["| Version | Theme | Units | State (auto-generated) |", "|---|---|---:|---|"]
    versions = stats["versions"]
    for v in stats["version_order"]:
        if v == MVP_VERSION:
            rows.append(f"| **v{MVP_VERSION}** | **{MVP_THEME}** | 0 units · 4 work items | **open — the current frontier** |")
            continue
        info = versions[v]
        theme = LADDER_THEMES.get(v, "")
        summary = state_summary(info["states"], short_blocked=True)
        if info["total"] and info["states"].get("merged", 0) == info["total"]:
            summary += " — complete"
        rows.append(f"| v{v} | {theme} | {info['total']} | {summary} |")
    st = stats["states"]
    rows.append(f"| **Total** | | **{stats['total_units']}** | {state_summary(st, short_blocked=True)} |")
    return "\n".join(rows)

def graph_block(stats):
    versions = stats["versions"]
    order = stats["version_order"]
    intro = (f"Generated from the same units.json assignments (version fields, revision {stats['units_revision']}) — "
             "units.json is the source of truth and this graph is a generated view, per the repo's standing roadmap "
             "rule. Solid arrows are the ladder order; dotted arrows are the main cross-version dependency flows, "
             f"derived mechanically from unit predecessors (flows of 3+ unit edges; smaller flows exist and are "
             f"counted in the full graph check — {stats['version_edges']} edges, "
             f"{stats['version_order_violations']} ordering violations).")
    node_id = lambda v: "V" + v.replace(".", "_")
    lines = ["```mermaid", "flowchart TB"]
    for v in order:
        if v == MVP_VERSION:
            lines.append(f'    {node_id(v)}["v{MVP_VERSION} · {MVP_THEME}<br/>4 work items · 0 roadmap units · GATE"]')
            continue
        info = versions[v]
        theme = GRAPH_THEMES.get(v, "")
        label = f"v{v} · {theme}" if theme else f"v{v}"
        lines.append(f'    {node_id(v)}["{label}<br/>{info["total"]} units · merged {info["states"].get("merged", 0)}/{info["total"]}"]')
    for a, b in zip(order, order[1:]):
        lines.append(f"    {node_id(a)} --> {node_id(b)}")
    for f in stats["cross_version_flows"]:
        lines.append(f'    {node_id(f["from"])} -.->|"{f["count"]} deps"| {node_id(f["to"])}')
    lines.append("    classDef done fill:#dafbe1,stroke:#2da44e,color:#24292f;")
    lines.append("    classDef mvp fill:#fff4d6,stroke:#d4a72c,stroke-width:3px,color:#24292f;")
    lines.append("    classDef todo fill:#f6f8fa,stroke:#57606a,color:#24292f;")
    done = [node_id(v) for v in order if v != MVP_VERSION and versions.get(v, {}).get("total")
            and versions[v]["states"].get("merged", 0) == versions[v]["total"]]
    todo = [node_id(v) for v in order if v != MVP_VERSION and node_id(v) not in done]
    if done:
        lines.append(f"    class {','.join(done)} done;")
    if MVP_VERSION in order:
        lines.append(f"    class {node_id(MVP_VERSION)} mvp;")
    if todo:
        lines.append(f"    class {','.join(todo)} todo;")
    lines.append("```")
    return intro + "\n\n" + "\n".join(lines)

def versions_telemetry_block(stats):
    st = stats["states"]
    total = stats["total_units"]
    lf = stats["longest_flat_stretch"]
    excl = stats["merged_units_excluded_no_timestamp"]
    ba, my = trunk_line(stats["trunks"], "BA02"), trunk_line(stats["trunks"], "MY01")
    def trunk_en(name, t, role):
        if t["state"] == "merged":
            return (f"- **The {name} trunk.** {name} ({role}) has merged; "
                    f"**{t['merged']} of its {t['total']} descendants have merged**, {t['not_merged']} remain.")
        return (f"- **The {name} trunk.** {name} ({role}) is {t['state']}; "
                f"**{t['not_merged']} of its {t['total']} descendants are not merged.** "
                "Until it merges, everything under it stays shut.")
    clusters = " · ".join(
        f"{name} **{n}** ({', '.join(stats['blocked_cluster_units'][name])})"
        for name, n in stats["blocked_clusters"].items())
    ready = stats["ready_to_start"]
    lines = [
        ("Generated by `scripts/roadmap-progress.py` from real records only — units.json observations "
         "(unit → PR) joined to the GitHub PR `merged_at` timeline. The `roadmap-telemetry` workflow "
         "re-runs the script and opens a regeneration PR whenever units.json changes on main. All of "
         "today's merges happened on a single day, so the time axis is hourly (KST); the curve is "
         "near-vertical because the day was — that is the data, not a rendering choice. As ordinary "
         "days pass, the same script stretches the axis on its own."),
        "",
        "![Roadmap burn-up](roadmap-progress/burn-up.svg)",
        "",
        "![PR merges per hour](roadmap-progress/activity.svg)",
        "",
        (f"**The numbers.** {total} units: {state_summary(st)}. "
         f"{stats['merged_units_on_curve']} merged units carry a PR timestamp, so "
         f"{stats['merged_units_on_curve']} are on the curve ({len(excl)} excluded"
         f"{': ' + ', '.join(excl) if excl else ''}). Unit completions run "
         f"{stats['first_unit_merge_kst'][11:16]} → {stats['last_unit_merge_kst'][11:16]} KST; across all work, "
         f"{stats['merged_prs_total']} PRs merged between {stats['first_pr_merge_kst'][11:16]} and "
         f"{stats['last_pr_merge_kst'][11:16]} KST, peaking at {stats['pr_peak_count']} merges in the "
         f"{stats['pr_peak_hour_kst']} hour."),
        "",
        "**Bottlenecks, measured — not vibes.**",
        (f"- **Longest flat stretch: {lf['minutes']} minutes ({lf['start_kst'][11:16]} → {lf['end_kst'][11:16]} KST)**, "
         f"between {lf['from_unit']} and {lf['to_unit']}. The burn-up flattens whenever the work shifts "
         "from building units to deciding what the units are."),
        trunk_en("BA02", ba, "browser-task identity"),
        trunk_en("MY01", my, "learner-memory contracts"),
        (f"- **Ready now, mechanically:** {', '.join(ready) if ready else 'none'} — "
         f"the {len(ready)} unclaimed units whose predecessors are all merged."),
        (f"- **Blocked clusters ({st.get('blocked_source', 0)}), grouped by the blank each unit's record "
         f"names:** {clusters}."),
    ]
    return "\n".join(lines)

def regen_units_lines(text, units_by_version):
    """Rewrite each version section's **Units.** paragraph from the board.

    The v0.5.0 section is skipped: it has no roadmap units and its Units
    paragraph is editorial prose, not a list."""
    for version, units in units_by_version.items():
        if not units:
            continue
        heading = re.compile(r"^## v" + re.escape(version) + r" — ", re.M)
        m = heading.search(text)
        if not m:
            raise SystemExit(f"version section v{version} not found in ROADMAP_VERSIONS.md")
        nxt = text.find("\n## ", m.end())
        section = text[m.start(): nxt if nxt != -1 else len(text)]
        um = re.search(r"\*\*Units\.\*\*.*?(?=\n\n|\Z)", section, re.S)
        if not um:
            raise SystemExit(f"**Units.** paragraph not found in section v{version}")
        ids = " · ".join(u["unit_id"] + (" ⚠" if u["state"] == "blocked_source" else "") for u in units)
        states = Counter(u["state"] for u in units)
        if states.get("merged", 0) == len(units):
            suffix = " — all merged."
        else:
            suffix = " — " + state_summary(dict(states), short_blocked=True) + "."
        line = "**Units.** " + ids + suffix
        wrapped = []
        while len(line) > 100:
            cut = line.rfind("·", 0, 100)
            if cut == -1:
                break
            wrapped.append(line[:cut + 1])
            line = line[cut + 2:]
        wrapped.append(line)
        section = section[:um.start()] + "\n".join(wrapped) + section[um.end():]
        text = text[:m.start()] + section + (text[nxt:] if nxt != -1 else "")
    return text

# ---------- main ----------

def main():
    snapshot = sys.argv[sys.argv.index("--prs") + 1] if "--prs" in sys.argv else None
    units_doc = json.load(open(UNITS))
    units_list = units_doc["units"]
    units = {u["unit_id"]: u for u in units_list}
    prs = {p["number"]: p for p in fetch_prs(snapshot)}
    merged_prs = {n: parse(p["merged_at"]) for n, p in prs.items() if p.get("merged_at")}

    # burn-up events: unit -> observation.pr -> merged_at
    events, excluded = [], []
    for uid, u in units.items():
        if u["state"] != "merged":
            continue
        prn = (u.get("observation") or {}).get("pr")
        if isinstance(prn, dict):
            prn = prn.get("number") if prn.get("unit_id") == uid and prn.get("status") == "merged" else None
        if type(prn) is int and prn > 0 and merged_prs.get(prn):
            events.append((merged_prs[prn], uid))
        else:
            excluded.append(uid)
    events.sort()

    # flat stretches between consecutive unit completions
    gaps = []
    for (ta, ua), (tb, ub) in zip(events, events[1:]):
        gaps.append((ta, tb, (tb - ta).total_seconds() / 60.0, ua, ub))
    longest = max(gaps, key=lambda g: g[2]) if gaps else None

    # activity: all merged PRs per KST hour, chronological; labels carry the
    # date once merges span more than one KST day
    pr_dts = sorted(merged_prs.values())
    multi_day = len({d.astimezone(KST).date() for d in pr_dts}) > 1
    hour_counts = Counter(d.astimezone(KST).replace(minute=0, second=0, microsecond=0) for d in pr_dts)
    hour_list = sorted(hour_counts.items())
    buckets = [((d.strftime("%m-%d %H:00") if multi_day else d.strftime("%H:00")), c) for d, c in hour_list]
    peak_dt, peak_count = max(hour_list, key=lambda kv: kv[1])
    peak_label = peak_dt.strftime("%m-%d %H:00") if multi_day else peak_dt.strftime("%H:00")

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

    # blocked clusters by blank signature (counts + member unit ids)
    clusters = Counter()
    cluster_units = defaultdict(list)
    for u in units_list:
        if u["state"] != "blocked_source":
            continue
        reason = (u.get("block") or {}).get("reason", "")
        for name, keys in BLANK_SIGNATURES:
            if any(k.lower() in reason.lower() for k in keys):
                clusters[name] += 1
                cluster_units[name].append(u["unit_id"])
                break
        else:
            clusters["(ungrouped)"] += 1
            cluster_units["(ungrouped)"].append(u["unit_id"])

    # version ladder data: per-version states, edge count, ordering law,
    # cross-version flows of 3+ edges
    versions = {}
    by_version = defaultdict(list)
    for u in units_list:
        by_version[u.get("version")].append(u)
    for v, us in by_version.items():
        if v:
            versions[v] = {"total": len(us), "states": dict(Counter(u["state"] for u in us))}
    version_order = sorted(set(versions) | {MVP_VERSION}, key=semver)
    edges = sum(len(u.get("predecessors") or []) for u in units_list)
    violations = 0
    flows = Counter()
    for u in units_list:
        for p in (u.get("predecessors") or []):
            pv, uv = units[p].get("version"), u.get("version")
            if pv and uv:
                if semver(uv) < semver(pv):
                    violations += 1
                if pv != uv:
                    flows[(pv, uv)] += 1
    cross_flows = [{"from": a, "to": b, "count": c} for (a, b), c in flows.items() if c >= 3]
    cross_flows.sort(key=lambda f: (semver(f["from"]), semver(f["to"])))

    os.makedirs(OUTDIR, exist_ok=True)
    burnup_svg(events, len(units), (longest[0], longest[1], longest[2]), os.path.join(OUTDIR, "burn-up.svg"))
    activity_svg(buckets, pr_dts, os.path.join(OUTDIR, "activity.svg"))
    stats = {
        "generated_from": "units.json revision %s + GitHub PR merged_at timeline" % units_doc["revision"],
        "units_revision": units_doc["revision"],
        "total_units": len(units),
        "states": dict(Counter(u["state"] for u in units.values())),
        "merged_units_on_curve": len(events),
        "merged_units_excluded_no_timestamp": excluded,
        "first_unit_merge_kst": events[0][0].astimezone(KST).isoformat(),
        "last_unit_merge_kst": events[-1][0].astimezone(KST).isoformat(),
        "merged_prs_total": len(merged_prs),
        "first_pr_merge_kst": pr_dts[0].astimezone(KST).isoformat(),
        "last_pr_merge_kst": pr_dts[-1].astimezone(KST).isoformat(),
        "pr_merges_per_hour_kst": dict(buckets),
        "pr_peak_hour_kst": peak_label,
        "pr_peak_count": peak_count,
        "longest_flat_stretch": {"minutes": round(longest[2], 1),
                                 "from_unit": longest[3], "to_unit": longest[4],
                                 "start_kst": longest[0].astimezone(KST).isoformat(),
                                 "end_kst": longest[1].astimezone(KST).isoformat()} if longest else None,
        "trunks": trunks,
        "ready_to_start": ready,
        "blocked_clusters": dict(clusters.most_common()),
        "blocked_cluster_units": {k: cluster_units[k] for k in clusters},
        "versions": versions,
        "version_order": version_order,
        "version_edges": edges,
        "version_order_violations": violations,
        "cross_version_flows": cross_flows,
    }
    json.dump(stats, open(os.path.join(OUTDIR, "stats.json"), "w"), ensure_ascii=False, indent=2)

    readme = open(README).read()
    readme = replace_block(readme, "roadmap-telemetry", readme_block(stats, units_doc), README)
    open(README, "w").write(readme)

    vdoc = open(VERSIONS_DOC).read()
    vdoc = replace_block(vdoc, "roadmap-ladder", ladder_block(stats), VERSIONS_DOC)
    vdoc = replace_block(vdoc, "roadmap-graph", graph_block(stats), VERSIONS_DOC)
    vdoc = replace_block(vdoc, "roadmap-telemetry", versions_telemetry_block(stats), VERSIONS_DOC)
    vdoc = regen_units_lines(vdoc, by_version)
    open(VERSIONS_DOC, "w").write(vdoc)

    print(json.dumps(stats, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
