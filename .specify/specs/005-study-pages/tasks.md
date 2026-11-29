# F5 — Study Pages: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback.

## Demo-path units

### U49 — One source-faithful study draft
- **Input artifacts:** a course/week `EvidencePack` containing selected original items/transcripts and their derived digest/calendar links.
- **Paths:** `workers/study/src/build-page.ts`.
- **Expected output:** a `StudyPageDraft` preserving the source unit order (header → cue → body stream → summary → read check) with stable unit IDs and source locators; professor quotations verbatim and distinguished from generated interpretation; the dale-ui fonts/tokens/layout and marker meanings applied; markers absent where the professor core-sentence/emphasis list is absent — never invented. Input chunks, self-test items, and checkpoints reconciled against the output's actual expected counts (historic source examples are not this demo's counts). High effort for outline/final assembly, medium for bounded unit writers; all calls traverse the single paid broker. The minimal integrity checks of the U50 backlog are folded into this unit. No 1:1 alignment is claimed without U47.
- **Evidence:** architect — `StudyPageDraft` and integrity-result types first; red — a draft with an invented emphasis marker or a paraphrased quotation passing (must not happen); green — a fixture pack yields a compliant draft with reconciled counts; readback — open the draft on desktop and mobile, inspect source links, compare expected/actual counts.
- **Blast radius / ledger:** consumers are U51 and the web surface; `decisions.tsv` row required. BUILD_DRAFT names the likely splits U49.1 evidence-to-unit draft → U49.2 integrity/marker rules → U49.3 rendering integration.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Completion predicate:** readback passes, including the no-emphasis-list case producing no emphasis markers.

### U51 — Publish the reviewed page and persist progress
- **Input artifacts:** U49's valid draft; user confirmation bound to that exact revision.
- **Paths:** `workers/study/src/publish.ts`; `packages/vault/src/progress.ts`; `apps/web` integration.
- **Expected output:** page artifacts published through the vault head/index protocol; read checks, self-test checks, and checkpoint checks stored in SQLite by tenant/page/stable unit/item ID; the displayed total computed from the current page structure. A stale draft confirmation cannot publish a later edit; another user cannot read or change progress. A static shared export contains no saved progress and tells the user progress will not travel. (This is the design's resolution of the ORIGINALS_FIELDS §5 storage conflict.)
- **Evidence:** architect — publish/progress types first; red — publishing with a stale confirmation, or cross-tenant progress access (must not happen); green — valid confirmation publishes; readback — publish, mark one item read, reload and re-query the server: the header and item state agree; the shared export is inspected for absent progress and the notice.
- **Blast radius / ledger:** consumers are the web surface and every published page; `decisions.tsv` row required. BUILD_DRAFT names the likely splits U51.1 exact-revision publication → U51.2 SQLite progress → U51.3 frontend reload/readback.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Completion predicate:** all readback cases pass on the built artifact.

## Feature tasks beyond the demo path

### F5-T1 — Graph view over published artifacts
- **Input artifacts:** published pages and artifacts with their graph projection (`nodes`/`edges` with provenance marks).
- **Paths:** `apps/web/` (view); projection read via knowledge storage ports.
- **Expected output:** a graph view whose nodes open the actual source artifact or study unit; observed/inferred/confirmed edges visually distinguished; a model-proposed concept link is visibly inferred.
- **Evidence:** architect — view data types first; red — a node resolving to nothing, or an inferred edge rendered as observed (must not happen); green/readback — every node in a fixture graph resolves to a real revision, and edge labels match their provenance.
- **Blast radius / ledger:** web surface only; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Completion predicate:** fixture readback passes.

### F5-T2 — Full integrity backlog (U50 scope)
- **Input artifacts:** U49's folded-in minimal checks.
- **Paths:** `workers/study/` (extension).
- **Expected output:** the remaining U50 integrity backlog from the production ledger, beyond the minimal checks U49 already performs.
- **Evidence:** architect/red/green/readback scoped to the added checks.
- **Blast radius / ledger:** draft pipeline; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Completion predicate:** `________` — to be fixed when the U50 card is pulled from the production ledger; not part of the demo path and not blocking it.
