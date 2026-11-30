---
type: Addendum
title: "Browser-agent roadmap addendum"
description: "Implementation-plan addendum for the browser-agent, Decider, voice and learner-memory follow-up: unit order, evidence scope and merge discipline."
tags: [browser-agent, addendum]
x-lms-profile: "1"
x-lms-id: lms.design.browser-agent-roadmap
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.browser-agent-design}
---
# BROWSER_AGENT_ROADMAP_ADDENDUM.md

**Revision:** 2026-11-29, browser/Decider, voice and learner-memory follow-up. **Status:** implementation plan; no repository change, claim, paid execution or deployment is performed by this commission. Prior design files remain preserved. Repository evidence is pinned through `5ce66f422ba796a0016691347302f66457ba97d5`; refresh current state before implementation.

## 0. Constitution, premises and authority

**Said.** The owner wants a browser-only agent separate from chat, **Decider** backed by fixed Terra / GPT-6.1 (`gpt-6.1-terra`), durable 24/7 availability and tenant improvement. Later instructions add duplex voice, user-confirmed learner memory and Socratic Neural Wiki personalization. The corrected reference is **OpenBot**. Deployment remains GitHub → Cloudflare with five Workers. **US$5/user/day** covers model/STT, voice, browser decisions and RSI together. Merge remains **`ci` green + `policy` green + clean merge**. [S1–S3, G1]

**Implied.** Existing merged helpers are inputs to this work. Their synthetic tests do not establish a working SSU browser, remote authentication, durable Cloudflare bindings or a live application. Preserve the fourteen-unit demo order and attach the missing browser integration alongside it.

**Inferred implementation direction.** Gateway `UserRuntimeDO` remains the sole scheduler/paid-admission owner. The portable `packages/core/src/browser-graph.ts` factory belongs logically to collector and executes in `packages/runtime`; `workers/collector/src/browser-plan.ts` supplies school plans. Runtime does not import Worker implementations. Use `agent-browser`, supported portable auth under `UserSecretDO`, and the existing Terra choice adapter behind Decider. Neural Wiki content and tuning live under `UserKnowledgeDO`; runtime stores operational leases and pinned content references. [E3; companion design/memory addenda]

| Working principle | Consequence and reason |
|---|---|
| Preserve observed work | Read actual PRs, code and evidence before allocating work; a stale all-unclaimed example must not overwrite completed units. |
| One authority per boundary | Reuse shared contracts, action audit, scheduler and paid counter; duplication would split identity, spending or completion decisions. |
| Small observable changes | One unit is one PR, potentially several typechecking commits. Aim below about 400 changed lines; split broad boundaries before implementation. |
| Evidence has a scope | Record synthetic, local runtime, deployed synthetic, live provider and live SSU separately. Merge state does not imply any particular evidence stage. |
| Models propose bounded actions | Code validates the task, permitted action, current observation/ref, budget and resulting state; page content cannot grant authority. |
| User tuning cannot amend invariants | Tenant overlays may improve permitted behavior; they cannot rewrite credentials, caps, submission/attendance rules or the shared manual. |
| Personal memory needs an exact user confirmation | Proposed learner claims cannot become cross-session personalization through an inferred approval. Observed events and authorized derived tuning remain separately typed. |

**Free/creative zones:** fixture factoring, private helper names, UI presentation within the existing design, bounded observation compression, and implementation of the declared ports. Reasons for changes belong in the PR/ledger. Provider/data-recipient authority, a higher cap, secret handling and product scope are outside those zones. This plan introduces no extra approval procedure.

## 1. Start from the repository that exists

The complete tree was first inspected at `7867557a3e61b608677af2284c2dc164aea7d300`. Main then advanced to `5ce66f422ba796a0016691347302f66457ba97d5`, merging U49 in PR #26. Both observations are preserved in the research memo. [G1, G2]

| Already merged | What its evidence establishes | Browser work still needed |
|---|---|---|
| B00/source register, F1–F5 feature files, B01 workflows and B02 package/contracts/gateway/storage/provider/runtime foundations | Implemented modules and installed deterministic CI; foundation PRs #2–#12 | Reuse them. No repeated repository or CI bootstrap. |
| U18/U19, PRs #11/#13 | Encrypted credential operations and scoped session-handle expiry/revocation fixtures | Real app principal, remote auth probe, portable session state and takeover. U19 explicitly excluded live login. |
| U29/U30/U31, PRs #14–#16 | Synthetic timetable binding, Canvas outcome adapter, complete-body traversal, bounded fan-out and diff | Actual u-Saint/Canvas fetch/session adapters and browser fallback. |
| U35–U39, PRs #17–#21 | Resolution/stitching fixtures and local synthetic curl/ffmpeg/ffprobe proofs | A live lecture/STT route remains distinct evidence. |
| U43/U44/U49, PRs #22/#23/#26 | Date/calendar/draft modules; U49 reports 177 local fixture tests at its tree and zero paid calls | Action wiring, rendering, U51 publication/progress and the bounded U61 integration proof. |

The provider foundation PR #9 records one live Terra text call and counter readback. That does not verify browser decisions, SSU, speech or voice. Its counter has a tenant balance/active marker; durable per-request receipt readback remains work. UI PR #6 was open at the inspected revision; coordinate without claiming its files. [G3–G7]

**Observed runtime gaps:** collector's index is `/health` only. Gateway's index wires a ping action with request-envelope identity and MemoryAudit. Runtime `main.ts` probes tools, executes synthetic ffprobe and exits; `browser.ts` checks a scoped handle and binary presence without opening a page. Existing `wrangler.toml` files are empty-binding scaffolds. “No Wrangler configuration exists” and “application code is absent” are now stale statements. [G8]

Keep the fourteen implementation units and their U61 proof in the original order:

`U18 → U19 → U29 → U30 → U31 → U35 → U36 → U37 → U38 → U39 → U43 → U44 → U49 → U51 → U61`.

BA/RI/ST/VX/MY cards consume merged predecessors without reopening them. U51 may continue with fixture inputs. Voice and learner memory are additional acceptance slices that may follow browser proof or develop in parallel; neither adds a prerequisite to the old U chain. Each live claim needs its own readback.

## 2. Builder entry and parallel waves

Before editing code, read current `AGENTS.md`, `PLAYBOOK.md`, `COLLABORATION.md`, the relevant feature cards and the latest main/PR state. Current AGENTS defines **one PR per unit**, not one commit per unit. Every commit still typechecks. [G9]

The allocation board's current location, generation and owners remain `____ (not visible in the inspected repository)`. An open PR is evidence of activity, not authority to take its files. The existing allocation owner resolves the task/resource claim before implementation; this design itself claims nothing. Shared contracts, package exports, Worker entrypoints, migrations and `decisions.tsv` remain single-writer resources.

First executable sequence:

1. Reconcile actual merged/current PRs with proposed BA/RI/ST/VX/MY records. Preserve historical evidence; never install the archived all-unclaimed seed as a current board.
2. Define BA01 contracts. Other lanes may prepare source fixtures and implementation drafts without editing the contract writer's files.
3. Run BA02 → BA03.1 → BA03.2 for identity, admission and durable receipts; BA07 can proceed against frozen contracts. BA11 can use an already authorized observation tool. ST01 attaches to U37/U38; VX and MY have their own branches below.
4. Build BA04.1 → BA04.2 → BA05 → BA06. BA09 follows the same-session boundary; BA08 follows the decision/runtime ports.
5. Compose BA12.1 → BA12.2 and BA13. BA10 proceeds with the UI owner from the frozen event/takeover contract. BA14 closes wakeup/restart; BA15 proves the integrated browser path.
6. MY supplies canonical learner/tuning storage and confirmed snapshots. RI01/RI02 may develop against those contracts; RI04 requires implemented storage before activation. The shared U57–U59 engine remains deferred.

Each numbered wave is dependency guidance, not a merge lane or review gate. Independent cards may run concurrently when their assigned resources do not overlap.

## 3. Browser-agent units

**All rows are proposed, not claimed or completed.** Line estimates include handwritten implementation/tests and are planning ranges, not measured diffs. Every unit supplies architect signatures, an actually observed red→green where applicable, the named readback, blast radius and the existing five-column decision row. Broad cards must split if the actual diff exceeds the approximately 400-line boundary.

| Unit / dependencies | Output and proposed paths | Failure and completion readback | Estimate / lane |
|---|---|---|---|
| **BA01** — merged B02 contracts, U19/U30 | `packages/contracts/src/browser.ts`: `BrowserTask`, `BrowserObservation`, `BrowserCandidate`, `BrowserStepReceipt`, `BrowserProfileRef`, `TakeoverLease`, internal `BrowserPort`; `runtime.ts`: `RuntimeSlice`. Extend existing types where applicable. | Unknown actions, stale/mismatched refs and secret-bearing fields fail validation. Serialize a synthetic observation/request/receipt through fixtures. No runtime authority comes from model text. | 180–300 lines; contract writer |
| **BA02** — BA01, B02.3 | `workers/gateway/src/browser-auth.ts`: verified app-session principal → scoped browser-task context. Replace request-JSON identity for this product surface; reuse app auth if another lane lands it first. | Another user's run/ref is rejected before any computer call. Read back the denied audit and zero dispatch count. | 180–320; gateway |
| **BA03.1** — BA01–02 | `workers/gateway/src/durable/user-runtime.ts`: per-user task admission/status; persist task identity and pending work before dispatch. | Repeated intent returns one job; missing admission prevents runtime launch. Reread job/audit after response loss. | 180–300; gateway |
| **BA03.2** — BA03.1, B02.6 | Durable request/debit/receipt records behind the existing paid counter; authenticated receipt readback and one-attempt identity. | Repeated delivery neither redispatches an uncertain attempt nor charges twice. Restart/readback preserves known or unknown outcome; a balance alone cannot prove completion. | 180–320; gateway/providers |
| **BA04.1** — BA01–03, B02.5 | `packages/runtime/src/server.ts`: typed scoped HTTP computer protocol, request admission, bounded status and health. | Bad principal/task/operation produces a refusal before browser execution. A local HTTP fixture exercises real parsing and authorization. | 150–280; runtime |
| **BA04.2** — BA04.1 | Update `packages/runtime/src/main.ts` and lifecycle wiring to run the admitted HTTP computer service instead of probe-and-exit; compose existing fixed dispatcher. | Startup failure is visible; shutdown stops child work. Start the process, read health, dispatch one synthetic operation, stop it and verify termination. | 180–300; runtime |
| **BA05** — BA04.2 | Existing `packages/runtime/src/browser.ts` plus `browser-driver.ts`: pinned `agent-browser` backend, typed operation allowlist, structured observations and fresh-ref validation. Amend the existing Dockerfile. | No arbitrary shell/JavaScript command from the model. Local page test opens Chromium, observes, acts and rejects stale refs; screenshot fallback is explicit. Image build remains unverified until run. | 220–350; browser/runtime |
| **BA06** — BA05, U18/U19 | `packages/vault/src/browser-auth-state.ts` and a narrow runtime bridge: encrypted supported portable auth state bound to user/service/credential version. `UserSecretDO` remains the authority. | Unsupported export/restore requests takeover; no invented native-profile snapshot API. Restore then independently probe; revoke/replacement invalidates state and active handles. No plaintext auth state enters R2 knowledge objects or logs. | 200–350; vault/runtime |
| **BA07** — BA01, B02.6 | `packages/core/src/decider.ts`: small facade over existing `DecisionPort`/Terra adapter. Pin `gpt-6.1-terra`, candidate schema, short rationale, effort, cost and latency configuration. | Typed requests bypass classification. Fake transport proves correct Terra request, allowed choice, bounded output and shared receipt. Malformed/unaffordable requests stop visibly; no new model API or silent substitution. | 150–280; providers |
| **BA08** — BA03–07 | `packages/core/src/browser-graph.ts`: portable observe → decision → permit/ref validation → act → readback factory, executed in Node. `workers/collector/src/browser-plan.ts` supplies source plans/probes. | Stale refs, unexpected navigation or uncertain action outcomes reobserve or pause. Fixtures prove separate chat/browser state, no repeat uncertain action and no model-declared collection completion. Worker entrypoints remain transport only. | 230–350; collector/core |
| **BA09** — BA02–06 | `workers/gateway/src/browser-takeover.ts`: authenticated same-session headed Chromium takeover through private noVNC; drain the driver before human control. | No public VNC/CDP endpoint. Expired control, browser loss or UI “done” cannot resume work. Read back driver quiescence, human ownership and a positive service probe before resuming the exact job. | 220–350; gateway/browser |
| **BA10** — BA01/03/09; UI lane coordination | `apps/web` browser status/timeline/takeover surface using typed backend events; coordinate the actual component paths with PR #6's owner. | Waiting auth/budget/uncertain outcome cannot render as complete. Demonstrate human control, resumed status and usable chat without simultaneous automation. | 180–320; UI owner |
| **BA11** — existing F1-T2/F2-T1; BA05/09 or authorized observation tool | Sanitized SSU fixtures and source-register updates: login selectors/probes, u-Saint capture, Canvas bindings and cookie/API route matrix. | Leave unobserved fields `____`; never guess a route or repeat stalled smartID clicks. Read the captured source and fixture side by side. Data-only work may record justified N/A for runtime red/green. | 100–250 plus disclosed fixture bytes; source-observation lane |
| **BA12.1** — BA06/11, U29/U30 | `workers/collector/src/session-fetch.ts`: actual observed session/API adapters into existing timetable and `CanvasFetchPort`. | Login HTML/401/access denial do not become empty success. Captured-response tests and separately labelled live readback preserve body, source and session identity. | 180–320; collector |
| **BA12.2** — BA08/09/11/12.1 | `workers/collector/src/browser-fetch.ts`: unsupported portions use the browser agent and return the existing source contract. | An API-success fixture uses zero browser decisions; an unsupported read uses one bounded fallback. Reuse U31 completeness/diff and preserve source-body evidence. | 180–320; collector |
| **BA13** — BA02–04/08/12.2 | Gateway/collector MCP registration, service bindings and runtime broker client in the existing five Workers. `lms-watch` invokes a bounded internal `BrowserPort` child task; keep the plugin registry. | One synthetic round crosses negotiated MCP/HTTP boundaries and rereads its artifact; failed authentication produces no domain call. Split negotiation/domain registration if necessary; no new browser plugin. | 220–350 per slice; integration |
| **BA14** — BA03/06/08/13 | `workers/gateway/src/browser-schedule.ts`: coalesced wakeups, bounded active slices/idle expiry and restart through the sole scheduler. | Duplicate alarms cannot double-dispatch/charge. Stop idle compute, restart and obtain a fresh observation after state restore/probe. Durable availability is not an immortal browser. | 200–350; runtime |
| **BA15** — BA10/12.2–14 | `tests/browser-integration.test.ts` plus explicit rehearsal instructions: one decision, takeover, restart, collected body and downstream artifact. | Read every boundary's actual output. Distinguish local browser, deployed synthetic and live SSU; a failed course stays visible. Optional one-course live proof is evidence of that path, not a new PR gate. | 180–320; integration/source lane |

BA03 and BA04 are grouping labels; downstream references resolve to BA03.2 and BA04.2 respectively. Redirect dependencies explicitly when splitting another card; do not invent an automatic “parent merged” state.

**BA07 bounds.** Decider is the component name; `DecisionPort` remains the technical interface. **Inferred defaults:** 2–12 registered choices, at most 24k UTF-8 input bytes and the existing low effort profile. Preserve the existing Terra Responses transport and conservative input/output accounting, with a bounded short rationale rather than hidden reasoning. Record model/config, measured latency and receipt; an unavailable route stops. Change request limits when verified completion/latency evidence justifies it, without a provider/effort escalation. [S3; G6]

## 4. Tenant RSI units selected by the new request

The new owner direction selects bounded tenant optimization now. It does not authorize reinstating the full shared U57–U59 engine or editing AGENTS at runtime. Models may propose configuration; deterministic validation/evaluation controls whether the selected version becomes active.

| Unit / dependencies | Output and proposed paths | Failure and completion readback | Estimate / lane |
|---|---|---|---|
| **RI01** — BA01/08, MY01/02 | `packages/contracts/src/learner-tuning.ts`, `packages/vault/src/learner-memory/tuning.ts`: verified examples/feedback under Neural Wiki authority. | Another tenant is refused; an unresolved correction stays labelled. Read back evidence and task/source revisions without secrets. | 180–300; contracts/vault |
| **RI02** — RI01 | `packages/core/src/learner-tuning-propose.ts`: versioned allowed hint/observation/recipe proposals, fixed Terra Decider where needed. | Reject authority/cap/model/effort/domain/code changes; candidate remains inactive data. | 150–280; core |
| **RI03** — RI01/02, BA08 | `packages/core/src/learner-tuning-evaluate.ts`: matched baseline/candidate fixtures, protected negatives and declared objective. | Faster omitted-body or uncertain-action repeats fail. Record losses/sample limits and the shared paid receipt. | 200–350; evaluation |
| **RI04** — RI03, MY02/05.2, BA03/14 | `packages/vault/src/learner-memory/tuning-activation.ts`: UserKnowledgeDO active/previous overlay, CAS activation and rollback; RuntimeDO pins references only. | Stale/rejected candidates cannot activate; duplicate wakeups cannot repeat experiments. A verified regression restores the prior revision for new runs. | 180–320; vault/runtime |

Never tune tenant identity, credential access, site/service authority, task permissions, the spend/effort ceiling, submission absence, authoritative `출석` interpretation, or takeover ownership. Do not promote arbitrary scripts, plugin code or a new model/provider through an overlay. Shared-principle changes retain AGENTS' separate RSI PR process and its invariant boundary. [S2 §5; G9]

**Confirmation distinction:** a durable personal claim or learner hypothesis requires the user's confirmation. A permitted evaluated configuration can become `active_derived` under the authorized RSI policy; that label never means user-confirmed. Refer to PER_USER_RSI_ADDENDUM.md for candidate thresholds, protected checks and rollback.

## 4A. Selected speech integration and independent voice branch

The proposed status, pstack evidence and approximate 400-line limit from §3 apply to ST, VX and MY cards too.

**Said:** offline lecture STT is `microsoft/mai-transcribe-2` via OpenRouter, with diarization and word timestamps enabled. The launch terms are $1.67/1,000 minutes through December 31, 2026; revalidate dated rates before dispatch. This closes provider selection while leaving live conformance unproved. Keep the measured 16kHz mono/64kbps MP3, 600-second chunks, zero overlap and three-second pacing. [S3, E4]

| Unit / dependencies | Output and proposed paths | Failure and completion readback | Estimate / lane |
|---|---|---|---|
| **ST01** — U37/U38, B02.6 | `packages/providers/src/mai-transcribe.ts`: selected OpenRouter JSON transcription adapter; exact request, required word/speaker fields, timing normalization and generation receipt into existing speech ports. | Fake transport verifies MP3 base64, required options, chunk offsets and namespaced speakers. Missing required output fails visibly; empty chunks retain prior work. Shared debit and `X-Generation-Id` read back; model echo is not required. A short live sample/600s conformance is separate evidence. | 240–380; providers/media |

The verified STT guide has a 25MB inline limit for the current Azure route and a processing timeout; a roughly 4.8MB measured-format chunk fits the size bound but is not a diarization/latency proof. The endpoint does not apply provider `only/order/ignore`; do not invent an Azure pin. No downgrade of word timing/diarization or provider switch is implicit. [E4]

The additional **voice branch** uses selected GPT-Live `gpt-live-1.1` for duplex interaction and fixed Terra Decider/coordinator for backend choices. It shares identity, action dispatch and the $5 balance. It neither replaces lecture STT nor makes a browser run successful by narrating it.

| Unit / dependencies | Output and proposed paths | Failure and completion readback | Estimate / lane |
|---|---|---|---|
| **VX01** — BA02/03, B02 contracts | `packages/contracts/src/voice.ts`: authenticated session/turn, interruption, tool intent, usage and terminal receipt types. | Old turn/session IDs fail scope checks. Serialize fixtures with no provider key or implied tool authority. | 150–260; contracts |
| **VX02** — VX01; UI coordination | `apps/web/src/voice/`: microphone consent/start/stop, duplex playback, turn display and barge-in/cancel. | Stop releases capture; interruption discards obsolete audio without reporting backend work cancelled before acknowledgement. Read back stream/turn state. | 180–320; UI |
| **VX03** — VX01, BA03.2, B02.6 | One voice slot in the existing counter reserves the full verified billable exposure before creation, releases the ordinary busy latch and settles cumulative usage idempotently. | Terra/STT use only remaining balance. Unknown create/close retains the slot/debit; no replacement session, refund or unproved cross-midnight admission. Missing provider maximum refuses paid creation. | 200–340; gateway/providers |
| **VX04** — VX01/03 | `packages/providers/src/live.ts` and `workers/gateway/src/voice-broker.ts`: verified WebRTC setup, client delegation, trusted sideband and normalized events. | Fake transport covers out-of-order events, failed setup and close acknowledgement. No permanent key reaches UI. Unsupported capability fields stay `____`; no invented expiry parameter. | 220–350; providers/gateway |
| **VX05** — VX01, BA02/03/07 | `workers/gateway/src/voice-dispatch.ts`: transcript-bound intents → Terra Decider/coordinator → existing authenticated actions. | A speech model's tool text cannot widen scope. Duplicate intent dispatches once; read back actual action result before verbal completion. | 180–300; gateway/core |
| **VX06** — VX02–05 | Controller voice lifecycle, reconnect, interruption and close/drain in a separate helper; reuse task cancellation semantics. | Connection loss is not proof of provider termination or cancelled school work. Read back terminal session/operation states, preserving unknown outcomes. | 180–320; gateway/runtime |
| **VX07** — VX06; BA15 only for live-browser demonstration | `tests/voice-integration.test.ts`: synthetic duplex request, interruption, one bounded action and final usage readback. | Show UI audio state, action artifact and accounting separately. Live paid evidence stays `not_run` until exposure is bounded; browser acceptance is not relabelled voice acceptance. | 180–300; integration |

**Unresolved spend boundary:** examined Live references expose server expiry and sideband close, but a configurable pre-create hard lifetime remains `____`. A local timer alone cannot enforce $5 after controller/sideband loss. Synthetic implementation proceeds; paid admission waits for a verified maximum liability that fits the existing balance. This is the retained spending invariant, not another merge check. Exact Live wire/price citations belong to the voice companion; do not substitute SIP-only hangup for WebRTC close.

## 4B. Learner memory and Neural Wiki branch

LEARNER_MEMORY_ADDENDUM.md defines the canonical learner graph over the existing vault/SQLite. Source facts, raw episodes, observed assessment events, proposed personal claims and authorized tuning are separate types. USER/MEMORY are compact projections; SOUL is release-controlled. Unconfirmed personal hypotheses cannot feed durable cross-session personalization. No scalar mastery score is inferred from speed or graph density.

| Unit / dependencies | Output and proposed paths | Failure and completion readback | Estimate / lane |
|---|---|---|---|
| **MY01** — B02 contracts/storage | `packages/contracts/src/learner-memory.ts`: notebook/source refs, entry/revision/evidence, proposal/confirmation, snapshot and deletion contracts. | Reject cross-tenant/source authority confusion and a confirmed state without exact user evidence. Round-trip typed fixtures. | 180–300; contracts |
| **MY02.1** — MY01, B02.4 | `packages/vault/src/learner-memory/`: entry/revision publication through existing R2 commit/head protocol and UserKnowledgeDO SQLite projection. | A response-loss replay produces one reachable revision. Uncommitted objects do not become active learner state. | 220–350; vault |
| **MY02.2** — MY02.1 | Small graph/evidence migration and repository: tenant learner edges, hypothesis revisions and source/assessment links. | Curriculum relations do not imply learner understanding; proposed hypotheses are excluded from active personalization. Read back evidence and supersession. | 180–320; vault |
| **MY03.1** — MY02, BA02 | `workers/gateway/src/memory-broker.ts`: capture proposal → exact-content approve/edit/reject through authenticated user action. | Stale hash/changed target cannot be approved; page text cannot impersonate the user. Read back pending then confirmed revision. | 200–340; gateway/vault |
| **MY03.2** — MY03.1 | Memory revision/delete coordinator: non-content R2 deletion record, projection/FTS cleanup and reconciliation before restore. | Replay/delete cannot resurrect old text. Verify proposal/history/projection removal and dependent snapshot invalidation; preserve independently uploaded sources. | 220–350; vault |
| **MY04** — MY03; UI coordination | `apps/web/src/memory/`: My memory, pending exact text, read/edit/delete, evidence links and tuning reset controls. | The UI distinguishes proposed, confirmed and derived records. Demonstrate confirmation, correction and truthful deletion readback. | 180–320; UI |
| **MY05.1** — MY02/03 | `packages/vault/src/learner-memory/projections.ts`: USER ≤1,375 and MEMORY ≤2,200 Unicode code-point bodies, confirmed content and current pointers. | Overflow proposes compaction; no silent truncation or loss of canonical entries. Frozen SOUL cannot be edited by tenant tools. | 150–280; vault |
| **MY05.2** — MY05.1, BA07 | `packages/core/src/learner-snapshot.ts`: frozen session/source/entry/overlay refs and bounded Decider context; RuntimeDO pins the reference. | Mid-session updates create a new snapshot, not mutate history. Deleted/invalidated inputs stop subsequent use; read the exact generation receipt. | 180–320; core |
| **MY06** — MY02/03.2 | Episodic permitted interaction text, SQLite FTS and bounded scoped retrieval/retention. | FTS hits remain episodes, not confirmed facts. Deletion/retention removes searchable copies; cross-tenant and secret-bearing records are refused. | 200–350; vault |
| **MY07.1** — MY02, existing source index | Notebook source-set revisions and source-scoped retrieval in vault/study ports. | Missing/removed source cannot be replaced by remembered prose. Read back artifact revision and anchor for each retrieved claim. | 180–300; vault/study |
| **MY07.2** — MY07.1/03.1, existing chat/UI | Source-grounded notebook chat and saved cited notes; suggested `workers/study/src/notebook-chat.ts` plus existing UI integration. | A saved note stays derived; it is not a confirmed personal claim. A stale citation is visible. Read back answer→saved note→original anchor. | 220–350; study/UI |
| **MY08** — MY05.2/07.1, U49/U51 | `workers/study/src/learner-plan.ts`: source-preserving adaptation plan and one worked-example/concept-map alternative using confirmed learner context. | Missing source coverage or changed factual claims reject the affected artifact. Read back the snapshot/source IDs that changed presentation. | 200–350; study |
| **MY09** — MY08/02.2/03.1 | Versioned assessment/assistance event → proposed hypothesis → explicit confirmation/correction → later snapshot. | Assisted success is not independent mastery. An unconfirmed inference cannot personalize the next session. Show evidence and revision consumed by the next study plan. | 200–350; study/core |
| **MY10** — MY04–09 | `tests/learner-memory-integration.test.ts`: propose, confirm, publish, snapshot, cited study, assessment, revised confirmed hypothesis and reuse. | Include stale source, cross-tenant denial, delete/restart and forbidden tuning cases. Report mechanism proof, not an educational effect. | 180–320; integration |

MY02/MY03/MY05/MY07 are grouping labels whose explicit children carry implementation state. A downstream reference to one of these groups resolves to its final child (.2), which already depends on .1; a range includes every executable child it spans. The intended `open-notebooklm` repository remains `____`: the inspected PDF-to-podcast project and Google-account bridge are different references. The owner's notebook interaction requirement is sufficient to build MY07 on the current vault. Hermes caps/snapshots/FTS and Learn Your Way's source-preserving adaptation inform this branch; they do not require upstream runtime installation or a new provider. [E5; LEARNER_MEMORY_ADDENDUM.md sources N1–N6]

## 5. Roadmap lifecycle and honest evidence

The inspected repository has no root `roadmap/units.json`, allocation-board file or `roadmap.yml`. Its archived seed still labels every original unit unclaimed. Treat adoption of the existing roadmap design as pending work; initial reconciliation must use current PR facts and the real allocation board. Do not make graph installation a new prerequisite for every browser PR. [G2]

The proposed schema delta separates execution state from proof scope:

```ts
type UnitState = "unclaimed" | "claimed" | "pr_open" | "ci_running"
  | "merged" | "blocked_source" | "blocked_authorization";
type EvidenceStage = "synthetic" | "local_runtime" | "deployed_synthetic"
  | "live_provider" | "live_ssu";
interface UnitEvidence {
  stage: EvidenceStage;
  subject: string;              // e.g. session handles, browser restore, one course
  outcome: "passed" | "failed" | "not_run";
  evaluatedSha: string | null;
  reference: string | null;     // PR/CI/readback; null when genuinely unavailable
}
```

Keep existing unit ID, predecessors, lane, claim and PR/check observation fields. Add `implementationScope`, `evidence[]` and explicit follow-up IDs; no score or threshold decides merge. U19 can truthfully be `merged` with synthetic handle evidence and BA06/BA09 as remaining work. An empty evidence array is a visible blank, never a passing result.

**Ready** remains derived: unclaimed plus merged predecessors. A verified board claim changes ownership; an opened PR supplies `pr_open`; latest queued/running checks supply `ci_running`; only GitHub's actual merge fact supplies `merged`. A green unmerged PR remains open with green annotations. Reconcile current snapshots when events arrive; delayed events cannot overwrite newer observations. Preserve exact current head/policy-body freshness and latest run/attempt; evaluated base is provenance, and an ordinary main advance is advisory rather than an up-to-date requirement.

Historical IDs require an explicit PR-to-unit mapping because existing headings vary. New PRs use one exact ID under `## Unit ID`. Evidence-stage updates are derived observations with references, not an agent's unverified PASS.

## 6. CI, source blanks and replacement conditions

Current CI actually runs bootstrap tests, frozen install, typecheck and ALL product tests. `test:affected` is not installed. Use `pnpm typecheck` and `pnpm test` now; later add browser contracts, runtime/image/config, provider routes, overlay policy and fixture dependencies to the affected map when that selector exists. Unknown/deleted/renamed surfaces widen coverage; no skipped selected suite counts as executed. No live secrets or paid calls enter ordinary PR CI. [G10]

When an affected selector is installed, include STT request/receipt mappings, voice lifecycle/metering, learner migrations/projections/deletion, notebook source sets and tuning fixtures as explicit dependency edges. The graph updater remains non-gating. Its permitted generated-only `[skip ci]` writeback must constrain bot identity, output paths and machine-owned fields, suppressing only its own loop. Never add that token to runtime/code changes. Main-green remains an observation, not a merge condition.

**Explicit dissent:** PLAYBOOK/COLLABORATION contain stale-generation merge-blocking and base-refresh language. The confirmed owner rule governs this addendum: allocation protects writing/handoff; it does not become another approval/check or up-to-date gate. Record the conflict in the normal decision trail; this commission does not rewrite AGENTS. [G9]

| Important inference / blank | Reason and evidence that changes it |
|---|---|
| Add browser companions without reopening U units | Merged helpers have real bounded value. A demonstrated contract defect warrants a corrective unit, not erasing history. |
| Separate low-cost step agent, same counter | Chat and browsing need separate state; spending must remain shared. Measured latency may justify bounded scheduling changes, never another allowance. |
| Portable auth state rather than native profiles | The chosen backend must support actual exported/restored state. Unsupported state leads to takeover; a verified equivalent backend contract could replace this choice. |
| Fixed Terra Decider wrapper | The owner selected the component/model and the existing adapter is reusable. Bad measured latency or choice accuracy can change bounded configuration; a model/provider change needs new owner direction. |
| Bounded tenant overlay with replay/rollback | The owner requested user-specific improvement. Verified regressions replace a candidate; a later explicit need for code-level adaptation would be separate scope. |
| Neural Wiki authority with confirmed compact projections | One learner-state authority avoids divergent memories; exact confirmation prevents inferred personal claims becoming facts. A demonstrated source-contract conflict would reopen the storage design. |
| Voice as an independent branch | Duplex interaction is newly authorized without rewriting the demo dependency closure. Verified maximum billable exposure controls paid admission; a local timeout does not disprove remote billing. |
| Selectors/probes, cookie/API matrix, course IDs, account/runtime readback: `____` | Obtain observed, sanitized evidence at BA11/BA15. A valid local session handle is not remote authentication. |

The prior 15-second smartID stall is not an expiry setting. **Inferred tuning estimates:** 60-minute coalesced polling, 24 cumulative actions/60-second active slice, 120-second idle expiry and 600-second takeover. These bound compute, duplication and unattended control while allowing human login. BA09/BA14 measure completion, cold-start cost and actual login time; repeated legitimate expiry or excessive cold starts disconfirm the settings, not the shared cap. Do not reopen settled account/test-cap authorization or describe unperformed execution as complete.

## Sources

- **S1:** `REQUEST_BROWSER_AGENT_ADDENDUM.md`, Said and seams; superseded OpenDots identification corrected by [PR #25](https://github.com/tamnagenius123-web/LMS-BOT/pull/25).
- **S2:** supplied `SPEC_DRAFT_v2(1).md` §§5, 6-0, 6-7–6-9, 8; `DESIGN(2).md` §§2.4, 5–7, 9; `ARCHITECTURE(1).md` §§2, 6.3, 7. Later browser direction extends tenant RSI while preserving shared-manual invariants.
- **S3:** subsequent owner corrections: Decider uses fixed Terra/GPT-6.1; selected MAI transcription; additional duplex voice; confirmed learner memory, Hermes/Learn Your Way/notebook interaction and Socratic Neural Wiki. These later instructions supersede the earlier provider-route proposal.
- **G1:** [OpenBot correction pin](https://github.com/tamnagenius123-web/LMS-BOT/commit/7867557a3e61b608677af2284c2dc164aea7d300), [current inspected U49 pin](https://github.com/tamnagenius123-web/LMS-BOT/commit/5ce66f422ba796a0016691347302f66457ba97d5).
- **G2:** [Inspected repository tree](https://github.com/tamnagenius123-web/LMS-BOT/tree/7867557a3e61b608677af2284c2dc164aea7d300), [archived roadmap seed](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/docs/design/demo-snippets/roadmap/units.json).
- **G3:** [U19 scope](https://github.com/tamnagenius123-web/LMS-BOT/pull/13), [U29 scope](https://github.com/tamnagenius123-web/LMS-BOT/pull/14), [U30 scope](https://github.com/tamnagenius123-web/LMS-BOT/pull/15), [U31](https://github.com/tamnagenius123-web/LMS-BOT/pull/16).
- **G4:** [Media download proof](https://github.com/tamnagenius123-web/LMS-BOT/pull/18), [audio proof](https://github.com/tamnagenius123-web/LMS-BOT/pull/19), [STT fixture boundary](https://github.com/tamnagenius123-web/LMS-BOT/pull/20).
- **G5:** [U49 draft proof](https://github.com/tamnagenius123-web/LMS-BOT/pull/26).
- **G6:** [Provider foundation/live text proof](https://github.com/tamnagenius123-web/LMS-BOT/pull/9).
- **G7:** [Open UI work](https://github.com/tamnagenius123-web/LMS-BOT/pull/6).
- **G8:** [Runtime entrypoint](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/packages/runtime/src/main.ts), [browser scaffold](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/packages/runtime/src/browser.ts), [gateway scaffold](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/workers/gateway/src/index.ts), [collector entrypoint](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/workers/collector/src/index.ts).
- **G9:** [AGENTS](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/AGENTS.md), [PLAYBOOK](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/PLAYBOOK.md), [COLLABORATION](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/COLLABORATION.md).
- **G10:** [Current ci workflow](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/.github/workflows/ci.yml), [policy workflow](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/.github/workflows/policy.yml).
- **G11:** [Original fields and remaining blanks](https://github.com/tamnagenius123-web/LMS-BOT/blob/7867557a3e61b608677af2284c2dc164aea7d300/docs/design/ORIGINALS_FIELDS.md).
- **E3:** [Pinned agent-browser native state implementation](https://github.com/vercel-labs/agent-browser/blob/3f43a2affd9944298104b7bb39d5f241aef85e91/cli/src/native/state.rs); [OpenBot current computer API](https://github.com/CopilotKit/OpenBot/blob/e0de3fe1c99100c99cb8f44305a9be4682eeaa49/api/openapi/computers.yaml). These support a narrower portable-state seam; neither establishes live SSU compatibility.
- **E4:** [OpenRouter STT guide](https://openrouter.ai/docs/guides/overview/multimodal/stt), [MAI model](https://openrouter.ai/microsoft/mai-transcribe-2), [Microsoft launch terms](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/mai-transcribe-2-highest-quality-transcription-at-the-fastest-speed-and-lowest-c/4550972); exact selected wire and limits are embedded in RUNTIME_24X7_ADDENDUM.md §9.
- **E5:** [Hermes memory](https://github.com/NousResearch/hermes-agent/blob/7bdd2f4eee0684dad9393980e09c8de910ff8ef1/website/docs/user-guide/features/memory.md), [author Learn Your Way paper](https://arxiv.org/html/2509.13348v4); primary pins, attribution limits and notebook candidates are embedded in LEARNER_MEMORY_ADDENDUM.md §§1/5 and its source list.
- **E6:** OpenAI [GPT-Live model](https://developers.openai.com/api/docs/models/gpt-live-1.1), [WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc), [delegation](https://developers.openai.com/api/docs/guides/live-delegation), [Live create reference](https://developers.openai.com/api/reference/resources/live/methods/create/); verified wire/stop/accounting limits are embedded in RUNTIME_24X7_ADDENDUM.md §8.

The cited source records establish the stated observations; proposed units and line estimates remain implementation plans, not completed work.
