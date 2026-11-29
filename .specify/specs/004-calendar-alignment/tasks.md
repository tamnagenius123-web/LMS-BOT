# F4 — Calendar & Alignment: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback. Unit-ID, **Predecessors**, **Command** (`command: ________` / `status: not-yet-defined`) and path-mapping conventions: see the field conventions in `001-account-access/tasks.md`.

## Demo-path units

### U43 — Source-linked notice and date candidates
- **Predecessors:** demo path — U39 (chain order), U30 bodies, B02.6 (BUILD_DRAFT §3–§4); full ledger — U28, U30 (PRODUCTION_PLAN §5).
- **Input artifacts:** collected notice bodies (F2) plus the relevant transcript and course/week evidence pack.
- **Paths:** `workers/digest/src/notice-digest.ts`.
- **Expected output:** `NoticeDigest` / `CalendarCandidate` with exact notice-revision or transcript time-span references. Classification at low effort; summary/date extraction at medium. Invalid JSON, an unsupported source reference, or an ambiguous relative date remains unresolved. A lecture utterance may produce a candidate, but this unit does **not** claim `video_only_as_of` — that requires U45's comparison coverage.
- **Evidence:** architect — digest/candidate types in `packages/contracts/` first; red — a candidate emitted without a source reference, or an appointment fabricated from "next time" (must not happen); green — a clear-date fixture yields a candidate carrying the original text; readback — the candidate opens its exact source revision/span.
- **Blast radius / ledger:** consumer is U44; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U43.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes, including the unresolved-relative-date case.

### U44 — Deterministic internal calendar apply
- **Predecessors:** demo path — U43, U29, B02.4 (BUILD_DRAFT §3–§4); full ledger — U16, U29, U43 (PRODUCTION_PLAN §5).
- **Input artifacts:** U43 candidates; U29 meeting occurrences.
- **Paths:** `workers/digest/src/calendar.ts`, using gateway/vault storage ports.
- **Expected output:** exact event identity and Asia/Seoul times resolved from supported evidence; upsert by stable event key; proposed/confirmed/cancelled/superseded states distinguished. Conflicting dates or an unmatched cancellation stay proposed. A changed notice supersedes the prior version rather than creating an unrelated duplicate. This is internal product data, not a proxy for any external submission.
- **Evidence:** architect — `CalendarEvent` type and event-key rule first; red — the same candidate applied twice creating two events (must not happen); green — one event after re-apply, supersession recorded for a changed notice; readback — query the event, open its source and exact class occurrence, re-run the candidate and observe one event.
- **Blast radius / ledger:** consumers are calendar views and F5 evidence links; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U44.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes on the built artifact.

## Feature tasks beyond the demo path

### U45 — Lecture-announcement comparison (video-only tagging)
- **Predecessors:** U31, U39, U43 (PRODUCTION_PLAN §5).
- **Input artifacts:** transcript utterance anchors (F3); a scoped, timestamped announcement snapshot from F2 whose completeness is known.
- **Paths:** `plugins/lecture-announcement-detect/graph.ts` (PRODUCTION_PLAN §5; `plugins/<id>/` per DESIGN §2); snapshot access via collection artifacts.
- **Expected output:** per utterance, a `LectureNoticeComparison` of `matched`, `video_only_as_of` (with the snapshot's as-of time), or `comparison_pending` when the snapshot is incomplete. A later written announcement reconciles an earlier video-only tag and its event instead of duplicating it. Medium-effort calls traverse the single paid broker (F4-R12).
- **Evidence:** architect — comparison type first; red — a video-only tag emitted over an incomplete snapshot (must not happen); green — complete-snapshot fixture tags correctly; readback — incomplete notice coverage prevents the exclusive-source tag (PRODUCTION_PLAN §5 U45), and the reconciliation case updates the earlier tag.
- **Blast radius / ledger:** consumers are calendar views and F5; `decisions.tsv` row required. (BUILD_DRAFT §4 U43 references this unit.)
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U45.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** all three fixture outcomes (`matched`, `video_only_as_of`, `comparison_pending`) read back correctly (F4-R4, F4-R5).

### U40 — Offline upload and course attribution
- **Predecessors:** U15, U39 (PRODUCTION_PLAN §5).
- **Input artifacts:** a recording file uploaded by the user; the selected course and meeting occurrence (U29). Accepted upload formats and size limit are `________` (spec.md gap).
- **Paths:** ledger `src/workers/media/offline-upload.ts` → `workers/media/src/offline-upload.ts` (the media Worker keeps its name in the repo layout — BUILD_DRAFT §2; filename is a mapping); upload control in `apps/web/`.
- **Expected output:** F4-R11's entry point: an attributed recording artifact that cannot exist without a selected course/meeting, preserving the original audio (DESIGN §8). It enters F3's transcription path as a local file — validated by ffprobe, then U37 → U38 → U39 (ORIGINALS_FIELDS §4 `--file` start; `003-lecture-review/plan.md` entry states) — with no online-video session and no U35/U36 resolution/download. A replayed upload creates no second artifact (dedup key `________` — fixed by the architect step).
- **Evidence:** architect — attributed-recording type first; red — a recording entering mapping with no course/meeting selected, or a replayed upload creating a duplicate (must not happen); green — a fixture upload is attributed and handed to transcription; readback — offline input works without an online-video session, and a replay deduplicates (PRODUCTION_PLAN §5 U40).
- **Blast radius / ledger:** consumers are U47 and U48; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U40.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** the attributed artifact re-opens with its course/meeting and original audio, and both red cases are rejected (F4-R11).

### U46 — Material edition / page anchors
- **Predecessors:** U15, U32 (PRODUCTION_PLAN §5).
- **Input artifacts:** collected course materials (material-type `RawItem`s and attachments from U30/U32, `002`).
- **Paths:** ledger `src/workers/knowledge/materials.ts` → repo folder `packages/vault/` (storage and SQLite index adapters — BUILD_DRAFT §2); exact filename `________`.
- **Expected output:** the material anchor store U47 consumes: each anchor names edition, page and block (DESIGN §4 `MappingResult`) and references the exact material revision it was cut from. The block-segmentation rule is `________` (spec.md gap).
- **Evidence:** architect — anchor type in `packages/contracts/` first; red — an anchor that loses its edition, or that changes identity after a projection rebuild (must not happen); green — a fixture document yields stable anchors; readback — anchors survive a projection rebuild and preserve their edition (PRODUCTION_PLAN §5 U46).
- **Blast radius / ledger:** consumer is U47; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U46.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** after a rebuild from vault objects the same anchors resolve to the same edition/page/block.

### U47 — Offline transcript-to-material 1:1 alignment
- **Predecessors:** U28, U39, U46 (PRODUCTION_PLAN §5). Its inputs are produced by U40 (recording) and U46 (anchors).
- **Input artifacts:** U40's attributed recording, transcribed through U37 → U38 → U39; U46's edition/page/block anchors.
- **Paths:** `plugins/offline-mapping/graph.ts` (PRODUCTION_PLAN §5; `plugins/<id>/` per DESIGN §2); anchor reads via the storage ports.
- **Expected output:** a `MappingResult` per transcript span: one accepted primary anchor, retained alternatives/repeats, or an explicit unresolved state; lecturer speech, material-derived explanation, proposed STT corrections, and suspected textbook typos kept separate. High-effort calls traverse the single paid broker (F4-R12).
- **Evidence:** architect — `MappingResult` type first; red — a span force-matched despite no defensible anchor (must not happen); green — a fixture lecture maps span-by-span with attribution labels distinct; readback — each span has one primary anchor or is unresolved, with candidates retained (PRODUCTION_PLAN §5 U47).
- **Blast radius / ledger:** consumers are U48 and F5 (evidence packs); `decisions.tsv` row required. (BUILD_DRAFT §4 U49 references this unit.)
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U47.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** the fixture readback holds for every span, including the unresolved-span case (F4-R6, F4-R7, F4-R8).

### U48 — Correction / alignment review surface
- **Predecessors:** U40, U47 (PRODUCTION_PLAN §5).
- **Input artifacts:** U47's `MappingResult`s; the raw transcript with its separate correction proposals (DESIGN §4 `Transcript`); the anchored material text.
- **Paths:** ledger `src/workers/web/ui/alignment-review.tsx` → repo folder `apps/web/` (BUILD_DRAFT §2; filename is a mapping).
- **Expected output:** F4-R13's review surface: per span, the original speech, the suggested STT correction, the suspected textbook typo and the material text are shown as visibly different things, with the primary anchor, its alternatives and unresolved spans inspectable. The surface displays proposals; it rewrites neither the raw transcript nor the material.
- **Evidence:** architect — review view-data types first; red — a suggested edit rendered as the original speech, or a suspected typo applied to the material text (must not happen); green — a fixture mapping renders the four kinds distinctly; readback — original speech, suggested edits and material text differ visibly (PRODUCTION_PLAN §5 U48).
- **Blast radius / ledger:** web surface; consumer is the full U61 trace; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U48.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** each attribution kind is distinguishable in the fixture rendering, and an unresolved span is shown as unresolved (F4-R13).

### U52 — Calendar view (calendar half of ledger unit U52)
- **Predecessors:** U17, U44 (PRODUCTION_PLAN §5). The ledger's U52 covers the calendar and the graph view together; the graph half is carded in `005-study-pages/tasks.md`. Building them as two children is a proposed split at a behavior boundary (free zone, PRODUCTION_PLAN §1.1), not a ledger entry.
- **Input artifacts:** `CalendarEvent`s (U44) with their source revisions and exact occurrences; `Timetable` occurrences (U29).
- **Paths:** ledger `src/workers/web/ui/calendar.tsx` → repo folder `apps/web/` (the Claude-owned calendar surface — BUILD_DRAFT §2; filename is a mapping).
- **Expected output:** the calendar F4-R1/F4-R2 are displayed on: deadlines, exams and submission schedules as events; a cancelled class shown on its exact occurrence with the original timetable still visible; proposed/confirmed/cancelled/superseded states distinguishable; every event opens its source evidence.
- **Evidence:** architect — calendar view-data types first; red — a proposed event rendered as confirmed, or an event that opens no source (must not happen); green — a fixture calendar renders the four states; readback — events open their source evidence (PRODUCTION_PLAN §5 U52).
- **Blast radius / ledger:** web surface only; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U52.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** every event in the fixture opens its source revision and occurrence, and the cancelled occurrence is the only one marked cancelled.
