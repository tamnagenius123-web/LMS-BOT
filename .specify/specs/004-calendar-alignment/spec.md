# F4 — Calendar & Alignment (공지·캘린더·온오프라인 맵핑)

- **Directory:** `.specify/specs/004-calendar-alignment/`
- **Status:** specification only. Nothing in this directory claims implementation or live verification.
- **Primary sources:** `docs/spec/SPEC_DRAFT_v2.md` §1 item 4, §4 F4, §2, §5; `docs/design/DESIGN.md` §3.1 (`notice-digest`, `lecture-announcement-detect`, `offline-mapping`), §7.4, §8; `docs/design/ORIGINALS_FIELDS.md` §6 (timetable/occurrences).
- **Labels:** Said = explicit owner statement/decision; Implied = necessary consequence of supplied context; Inferred = estimate, with basis and overturn condition.

## Requirements

| ID | Requirement | Source | Label | Observable result | Negative case |
|---|---|---|---|---|---|
| F4-R1 | Notice contents are summarized and organized into the service's own calendar: assignment deadlines, exams, submission schedules. | SPEC §1.4; §4 F4 | Said | `CalendarCandidate`s carrying source spans, event kind, the original date expression, and a resolved or candidate time. | A calendar entry with no source span → fail. |
| F4-R2 | A class that is cancelled on a given day is shown as cancelled for that day's session. | SPEC §1.4; §4 F4 | Said | The exact meeting occurrence carries the cancelled state; the original timetable is preserved. | A cancellation applied to the whole course instead of the exact occurrence → fail. |
| F4-R3 | Judgments such as new/cancelled are made from the notice body, never from the title alone. | SPEC §2 (listed there under Implied); SPEC §4 F2 via F2-R4; AGENTS.md domain invariant | Implied — SPEC §2 states it as a premise of the manual workflow, not a §1 owner statement; the AGENTS.md domain invariant makes it binding regardless of label | Every judgment references the fetched body revision it was made from. | A title-only cancellation → fail. |
| F4-R4 | Announcement-like utterances in lecture transcripts are detected, compared against the LMS notice snapshot, and tagged when they appear only in the video. | SPEC §1.4; §4 F4 | Said | A `LectureNoticeComparison` per utterance anchor with `matched`, `video_only_as_of`, or `comparison_pending`. | — |
| F4-R5 | The video-only tag means "not found in that captured snapshot as of this time" — never universal absence. If collection was incomplete (failed pagination/body fetch), the result is `comparison_pending`, and a later written notice reconciles the earlier tag instead of duplicating the event. | DESIGN §8 | Implied — the semantics that keep F4-R4 honest | An incomplete-snapshot comparison emits `comparison_pending` only. | A video-only claim over an incomplete snapshot → fail. |
| F4-R6 | Offline lecture recordings are transcribed and mapped 1:1 to the course materials: which unit and which part was being taught is identified, and suspected transcription misrecognitions and suspected textbook typos are flagged. | SPEC §1.4; §4 F4 | Said | A `MappingResult` per transcript span: primary material anchor (edition/page/block), alternatives, or an explicit unresolved state. | A forced match over a genuine gap → fail. |
| F4-R7 | Professor-speech segments and material-based segments are distinguished and labeled in the mapping output. | SPEC §4 F4; DESIGN §8 | Said | Each span carries its attribution (lecturer speech / material-derived / proposed STT correction / suspected textbook typo kept separate). | A generated explanation presented as professor speech → fail. |
| F4-R8 | "1:1" is read as: the reader can inspect the correspondence between a lecture span and the material being taught — implemented as one accepted primary anchor per transcript span, with alternatives, repeats (a span returning to the same page), and unresolved spans retained. | DESIGN §8 (estimated intent of the owner's term "1:1") | Inferred — an estimate, not a redefinition. Overturned by original examples requiring a different mapping unit. | Mapping output follows the one-primary-anchor shape. | — |
| F4-R9 | The model proposes candidates; code validates local time (Asia/Seoul), source anchors, course, and occurrence. Unambiguous candidates may update the internal calendar under the user's sync setting; ambiguous dates and conflicts remain proposals. A generated summary never overrules a contradictory source body. | DESIGN §8; SPEC §5 | Implied | An ambiguous relative date ("next time") stays a proposal with its original text, not a fabricated appointment. | A resolved appointment from an unresolvable date expression → fail. |
| F4-R10 | A changed notice supersedes the prior event revision rather than creating an unrelated duplicate; re-applying the same candidate produces one event. | DESIGN §8; BUILD_DRAFT U44 | Implied | Re-running the same candidate yields exactly one event, whose source chain shows the supersession. | Duplicate events from one candidate → fail. |
| F4-R11 | Offline input begins with an explicit upload plus course/meeting selection, giving an observable association for the recording. | DESIGN §8 | Inferred — design decision; SPEC §3 separately infers mobile recording → automatic upload as the owner's existing habit. The explicit-upload form is what the design specifies for the product; automatic upload remains a free zone if source evidence calls for it. | An uploaded recording cannot enter mapping without a selected course/meeting (task U40). | — |
| F4-R12 | Paid digest, comparison, and alignment calls are admitted under the shared per-user daily cap and metered as defined in F3-R15; every dispatch passes the audited action gate of F1-R13. Neither is redefined here. | SPEC §5 ("전사·요약 비용 계측과 상한", "감사 로그"); DESIGN §7.4, §2.4 | Said / Inferred exactly as labelled in F3-R15; Implied as in F1-R13 | Digest and alignment calls traverse the single paid broker; usage is recorded per call. | A digest or alignment call dispatched outside the broker, or past the cap → fail. |
| F4-R13 | The mapping is shown to the user for review: per span, the original speech, the suggested STT correction, the suspected textbook typo, and the material text are visibly distinct, and unresolved spans are shown as unresolved. Proposals are displayed, not applied to the raw transcript or the material. | SPEC §4 F4 ("의심 지점을 표시한다", "구분 표기한다"); DESIGN §8 (kept separate so each claim remains attributable); PRODUCTION_PLAN §5 U48 | Implied — SPEC requires the marking; the review surface is how it becomes observable | A fixture mapping rendered with the four kinds distinguishable. | A suggested edit presented as the original speech, or a suspected typo silently applied to material text → fail. |

## Acceptance criteria (checkable)

1. A notice fixture with a clear due date yields a candidate carrying the original text and source revision; the same candidate applied twice produces exactly one calendar event, openable to its source and its exact class occurrence. (F4-R1, F4-R9, F4-R10)
2. A cancellation fixture changes the intended class instance only; a conflicting or unmatched cancellation stays proposed. (F4-R2, F4-R9)
3. A transcript utterance compared against an incomplete snapshot yields `comparison_pending`, never a video-only tag; against a complete snapshot with no matching notice, it yields `video_only_as_of` with the snapshot's timestamp. (F4-R4, F4-R5)
4. A mapping fixture: every transcript span ends with exactly one primary anchor, a retained alternative set, or an explicit unresolved state; lecturer speech and material-derived segments are labeled distinctly. (F4-R6, F4-R7, F4-R8)
5. An upload fixture without a course/meeting selection is rejected; with one, it is attributed, transcribed with no online-video session, and a replayed upload adds no duplicate. (F4-R11; PRODUCTION_PLAN §5 U40)
6. Material anchors keep their edition/page/block identity across a projection rebuild. (F4-R6; PRODUCTION_PLAN §5 U46)
7. Calendar events and the cancelled occurrence open their source evidence in the calendar view; the review surface shows speech, suggested edits, and material text as distinct. (F4-R1, F4-R2, F4-R13; PRODUCTION_PLAN §5 U52, U48)

## Scope

- **In:** notice digest and calendar candidates, the internal calendar and its view, video-only announcement comparison, the offline path end to end (upload + course/meeting attribution, material anchors, transcript-to-material alignment, the review surface).
- **Out:** collecting the notices and materials (F2, incl. U32's attachment fallback), the transcription stages themselves (F3 — the offline recording enters them at U37), deadline reminders (F3-R14, which consume this feature's calendar events), rendering study pages from the mapping (F5), any external calendar sync or submission (the calendar is internal product data — BUILD_DRAFT U44).

## Source gaps (visible blanks)

| Gap | Value | Blocks |
|---|---|---|
| Per-professor announcement semantics (how each professor phrases cancellations/notices) | `________` (DESIGN §11: fixture tests do not establish these) | Live interpretation confidence; fixtures carry the demo |
| Exact meeting occurrences for real courses | `________` (depends on F2's capture blanks: course IDs, period values) | Live cancellation application; synthetic occurrences exercise the chain |
| Accepted offline-recording formats and size/duration limits | `________` (DESIGN §8 says "mobile/browser file upload"; DESIGN §7.4 names maximum media duration/byte size as limits without values) | Live upload acceptance; a fixture recording exercises U40 |
| Material block-segmentation rule (what a "block" is within a page) | `________` (DESIGN §4 names edition/page/block anchors; no source defines the block) | Live anchor granularity; fixture anchors exercise U46/U47 |
| Mapping-unit examples from the original workflow that could overturn the F4-R8 estimate | `________` | Nothing blocks; the estimate stands until an original example replaces it |

## Free zones

- Digest presentation (grouping, ordering) inside the calendar, candidate confidence display, and the automatic-upload variant of F4-R11 if source evidence later supports it.
