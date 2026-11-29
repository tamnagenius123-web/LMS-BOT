# F2 — Timetable & Collection: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback. Unit-ID, **Predecessors**, **Command** (`command: ________` / `status: not-yet-defined`) and path-mapping conventions: see the field conventions in `001-account-access/tasks.md`.

## Demo-path units

### U29 — Timetable and course binding
- **Predecessors:** demo path — U19 (BUILD_DRAFT §3–§4); full ledger — U19, Source (PRODUCTION_PLAN §5).
- **Input artifacts:** F1 u-Saint session; a captured timetable response.
- **Paths:** `workers/collector/src/timetable.ts`.
- **Expected output:** `Timetable` and explicit `CourseBinding`s by term/section/source identity. The supplied weekly course pattern is a reference, not a hardcoded live timetable; exact period values and Canvas IDs come from capture. Same-name sections or missing IDs remain `unresolved`; no title-only binding.
- **Evidence:** architect — `Timetable`/`CourseBinding` types in `packages/contracts/` first; red — duplicate-title fixture binding to a course (must not happen); green — fixture stays unresolved, normal fixture binds; readback — stored normalized meetings open their original capture; a synthetic run is labeled synthetic.
- **Blast radius / ledger:** consumers are U30/U31 and F4 occurrences; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U29.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes on the built artifact, including the unresolved duplicate-title case.

### U30 — Complete body-bearing course inventory
- **Predecessors:** demo path — U29 (bound course target), U19 (BUILD_DRAFT §3–§4); full ledger — U19, Source (PRODUCTION_PLAN §5).
- **Input artifacts:** a bound course target (U29); a service session (F1).
- **Paths:** `workers/collector/src/canvas-source.ts`, implementing the shared `CollectionPort`.
- **Expected output:** observed read routes first, browser fallback only where necessary; pagination followed to completion; changed item bodies retrieved, not just titles; item ID, revision/update time, body hash, and source location preserved. Login HTML, failed pagination, or a missing body yields awaiting-auth/failed/incomplete — never an empty successful course. The cookie/API matrix remains observation-backed; no invented endpoints.
- **Evidence:** architect — `CollectionPort` and `RawItem` types first; red — a fixture whose second page is missing being reported complete (must not happen); green — incomplete fixture reports incomplete, complete fixture stores bodies; readback — a stored `RawItem` opens its fetched body.
- **Blast radius / ledger:** consumers are U31 and all downstream features; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U30.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes, and the incomplete-fixture case is visibly incomplete.

### U31 — Deterministic fan-out and join
- **Predecessors:** demo path — U29, U30 (BUILD_DRAFT §3–§4); full ledger — U12, U29, U30 (PRODUCTION_PLAN §5).
- **Input artifacts:** U29's frozen target-course set; U30's collection port.
- **Paths:** `packages/core/src/collection.ts`; `plugins/lms-watch` graph; sync-state persistence via storage ports.
- **Expected output:** per-course results and `Artifact<CollectionSnapshot>` persisted; `SourceSyncState` (cursor, seen-ID set) maintained; `DailyBudgetSnapshot` measures source-request units, separate from the shared model/STT dollar cap. A missing course result is failed/partial, not PASS. Normal `retry-failed` dispatches only failed courses and dedups by item ID + revision/body change. Auth continuation is explicit `mode: "resume-auth"` with named `resumeCourseKeys`, issued after verified takeover, resuming only awaiting-auth members of the same frozen set. No LLM planner participates in completion.
- **Evidence:** architect — snapshot/sync-state types first; red — a round with one failing course reported as full success (must not happen); green — partial reported, retry adds no duplicates; readback — one successful course retained while another fails; a separate awaiting-auth case remains unchanged until its verified continuation resumes that course.
- **Blast radius / ledger:** consumers are F3/F4 triggers and the roadmap state machine; `decisions.tsv` row required. BUILD_DRAFT names the likely split U31.1 fan-out/retry contract → U31.2 sync-state persistence if the diff exceeds the limit.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U31.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** all three readback cases pass on the built artifact.

## Feature tasks beyond the demo path

### U17 — Markdown / link / graph materialization
- **Predecessors:** U16 (PRODUCTION_PLAN §5). The demo slice's minimal Markdown commit and SQLite projection come from B02.4 (BUILD_DRAFT §3); U17 is the full materialization.
- **Input artifacts:** committed `RawItem` / `CollectionSnapshot` revisions and their projection (U15/U16; B02.4).
- **Paths:** ledger `src/workers/knowledge/markdown.ts` → repo folder `packages/vault/` (R2 Markdown storage and SQLite index adapters — BUILD_DRAFT §2); exact filename `________`.
- **Expected output:** F2-R5's graph load: Markdown notes whose frontmatter carries IDs/revisions/provenance and whose links use stable artifact IDs (DESIGN §4.1), plus the `nodes`/`edges` projection whose edges record their source and observed/inferred/confirmed mark (DESIGN §4). No second graph database.
- **Evidence:** architect — node/edge projection types in `packages/contracts/` first; red — a reindex that loses or changes a node/evidence link (must not happen); green — a fixture set materializes notes and edges; readback — reindex reproduces the canonical node and evidence links (PRODUCTION_PLAN §5 U17).
- **Blast radius / ledger:** consumer is U52 (calendar view in `004`, graph view in `005`); `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U17.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** a rebuild from vault objects reproduces the same nodes and evidence links for the fixture set (F2-R5).

### U32 — Browser / attachment fallback
- **Predecessors:** U21, U30 (PRODUCTION_PLAN §5).
- **Input artifacts:** a module item the API route cannot reach (U30 marks it); a Canvas session (F1-R7).
- **Paths:** ledger `src/workers/ssu/attachments.ts` → repo folder `workers/collector/` (filename `attachments.ts` is a mapping).
- **Expected output:** F2-R11's routes: an attachment with no embed is opened as a top-level page through the Canvas API's `sessionless_launch` and downloaded from the file row; a Commons PDF original is fetched by the measured pattern (ORIGINALS_FIELDS §3). Each result is a material-type `RawItem` with its source location and content hash. The fallback is scoped and named per item; no endpoint or token is invented.
- **Evidence:** architect — fallback-plan and attachment result types first; red — an unreachable attachment reported as collected with no bytes, or a download attempted inside the module-item iframe (must not happen); green — the fixture item falls back and stores bytes; readback — the unsupported API segment falls back with source/hash readback (PRODUCTION_PLAN §5 U32).
- **Blast radius / ledger:** consumers are U46 (material anchors, `004`) and the ledger's U35; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U32.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** the stored attachment re-opens with a matching hash and its source location, and an unauthenticated Canvas response yields awaiting-auth, not content (F2-R3, F2-R11).

### F2-T1 — Live course-binding recovery (no ledger unit: this is the `Source` prerequisite of U29/U30)
- **Predecessors:** none in the ledger; it feeds U29/U30. Live observation is assigned to Grok's real-browser lane (BUILD_DRAFT §1, §5).
- **Input artifacts:** observed u-Saint/Canvas bindings from the owner's workflow.
- **Paths:** capture fixtures under `tests/` (exact fixture path `________`); binding data produced by U29's capture path (`workers/collector/src/timetable.ts`).
- **Expected output:** the `________` per-course Canvas ID blank replaced by observed bindings for the owner's actual courses, each with its capture provenance; unobserved courses stay blank.
- **Evidence:** readback — each binding opens its captured source; no binding rests on a title.
- **Blast radius / ledger:** U29/U30 live runs; `decisions.tsv` row required if code changes.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` (an observation task; N/A for red/green — it changes data, not behavior).
- **Completion predicate:** every real course either has an observed binding or is explicitly carried as still blank.
