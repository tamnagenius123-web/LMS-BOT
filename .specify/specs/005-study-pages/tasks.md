# F5 — Study Pages: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback. Unit-ID, **Predecessors**, **Command** (`command: ________` / `status: not-yet-defined`) and path-mapping conventions: see the field conventions in `001-account-access/tasks.md`.

## Demo-path units

### U49 — One source-faithful study draft
- **Predecessors:** demo path — U44 (chain order), B02.6 (BUILD_DRAFT §3–§4); full ledger — U28, U42, U43, U45, U47, Source — these do not re-expand the demo subset (BUILD_DRAFT §5) (PRODUCTION_PLAN §5).
- **Input artifacts:** a course/week `EvidencePack` containing selected original items/transcripts and their derived digest/calendar links.
- **Paths:** `workers/study/src/build-page.ts`.
- **Expected output:** a `StudyPageDraft` preserving the source unit order (header → cue → body stream → summary → read check) with stable unit IDs and source locators; professor quotations verbatim and distinguished from generated interpretation; the dale-ui fonts/tokens/layout and marker meanings applied; markers absent where the professor core-sentence/emphasis list is absent — never invented. Input chunks, self-test items, and checkpoints reconciled against the output's actual expected counts (historic source examples are not this demo's counts). High effort for outline/final assembly, medium for bounded unit writers; all calls traverse the single paid broker. The minimal integrity checks of the U50 backlog are folded into this unit. No 1:1 alignment is claimed without U47.
- **Evidence:** architect — `StudyPageDraft` and integrity-result types first; red — a draft with an invented emphasis marker or a paraphrased quotation passing (must not happen); green — a fixture pack yields a compliant draft with reconciled counts; readback — open the draft on desktop and mobile, inspect source links, compare expected/actual counts.
- **Blast radius / ledger:** consumers are U51 and the web surface; `decisions.tsv` row required. BUILD_DRAFT names the likely splits U49.1 evidence-to-unit draft → U49.2 integrity/marker rules → U49.3 rendering integration.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U49.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes, including the no-emphasis-list case producing no emphasis markers.

### U51 — Publish the reviewed page and persist progress
- **Predecessors:** demo path — U49, B02.4 (BUILD_DRAFT §3–§4); full ledger — U50 — the minimal U50 checks are folded into U49 (BUILD_DRAFT §4 U49) (PRODUCTION_PLAN §5).
- **Input artifacts:** U49's valid draft; user confirmation bound to that exact revision.
- **Paths:** `workers/study/src/publish.ts`; `packages/vault/src/progress.ts`; `apps/web` integration.
- **Expected output:** page artifacts published through the vault head/index protocol; read checks, self-test checks, and checkpoint checks stored in SQLite by tenant/page/stable unit/item ID; the displayed total computed from the current page structure. A stale draft confirmation cannot publish a later edit; another user cannot read or change progress. A static shared export contains no saved progress and tells the user progress will not travel. (This is the design's resolution of the ORIGINALS_FIELDS §5 storage conflict.)
- **Evidence:** architect — publish/progress types first; red — publishing with a stale confirmation, or cross-tenant progress access (must not happen); green — valid confirmation publishes; readback — publish, mark one item read, reload and re-query the server: the header and item state agree; the shared export is inspected for absent progress and the notice.
- **Blast radius / ledger:** consumers are the web surface and every published page; `decisions.tsv` row required. BUILD_DRAFT names the likely splits U51.1 exact-revision publication → U51.2 SQLite progress → U51.3 frontend reload/readback.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U51.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** all readback cases pass on the built artifact.

## Feature tasks beyond the demo path

### U52 — Graph view over published artifacts (graph half of ledger unit U52; alias: F5-T1)
- **Predecessors:** U17, U44 (PRODUCTION_PLAN §5). U17 (`002-timetable-collection/tasks.md`) produces the `nodes`/`edges` projection this view reads. The calendar half of U52 is carded in `004-calendar-alignment/tasks.md`; the two-child split is a proposed free-zone decomposition (PRODUCTION_PLAN §1.1), not a ledger entry.
- **Input artifacts:** published pages and artifacts with their graph projection (`nodes`/`edges` with provenance marks) from U17.
- **Paths:** ledger `src/workers/web/ui/graph.tsx` → repo folder `apps/web/` (BUILD_DRAFT §2; filename is a mapping); projection read via the knowledge storage ports in `packages/vault/`.
- **Expected output:** a graph view whose nodes open the actual source artifact or study unit; observed/inferred/confirmed edges visually distinguished; a model-proposed concept link is visibly inferred.
- **Evidence:** architect — view data types first; red — a node resolving to nothing, or an inferred edge rendered as observed (must not happen); green — a fixture graph renders with edge labels matching provenance; readback — nodes open their source evidence (PRODUCTION_PLAN §5 U52).
- **Blast radius / ledger:** web surface only; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U52.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** every node in a fixture graph resolves to a real revision or study unit, and edge labels match their provenance (F5-R11).

### U50 — Page integrity checks (alias: F5-T2)
- **Predecessors:** U49, Source (PRODUCTION_PLAN §5).
- **Input artifacts:** a `StudyPageDraft` with U49's folded-in minimal checks; the study-page-builder conventions (ORIGINALS_FIELDS §5).
- **Paths:** ledger `plugins/study-page-builder/validate.ts`; in the repo layout the page builder is `workers/study/src/build-page.ts` (BUILD_DRAFT §4 U49), so the validator lives in `workers/study/` (exact filename `________`).
- **Expected output:** the integrity report beyond U49's minimal checks: broken source anchors and missing required units fail validation; chunk, self-test and checkpoint counts are reconciled (F5-R7); anything not verified is reported as a limitation.
- **Evidence:** architect — integrity-report type first; red — a draft with a broken anchor or a missing required unit passing (must not happen); green — a compliant fixture draft passes with recorded counts; readback — broken anchors and missing required units fail validation (PRODUCTION_PLAN §5 U50).
- **Blast radius / ledger:** draft pipeline; consumer is U51 in the full ledger; `decisions.tsv` row required. Not part of the demo path and not blocking it (BUILD_DRAFT §4 U49).
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U50.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** both red fixtures fail validation and the report records expected vs actual counts.
