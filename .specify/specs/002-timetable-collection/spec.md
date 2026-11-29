# F2 — Timetable & Collection (시간표 기반 감시 + 병렬 수집)

- **Directory:** `.specify/specs/002-timetable-collection/`
- **Status:** specification only. Nothing in this directory claims implementation or live verification.
- **Primary sources:** `docs/spec/SPEC_DRAFT_v2.md` §1 item 2, §4 F2, §2, §5; `docs/design/DESIGN.md` §3.1 (`timetable-sync`, `lms-watch`), §4.2, §5, §6.2; `docs/design/ORIGINALS_FIELDS.md` §3, §6.
- **Labels:** Said = explicit owner statement/decision; Implied = necessary consequence of supplied context; Inferred = estimate, with basis and overturn condition.

## Requirements

| ID | Requirement | Source | Label | Observable result | Negative case |
|---|---|---|---|---|---|
| F2-R1 | The u-Saint timetable is imported and its courses become the watched course set. | SPEC §1.2; §4 F2 | Said | A stored `Timetable` with explicit course bindings by term/section/source identity. | A course watched without a timetable binding → fail. |
| F2-R2 | Collection fans out in parallel per course so notices and assignments are gathered quickly. | SPEC §1.2; §4 F2 | Said | One round returns a result per target course from concurrent workers. | A round that silently drops a course from its target set → fail. |
| F2-R3 | Collection is session-cookie + internal API first (Canvas API etc.); the browser is a fallback only for portions the API cannot reach. | SPEC §4 F2; DESIGN §6.2 | Said | Collection records show API routes used where observed; browser fallback is scoped and named. | Inventing an endpoint or token from a familiar Canvas shape → fail. |
| F2-R4 | New-item judgment uses item ID + modification-time diff, and the item body is read before any judgment. | SPEC §4 F2; §2 | Said | A changed candidate carries its fetched body and body hash before it is classified as new/changed. | A title-only new/cancellation judgment → fail. |
| F2-R5 | Collection results are normalized by course, week, and type (notice / assignment / video / material) and loaded into the knowledge graph. | SPEC §4 F2 | Said | Stored `RawItem`s carry course/week/type and exact source revisions; the graph load (Markdown notes + `nodes`/`edges` projection) is task U17. | An item stored without type or source revision → fail. |
| F2-R6 | Per-course completion contract: each course in a round ends collected, awaiting-auth, or failed; a partial failure is never reported as full success; retries cover only failed courses; dedup is by item ID + revision. | DESIGN §3.1 supplement (per-course collection completion contract); §4.2 sync state | Implied — the deterministic contract that makes F2-R2/R4 checkable | Round-end reconciliation against the `CollectionSnapshot` accounts for every initial target course. | A missing course counted as a pass → fail. |
| F2-R7 | A repeat sync over unchanged sources emits no duplicate revision. | SPECKIT_PLAN §5 acceptance row 2 | Implied | Re-running a round over the same snapshot produces zero new revisions. | Duplicate artifacts from an unchanged source → fail. |
| F2-R8 | Course bindings never rest on titles alone: same-name sections or missing IDs remain `unresolved`. | DESIGN §4; BUILD_DRAFT U29 | Implied | A duplicate-title fixture stays unresolved instead of binding to the wrong course. | Binding by title similarity → fail. |
| F2-R9 | Timetable sync happens once at term start, with a re-sync during the course-correction period. | SPEC §3 (inference table) | Inferred — basis: timetables are fixed per term. Overturned if out-of-correction changes (e.g. course cancellations) prove frequent; then shorten the interval. | Sync schedule configuration reflects term-start + correction window. | — |
| F2-R10 | Concurrency is a bounded deterministic worker pool; the initial default is up to three concurrent course reads per user. | DESIGN §5 (Inferred tuning) | Inferred — basis: enough to demonstrate parallel collection without an unmeasured large fanout. Overturned by measured limits from the feasibility work. | Pool configuration shows the bound; no LLM planner decides completion. | — |
| F2-R11 | Materials the API route cannot reach are collected by the measured fallback routes: an attachment with no embed (e.g. xlsx, zip) cannot be downloaded inside the module-item iframe — it is opened as a top-level page through the Canvas API's `sessionless_launch` and downloaded from the file row, which needs the separate Canvas login (F1-R7); a Commons PDF original follows the measured `commons.ssu.ac.kr/contents31/ssu1000001/<content_id>/contents/web_files/original.pdf` pattern. | ORIGINALS_FIELDS §3 (measured 2026-11-08; 2026-10-30); SPEC §4 F2 ("API로 닿지 않는 구간만 브라우저 폴백"; type 자료) | Said | A material-type `RawItem` whose stored bytes re-open with a matching content hash and source location. | An unreachable attachment reported as collected, or an unauthenticated Canvas response stored as material → fail. |

## Acceptance criteria (checkable)

1. A synthetic timetable produces bindings; stored normalized meetings open their original capture; one duplicate-title fixture stays `unresolved`. (F2-R1, F2-R8)
2. A round over two synthetic courses where one fails: the successful course's items are retained, the round reports partial — never full success — and a normal retry dispatches only the failed course and adds no duplicates. (F2-R2, F2-R6, F2-R7)
3. An awaiting-auth course stays unchanged until a verified takeover continuation (`mode: "resume-auth"` with named course keys) resumes exactly that course. (F2-R6; BUILD_DRAFT U31)
4. A changed item is not classified until its body has been fetched and hashed. (F2-R4)
5. A reindex over a fixture set reproduces the same graph nodes and evidence links. (F2-R5; PRODUCTION_PLAN §5 U17)
6. An attachment-only fixture item falls back and is stored with source and hash; it is never reported collected without bytes. (F2-R3, F2-R11; PRODUCTION_PLAN §5 U32)

## Scope

- **In:** timetable import and binding, the collection round (fan-out, join, reconciliation), per-source sync state, normalization into graph artifacts.
- **Out:** login itself (F1), what collected video items become (F3), notice interpretation and calendar effects (F4), page generation (F5).

## Source gaps (visible blanks)

| Gap | Value | Blocks |
|---|---|---|
| Per-course Canvas course IDs | `________` (only a direct course URL for a Modern Poetry supplementary lecture appears in the originals; its value is recorded locally — not filed in repo) | Live binding of real courses; synthetic timetables exercise the chain meanwhile |
| Per-operation cookie/API route matrix | `________` | Which operations may use which route; collection stays observation-backed per operation |
| Exact timetable period values | `________` (come from capture, per BUILD_DRAFT U29; the owner-supplied weekly pattern in ORIGINALS_FIELDS §6 is a reference, not a hardcoded live timetable) | Live meeting occurrences |

## Free zones

- Worker-pool implementation shape, cursor representation inside the sync state, and retry scheduling details — reversible, decided in plan.md with reasons.
