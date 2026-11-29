# F4 — Calendar & Alignment: Plan

## Mapping onto the design

DESIGN owners `lms-knowledge` (calendar) and `lms-models` (generation) map to `workers/digest/` and `packages/providers/` in the repo layout; alignment consumes F3's transcripts through the same evidence-pack mechanism as F5 (DESIGN §4.2).

| Piece | Repo location | Contract |
|---|---|---|
| Notice digest | `workers/digest/src/notice-digest.ts` (`notice-digest` plugin) | Notice bodies → `NoticeDigest`, `CalendarCandidate`; low-effort classification, medium-effort summary/date extraction (DESIGN §7.2) |
| Calendar apply | `workers/digest/src/calendar.ts`, via gateway/vault storage ports | Candidates + meeting occurrences → `CalendarEvent` (stable semantic key; proposed/confirmed/cancelled/superseded) |
| Video-only comparison | `lecture-announcement-detect` plugin (DESIGN §3.1) | Transcript + notice snapshot → `LectureNoticeComparison`; medium effort; completeness is a code gate, not a model judgment |
| Offline alignment | `offline-mapping` plugin (DESIGN §3.1) | Transcript + material anchors → `MappingResult`; high effort (DESIGN §7.2) |

## Entry / output states

- **Entry:** collected notice bodies with exact revisions (F2); transcripts with timestamp indexes (F3); meeting occurrences (F2/U29); for comparison, a scoped, timestamped announcement snapshot whose completeness is known.
- **Output:** `CalendarCandidate` (proposed until validated), `CalendarEvent` (confirmed/proposed/cancelled/superseded), `LectureNoticeComparison` (`matched` / `video_only_as_of` / `comparison_pending`), `MappingResult` (primary anchor, alternatives, or unresolved per span).

## Failure and recovery

| Failure | Behavior | Recovery |
|---|---|---|
| Invalid model JSON / unsupported source reference | Candidate stays unresolved; nothing is applied | Bounded same-effort correction per DESIGN §7.3, else stays a proposal |
| Ambiguous relative date | Remains a proposal with the original text | A later, resolvable source may supersede it |
| Conflicting dates or unmatched cancellation | Stays proposed; no forced apply | Source reconciliation; the contradictory body wins over any summary |
| Incomplete notice snapshot | Comparison returns `comparison_pending` | Re-run after collection completes; a later written notice reconciles the earlier tag |
| Span with no defensible material anchor | `unresolved` state on that span | None — an honest gap, never a forced match |

## Decisions, reasons, disconfirmation

| Decision | Reason | Disconfirming evidence |
|---|---|---|
| "1:1" = one accepted primary anchor per transcript span (F4-R8) | DESIGN §8's estimated reading of the owner's term: inspectable correspondence without concealing gaps | Original mapping examples requiring a different unit (e.g. per-slide or per-minute) replace the shape |
| Explicit upload + course/meeting selection as the offline entry (F4-R11) | Observable association; does not assume background/mobile permissions (DESIGN §8) | Source evidence that the owner's workflow requires automatic upload → adopt it as the entry, keep the selection requirement |
| Video-only claims gated on snapshot completeness in code | A probabilistic match cannot certify absence (SPEC §5 boundary) | — (boundary decision) |

## Dependencies

- F2 (U29 occurrences, U30 bodies) and F3 (U39 transcripts) precede this feature. B02.6 supplies the paid broker/counter for digest and alignment calls.
- F5 consumes `MappingResult` and calendar links as evidence.
- Demo-path units: **U43** (notice/date candidates) and **U44** (calendar apply) — demo units 11–12 of 14. The full comparison (U45 in the production ledger, referenced by BUILD_DRAFT U43) and the 1:1 alignment unit (U47, referenced by BUILD_DRAFT U49) are beyond the demo path; U43 deliberately does not claim `video_only_as_of` without U45's comparison coverage.

## Readback plan

- U43 readback: a clear due date yields a candidate with its original text; an unresolvable relative date remains a proposal.
- U44 readback: query the event, open its source and exact class occurrence, re-run the same candidate and observe exactly one event.
- Comparison/alignment readbacks are fixture-based per the acceptance criteria in spec.md, with live semantics explicitly unclaimed.
