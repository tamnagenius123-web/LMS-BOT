# F3 — Lecture Review: Tasks

Conventions: see `001-account-access/tasks.md` (unit size target 150–350 changed lines, counts `________` until a diff exists; PR sections `## Unit ID` / `## Blast radius` / `## Verification`; `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes). Evidence types: architect / red / green / readback.

## Demo-path units

### U35 — Source-backed video resolution
- **Input artifacts:** one captured LearningX viewer item (from F2).
- **Paths:** `workers/media/src/resolve-video.ts`.
- **Expected output:** `content_id` extracted from the `commons.ssu.ac.kr/em/<content_id>` embed; tenant path confirmed from the embed/thumbnail; the documented Commons CDN MP4 resolved; the observed URL/source evidence kept with the result. The old-LMS path is not treated as a universal Canvas rule. One verified Commons lecture is the demo slice; EverLec and attachment-only routes are separate extensions.
- **Evidence:** architect — resolution result/fault types first; red — a viewer fixture without a content ID resolving anyway (must not happen); green — fixture resolves with evidence attached; readback — the resolved media is attributable to the selected viewer and passes the later media probe; no school cookies attached to the tokenless CDN by default.
- **Blast radius / ledger:** consumer is U36; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes on the built artifact.

### U36 — Download and preserved original
- **Input artifacts:** U35's verified source reference.
- **Paths:** `workers/media/src/download.ts`; fixed runtime command from B02.5.
- **Expected output:** the measured curl/yt-dlp rules applied (playlist detection, merged MP4, fixed UA, optional scoped cookies/referer); duration validated with ffprobe; original and linked metadata saved before continuing. Transport error or unreadable duration leaves an incomplete artifact.
- **Evidence:** architect — bundle/metadata types first; red — an unreadable file marked complete (must not happen); green — valid fixture completes with metadata; readback — re-open the saved bytes and metadata; re-running with the same input reuses the valid existing result (an unrelated existing filename does not stand in for the requested lecture).
- **Blast radius / ledger:** consumers are U37 and the bundle store; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes, including the reuse case.

### U37 — Audio extraction
- **Input artifacts:** the validated original video (U36).
- **Paths:** `packages/core/src/runtime/extract-audio.ts`.
- **Expected output:** ffmpeg `-vn -ac 1 -ar 16000 -b:a 64k` produces the MP3; original, audio reference, duration, and extraction settings retained in `MediaBundle`. Absent audio stream or failed output probe stops the stage visibly. Tests use a tiny synthetic clip, not a private lecture.
- **Evidence:** architect — bundle field additions first; red — a silent video fixture reported as extracted (must not happen); green — synthetic clip extracts; readback — ffprobe confirms mono, 16 kHz MP3 with expected duration; the original remains accessible.
- **Blast radius / ledger:** consumer is U38; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes on the built artifact.

### U38 — Metered chunk STT
- **Input artifacts:** MP3 (U37); a selected compatible `SpeechPort` profile; the shared daily counter (B02.6).
- **Paths:** `workers/media/src/transcribe.ts`; provider adapter integration in `packages/providers/`.
- **Expected output:** 600-second hard cuts, 0-second overlap, offsets preserved; diarization, word timestamps, clean style requested; optional ko/en hint; the measured 3-second inter-chunk spacing kept unless a documented adapter rule replaces it. Each chunk's output, source offset, and usage stored; repeated invocation skips completed matching chunks. Counter admission covers this call and all other model activity. **The original wrapper/model ID is unknown and the Terra text profile cannot process audio: a fixture may supply recorded/synthetic speech responses, but live dispatch waits for a verified speech capability and pricing, returning `speech_provider_required` rather than silently changing provider.**
- **Evidence:** architect — `SpeechPort` contract and chunk-result types first; red — a dispatch attempted with no compatible profile (must not happen); green — fixture chunks transcribe with offsets and usage recorded; readback — stored chunk outputs and counter state re-queried; a second invocation bills nothing for completed chunks.
- **Blast radius / ledger:** consumers are U39, F4 detection, F5 evidence; `decisions.tsv` row required. BUILD_DRAFT names the likely split U38.1 chunk plan/offsets + receipts → U38.2 metered dispatch/resume.
- **Est. changed lines:** `________` (target 150–350 per child).
- **Completion predicate:** fixture readback passes and the no-profile case returns `speech_provider_required` with zero dispatch.

### U39 — Stitch transcript and timestamp index
- **Input artifacts:** ordered chunk results and source offsets (U38).
- **Paths:** `workers/media/src/stitch.ts`.
- **Expected output:** the measured assembly rule applied (segment texts joined in order, chunks separated by a blank line), relative segment/word times converted to lecture offsets, raw responses and any proposed corrections preserved separately, no overlap-dedup logic added. An empty chunk aborts final assembly; completed chunks remain reusable. Chunk usage summed; missing/uncertain billing marked unknown, never zero.
- **Evidence:** architect — `Transcript` type first; red — assembly over a deleted chunk producing a "complete" transcript (must not happen); green — shortened-chunk fixture assembles with correct ordering/offsets; readback — the fixture transcript's offsets match known times and the usage sum matches the chunk records (or is marked unknown).
- **Blast radius / ledger:** consumers are F4 and F5; `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** readback passes, including the deleted-chunk case.

## Feature tasks beyond the demo path

### F3-T1 — Highlight selection and frame capture (`video-highlights`)
- **Input artifacts:** a complete `Transcript` (U39) and its `MediaBundle`.
- **Paths:** plugin under the registry (DESIGN §3.1); capture via the media runtime.
- **Expected output:** candidate spans extracted by code; selection at medium effort using the F3-R8 criteria; each emitted frame carries media time, transcript-span reference, frame hash, and selection reason.
- **Evidence:** architect — `HighlightSet` type first; red — a frame emitted without a span reference (must not happen); green/readback — every frame in a fixture output resolves to its span and time in the saved bundle.
- **Blast radius / ledger:** consumer is F5; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Completion predicate:** readback passes on a real (fixture) bundle; criteria changes are recorded as inference updates, not silent edits.

### F3-T2 — Attendance status read
- **Input artifacts:** an F1 session; a course/video target from F2.
- **Paths:** `workers/collector/` (SSU attendance semantics; DESIGN §2.1 `ssu.attendanceStatus`).
- **Expected output:** status read following the measured sequence (F3-R10), returning an `AttendanceStatus` with the literal observed marker and time. Progress percentage is never substituted for the marker. The literal marker DOM selector is `________`; reading is specified on the displayed text/state.
- **Evidence:** architect — `AttendanceStatus` type first; red — a 100%-progress/no-mark fixture reported as attended (must not happen); green/readback — mark-bearing fixture reads as attended, progress-only fixture does not.
- **Blast radius / ledger:** consumers are course status views and F3-T3; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Completion predicate:** both fixture cases read back correctly.

### F3-T3 — Opt-in attendance execution
- **Input artifacts:** a stored opt-in scoped to course/term/action (version, expiry, revocation); F3-T2's status read; an F1 session and run lease.
- **Paths:** `workers/collector/`; settings/status surfaces in `apps/web/` (placement per F3-R11 — settings and course status only).
- **Expected output:** immediately before dispatch, opt-in, session, current status, and lease are verified; the measured interaction executes; the literal '출석' status is read back and recorded in an `AttendanceAttempt`. An unknown outcome is reconciled before any new attempt. No submission capability of any kind is added.
- **Evidence:** architect — `AttendanceAttempt` and opt-in types first; red — dispatch without a valid opt-in, or a second dispatch on an unknown outcome (must not happen); green/readback — a fixture execution records its post-action observation; revocation takes effect immediately.
- **Blast radius / ledger:** touches course automation settings; `decisions.tsv` row required. This is a capability task, not a demo-path unit; it is never scheduled as demo headline material.
- **Est. changed lines:** `________`.
- **Completion predicate:** red cases provably cannot dispatch, and the green fixture's readback is stored.
