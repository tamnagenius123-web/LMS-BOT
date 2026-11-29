# F3 — Lecture Review: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback. Unit-ID, **Predecessors**, **Command** (`command: ________` / `status: not-yet-defined`) and path-mapping conventions: see the field conventions in `001-account-access/tasks.md`.

## Demo-path units

### U35 — Source-backed video resolution
- **Predecessors:** demo path — U31 (chain order; consumes a U30 viewer item) (BUILD_DRAFT §3–§4); full ledger — U32, Source — U32 is not a demo gate: attachment-only routes are separate extensions (BUILD_DRAFT §4 U35) (PRODUCTION_PLAN §5).
- **Input artifacts:** one captured LearningX viewer item (from F2).
- **Paths:** `workers/media/src/resolve-video.ts`.
- **Expected output:** `content_id` extracted from the `commons.ssu.ac.kr/em/<content_id>` embed; tenant path confirmed from the embed/thumbnail; the documented Commons CDN MP4 resolved; the observed URL/source evidence kept with the result. The old-LMS path is not treated as a universal Canvas rule. One verified Commons lecture is the demo slice; EverLec and attachment-only routes are separate extensions.
- **Evidence:** architect — resolution result/fault types first; red — a viewer fixture without a content ID resolving anyway (must not happen); green — fixture resolves with evidence attached; readback — the resolved media is attributable to the selected viewer and passes the later media probe; no school cookies attached to the tokenless CDN by default.
- **Blast radius / ledger:** consumer is U36; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U35.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes on the built artifact.

### U36 — Download and preserved original
- **Predecessors:** demo path — U35, B02.5 (BUILD_DRAFT §3–§4); full ledger — U12, U15, U35 (PRODUCTION_PLAN §5).
- **Input artifacts:** U35's verified source reference.
- **Paths:** `workers/media/src/download.ts`; fixed runtime command from B02.5.
- **Expected output:** the measured curl/yt-dlp rules applied (playlist detection, merged MP4, fixed UA, optional scoped cookies/referer); duration validated with ffprobe; original and linked metadata saved before continuing. Transport error or unreadable duration leaves an incomplete artifact.
- **Evidence:** architect — bundle/metadata types first; red — an unreadable file marked complete (must not happen); green — valid fixture completes with metadata; readback — re-open the saved bytes and metadata; re-running with the same input reuses the valid existing result (an unrelated existing filename does not stand in for the requested lecture).
- **Blast radius / ledger:** consumers are U37 and the bundle store; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U36.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes, including the reuse case.

### U37 — Audio extraction
- **Predecessors:** demo path — U36, B02.5 (BUILD_DRAFT §3–§4); full ledger — U05, U36 (PRODUCTION_PLAN §5).
- **Input artifacts:** the validated original video (U36).
- **Paths:** `packages/core/src/runtime/extract-audio.ts`.
- **Expected output:** ffmpeg `-vn -ac 1 -ar 16000 -b:a 64k` produces the MP3; original, audio reference, duration, and extraction settings retained in `MediaBundle`. Absent audio stream or failed output probe stops the stage visibly. Tests use a tiny synthetic clip, not a private lecture.
- **Evidence:** architect — bundle field additions first; red — a silent video fixture reported as extracted (must not happen); green — synthetic clip extracts; readback — ffprobe confirms mono, 16 kHz MP3 with expected duration; the original remains accessible.
- **Blast radius / ledger:** consumer is U38; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U37.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes on the built artifact.

### U38 — Metered chunk STT
- **Predecessors:** demo path — U37, B02.6 (BUILD_DRAFT §3–§4); full ledger — U22a, U26, U37, Source (PRODUCTION_PLAN §5).
- **Input artifacts:** MP3 (U37); a selected compatible `SpeechPort` profile; the shared daily counter (B02.6).
- **Paths:** `workers/media/src/transcribe.ts`; provider adapter integration in `packages/providers/`.
- **Expected output:** 600-second hard cuts, 0-second overlap, offsets preserved; diarization, word timestamps, clean style requested; optional ko/en hint; the measured 3-second inter-chunk spacing kept unless a documented adapter rule replaces it. Each chunk's output, source offset, and usage stored; repeated invocation skips completed matching chunks. Counter admission covers this call and all other model activity. **The original wrapper/model ID is unknown and the Terra text profile cannot process audio: a fixture may supply recorded/synthetic speech responses, but live dispatch waits for a verified speech capability and pricing, returning `speech_provider_required` rather than silently changing provider.**
- **Evidence:** architect — `SpeechPort` contract and chunk-result types first; red — a dispatch attempted with no compatible profile (must not happen); green — fixture chunks transcribe with offsets and usage recorded; readback — stored chunk outputs and counter state re-queried; a second invocation bills nothing for completed chunks.
- **Blast radius / ledger:** consumers are U39, F4 detection, F5 evidence; `decisions.tsv` row required. BUILD_DRAFT names the likely split U38.1 chunk plan/offsets + receipts → U38.2 metered dispatch/resume.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U38.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** fixture readback passes and the no-profile case returns `speech_provider_required` with zero dispatch.

### U39 — Stitch transcript and timestamp index
- **Predecessors:** demo path — U38 (BUILD_DRAFT §3–§4); full ledger — U38 (PRODUCTION_PLAN §5).
- **Input artifacts:** ordered chunk results and source offsets (U38).
- **Paths:** `workers/media/src/stitch.ts`.
- **Expected output:** the measured assembly rule applied (segment texts joined in order, chunks separated by a blank line), relative segment/word times converted to lecture offsets, raw responses and any proposed corrections preserved separately, no overlap-dedup logic added (source conflict, kept visible: PRODUCTION_PLAN §5 U39's proof text says "Overlap deduplicates"; ORIGINALS_FIELDS §4 measures zero overlap and BUILD_DRAFT §4 U39 forbids the dedup logic — this card follows the latter two; the ledger's other half, "global timestamps remain ordered", stands). An empty chunk aborts final assembly; completed chunks remain reusable. Chunk usage summed; missing/uncertain billing marked unknown, never zero.
- **Evidence:** architect — `Transcript` type first; red — assembly over a deleted chunk producing a "complete" transcript (must not happen); green — shortened-chunk fixture assembles with correct ordering/offsets; readback — the fixture transcript's offsets match known times and the usage sum matches the chunk records (or is marked unknown).
- **Blast radius / ledger:** consumers are F4 and F5; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U39.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** readback passes, including the deleted-chunk case.

## Feature tasks beyond the demo path

### U41 — Highlight candidate / selection stage (alias: F3-T1, selection half)
- **Predecessors:** U28, U39 (PRODUCTION_PLAN §5).
- **Input artifacts:** a complete `Transcript` (U39) and its `MediaBundle`.
- **Paths:** `plugins/video-highlights/select.ts` (PRODUCTION_PLAN §5; `plugins/<id>/` per DESIGN §2).
- **Expected output:** candidate spans extracted by code; selection at medium effort using the F3-R8 criteria (DESIGN §7.2), through the single paid broker under F3-R15; each selected span cites its transcript span and lies within the media duration.
- **Evidence:** architect — `HighlightSet` candidate type first; red — a selected span with no transcript reference, or one beyond the media duration (must not happen); green — a fixture transcript yields cited spans; readback — selected spans cite the transcript and remain within duration (PRODUCTION_PLAN §5 U41).
- **Blast radius / ledger:** consumer is U42; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U41.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** every selected span in the fixture output resolves to a transcript span inside the duration; criteria changes are recorded as inference updates, not silent edits (F3-R8).

### U42 — Screenshot capture / linking (alias: F3-T1, capture half)
- **Predecessors:** U36, U41 (PRODUCTION_PLAN §5).
- **Input artifacts:** U41's selected spans; the preserved original video (U36).
- **Paths:** ledger `src/runtime/commands/capture-frames.ts` → repo folder `packages/core/src/runtime/` (the fixed-command location BUILD_DRAFT §2 and U37 use; filename `capture-frames.ts` is a mapping).
- **Expected output:** one frame captured per selected playback point by a fixed command; each emitted frame carries media time, transcript-span reference, frame hash and selection reason (`HighlightSet`, DESIGN §4).
- **Evidence:** architect — `HighlightSet` frame type first; red — a frame emitted without a span reference (must not happen); green — fixture frames are captured and linked; readback — screenshot, transcript span and playback position agree (PRODUCTION_PLAN §5 U42).
- **Blast radius / ledger:** consumer is F5 (U49's full-ledger predecessor); `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U42.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** every frame in a fixture bundle resolves to its transcript span and media time in the saved bundle (F3-R7).

### U33 — Authoritative attendance parser, read-only (alias: F3-T2)
- **Predecessors:** U30, Source (PRODUCTION_PLAN §5).
- **Input artifacts:** an F1 session; a course/video target from F2. No opt-in is needed or consulted: this unit only reads (DESIGN §6.4).
- **Paths:** `plugins/attendance/status.ts` (PRODUCTION_PLAN §5); SSU read semantics in `workers/collector/` (DESIGN §2.1 `ssu.attendanceStatus`).
- **Expected output:** an `AttendanceStatus` carrying the literal observed marker, its time and its source evidence (F3-R9, F3-R13). The read **never plays a video and never clicks the learning-status check bar** — those belong to U34's opt-in action sequence (F3-R10). Progress percentage is never substituted for the marker; where the mark cannot be observed the status is unconfirmed, not attended. The literal marker DOM selector and the read-only observation route are `________` (spec.md gaps); reading is specified on the displayed text/state.
- **Evidence:** architect — `AttendanceStatus` type first; red — a 100%-progress/no-mark fixture reported as attended, or a status read that issues a play/click interaction (must not happen); green — the mark-bearing fixture reads as attended; readback — 100% progress without `출석` remains unconfirmed (PRODUCTION_PLAN §5 U33).
- **Blast radius / ledger:** consumers are U33a, U34 and the course-status view (U53); `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U33.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** both fixture cases read back correctly, and the read path contains no interaction that changes playback or attendance state.

### U33a — Scheduled in-service attendance / deadline reminders
- **Predecessors:** U12, U33, U44 (PRODUCTION_PLAN §5; deadline reminders depend on U44's calendar output although U33a is numbered earlier — PRODUCTION_PLAN §4).
- **Input artifacts:** `AttendanceStatus` (U33); `CalendarEvent`s (U44, `004`); the user's configured reminder windows.
- **Paths:** `plugins/attendance/reminders.ts` (PRODUCTION_PLAN §5); reminder receipts through the gateway/vault storage ports; display in `apps/web/`.
- **Expected output:** F3-R14: the scheduler emits one deduplicated in-service reminder per configured attendance/deadline window and records whether it was shown and whether it was acknowledged. Read access only — no opt-in, no attendance action, no external delivery channel. Window values are `________` (spec.md gap).
- **Evidence:** architect — reminder and receipt types first; red — a replayed schedule emitting a second reminder for the same window (must not happen); green — one reminder per window with a shown record; readback — a replayed schedule emits one reminder, and the acknowledgment reads back (PRODUCTION_PLAN §5 U33a).
- **Blast radius / ledger:** consumers are the status surface (U53) and the full U61 trace; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U33a.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** the replay case yields exactly one reminder and the stored shown/acknowledged record is re-queried.

### U34 — Opt-in attendance executor (alias: F3-T3)
- **Predecessors:** U14, U33 (PRODUCTION_PLAN §5).
- **Input artifacts:** a stored opt-in scoped to course/term/action (version, expiry, revocation); U33's status read; an F1 session and run lease.
- **Paths:** `plugins/attendance/execute.ts` (PRODUCTION_PLAN §5); SSU interaction in `workers/collector/`; settings/status surfaces in `apps/web/` (placement per F3-R11 — settings and course status only).
- **Expected output:** immediately before dispatch, opt-in, session, current status, and lease are verified; only then does the measured action sequence of F3-R10 execute (play to completion → click the learning-status check bar); the literal '출석' status is read back through U33 and recorded in an `AttendanceAttempt`. An unknown outcome is reconciled before any new attempt. No submission capability of any kind is added.
- **Evidence:** architect — `AttendanceAttempt` and opt-in types first; red — dispatch without a valid opt-in, dispatch after revocation, or a second dispatch on an unknown outcome (must not happen); green — a fixture execution records its post-action observation; readback — revocation stops the action, and the actual outcome is read back before any replay (PRODUCTION_PLAN §5 U34).
- **Blast radius / ledger:** touches course automation settings; `decisions.tsv` row required. This is a capability task, not a demo-path unit; it is never scheduled as demo headline material.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/replay/U34.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** red cases provably cannot dispatch, and the green fixture's post-action readback is stored (F3-R11, F3-R12).
