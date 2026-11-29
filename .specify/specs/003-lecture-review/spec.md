# F3 — Lecture Review (온라인 강의 영상 — 추출·보관·복기)

- **Directory:** `.specify/specs/003-lecture-review/`
- **Status:** specification only. Nothing in this directory claims implementation or live verification.
- **Primary sources:** `docs/spec/SPEC_DRAFT_v2.md` §1 item 3, §4 F3, §6 decision 1; `docs/design/DESIGN.md` §3.1 (`video-ingest`, `transcribe`, `video-highlights`, `attendance`), §6.4, §8; `docs/design/ORIGINALS_FIELDS.md` §2, §3, §4, §8.
- **Labels:** Said = explicit owner statement/decision; Implied = necessary consequence of supplied context; Inferred = estimate, with basis and overturn condition.

## Requirements

| ID | Requirement | Source | Label | Observable result | Negative case |
|---|---|---|---|---|---|
| F3-R1 | Online lecture videos are extracted and stored as one bundle: original video + extracted audio + transcript + timestamp index, revision-linked. | SPEC §1.3; §4 F3; DESIGN §8 | Said | A stored `MediaBundle` + `Transcript` whose parts reference each other's exact revisions. | A partial file set presented as a complete bundle → fail. |
| F3-R2 | A LearningX video is resolved from its viewer: the `content_id` comes from the `commons.ssu.ac.kr/em/<content_id>` embed, the tenant path is confirmed from the embed/thumbnail, and the documented Commons CDN MP4 pattern is used. The old-LMS path is not a universal Canvas rule. | ORIGINALS_FIELDS §3 (measured 2026-10-24) | Said | The resolution result keeps the observed URL/source evidence with it. | Resolving by guessing the legacy path pattern on Canvas content → fail. |
| F3-R3 | Download follows the measured pipeline rules (playlist detection → yt-dlp merged MP4; direct file → curl; fixed UA; scoped cookies/referer only), and the input is validated by ffprobe before anything continues. School cookies are not forwarded to the tokenless CDN by default. | ORIGINALS_FIELDS §4; DESIGN §2.2 hygiene | Said | A saved original whose duration is readable, with its linked metadata stored before the next stage. | An unreadable-duration file advancing to transcription → fail. |
| F3-R4 | Audio extraction uses the measured settings: ffmpeg `-vn -ac 1 -ar 16000 -b:a 64k` → mono 16 kHz 64 kbps MP3; original, audio reference, duration, and settings are retained in the bundle. | ORIGINALS_FIELDS §4 | Said | ffprobe confirms mono 16 kHz MP3 with the expected duration. | — |
| F3-R5 | Transcription is chunked at 600-second hard cuts with 0-second overlap, preserving offsets; each chunk requests diarization, word timestamps, and clean transcription style, with an optional ko/en hint; per-chunk cost is read from `usage.cost` and logged; existing chunk results are skipped on re-run (resume). | ORIGINALS_FIELDS §4 (measured pipeline) | Said | Stored per-chunk outputs with source offsets and usage; a repeated invocation skips completed matching chunks. | A chunk silently dropped or re-billed without record → fail. |
| F3-R6 | Stitching joins chunk segment texts in order (chunks separated by a blank line) and converts relative times to lecture offsets. An empty chunk aborts final assembly; completed chunks remain reusable. No overlap-dedup logic is added to a zero-overlap pipeline. | ORIGINALS_FIELDS §4; BUILD_DRAFT U39 | Said | A complete transcript whose offsets match the fixture's known times; deleting one chunk prevents a final complete transcript. | A "complete" transcript assembled over a missing chunk → fail. |
| F3-R7 | From the transcript, the content is checked and screenshots are captured at the playback points that need them, each frame linked to its transcript span and playback position so review fatigue drops — the user is fed the video's content without rewatching it whole. | SPEC §1.3; §4 F3 | Said | A `HighlightSet` where every frame carries its media time, transcript-span reference, frame hash, and selection reason. | A frame with no transcript-span reference → fail. |
| F3-R8 | Highlight selection criteria: professor emphasis statements, slide transitions, announcement-like utterances, exam mentions. | SPEC §3 (inference table) | Inferred — basis: the points the manual review workflow actually searched for. Overturned if review/audience feedback names different criteria. | Selection reasons on highlights use these categories. | — |
| F3-R9 | Attendance state is judged by whether the item is marked '출석' — not by whether the progress rate reached 100%. | SPEC §4 F3; ORIGINALS_FIELDS §2 (owner correction 2026-10-01) | Said | An `AttendanceStatus` recording the literal observed marker and time. | Progress percentage, a downloaded video, or an HTTP success presented as attendance → fail. |
| F3-R10 | The measured attendance sequence is: play the online lecture video to completion → click the learning-status check bar at the bottom → the '출석' mark appears on a pass. | ORIGINALS_FIELDS §2 | Said | The status-read procedure follows this sequence against the observed source. | — |
| F3-R11 | Online attendance execution exists as a capability the user can switch on, beyond checking and reminders. It lives under course automation settings and course status, with visible enablement and history; it is not presented as a headline feature or demo claim anywhere in the product surface. | SPEC §6 decision 1; DESIGN §6.4 | Said | A stored opt-in scoped to course/term/action with version, expiry, and revocation; the capability's placement is in settings/status views only. | Attendance execution appearing in hero copy or as a headline demo claim → fail. |
| F3-R12 | Before any attendance execution dispatch, the opt-in, session, current status, and run lease are verified; after acting, the literal authoritative '출석' status is read back. An unknown outcome is reconciled before another attempt. | DESIGN §6.4; §5 idempotency | Implied | An `AttendanceAttempt` whose post-action observation is recorded; no second dispatch while an outcome is unknown. | A retry dispatched on an unknown outcome → fail. |

## Acceptance criteria (checkable)

1. One verified Commons lecture resolves, downloads, and probes: the saved bundle re-opens with readable duration, and re-running with the same input reuses the valid existing result. (F3-R2, F3-R3)
2. A tiny synthetic clip round-trips audio extraction: mono 16 kHz MP3, expected duration, original still accessible. (F3-R4)
3. A shortened-chunk fixture verifies stitch ordering and offsets; deleting one chunk prevents a final complete transcript. (F3-R5, F3-R6)
4. Every highlight frame in a fixture output resolves to a transcript span and a media time. (F3-R7)
5. A fixture at 100% progress without the '출석' mark is not attendance; a fixture with the mark is. (F3-R9)
6. Live STT dispatch is not attempted while no verified speech profile exists: the unit returns `speech_provider_required` rather than silently changing provider. (BUILD_DRAFT U38; DESIGN §7.1)

## Scope

- **In:** video resolution/download, audio extraction, chunked transcription and stitching, highlight capture, attendance status reading and the opt-in execution capability.
- **Out:** discovering the video items (F2), announcement interpretation of transcripts (F4 consumes the transcript), study-page rendering of highlights (F5), the EverLec player and attachment-only `sessionless_launch` routes (separate extensions per BUILD_DRAFT U35).

## Source gaps (visible blanks)

| Gap | Value | Blocks |
|---|---|---|
| Literal DOM selector for the '출석' mark | `________` (the rule is defined on the displayed text/state, not a DOM path) | Selector-based status reading; text/state-based reading is the specified rule |
| STT model ID behind the pipeline wrapper | `________` | Live transcription dispatch (acceptance criterion 6); fixture/synthetic speech responses exercise the chain |
| Concrete text-model IDs and pricing revision | `________` (settings resolved in ORIGINALS_FIELDS §4/§8; IDs and price list are not in the originals) | Live provider configuration; the test profile (owner's OpenAI key, Terra tier — SPEC §6 decision 9) covers text, not audio |
| Cookie/API route matrix | `________` | Shared with F1/F2 |

## Free zones

- Highlight heuristic weights (within F3-R8's criteria), frame-capture implementation details, and chunk-size configurability for fixtures (the production default stays the measured 600 s).
