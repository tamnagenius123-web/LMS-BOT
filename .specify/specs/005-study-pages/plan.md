# F5 — Study Pages: Plan

## Mapping onto the design

DESIGN owner `lms-knowledge` (pages, publication, progress, graph projection) maps to `workers/study/` plus `packages/vault/` storage in the repo layout; generation calls go through the single paid broker in `packages/providers/` (B02.6). The web surface is Claude's `apps/web` integration (BUILD_DRAFT U51).

| Piece | Repo location | Contract |
|---|---|---|
| Page builder (`study-page-builder` plugin) | `workers/study/src/build-page.ts` | Evidence pack → `StudyPageDraft` (content + source map + integrity results); high effort for outline/final assembly, medium for bounded unit writers (DESIGN §7.2; REFERENCE_SUPPLEMENT via BUILD_DRAFT U49) |
| Publication | `workers/study/src/publish.ts` | Exact-revision publish through the vault head/index protocol (DESIGN §4.1): commit = head-pointer advancement; SQLite projection rebuildable |
| Progress | `packages/vault/src/progress.ts` | `page_progress` in SQLite by tenant/page/stable unit/item ID; header total computed from the current page structure |
| Graph view | `apps/web/` (ledger `src/workers/web/ui/graph.tsx`, graph half of U52) over the `nodes`/`edges` projection materialized by U17 (`002-timetable-collection`) | Nodes open actual artifacts/units; edge provenance (observed/inferred/confirmed) displayed |
| Integrity validator | `workers/study/` (ledger `plugins/study-page-builder/validate.ts`, U50) | `StudyPageDraft` → integrity report; broken anchors and missing required units fail |

## Entry / output states

- **Entry:** a course/week `EvidencePack` (DESIGN §4.2) of selected original items/transcripts with their digest/calendar links, all revision-pinned; for publication, a valid draft plus user confirmation bound to that exact revision.
- **Output:** `StudyPageDraft` (failed/draft on any integrity violation), published page artifacts, progress records.
- **Faults:** absent evidence reference, missing unit/chunk, invented professor attribution, invalid marker use → the result stays failed/draft (BUILD_DRAFT U49).

## Failure and recovery

| Failure | Behavior | Recovery |
|---|---|---|
| Evidence reference missing or a unit/chunk absent | Draft marked failed; nothing publishes | Regenerate from a corrected pack |
| Marker rule violated (type/count/no-source) | Integrity failure on the draft | Regenerate the offending unit; markers are never hand-patched into compliance |
| Confirmation refers to a stale revision | Publish refused | User re-confirms the current draft |
| Cross-tenant progress access | Denied at the storage boundary | None — denied by design |
| Projection trails the committed head | Readers see `indexing` (DESIGN §4.1) | Projection rebuild from vault objects/manifests |

## Decisions, reasons, disconfirmation

| Decision | Reason | Disconfirming evidence |
|---|---|---|
| Confirm-then-publish on the exact revision (F5-R8) | SPEC §3's inference from the manual workflow; hash binding prevents approval of one draft from authorizing a later edit (DESIGN §8) | The owner requests automatic publication → remove the gate per SPEC §3 |
| Progress in server SQLite for the demo (F5-R9) | DESIGN §4.1/BUILD_DRAFT U51 resolution of the recorded source conflict; the service runs server-side per SPEC §6 decision 2 | The owner rules for the skill's browser-storage reading → progress moves client-side and the shared-export rule is re-derived |
| Page format is not redesigned here | SPEC §4 F5 names the skill as the format authority; DESIGN §8 does not invent a substitute | The skill original, once seeded, contradicts a value in ORIGINALS_FIELDS §5 → the original wins and this spec is corrected |

## Dependencies

- F2–F4 supply the evidence (items, transcripts, mapping, calendar links). B02.4 (storage/publication adapters) and B02.6 (paid broker) are enabling units.
- Beyond the demo path (PRODUCTION_PLAN §5 ledger IDs): **U52** graph view (predecessors U17, U44 — the projection it reads is produced by U17, not by this feature) and **U50** full integrity checks (predecessors U49, Source).
- Demo-path units: **U49** (one source-faithful study draft) and **U51** (publish + progress) — demo units 13–14 of 14. The minimal integrity checks of the wider U50 backlog are folded into U49; U51's likely splits are U51.1 exact-revision publication → U51.2 SQLite progress → U51.3 frontend reload/readback (BUILD_DRAFT §3).

## Readback plan

- U49 readback: open the draft on desktop and mobile, inspect source links, compare expected vs actual counts (chunks, self-test items, checkpoints).
- U51 readback: publish, mark one item read, reload and re-query the server — header and item state agree; the static shared export shows no progress and carries the notice.
- No transcript/material 1:1 alignment is claimed by this feature without U47 (F4).
