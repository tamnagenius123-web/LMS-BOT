# F2 — Timetable & Collection: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback.

## Demo-path units

### U29 — Timetable and course binding
- **Input artifacts:** F1 u-Saint session; a captured timetable response.
- **Paths:** `workers/collector/src/timetable.ts`.
- **Expected output:** `Timetable` and explicit `CourseBinding`s by term/section/source identity. The supplied weekly course pattern is a reference, not a hardcoded live timetable; exact period values and Canvas IDs come from capture. Same-name sections or missing IDs remain `unresolved`; no title-only binding.
- **Evidence:** architect — `Timetable`/`CourseBinding` types in `packages/contracts/` first; red — duplicate-title fixture binding to a course (must not happen); green — fixture stays unresolved, normal fixture binds; readback — stored normalized meetings open their original capture; a synthetic run is labeled synthetic.
- **Blast radius / ledger:** consumers are U30/U31 and F4 occurrences; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes on the built artifact, including the unresolved duplicate-title case.

### U30 — Complete body-bearing course inventory
- **Input artifacts:** a bound course target (U29); a service session (F1).
- **Paths:** `workers/collector/src/canvas-source.ts`, implementing the shared `CollectionPort`.
- **Expected output:** observed read routes first, browser fallback only where necessary; pagination followed to completion; changed item bodies retrieved, not just titles; item ID, revision/update time, body hash, and source location preserved. Login HTML, failed pagination, or a missing body yields awaiting-auth/failed/incomplete — never an empty successful course. The cookie/API matrix remains observation-backed; no invented endpoints.
- **Evidence:** architect — `CollectionPort` and `RawItem` types first; red — a fixture whose second page is missing being reported complete (must not happen); green — incomplete fixture reports incomplete, complete fixture stores bodies; readback — a stored `RawItem` opens its fetched body.
- **Blast radius / ledger:** consumers are U31 and all downstream features; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes, and the incomplete-fixture case is visibly incomplete.

### U31 — Deterministic fan-out and join
- **Input artifacts:** U29's frozen target-course set; U30's collection port.
- **Paths:** `packages/core/src/collection.ts`; `plugins/lms-watch` graph; sync-state persistence via storage ports.
- **Expected output:** per-course results and `Artifact<CollectionSnapshot>` persisted; `SourceSyncState` (cursor, seen-ID set) maintained; `DailyBudgetSnapshot` measures source-request units, separate from the shared model/STT dollar cap. A missing course result is failed/partial, not PASS. Normal `retry-failed` dispatches only failed courses and dedups by item ID + revision/body change. Auth continuation is explicit `mode: "resume-auth"` with named `resumeCourseKeys`, issued after verified takeover, resuming only awaiting-auth members of the same frozen set. No LLM planner participates in completion.
- **Evidence:** architect — snapshot/sync-state types first; red — a round with one failing course reported as full success (must not happen); green — partial reported, retry adds no duplicates; readback — one successful course retained while another fails; a separate awaiting-auth case remains unchanged until its verified continuation resumes that course.
- **Blast radius / ledger:** consumers are F3/F4 triggers and the roadmap state machine; `decisions.tsv` row required. BUILD_DRAFT names the likely split U31.1 fan-out/retry contract → U31.2 sync-state persistence if the diff exceeds the limit.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Completion predicate:** all three readback cases pass on the built artifact.

## Feature tasks beyond the demo path

### F2-T1 — Live course-binding recovery
- **Input artifacts:** observed u-Saint/Canvas bindings from the owner's workflow (live observation owned by grok's browser lane).
- **Paths:** capture fixtures under `tests/`; binding data produced by U29's capture path.
- **Expected output:** the `________` per-course Canvas ID blank replaced by observed bindings for the owner's actual courses, each with its capture provenance; unobserved courses stay blank.
- **Evidence:** readback — each binding opens its captured source; no binding rests on a title.
- **Blast radius / ledger:** U29/U30 live runs; `decisions.tsv` row required if code changes.
- **Est. changed lines:** `________`.
- **Completion predicate:** every real course either has an observed binding or is explicitly carried as still blank.
