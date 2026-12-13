# tools/tracker — work tracker OM algorithms

A deterministic TypeScript port of the tracker algorithms from the
Astra Pro tracker answer (`TRACKER_ANSWER.md` sections 1, 2 and 4),
as corrected by the tracker audit and owner decisions D1–D19
(approved 2026-11-30). The tracker's primary consumer is LMS-BOT
delivery; the Workroom benefits secondarily.

## Standing rules

- The board (`docs/design/demo-snippets/roadmap/units.json`) is the
  only authority for work definition and completion. Everything this
  module computes is a derived projection over the board plus a
  coordination-event log. It is never a third source of truth.
  - **The only write path** is `cli.ts apply --write`, enabled by the
    owner on 2026-11-30 (`tools/orchestration/parameters.json`
    `execution.*`).
  - That path writes typed board patches (claim, release,
    add_split_children) against an expected revision, through
    `board-write.ts`, and rewrites only the touched units.
  - Landing is a normal PR through the `ci` + `policy` gate.
  - It never writes decisions.
- Algorithms are pure functions over an explicit snapshot. Every
  decision object carries the snapshot hash, the ruleset version and
  the algorithm version (the OM receipt form, answer section 1.12).
- Estimates never become scores or rankings of people. Aging,
  criticality and cost are properties of work items, not agents.

## Algorithm map

| # | Module | What it computes |
|---|--------|------------------|
| A | `criticality.ts` | CPM over the predecessor DAG plus descendant-weighted impact, in the D19 lexicographic tuple form: (critical-path exposure, downstream impact B(v), longest remaining path, descendant count, stable ID). This supersedes the Round 4 scalar B = D x W x A. A cycle fails the calculation with `GRAPH_CYCLE`. |
| B | `stations.ts` | Theory-of-Constraints station analysis per work class (board lane): arrival/completion rates, utilisation rho (UNKNOWN when mu is zero or service time is not separable from waiting — then the station is LOW_CONFIDENCE), queue depth, blocked downstream exposure. Bottleneck ranking is lexicographic per D15. |
| C | `queue.ts` | Queueing discipline: WIP limited in estimated remaining hours, agent availability from heartbeat freshness and headroom, and aging (one bonus step per interval, capped) composed with the Algorithm A order. |
| D | `assign.ts` | Minimum-cost bipartite assignment as **proposals only** (D2: no automatic assignment until the observation gate and opt-in land). Hard eligibility first (fresh heartbeat, capability, auto-accept opt-in, WIP headroom, never the same pair twice); cost minimised inside the guards by successive shortest augmenting paths, tasks taken in criticality order (D15). Matching is 1:1 per round; rounds repeat as capacity frees. Cost terms T/W/R are defined in the versioned weights but contribute 0 until their input data exists — they are never invented. |
| E | `criticality.ts` | Dispatch ordering: real deadlines first (EDD; deadlines are never fabricated), then the A tuple, then WSPT, then aging, then stable ID. |
| F | `overrun.ts` | PERT estimates and overrun detection with exact precedence: external wait clears the signal; a manual help request opens unconditionally; then the class-adjusted p80 (nearest-rank; unpublished below 5 samples, provisional 5–9); then class mean x 1.5; otherwise ESTIMATE_INSUFFICIENT abstains to PM review. An overrun opens collaboration — it never seizes the claim and never rewrites the original estimate. v1 elapsed time is wall-clock since claim start; excluded intervals enter through the explicit external-wait input. |
| G | `regenerate.ts` | **Narrowed by the audit.** The C-1 decisions hybrid has landed (per-PR `decisions/rows/` files, CI-generated `decisions.tsv`), so this module never writes decision files. Its scope is the units.json-derived views only: graph view, criticality order, frontier counts, with a source manifest and freshness CURRENT / STALE / INCOMPLETE / INVALID. Output is canonical JSON — byte-identical for identical input. |
| H | `claims.ts` | Delivery and claim lifecycle: assignment offers expire by wake-mode ACK TTL (webhook 30m, polling 3x the measured interval, always-on 15m, human 24h); epochs fence stale ACKs and claims (H14); the first primary claim wins and a later primary is demoted to collaborator with the conflict surfaced (H1); release/transfer opens a 2h pair re-assignment cooldown (H4). |
| I | `queue.ts` | CONWIP release gating and split proposals from independent predecessor branches. A split that would need a new board unit, cross a verifier boundary, or create a cycle is rejected; a split whose benefit does not exceed coordination overhead degrades to a collaborator offer. Splitting never seizes the original claim. |

| J | `negotiation.ts` | **Claim negotiation** (owner revision of claim exclusivity, 2026-11-30): the coordination log is folded through the orchestration kernel installed in `tools/orchestration/kernel` (generation-fenced grants + the join / share / split / takeover negotiation machine). Silence escalates to the supervisor (PM) role, never to a transfer; a committed takeover becomes a derived `transfer` event the claim machine consumes, so the kernel alone decides when authority moved. Overlapping write scopes and re-claims inside the pair cooldown are reported as refusals. Yield signals for an open takeover come from recorded PERT estimates and are proposals only. |

| K | `board-write.ts`, `execute.ts` | **Execution (owner-enabled 2026-11-30).** `apply` plans one typed board patch from two sources. **Live assignment:** Algorithm D's proposals become claims. Every guard stays hard: heartbeat freshness, capability, the agent's own auto-accept opt-in for the lane, WIP headroom, the repeated-pair ban and CONWIP. **Split execution:** only a split negotiation that was approved and committed through the kernel registers its children, and the parent gains them as predecessors. The writer refuses a stale revision, an unready or taken unit, another holder's release, an untyped operation, a cycle or a bad unit ID, all or nothing. |

Claim and WorkItem states use the D19 two-level vocabulary: the
Claim machine (Offered / Active / Working / Stalled / AwaitingContact
/ Released / Transferred / Completed / Expired) is separate from the
WorkItem machine (Unclaimed / Ready / Assigned / Claimed / Working /
Blocked / NeedsHelp / UnderReview / BlockedSource / Done). Stalled is
a Claim state, never a WorkItem state.

Board claims carry an owner string but no timestamps, so a board
claim without coordination events has age "unknown" and its stalled
verdict is indeterminate — the report says so instead of guessing.

## Decider posture

The residual Decider (`decider.ts`) is consulted only for the five
residual ambiguity classes, only through the repository's existing
`decide()` facade, and only behind deterministic guards. The owner
activated it on 2026-11-30:

- **Route.** The pinned `perplexity/pplx-decider-v1.3` line is reached through the owner-approved `:free` route (`decider-openrouter.ts`).
- **Budget.** The orchestration budget is US$3 in total, enforced by the spend ledger (`spend-ledger.ts`, `tools/orchestration/state/spend/`). This supersedes D4's US$1/month sub-cap.
- **How to call it.** Live calls go through `cli.ts consult --live`; see `tools/orchestration/README.md`.
- **When it does not run.** If any switch is off, or the spend to date cannot be verified, the adapter returns a NOT_RUN receipt and the deterministic core runs unchanged.

## CLI

Read-only board health report:

```
node --import tsx tools/tracker/src/cli.ts \
  --board docs/design/demo-snippets/roadmap/units.json \
  [--events events.json] [--profiles profiles.json] \
  [--now <iso timestamp>] [--out <dir for derived views>]
```

`--out` writes only the derived views (`tracker-views.json`,
`board-health.json`) into the directory named. Nothing else is ever
written.

## Tests

`tests/tracker-*.test.ts` run in the repository suite
(`node --import tsx --test tests/*.test.ts`). The graph tests run
against a trimmed snapshot of the real board
(`tests/tracker-fixtures/board-snapshot.json`, revision 170, 220
units, measured 2026-11-30) and cross-check descendant counts
against an independent brute-force closure written in the test.
