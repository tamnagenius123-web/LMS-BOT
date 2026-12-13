# F3 production lecture-video pipeline — architect pass (issue #829)

Status: design and proposed board units. No implementation, no live download, no paid call.
Base: main `f52729e` (2026-12-13). Sources read: issue #829; `RUNTIME_24X7_ADDENDUM.md` §2, §4, §9, §10;
`DESIGN.md` §2 (D04, `ExecutionPlan`); `.specify/specs/003-lecture-review/tasks.md` (U35–U42);
board `units.json` revision 245; the code paths cited below.

## 1. The problem in my own words

Every F3 stage exists as a tested media action, and the student read route exists. Production never runs
the stages, for three reasons:

1. Nobody starts them. No consumer turns a committed video item into a `media-resolve.resolve` call, and
   the gateway never calls `MEDIA`.
2. Half of them have no host. Download, audio extraction and frame capture need a local `WORKDIR` and fixed
   child processes (`curl`, `ffprobe`, `ffmpeg`). A Worker has neither. The Node runtime
   (`packages/runtime`) now serves (BA04.2), but nothing composes media actions into it.
3. The steps that need no host are not bound either. `composeMediaActions` registers resolve only when
   `ITEM_SOURCE` and `VIDEO_RESOLVER` are passed. Production implementations of both already exist
   (`vaultItemSource`, `commonsVideoResolver` in `workers/media/src/resolve-video.ts`), but nothing passes them.

A fourth, smaller gap: the read route returns `highlights: []` with `highlightStatus: "unavailable"`. U42 frames
are never read back, and no producer makes the U41 selection that U42 consumes.

The job of this pass is to fix the types, module placement and host so that these gaps close in small
verifiable units without redefining a landed contract.

## 2. What exists (reused, not redefined)

| Stage | Action id | Module | Contract (file) | Needs a host? | Bound in production today? |
|---|---|---|---|---|---|
| Item read | — | `workers/media/src/resolve-video.ts` `vaultItemSource` | `ItemSourcePort` (`packages/contracts/src/media.ts`) | no | no |
| Resolve | `media-resolve.resolve` | same, `commonsVideoResolver`, `VideoResolutionStore` | `VideoResolverPort`, `ResolveVideoInput/Output`, `VideoResolution` (media.ts) | no | no |
| Download | `media-download.prepare`, `.complete` | `workers/media/src/download.ts` | `PrepareDownloadInput/Output`, `CompleteDownloadInput/Output`, `DownloadPort`, `MediaProbePort`, `MediaBundleData` (media.ts) | yes: curl, ffprobe, WORKDIR | no |
| Audio and cut (U37) | `media-audio.extract` | `workers/media/src/extract-audio.ts` | `ExtractAudioInput/Output`, `AudioCommandPort`, `AudioProbePort`, `MediaAudio` (media.ts) | yes: ffmpeg, ffprobe, WORKDIR | no |
| Transcribe (U38) | `media-transcribe.transcribe` | `workers/media/src/transcribe.ts` | `TranscribeChunksInput/Output`, `MeteredSpeechPort`, `SpeechProfile` (`packages/contracts/src/speech.ts`) | no | `DOMAIN_SPEECH` is bound; paid authority stays with BK04/ST01 |
| Stitch (U39) | `media-stitch.stitch` | `workers/media/src/stitch.ts` | `StitchTranscriptInput/Output`, `TranscriptData` (speech.ts) | no | registered whenever `OBJECTS` exists |
| Highlight selection (U41) | — | contract only | `HighlightCandidate` (`packages/contracts/src/highlights.ts`) | no | no producer |
| Frames (U42) | `media-highlights.capture` | `workers/media/src/capture-frames.ts` | `CaptureFramesInput/Output`, `SelectedHighlight`, `HighlightSetData`, `FrameCommandPort` (`packages/contracts/src/media-highlights.ts`) | yes: ffmpeg, WORKDIR | no |
| Offline handoff (U40) | `media-offline.handoff` | `workers/media/src/offline-handoff.ts` | `MediaProbePort` | yes: ffprobe, WORKDIR | no |
| Readback (U39.1) | `GET /api/student/lectures` | `workers/gateway/src/student-lectures.ts` | `StudentLecture`, `StudentLecturesPage` (`packages/contracts/src/student-lectures.ts`) | no | yes, reading the vault directly |

Shared seams, also reused:

- Consumer cursor: `CollectedSourceQueue` (`workers/gateway/src/collected-source-queue.ts`), one prefix per consumer.
- Dispatch: `dispatchAction` (`packages/core/src/action-gateway.ts`).
- Worker composition: `createWorkerFetch` / `resolveDomainPorts` (`packages/core/src/worker-entrypoint.ts`).
- Runtime protocol: `RuntimeHttpPorts` verify/admit/status (`packages/runtime/src/server.ts`, BA04.1), served by
  `startRuntimeService` (`lifecycle.ts`, BA04.2).
- Fixed commands: `dispatchCommand` with `CommandSandbox` (`packages/runtime/src/dispatcher.ts`, `packages/contracts/src/runtime.ts`).
- Resumable stage state: `StageRunner` (`packages/runtime/src/stages.ts`).
- Object storage: `ObjectStorePort` (`packages/vault/src/object-store.ts`), `VaultStore`.
- Product task state: OR05 `ProductTaskState` and `TaskGraphPort` (`packages/core/src/harness/task-graph.ts`).
- Paid admission: BK04 `SqlitePaidCounter` behind the bound speech port.

## 3. The production path

```
collector commit (RawItem kind "video", bodyFetched)
  └─ gateway LectureMediaQueue (CollectedSourceQueue prefix "student-lecture-media")
       └─ gateway LecturePipeline driver, one cursor per (tenant, item revision)
            ├─ Worker steps → MEDIA service binding → media Worker actions
            │     resolve · transcribe · stitch
            └─ host steps   → per-user runtime host (BA04.1 admission) → media host actions
                  download.prepare · download.complete · audio.extract · highlights.capture
  └─ readback: GET /api/student/lectures (U39.1) + highlight frames (LV06)
```

Every step takes the previous step's `ArtifactRef` and returns the next one. Each step is already idempotent
on content:

- the resolution artifact id is per item;
- original bytes are keyed by sha256;
- transcription skips chunks that already have a stored result;
- stitch rebuilds from the stored chunks.

The driver therefore stores only a cursor. It never stores outputs.

### 3.1 Types (proposed; they land in LV02, in one place)

`packages/contracts/src/lecture-pipeline.ts`:

```ts
import type { ArtifactRef } from "./artifacts.js";

// The ordered F3 steps. Each names exactly one existing media action id.
export const LECTURE_STEPS = [
  "resolve", "download.prepare", "download.complete", "audio.extract", "transcribe", "stitch",
] as const;
export type LectureStep = (typeof LECTURE_STEPS)[number];
export const LECTURE_STEP_ACTION: Readonly<Record<LectureStep, string>> = {
  resolve: "media-resolve.resolve",
  "download.prepare": "media-download.prepare", "download.complete": "media-download.complete",
  "audio.extract": "media-audio.extract", transcribe: "media-transcribe.transcribe", stitch: "media-stitch.stitch",
};
export type LectureStepHost = "media-worker" | "runtime-host";
export const LECTURE_STEP_HOST: Readonly<Record<LectureStep, LectureStepHost>> = {
  resolve: "media-worker", "download.prepare": "runtime-host", "download.complete": "runtime-host",
  "audio.extract": "runtime-host", transcribe: "media-worker", stitch: "media-worker",
};

// Idempotency key: the item revision plus the step. A replay of the same key never
// creates a second artifact; the stores' content keys already guarantee this.
export interface LectureRunKey { tenantId: string; item: ArtifactRef; step: LectureStep }

// The driver's only durable record: where this item stands and why.
export interface LecturePipelineCursor {
  tenantId: string; userId: string; runId: string;
  item: ArtifactRef;
  step: LectureStep;
  input: ArtifactRef;            // the previous step's output (the item ref for "resolve")
  state: ProductTaskState;       // OR05 vocabulary, not a new one
  reason: string | null;         // e.g. "skipped: not-video", "waiting_budget", "capability_absent: ffmpeg"
}
```

- `ProductTaskState` is imported from OR05 and must not be redefined. This is a dependency edge: OR05 lives in
  `packages/core`, so LV02 either imports it from there or moves it to `packages/contracts` as part of OR08.
  LV02 records which it chose.
- Outcome mapping, without inventing states:
  - `resolved`, `prepared`, `completed`, `extracted`: `running`, and the cursor advances;
  - `stitch` `complete`: `completed`;
  - `stitch` `partial` and transcribe `partial`: `running`, retried on the next pass;
  - `skipped` (not-video) and `refused`: `completed`, with the reason recorded and no further steps;
  - `waiting_budget` and `waiting_paid_call`: `waiting_budget`;
  - `capability_absent` and `timed_out`: `blocked_source`;
  - `failed`: `failed`.
- Highlight capture is not in `LECTURE_STEPS`. It needs an explicit U41 selection (LV07), so it runs as a
  follow-up keyed by the transcript ref. The F3 transcript path does not wait on it.

### 3.2 Placement and signatures

| Piece | File | Signature |
|---|---|---|
| Default resolve binding | `workers/media/src/composition.ts` | when `OBJECTS` exists: `ITEM_SOURCE ?? vaultItemSource(vault)`, `VIDEO_RESOLVER ?? commonsVideoResolver` |
| Queue consumer | `workers/gateway/src/collected-source-queue.ts` | add the prefix `"student-lecture-media"` to the existing union. No second queue class. |
| Driver | `workers/gateway/src/lecture-pipeline.ts` (new) | `advance(owner, cursor): Promise<LecturePipelineCursor>`. One step per call; dispatches via `dispatchAction` to `MEDIA` or to the host port. |
| Host port, as seen from the gateway | same file | `interface MediaHostPort { run(step: Extract<LectureStep, "download.prepare" \| "download.complete" \| "audio.extract">, input: unknown): Promise<unknown> }`. It is admitted through the BA04.1 slice (`RuntimeHttpPorts`), never a direct shell. |
| Host composition | `packages/runtime/src/media-host.ts` (new) | `composeMediaHostActions(ports: { objects: ObjectStorePort; vault: VaultStore; sandbox: CommandSandbox; workdir: string }): ReadonlyMap<string, ActionRegistration<unknown, unknown>>`. It reuses `MediaDownloadStore`, `MediaAudioStore`, `MediaFrameStore` and `OfflineHandoffStore` with `curlDownloadPort`, `ffprobeMediaProbe` and the fixed ffmpeg ports. |
| Large-object writes from the host | `packages/vault/src/object-broker.ts` (new) plus a media Worker route | an `ObjectStorePort` whose `putIfMatch` uploads in bounded parts through the media Worker's R2 binding. The host needs no R2 credential. |
| Highlight readback | `workers/gateway/src/student-lectures.ts`, `packages/contracts/src/student-lectures.ts` | `highlights: readonly StudentLectureHighlight[]` and `highlightStatus: "unavailable" \| "ready"`. Each frame cites its `transcriptRef` span and `playbackSeconds` from `HighlightSetData`. |
| Gateway route wiring | `workers/gateway/src/index.ts` | A hot file held by the MR lane: one additive line, in its own last unit. |

Two constraints the units must respect:

- The download, audio and frame stores buffer whole files (`readFile`) and write them with one `putIfMatch`. The measured
  lecture original is 443 MB (ORIGINALS_FIELDS §3). A host that writes through a Worker must stay under the
  account's Worker request-body limit. LV03 must read that limit from the account and test with a part size under it.
  It must not assume a number. LV03 also changes the stores to stream from disk instead of `readFile`, because
  buffering 443 MB is a memory risk on any host.
- `CommandSandbox.allowedHosts` is deployment configuration. It is the Commons media host list measured by U35
  and must never come from request data. No school cookie is forwarded (DESIGN §2).

## 4. Runtime host options for the host steps

Every option needs ffmpeg, ffprobe and curl next to a scratch disk. The runtime image (`packages/runtime/Dockerfile`)
already installs all three.

| Option | Needs: spend | Needs: secrets | Needs: deployment | Fit |
|---|---|---|---|---|
| **A. Cloudflare Containers**, one per user, bound to `UserRuntimeDO` (RUNTIME_24X7 §4; DESIGN D04) | Container memory, disk and active-CPU billing on the owner's infrastructure ceiling, separate from the $5/day STT ceiling. The measured size and duty cycle are still blank (RUNTIME_24X7 §7). | No new external secret. The gateway issues scoped slices. R2 is reached through the LV03 broker, not an S3 key. | Workers paid plan with Containers; image build and push; container and DO bindings in the gateway; gateway redeploy (owner holds it). | Already the ratified execution host. It reuses BA04.1/BA04.2 and the same per-user boundary as the browser runtime. |
| B. External host (VM or managed sandbox) | A second provider account and bill, plus egress. | A host auth secret, an R2 S3 credential (or a public broker) and vault plumbing for both. | A separate deploy pipeline, a public endpoint and patching. | Works, but adds a second infrastructure owner and a wider secret surface, against "secrets only via vault". |
| C. The student's own machine through the BA runtime | No operator compute; the student's bandwidth and CPU. | The runtime transport credential on the student's machine. | The student installs and runs the runtime with ffmpeg; outbound-only connection. | Good for offline upload (U40) and as a fallback. Lectures process only while the student's machine is on. |
| D. Worker only | — | — | — | Not sufficient: there is no ffmpeg, so no audio extraction or frames. It can host only resolve, transcribe and stitch, which the pipeline already places there. |

**Recommendation: A.** It is the host the design already ratified (D04, RUNTIME_24X7 §2/§4). The protocol and lifecycle are merged.
It adds no external secret, and it keeps one tenant boundary for browser and media work. Owner decisions,
none of which a lane can take:

1. Approve Containers on the account and the infrastructure spend ceiling for media work (instance size, maximum
   media duration, parallelism, retention).
2. Approve the media `allowedHosts` list.
3. Schedule the gateway redeploy, which the owner already holds.

Until then everything up to LV04 is buildable and testable with synthetic ports. Only LV05 is gated.

## 5. Proposed board units

The unit IDs are new (`LV` = lecture video, collision-checked against revision 245). Each unit is about 400 lines or
less, red test first, synthetic video and speech ports, no live download, no paid call.

| unit_id | title | predecessors | implementationScope |
|---|---|---|---|
| LV01 | Default production resolve binding and video-item intake check | U35, U31 | In `workers/media/src/composition.ts`, bind `vaultItemSource(vault)` and `commonsVideoResolver` by default when `OBJECTS` exists. Red test: a composed media Worker registers `media-resolve.resolve` without injected ports and resolves a committed synthetic video item. Also record whether the live collector emits `kind: "video"` items with `bodyFetched`; if it does not, report it as a blocker rather than synthesizing items. |
| LV02 | Lecture pipeline cursor and gateway driver over Worker steps | LV01, U39, U39.1, OR05 | Add `packages/contracts/src/lecture-pipeline.ts` (§3.1); add `workers/gateway/src/lecture-pipeline.ts` and the `"student-lecture-media"` `CollectedSourceQueue` prefix. The driver advances one step per call through `MEDIA`/`dispatchAction`. Host steps return `blocked_source` with "runtime host not bound" until LV04. Tests: replay creates no second artifact; not-video completes as skipped; `waiting_budget` maps to OR05 `waiting_budget`. `index.ts` is not touched. |
| LV03 | Bounded-part object broker for large media writes | U36, BE02 | Add an `ObjectStorePort` that uploads in parts through a media Worker R2 route scoped to `media-bytes/<tenant>/`, with tenant checks at the boundary. Switch the download, audio and frame stores from whole-file `readFile` to streamed reads. Read the account's request-body limit and cite it; never assume one. Tests: a synthetic file larger than one part round-trips with a sha256 match, and a cross-tenant key is refused. |
| LV04 | Media host composition in the runtime | BA04.2, LV03, U36, U37, U42 | Add `packages/runtime/src/media-host.ts` (§3.2) that composes the existing stores with the fixed curl, ffprobe and ffmpeg ports and a config-sourced `CommandSandbox`. Serve the host actions through the BA04.1 verify/admit/status ports. Add the files to the Dockerfile COPY list. Tests: an admitted synthetic slice runs prepare → complete → extract on a local fixture file with a fake fetch host; an unadmitted slice is refused. |
| LV05 | Runtime host binding and deployed readback (owner-gated) | LV04, BA13, LV02 | Container and DO binding config and the gateway `MediaHostPort` adapter over the BA13 broker. Deployment and live readback wait for the owner decisions in §4. Until then the unit lands config and adapter code plus local proof only, with the gap stated. |
| LV06 | Highlight frame readback on the lecture route | U42, U39.1 | Replace `highlights: []`/`"unavailable"` in `StudentLecture` with frames from the committed `HighlightSetData` for the same transcript revision. Each frame carries `transcriptRef`, `playbackSeconds` and `selectionReason`. A frame without a span is never shown. Tests: owner scope is refused across tenants; a stale transcript revision shows `"unavailable"`. |
| LV07 | Highlight selection producer over U41 candidates | U41, U42, MR03, OR05 | Produce a `SelectedHighlight[]` from U41 candidates through the OR05 model-assignment port, automatic path only (refuses without MR03 evidence), with BK04 admission. Dispatch `media-highlights.capture` on the host. Without evidence the result is an explicit "no selection", never a fixture. |
| LV08 | End-to-end synthetic proof of the F3 path | LV02, LV04, LV06 | One committed synthetic video item travels through resolve → stitch → readback across the real Worker/runtime boundaries locally, with fake fetch and speech ports. A second run creates no duplicate artifacts, and the readback shows the segments and frames. |
| LV09 | Gateway route and queue wiring in index.ts | LV02, LV06 | The additive `workers/gateway/src/index.ts` lines that enqueue after collection commit and expose the driver. Taken only when the MR lane releases the hot file. |

What these units do not duplicate:

- U35–U39, U40, U41 and U42 stay as they are; the LV units bind and drive them.
- BA04.1/BA04.2 keep the protocol and lifecycle.
- BA13 owns the gateway-to-runtime broker; LV05 consumes it.
- OR08 owns durable task transitions in general. LV02's cursor is the F3 instance of the OR05 vocabulary, and
  OR08 can absorb it without renaming it.

## 6. Risks and open items

- **Live collector video items.** It is unverified that production collection emits `kind: "video"` with a fetched
  body. LV01 must answer this first.
- **Request-size and memory limits for 443 MB originals.** LV03 measures them; nothing above assumes a value.
- **STT paid authority.** Transcription admission stays with BK04/ST01; this design adds no paid path. Highlight
  selection (LV07) is the only new model call, and it goes through the automatic path, which refuses today
  because no MR03 evidence exists.
- **Container spend.** It is outside the $5/day ceiling (RUNTIME_24X7 §7) and needs its own owner ceiling (§4).
