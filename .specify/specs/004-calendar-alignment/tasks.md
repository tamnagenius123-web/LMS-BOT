# F4 — Calendar & Alignment: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback.

## Demo-path units

### U43 — Source-linked notice and date candidates
- **Input artifacts:** collected notice bodies (F2) plus the relevant transcript and course/week evidence pack.
- **Paths:** `workers/digest/src/notice-digest.ts`.
- **Expected output:** `NoticeDigest` / `CalendarCandidate` with exact notice-revision or transcript time-span references. Classification at low effort; summary/date extraction at medium. Invalid JSON, an unsupported source reference, or an ambiguous relative date remains unresolved. A lecture utterance may produce a candidate, but this unit does **not** claim `video_only_as_of` — that requires U45's comparison coverage.
- **Evidence:** architect — digest/candidate types in `packages/contracts/` first; red — a candidate emitted without a source reference, or an appointment fabricated from "next time" (must not happen); green — a clear-date fixture yields a candidate carrying the original text; readback — the candidate opens its exact source revision/span.
- **Blast radius / ledger:** consumer is U44; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes, including the unresolved-relative-date case.

### U44 — Deterministic internal calendar apply
- **Input artifacts:** U43 candidates; U29 meeting occurrences.
- **Paths:** `workers/digest/src/calendar.ts`, using gateway/vault storage ports.
- **Expected output:** exact event identity and Asia/Seoul times resolved from supported evidence; upsert by stable event key; proposed/confirmed/cancelled/superseded states distinguished. Conflicting dates or an unmatched cancellation stay proposed. A changed notice supersedes the prior version rather than creating an unrelated duplicate. This is internal product data, not a proxy for any external submission.
- **Evidence:** architect — `CalendarEvent` type and event-key rule first; red — the same candidate applied twice creating two events (must not happen); green — one event after re-apply, supersession recorded for a changed notice; readback — query the event, open its source and exact class occurrence, re-run the candidate and observe one event.
- **Blast radius / ledger:** consumers are calendar views and F5 evidence links; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes on the built artifact.

## Feature tasks beyond the demo path

### U45 — Lecture-announcement comparison (video-only tagging)
- **Input artifacts:** transcript utterance anchors (F3); a scoped, timestamped announcement snapshot from F2 whose completeness is known.
- **Paths:** `lecture-announcement-detect` plugin (DESIGN §3.1); snapshot access via collection artifacts.
- **Expected output:** per utterance, a `LectureNoticeComparison` of `matched`, `video_only_as_of` (with the snapshot's as-of time), or `comparison_pending` when the snapshot is incomplete. A later written announcement reconciles an earlier video-only tag and its event instead of duplicating it.
- **Evidence:** architect — comparison type first; red — a video-only tag emitted over an incomplete snapshot (must not happen); green/readback — complete-snapshot fixture tags correctly; incomplete-snapshot fixture returns `comparison_pending`; the reconciliation case updates the earlier tag.
- **Blast radius / ledger:** consumers are calendar views and F5; `decisions.tsv` row required. (Unit ID U45 is the production-ledger ID referenced by BUILD_DRAFT U43.)
- **Est. changed lines:** `________`.
- **Completion predicate:** all three fixture outcomes read back correctly.

### U47 — Offline transcript-to-material 1:1 alignment
- **Input artifacts:** an explicitly uploaded recording with course/meeting selection (F4-R11), transcribed via F3's path; the course materials with edition/page/block anchors.
- **Paths:** `offline-mapping` plugin (DESIGN §3.1); material anchor store via knowledge storage ports.
- **Expected output:** a `MappingResult` per transcript span: one accepted primary anchor, retained alternatives/repeats, or an explicit unresolved state; lecturer speech, material-derived explanation, proposed STT corrections, and suspected textbook typos kept separate. High-effort calls traverse the single paid broker.
- **Evidence:** architect — `MappingResult` type first; red — a span force-matched despite no defensible anchor (must not happen); green/readback — a fixture lecture maps span-by-span with attribution labels distinct, and an unmapped span reads as unresolved.
- **Blast radius / ledger:** consumer is F5 (evidence packs); `decisions.tsv` row required. (Unit ID U47 is the production-ledger ID referenced by BUILD_DRAFT U49.)
- **Est. changed lines:** `________`.
- **Completion predicate:** fixture readback passes, including the unresolved-span case.
