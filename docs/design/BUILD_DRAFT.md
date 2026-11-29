---
type: Build plan
title: "The runnable LMS-BOT demo slice"
description: "Builder-ready draft defining the demo slice, its work units and expected proofs."
tags: [build, baseline]
x-lms-profile: "1"
x-lms-id: lms.design.build-draft
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.core}
  - {kind: depends_on, target: lms.design.architecture}
---

# BUILD_DRAFT.md — the runnable LMS-BOT demo slice

**Status:** builder-ready draft, 2026-11-29, Asia/Seoul. This document defines future work and expected proofs; it does not report implementation, tests, credential use or deployment. The revised attachments and the current commission supersede the older production design.

> **Errata (2026-11-29):** (1) Paid counter: the canonical implementation is `SqlitePaidCounter` in **`packages/providers`**, not `packages/vault/src/paid-counter.ts` — the §1 table and the B02.6 row below are superseded at the path level (ADDENDA_SUPPLEMENT §4). (2) ORIGINALS_FIELDS tally: the "21 resolved / 11 remaining blanks" figure in §1 is superseded — the current tally is **24 resolved / 8 blank / 1 source conflict** (ORIGINALS_FIELDS.md, reconciled 2026-11-29 after the live session). (3) Speech: "speech-provider compatibility remains an unresolved semantic prerequisite for live STT" (below) is resolved — `microsoft/mai-transcribe-2` via OpenRouter (PR #34 decision; adapter merged in PR #38 with a verified live call). (4) `TerraDecisionAdapter` (§1, B02.6 row) was removed from the live tree: a chat-model route must never stand in for the Decider, whose backend is Perplexity `perplexity/pplx-decider-v1.3` (DECIDER_SKILL.md §0).

## 0. Constitution and premises

**[Said]** Build the competition demo path, using five Workers: `gateway`, `collector`, `media`, `digest`, `study`. Keep server-side per-user isolation, LangGraph + LangChain, Markdown vault + SQLite, API-key providers, `low / medium / high`, and `ci` + `policy`. Use the owner's Cloudflare account and vault-held OpenAI key for testing; the model/STT ceiling is **US$5 per user per day**. Preserve the owner's **Terra** test-model choice; §1 resolves it to a provider profile, independent of reasoning effort or merge governance. The agent drafts; the user submits. Attendance is not a headline feature. [S1–S4]

**[Implied]** The demonstration must traverse real implementation boundaries and preserve source evidence. A synthetic fixture proves its declared path; it does not prove a fresh SSU login or a live transcription service. Credentials, cookies, provider keys and unnecessary personal details never enter code, logs or public fixtures. One authenticated tenant remains attached to each run, artifact and storage operation. [S2, S5]

**[Inferred—estimate of intent]** “Demo path” means a small working vertical slice, not completion of every feature in F1–F5. Therefore the final milestone demonstrates session/timetable, collection, one lecture-to-transcript path, digest/calendar, and one published study page. It does not claim screenshot selection, offline alignment, direct attendance execution or every background feature is finished. Those requirements remain in the backlog.

| Working principle | Concrete consequence and reason |
|---|---|
| `architect`, `boundary-discipline` | Define shared types in `packages/contracts/` first; independent workers otherwise diverge at handoff. |
| `sequence-verifiable-units`, `tdd`, `prove-it-works` | Each change has one observable behavior, a failing/passing case and readback; a large feature label is not evidence. |
| `subtract-before-you-add` | Build only the runtime, storage and provider surface this slice consumes; do not restore machinery removed by the demo revision. |
| `make-operations-idempotent` | Repeating collection/download/publication should preserve completed outputs, because rehearsal requires reruns. |
| `never-block-on-the-human` | Resolve reversible choices and genuine source observations autonomously; move to a ready synthetic task when a live-only field is missing. |
| `in-your-own-words`, `explain-the-number` | State the unit's intended behavior and bind reported numbers to the measured command/commit; a label or estimate is not a result. |
| `separate-before-serializing-shared-state` | One writer owns shared types, exports and migrations at a time; parallelism belongs in independent implementation files. |
| `blast-radius`, `show-me-your-work`, `guard-the-context-window` | Record affected consumers and the decision in the PR/ledger; keep proof concise enough to inspect. |
| **Intent over wording** | Preserve terms such as `Terra`, `1:1`, `출석` and `ci` + `policy`; label estimated interpretations. |
| **Feedback means destructive innovation** | Replace stale seven-owner paths and broad dependency closure with the five-Worker demo handoffs below. |
| **Completion is judged by the reader** | A builder can identify input, implementation path, failure, readback and remaining blanks without guessing. |

**Free/creative zones:** private helper names, UI composition within the supplied study-page rules, bounded parallelism, and prompt phrasing may change with a recorded reason. This draft chooses three course reads, one browser operation, one heavy media task, and one paid call at a time per user as reversible starting values. Preserve the contracts and the cap; do not introduce another scheduler or model-decided completion test. No staging environment, passkeys, branch-protection gate, reservation ledger, multi-image retention or full RSI engine is part of this slice.

**[Inferred defaults and disconfirmers]** Three course reads is an initial throughput choice; source throttling or browser contention disconfirms it and requires a lower limit. Pinned pnpm/TypeScript is a workspace choice; an adopted repository toolchain disconfirms it and should be reused. The selected-subset interpretation changes if the owner adds a named feature to the demonstration. SQLite progress follows the confirmed server product; a later explicit offline-first progress requirement would reopen that choice. None of these decisions waits for another permission request.

## 1. What exists, what is now resolved, and what is still blank

The repository tree at [`a170f8ee0c2983418f7ea265c433d651e18e0775`](https://github.com/tamnagenius123-web/LMS-BOT/tree/a170f8ee0c2983418f7ea265c433d651e18e0775) was read. It contains the five Worker/package directories and documents, but no application source, package manifest, installed SpecKit scaffold or executable CI workflows. Builders must not treat those directories as implemented modules. [S5]

`ORIGINALS_FIELDS.md` is now the supplied extraction from the measured workflow. Its own tally is **21 resolved sub-fields, 11 remaining blanks and one source conflict**, before the Terra verification below. We read that artifact; we do not claim to have independently rerun the underlying private workflow. It replaces the obsolete blanket “originals missing” state. The table lists fields relevant to this slice. [S2]

| Implement from the supplied fields | Remaining live/configuration blank | Next builder action |
|---|---|---|
| Enter through the LMS main page's **통합 로그인**; replace vault email autofill with the student's configured number; do not use the failing direct `xn-sso` path | Literal selectors; positive authenticated-success probe: `____` | Grok observes the actual page and records the smallest sanitized route/probe fixture. Never publish the owner's account identifiers. |
| Automated smartID submission has stalled or killed the renderer; user takeover is the working path; Canvas requires an additional login | Browser-idle/interaction limit: `____` | U19 uses manual takeover from the start when needed; never repeatedly click submit. Configure a bounded session setting after one observed run. The recorded 15-second wait is not a timeout specification. |
| LearningX iframe supplies `content_id`; verified Commons/CDN patterns resolve MP4/PDF; attachment-only items use top-level `sessionless_launch` | Per-operation cookie/API matrix; most Canvas course IDs: `____` | Capture available read routes and match course/term/section; preserve unresolved bindings instead of guessing. |
| Audio is mono 16 kHz, 64 kbps MP3; chunks are 600 seconds with **zero overlap**; empty chunk aborts assembly | Exact original STT model and equivalent compatible speech adapter: `____` | Implement the resolved pipeline now; verify a speech profile before a live U38 dispatch. |
| Study-unit order, source locators, dale-ui rules, markers and count reconciliation are supplied | No missing behavioral field for the selected page; progress conflict is resolved below | Implement the extracted requirements and cite their section; do not invent additional source-recovery gates. |
| Owner's Cloudflare account, vault key and $5/user/day cap are decided | Account access, live balance and a successful provider call: `____ (not tested)` | Reuse the existing authorization and inspect the configured account during implementation; do not re-ask already settled questions. |

**Terra resolution:** the current official OpenAI model page identifies `gpt-6.1-terra`, supports the three requested reasoning efforts and structured output, and does not support audio. Use that verified public ID for text-test configuration; account availability remains untested. It is not the STT model. [E1]

The extraction also leaves the attendance-marker DOM selector and exact DeepSeek-harness source/revision blank: `____`. Neither is a prerequisite for this selected slice. The original speech model and pricing revision remain blank: `____`; a verified compatible speech profile is required before paid STT.

**Source conflict resolved — progress:** use SQLite as the authoritative progress store, matching `school.md`'s `read_progress`/`getProgress`/`setRead` standard and the confirmed server-backed product. Browser storage may cache display state but cannot override server progress. This is a design choice between conflicting originals, not a claim that the skill prescribed SQLite. A shared static export omits saved progress, as the source requires. [S2 §5]

## 2. Runtime placement for this slice

| Actual location | Build responsibility |
|---|---|
| `workers/gateway/` | Public entry/session binding, single action gate, run control, model/speech broker, and the per-user Runtime/Secret/Knowledge DO hosts. |
| `workers/collector/` | SSU session probes, timetable, verified course/API reads, body collection and media-source discovery. |
| `workers/media/` | Download/audio/chunk/STT plans and result validation; fixed subprocesses execute in the per-user Node runtime. |
| `workers/digest/` | Notice summaries and calendar candidates, followed by deterministic validation and storage through the gateway. |
| `workers/study/` | Evidence-pack assembly, study-page production and publication requests. |
| `packages/contracts/` | The sole definitions of cross-worker artifacts, gateway/plugin/collection, model and speech contracts. |
| `packages/core/` | LangGraph runner, static plugin registration, action gate and bounded course fan-out. |
| `packages/providers/` | Provider transports, deterministic effort/price/route decisions, and broker use of the shared counter. |
| `packages/vault/` | Credential/session encryption, R2 Markdown/raw/media storage, SQLite index/progress adapters and `SqlitePaidCounter` in `src/paid-counter.ts`. |
| `apps/web/` | Claude-owned connection/takeover/status/calendar/study surfaces against these contracts. |

Workers use MCP/service bindings rather than importing another Worker's implementation. Browser/media commands run in one per-user Node environment under `packages/core/src/runtime/`; they are not attempted inside a plain Worker request. Keep one deployment image and resume the last completed stage from persisted references. This is enough for the selected demo; it does not imply multi-release recovery.

The shared collection definitions and `lms-watch` specimen accompanying this draft are the starting contract. Do not copy its types into another package. Existing specimen names include `Artifact<T>`, `EvidencePack`, `ActionRegistration<I,O>`, `CollectionPort`, `CollectionStore`, `CollectionRound` and `CollectionSnapshot`. `ModelPort.generate`, `DecisionPort.choose` and `ReasoningEffort` belong to `packages/contracts/src/model.ts`; the provider implementations are `TerraTestAdapter` and `TerraDecisionAdapter`. The supplied `packages/contracts/src/domain.ts` now defines `SessionHandle`, `Timetable`, `CourseBinding`, `MediaBundle`, `Transcript`, `NoticeDigest`, `CalendarCandidate`, `CalendarEvent`, `StudyPageDraft`, `PublishApproval` and `PageProgress`; their implementing adapters remain future work. `SpeechPort` is the speech boundary, with live compatibility still unresolved.

## 3. Exact first builder sequence

Start from a repository checkout and make the first isolated unit branch. These commands are the builder entry sequence, not commands claimed to have been run against the repository by this drafting commission:

```sh
git fetch origin
git worktree add ../LMS-BOT-b00 -b build/b00-1 origin/main
cd ../LMS-BOT-b00
git rev-parse HEAD
git status --short
```

Read the current `AGENTS.md`, `docs/spec/SPEC_DRAFT_v2.md`, revised `docs/design/` baselines and `ORIGINALS_FIELDS.md`; then execute B00.1 below. If main changed after this draft's inspected SHA, reconcile that diff first. Adopt the snippets through the listed child units, never as one large feature commit. The optional standalone snippet archive has its own pinned dependencies and replay commands in `SNIPPETS.md`; it does not install repository workflows or mark units merged.

The logical prerequisite chain is **B00 → B01 → B02**, then the fourteen selected U units, then U61. B00/B01/B02 are planning aggregates; their child cards below are the actual commit-sized work. Before claiming a split aggregate, replace it in `roadmap/units.json` with its child nodes and redirect outgoing dependencies to the terminal child, or every terminal child when they are independent. Keep the parent name as a planning label; do not invent an automatic parent-merge state. The supplied 18-node roadmap is an initial logical seed, not evidence that these aggregates fit one commit.

Source reconciliation comes first because it removes already-resolved blockers. CI establishes the shared completion signal; contracts then precede runtime/storage adapters. Credentials precede sessions, complete collected bodies precede derivation, and transcript/source integrity precedes page publication. This ordering prevents a visually complete page from concealing a missing source or paid-service boundary.

| Order / child | Concrete output | Proof before moving on |
|---|---|---|
| 1 — B00.1 | Reconcile current HEAD, revised attachments, this draft and `ORIGINALS_FIELDS.md`; update `docs/spec/sources.md` and the relevant `.specify/specs/*/tasks.md`. | Paths match the five-Worker README; supplied fields replace obsolete blanks; AGENTS unchanged. |
| 2 — B01.1 | Minimal `.github/workflows/{ci,policy}.yml`, logic under `ci/policy/`, dependency-free bootstrap cases. First-install policy temporarily uses `pull_request`. | Missing blast-radius/required decision row fails; valid example passes; no secrets or write token. |
| 3 — B01.2 | Move ordinary policy to trusted-base `pull_request_target`; add `ci/affected/` selection for the implemented tests. | Deleted/unmapped/workflow changes widen to ALL; unavailable diff fails; required `ci`/`policy` always report. |
| 4 — B02.1 | Pinned pnpm/TypeScript workspace, package entrypoints and a minimal build for the five Workers/runtime/web shell. | Frozen install, typecheck and build run against files that actually exist. Record exact versions, not `latest`. |
| 5 — B02.2 | Adopt `packages/contracts/src/{artifacts,plugin,gateway,collection}.ts`; add model/speech/session/media types as their first consumer appears. | One serialization/invalid-reference case; no exported `any` or duplicate types. |
| 6 — B02.3 | One action gateway, per-user run state, static plugin registry and MCP transport; one small LangGraph run. | Audit is written before dispatch; a refusal is recorded; two synthetic users demonstrate one cross-user denial. |
| 7 — B02.4 | Minimal R2 artifact/Markdown commit and SQLite projection adapters, plus tenant-scoped readback. | Write one immutable artifact, advance its head, read it through the index; retry creates no duplicate. No exhaustive crash matrix. |
| 8 — B02.5 | One Node runtime image with browser, curl/yt-dlp, ffmpeg/ffprobe; fixed command dispatcher and stage-reference persistence. | Tiny synthetic media round-trip plus one stopped/resumed stage; same-user browser handle stays scoped. |
| 9 — B02.6 | Adopt model/speech contracts, `TerraTestAdapter`/`TerraDecisionAdapter`, deterministic routing and `packages/vault/src/paid-counter.ts`. | Fake transport proves low/medium/high dispatch and same-user paid serialization; unavailable speech profile fails before sending. |

**B02.6 sub-splits:** separate contract/broker adoption, OpenAI text transport, and speech/counter integration if the combined diff exceeds the unit limit. The text-test profile caps input at 24,000 tokens and output at 4,096 tokens, uses the provider's token-count endpoint, and conservatively debits the shared SQLite counter before one serialized paid request. These are configurable demo bounds, not source measurements or a reservation ledger. No fallback silently raises reasoning effort, changes the provider or spends beyond the cap. Implement Anthropic/OpenRouter behind the same interface as separate tasks; the first end-to-end rehearsal uses the owner's configured OpenAI path. BAZE remains an unevaluated candidate, not a prerequisite.

Record the first main ALL result after bootstrap, and use the revised CI plan's manual main-green observation; do not turn it into a third merge gate. PR checks remain `ci` + `policy` with a clean merge. No branch-protection setup or approval reviewer is required. Ordinary PR CI uses synthetic data and fake paid transports. [S3]

**Size rule:** aim for 150–350 changed lines per child, including tests/docs/configuration; split before approximately 400. Figures are planning estimates. A generated lockfile is counted and isolated if it is unavoidably larger; report the actual size and generation command rather than hiding it. A split child preserves typecheck and produces a usable boundary; no red application commit is presented as complete.

Use these named seams if their combined diff exceeds the limit; each later child depends on the preceding one and retains the corresponding readback in §4. Actual counts remain `____` until a diff exists.

| Likely split | First observable child | Next observable child(s) |
|---|---|---|
| B02.3 | `B02.3.1` action gate + committed audit/refusal | `B02.3.2` one graph + registry; `B02.3.3` MCP transport |
| B02.4 | `B02.4.1` immutable write + authoritative head | `B02.4.2` SQLite projection + scoped readback |
| U19 | `U19.1` service-specific handle/probe state | `U19.2` takeover + verified same-session continuation |
| U31 | `U31.1` frozen-set fan-out/retry contract | `U31.2` concrete SQLite sync-state/revision persistence |
| U38 | `U38.1` chunk plan/offsets and stored receipts | `U38.2` metered speech dispatch/resume |
| U49 | `U49.1` evidence-to-unit draft | `U49.2` integrity/marker rules; `U49.3` desktop/mobile rendering integration |
| U51 | `U51.1` exact-revision publication | `U51.2` SQLite progress; `U51.3` frontend reload/readback |

## 4. The fourteen-unit build path

Preserve this order for the first integrated rehearsal:

`U18 → U19 → U29 → U30 → U31 → U35 → U36 → U37 → U38 → U39 → U43 → U44 → U49 → U51`

Each unit consumes B02's shared ports plus its stated inputs. Its PR includes the exact source/fixture and the proof below. All filenames are proposed implementation locations, not files claimed to exist today.

### U18 — credential/session vault

**Input:** authenticated application tenant, separately supplied school credential fields and provider-key reference. **Build:** `packages/vault/src/credentials.ts`, with the gateway's SecretDO wrapper. SecretDO is the sole ciphertext authority for credentials and later session jars; return opaque references, never plaintext. Collector stores handles and validity observations only. Replacing/removing a credential invalidates dependent sessions. No key-rotation framework is required.

**Failure:** wrong tenant/reference is denied; empty or invalid input is rejected without logging secret values. **Readback:** store synthetic credentials, retrieve them only through the allowed operation, confirm stored data is ciphertext and another synthetic user cannot access it. Red→green covers that boundary, not cryptographic implementation internals.

### U19 — session-first login and minimum takeover

**Input:** U18 references and the actual LMS/Canvas/u-Saint service being accessed. **Build:** `workers/collector/src/session.ts` plus the minimum gateway/web takeover bridge. Reuse an encrypted service-specific session, probe it, and request takeover if absent/expired. Enter via LMS **통합 로그인** and use the configured student number, not vault email autofill. Keep Canvas's additional login distinct.

This unit includes only the U20/U21 behavior necessary to enter the demo; it does not require their complete backlog implementations. Treat submit stalling/renderer death as an unknown result and hand control to the user; never repeat clicks automatically. **Failure:** `reauth_required`, `source_required` for an unobserved selector/probe, or explicit renderer failure. **Readback:** after takeover, a verified read-only authenticated page succeeds in that same user's session. “Finished” from the UI alone is insufficient.

### U29 — timetable and course binding

**Input:** u-Saint session and a captured timetable response. **Build:** `workers/collector/src/timetable.ts`, producing `Timetable` and explicit course bindings by term/section/source identity. The supplied weekly course pattern is a reference, not a hardcoded live timetable; exact period values and Canvas IDs come from capture.

**Failure:** same-name sections or missing IDs remain `unresolved`; no title-only binding. **Readback:** stored normalized meetings open their original capture; one duplicate-title fixture stays unresolved. A synthetic timetable can exercise the chain while an actual u-Saint route is being observed; label the run accordingly.

### U30 — complete body-bearing course inventory

**Input:** bound course target and service session. **Build:** `workers/collector/src/canvas-source.ts`, implementing the shared `CollectionPort` using observed read routes first, browser fallback only where necessary. Follow pagination and retrieve changed item bodies, not just titles. Preserve item ID, revision/update time, body hash and source location.

**Failure:** login HTML, failed pagination or missing body becomes awaiting-auth/failed/incomplete, never an empty successful course. **Readback:** stored `RawItem` opens its fetched body; a missing page/body makes the snapshot incomplete. The cookie/API matrix remains observation-backed; do not invent a token or endpoint from a familiar Canvas shape.

### U31 — deterministic fan-out and join

**Input:** U29's frozen target-course set and U30's collection port. **Build:** the supplied `packages/core/src/collection.ts` / `plugins/lms-watch/src/index.ts` contract, persisting `SourceSyncState`, per-course results and `Artifact<CollectionSnapshot>`. `DailyBudgetSnapshot` measures source-request units; it is separate from the one shared model/STT dollar cap.

**Failure:** a missing course result is failed/partial, not PASS. The round must account for every initial target; normal `retry-failed` dispatches only failed courses and deduplicates by item ID + revision/body change. Auth continuation is explicit `mode: "resume-auth"` with named `resumeCourseKeys`, issued after verified takeover; only those awaiting-auth members of the same frozen target set resume. **Readback:** retain one successful course while another fails; normal retry adds no duplicate artifacts. A separate awaiting-auth case remains unchanged until the verified continuation resumes that course. No LLM planner participates in completion.

### U35 — source-backed video resolution

**Input:** one captured LearningX viewer item. **Build:** `workers/media/src/resolve-video.ts`. Extract `content_id` from `commons.ssu.ac.kr/em/<content_id>`; confirm the tenant path from the embed/thumbnail and resolve the documented Commons CDN MP4. Keep the actual observed URL/source evidence with the result. Do not treat the old-LMS path as a universal Canvas rule. [S2 §3]

**Failure:** absent ID, inconsistent path or unsupported player yields `source_required`/`source_unavailable`. For this first slice choose one verified Commons lecture; EverLec and attachment-only `sessionless_launch` extensions remain separate. **Readback:** resolved media is attributable to the selected viewer and passes the later media probe. Do not attach school cookies to the observed tokenless CDN by default.

### U36 — download and preserved original

**Input:** U35's verified source reference. **Build:** `workers/media/src/download.ts` and a fixed runtime command. Use the supplied curl/yt-dlp rules, including playlist detection, merged MP4, fixed source UA and optional scoped cookies/referer. Validate readable duration with ffprobe; save the original and its linked metadata before continuing. [S2 §4]

**Failure:** transport error or unreadable duration leaves an incomplete artifact. **Readback:** re-open the saved bytes and metadata; re-running with the same input reuses a valid existing result. This retains the source's resume behavior without allowing an unrelated existing filename to stand in for the requested lecture.

### U37 — audio extraction

**Input:** the validated original video. **Build:** `packages/core/src/runtime/extract-audio.ts`; use ffmpeg `-vn -ac 1 -ar 16000 -b:a 64k` to produce MP3. Retain the original, audio reference, duration and extraction settings in `MediaBundle`. [S2 §4]

**Failure:** absent audio stream or failed output probe stops this stage visibly. **Readback:** ffprobe confirms mono, 16 kHz MP3 with expected duration; the original remains accessible. Use a tiny synthetic clip for ordinary tests, not a private lecture checked into Git.

### U38 — metered chunk STT

**Input:** MP3, selected compatible `SpeechPort` profile and the shared daily counter. **Build:** `workers/media/src/transcribe.ts` plus provider adapter integration. Default 600-second hard cuts with **0-second overlap**, preserving offsets. Request diarization, word timestamps and clean transcription, with optional ko/en hint; keep the recorded 3-second inter-chunk spacing unless a documented adapter rule replaces it. [S2 §4]

The original wrapper/model ID is still unknown. `gpt-6.1-terra` cannot process audio. A fixture may supply recorded/synthetic speech responses, but live dispatch waits for verified speech capability and pricing; return `speech_provider_required` rather than silently changing provider or losing required timing. **Readback:** each chunk's output, source offset and usage are stored; repeated invocation skips completed matching chunks. Counter admission includes this call and all other model activity.

### U39 — stitch transcript and timestamp index

**Input:** ordered chunk results and source offsets. **Build:** `workers/media/src/stitch.ts`. Apply the extracted segment/text assembly rule, join chunks with a blank line, and convert relative segment/word times to lecture offsets. Do not add overlap-dedup logic to a zero-overlap source pipeline. Preserve raw responses and any proposed correction separately. [S2 §4]

**Failure:** an empty chunk aborts final assembly; completed chunks remain reusable. **Readback:** a tiny fixture with a shortened configurable chunk size verifies ordering/offsets; deleting one chunk prevents a final complete transcript. Sum actual chunk usage, marking missing/uncertain billing as unknown rather than zero.

### U43 — source-linked notice and date candidates

**Input:** collected notice bodies plus the relevant transcript and course/week evidence pack. **Build:** `workers/digest/src/notice-digest.ts`. Known classification uses low effort; summary/date extraction uses medium. Produce `NoticeDigest`/`CalendarCandidate` with exact notice revision or transcript time-span references.

**Failure:** invalid JSON, unsupported source reference or ambiguous relative date remains unresolved. A lecture utterance may produce a candidate, but this slice does **not** claim `video_only_as_of` without U45's comparison coverage. **Readback:** a clear due date yields a candidate with the original text; “next time” without a resolvable date remains a proposal rather than a fabricated appointment.

### U44 — deterministic internal calendar apply

**Input:** U43 candidates and U29 meeting occurrences. **Build:** `workers/digest/src/calendar.ts` using gateway/vault storage ports. Resolve exact event identity and Asia/Seoul times from supported evidence, upsert by stable event key, and distinguish proposed/confirmed/cancelled/superseded states.

**Failure:** conflicting dates or an unmatched cancellation stay proposed. A changed notice supersedes the prior version rather than creating an unrelated duplicate. **Readback:** query the event, open its source and exact class occurrence, then rerun the same candidate and observe one event. This is internal product data, not a proxy for an external submission.

### U49 — one source-faithful study draft

**Input:** a course/week `EvidencePack` containing selected original items/transcript and their derived digest/calendar links. **Build:** `workers/study/src/build-page.ts`. Use high effort for outline/final assembly and medium effort for bounded unit writers, as the reference supplement requests; calls still traverse the single paid broker. [S6 §3]

Preserve the source unit order: header → cue → body stream → summary → read check, with stable unit IDs and source locators. Keep professor quotations verbatim and distinguish them from generated interpretation. Use the supplied dale-ui fonts/tokens/layout and marker meanings; if a professor core-sentence/emphasis list is absent, leave its markers absent. Do not invent it. Reconcile input chunks, self-test items and checkpoints against the output's actual expected counts; historic source examples are not this demo's counts. [S2 §5]

**Failure:** absent evidence reference, missing unit/chunk, invented professor attribution or invalid marker use leaves a failed/draft result. These minimal U50 checks are folded into U49; the whole U50 backlog is not a prerequisite. **Readback:** open one draft on desktop/mobile, inspect source links and compare expected/actual counts. No transcript/material `1:1` alignment is claimed without U47.

### U51 — publish the reviewed page and persist progress

**Input:** U49's valid draft and user confirmation bound to that exact revision. Confirmation remains the revised design's **[Inferred default]** so the reader can review the generated page; an explicit source requirement for automatic publication would disconfirm it. **Build:** `workers/study/src/publish.ts`, `packages/vault/src/progress.ts`, and Claude's `apps/web` integration. Publish Markdown/page artifacts through the same head/index protocol. Store read checks, self-test checks and checkpoint checks in SQLite by tenant/page/stable unit/item ID; compute the displayed total from the current page structure.

**Failure:** stale draft confirmation cannot publish a later edit; another user cannot read or change progress. **Readback:** publish, mark one item read, reload and re-query the server; the header and item state agree. A static shared export contains no saved progress and tells the user that progress will not travel. This resolves the source conflict without building a separate synchronization product. [S2 §5]

## 5. Minimal completion proof and team handoff

U61 is the demonstration of **this subset**, not completion of its older full dependency closure. Run one trace through two synthetic courses (one collection failure retained visibly), one small media fixture, one transcript, one dated notice/calendar event and one study page with reload-persistent progress. Include one cross-tenant rejection and one idempotent rerun. Keep live SSU/provider checks explicitly distinguished from fixture execution. Do not add U55a/U56/U57–U60/U62–U63 as hidden demo gates.

The owner already assigned 6 Pro the build foundation/architecture, Claude the UI, Grok optimization and real-browser checks, and Muse spec/coordination. Contract definitions, shared package exports, migrations and CI remain single-writer files while claimed. Grok can observe the remaining selectors and course bindings while other builders exercise synthetic ports; Claude can work from the study contracts before all live sources are ready. [S4]

Every PR uses `## Unit ID` with one exact unit/child ID, `## Blast radius`, and a concise `## Verification`: contract-before-code, actual red→green output, command/test scope, readback and remaining limitations. Append the existing five-column `decisions.tsv` row. No separate per-unit manifests, artifact-hash ledger or log archive is introduced. A documentation-only step records a specific N/A instead of fabricated execution. The roadmap receives the PR/CI/merge events; “ready” means unclaimed with all predecessors merged, not a new state or an agent's claim that tests passed. [S3, S4]

**Decisions/dissent kept narrow:** the stale seven-Worker/module names are replaced by the five current folders; unchanged dependencies in the long production ledger do not re-expand the approved demo subset; SQLite wins the documented browser/server progress conflict for the reason in §1. Speech-provider compatibility remains an unresolved semantic prerequisite for live STT; actual login selectors/probes and account access also require observation. Build and exercise the independent paths while resolving them. Do not label synthetic STT or a fixture session as live merely to complete the presentation.

## Sources

- **S1:** revised `PRODUCTION_PLAN(1).md` §1.2 and revised `DESIGN(1).md`, applied with the current commission's explicit five-Worker precedence.
- **S2:** supplied `ORIGINALS_FIELDS.md` §§1–9; source-extracted measured/convention fields, with unresolved fields and the progress conflict preserved.
- **S3:** revised `CI_PLAN(1).md` and `SPECKIT_PLAN(1).md`; demo evidence, canonical package/spec paths and two-check merge procedure.
- **S4:** current `SPEC_DRAFT_v2.md` §§6-0, 6-7–6-9, 8; `decisions.tsv`; repository `AGENTS.md`.
- **S5:** current `README.md` and the inspected repository tree linked in §1.
- **S6:** `REFERENCE_SUPPLEMENT.md` §§1–5; source states/evidence packs, single gate, per-course completion, bounded offline improvement and unevaluated BAZE candidate.
- **E1:** [OpenAI GPT-6.1 Terra model documentation](https://developers.openai.com/api/docs/models/gpt-6.1-terra), consulted 2026-11-29. Public capability documentation does not establish the owner's account access or a successful live call.
