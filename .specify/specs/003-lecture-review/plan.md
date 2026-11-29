# F3 — Lecture Review: Plan

## Mapping onto the design

DESIGN owners `lms-media` (media plans, audio/chunk/frame/STT contracts) and `lms-models` (STT transport) map to `workers/media/` and `packages/providers/` in the repo layout; the fixed-command runtime pieces live in `packages/core/src/runtime/` (BUILD_DRAFT U37). The `lms-ssu` attendance semantics map to `workers/collector/` alongside F1/F2 session work.

| Piece | Repo location | Contract |
|---|---|---|
| Video resolution | `workers/media/src/resolve-video.ts` | Viewer item → verified source reference with observed evidence |
| Download + preserved original | `workers/media/src/download.ts` + fixed runtime command (B02.5 image) | Source reference → `MediaBundle` (original + metadata) |
| Audio extraction | `packages/core/src/runtime/extract-audio.ts` | Video → MP3 per the measured ffmpeg settings |
| Chunked STT | `workers/media/src/transcribe.ts` + provider adapter in `packages/providers/` | MP3 → per-chunk results via `SpeechPort`; metered by the shared daily counter (B02.6) |
| Stitch + timestamp index | `workers/media/src/stitch.ts` | Chunk results → `Transcript` with lecture offsets |
| Highlights | `plugins/video-highlights/select.ts` (U41); frame capture in `packages/core/src/runtime/` (ledger `src/runtime/commands/capture-frames.ts`, U42) | `Transcript` + media → `HighlightSet`; medium-effort selection after code-side candidate extraction (DESIGN §7.2) |
| Attendance status (read-only) | `plugins/attendance/status.ts` (U33); SSU read semantics in `workers/collector/` (DESIGN §2.1 `ssu.attendanceStatus`) | → `AttendanceStatus`; read access only, no opt-in (DESIGN §6.4) |
| Reminders | `plugins/attendance/reminders.ts` (U33a) | `AttendanceStatus` + `CalendarEvent` windows → deduplicated in-service reminders with shown/acknowledged receipts |
| Attendance execution (opt-in) | `plugins/attendance/execute.ts` (U34) | → `AttendanceAttempt` under a separate, separately enabled execution capability |
| Paid admission (F3-R15) | `packages/providers/` broker + `packages/vault/src/paid-counter.ts` (B02.6) | Cap check before every paid dispatch; settle after; `waiting_budget` when not admissible |

## Entry / output states

- **Entry (online):** a video-type `RawItem` from F2 with its source location; for transcription, a validated `MediaBundle`.
- **Entry (offline recording, SPEC §4 F4):** an attributed recording artifact from U40 (`004-calendar-alignment/tasks.md`) — an explicit upload bound to a course/meeting. The `transcribe` contract takes "online/offline audio" (DESIGN §3.1); the recording enters as the pipeline's local-file start (ORIGINALS_FIELDS §4: a media URL "or a local file (`--file`)"): ffprobe validation, then U37 → U38 → U39. U35/U36 (viewer resolution, download) are not on this path and no online-video session is needed (PRODUCTION_PLAN §5 U40).
- **Entry (attendance):** status checking and reminders need an F1 session only (read access); execution additionally needs a stored opt-in, verified immediately before dispatch.
- **Output:** `MediaBundle` (complete only when all parts present), `Transcript` (raw segments + separate correction proposals — DESIGN §4), `HighlightSet`, `AttendanceStatus`/`AttendanceAttempt`.
- **Faults:** `source_required` / `source_unavailable` (resolution), incomplete artifact (download/probe), `speech_provider_required` (no verified speech profile), `outcome_unknown` (attendance dispatch without readback).

## Failure and recovery

| Failure | Behavior | Recovery |
|---|---|---|
| Content ID absent / tenant path inconsistent / unsupported player | `source_required` or `source_unavailable`; no guessed URL | Source observation (F1-T2-style recovery) or a different verified lecture for the demo slice |
| Transport error or unreadable duration | Artifact stays incomplete | Re-run reuses valid existing pieces (measured resume rule) |
| Audio stream absent / output probe fails | Stage stops visibly | None automatic; the bundle stays incomplete |
| One STT chunk fails or is empty | Final assembly aborts; completed chunks remain stored and reusable | Re-run skips completed chunks and retries only the missing ones |
| No compatible speech profile configured | `speech_provider_required` before any dispatch or charge | Configure and verify a speech profile (capability + pricing) — a separate decision, never a silent provider swap |
| Status read cannot observe the mark | Status stays unconfirmed; never inferred from progress | Re-read; no action is taken on the user's behalf without the opt-in |
| Paid dispatch not admissible under the cap, or price unavailable | Run waits as `waiting_budget`; nothing is sent | Resumes when usage settles or the cap is changed by the user/owner — never by a silent fallback |
| Attendance outcome unknown after dispatch | No new attempt | Read back the authoritative '출석' state first (DESIGN §5) |

## Decisions, reasons, disconfirmation

| Decision | Reason | Disconfirming evidence |
|---|---|---|
| Measured pipeline parameters are the defaults (600 s cuts, 0 overlap, diarization + word timestamps, clean style) | They are the owner's actually-run workflow (ORIGINALS_FIELDS §4) | A measured run showing boundary word loss that overlap would fix → revisit with evidence |
| Synthetic/recorded speech fixtures exercise U38 before a live profile exists | The original wrapper's model ID is blank and the Terra text profile cannot process audio (BUILD_DRAFT U38) | A verified speech profile with pricing lands → live dispatch unblocks |
| Attendance execution is a separately enabled capability, checked immediately before dispatch | SPEC §6 decision 1 (capability yes, headline no); DESIGN §6.4 | — (owner decision) |
| The measured play → check-bar sequence belongs to execution only; status reads never issue it | ORIGINALS_FIELDS §2 names it the action sequence; DESIGN §6.4 keeps checking read-only | An observation showing the mark can only be displayed by clicking the check bar and that the click changes nothing → the click may move into the read path, recorded as a correction |

## Dependencies

- F2 (U30/U31) supplies video items; F1 supplies sessions; B02.5 (runtime image with ffmpeg/yt-dlp/curl) and B02.6 (model/speech contracts + paid counter) are enabling units.
- F4 consumes `Transcript` for announcement detection; F5 consumes bundles, transcripts, and highlights as evidence.
- Demo-path units: **U35** (resolution), **U36** (download), **U37** (audio), **U38** (chunk STT), **U39** (stitch) — demo units 6–10 of 14. Beyond the 14 (PRODUCTION_PLAN §5 ledger IDs, see tasks.md): **U41**/**U42** (highlight selection, frame capture), **U33** (read-only attendance status), **U33a** (reminders; needs U44's calendar output from F4), **U34** (opt-in execution).
- F4's offline path enters this feature at U37 through U40's attributed recording (entry states above).

## Readback plan

- Per unit, the readbacks written into BUILD_DRAFT §4 (re-open saved bytes/metadata; ffprobe checks; shortened-chunk fixture; chunk-deletion case) are the acceptance evidence.
- Live STT and live attendance remain explicitly distinguished from fixture execution in every report (BUILD_DRAFT §5).
