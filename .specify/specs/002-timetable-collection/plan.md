# F2 — Timetable & Collection: Plan

## Mapping onto the design

DESIGN owners `lms-ssu` (collection) and `lms-orchestrator` (scheduling) map to the repo layout as `workers/collector/` and `workers/gateway/`; the shared collection contract lives in `packages/core/` and its types in `packages/contracts/` (SPECKIT_PLAN §3 layout governs over DESIGN §2's `src/` paths).

| Piece | Repo location | Notes |
|---|---|---|
| Timetable import/binding (`timetable-sync` plugin contract) | `workers/collector/src/timetable.ts` | Produces `Timetable`, `CourseBinding` |
| Course collection (`lms-watch` plugin contract) | `workers/collector/src/canvas-source.ts` (the shared `CollectionPort`); fan-out/join in `packages/core/src/collection.ts` + `plugins/lms-watch` graph per BUILD_DRAFT U31 | Body-bearing inventory; browser fallback scoped |
| Per-source sync state | `packages/core/` persistence via gateway/vault storage ports | Cursor + seen-ID dedup set + daily source-request budget (DESIGN §4.2) |
| Graph load (F2-R5) | `packages/vault/` Markdown/SQLite adapters (ledger `src/workers/knowledge/markdown.ts`; U17) | Markdown notes linked by stable artifact IDs + `nodes`/`edges` projection, rebuildable from vault objects (DESIGN §4, §4.1) |
| Attachment/material fallback (F2-R11) | `workers/collector/` (ledger `src/workers/ssu/attachments.ts`; U32) | `sessionless_launch` top-level route and Commons PDF pattern → material-type `RawItem` with source/hash |
| Normalized artifacts | `packages/contracts/` types: `RawItem`, `CollectionSnapshot`, `SourceSyncState` | Envelope per DESIGN §4 (exact revision refs, content hash, provenance state) |

## Entry / output states

- **Entry:** F1 session handle valid for u-Saint (timetable) and for each target service (collection); target course set frozen at round start (DESIGN §3.1 supplement).
- **Per-course output:** `collected` / `awaiting-auth` / `failed`, reconciled into one `Artifact<CollectionSnapshot>` per round.
- **Run output:** `succeeded` only when every target is collected; otherwise `partial` naming the failed units (DESIGN §5).

## Failure and recovery

| Failure | Behavior | Recovery |
|---|---|---|
| Login HTML / 401 / auth-denied 403 where content was expected | Course marked awaiting-auth or failed — never an empty successful course (BUILD_DRAFT U30) | Verified takeover continuation resumes only the named awaiting-auth courses |
| Pagination incomplete or body missing | Snapshot marked incomplete | Retry of that course only |
| One course fails mid-round | Successful courses retained; round is `partial` | `retry-failed` dispatches only failed courses; dedup by item ID + revision/body change |
| Same-name sections / missing IDs | Binding stays `unresolved` | Owner/source resolution; never title-only binding |
| Source throttling | Origin-wide backoff (DESIGN §5 tuning) | Scheduled retry under the run lease |

## Decisions, reasons, disconfirmation

| Decision | Reason | Disconfirming evidence |
|---|---|---|
| Diff judgment and cost caps are structural (sync state), not model judgment | DESIGN §4.2: what counts as new must be reproducible | A measured case where structural diff misclassifies and a model check is demonstrably required |
| Deterministic fan-out, no LLM planner for completion | DESIGN §3.1 supplement; completion is an accounting property | — (contract-level decision) |
| Concurrency default of 3 concurrent course reads | DESIGN §5 Inferred tuning | Feasibility measurements set a different bound; configuration changes, contract does not |

## Dependencies

- F1 (U18/U19) precedes everything here. B02.2 (contracts), B02.3 (gateway/registry), B02.5 (runtime image for the browser fallback) are enabling units.
- F3 consumes this feature's video-type `RawItem`s; F4 consumes notice/assignment bodies and meeting occurrences.
- Demo-path units: **U29** (timetable/binding), **U30** (body-bearing inventory), **U31** (fan-out/join) — demo units 3–5 of 14.
- Beyond the demo path (PRODUCTION_PLAN §5 ledger IDs): **U17** (graph materialization; predecessor U16, demo-level storage from B02.4; consumed by U52's calendar/graph views) and **U32** (browser/attachment fallback; predecessors U21, U30; consumed by F4's U46 material anchors).

## Readback plan

- U29 readback: stored normalized meetings open their original capture; duplicate-title fixture stays unresolved; synthetic runs are labeled synthetic.
- U30 readback: a stored `RawItem` opens its fetched body; a missing page/body makes the snapshot incomplete.
- U17 readback: reindex reproduces canonical node and evidence links. U32 readback: an unsupported API segment falls back with source/hash readback (PRODUCTION_PLAN §5).
- U31 readback: mixed success/failure round retains the success, reports partial, retry adds no duplicates, and an awaiting-auth course is untouched until its verified continuation.
