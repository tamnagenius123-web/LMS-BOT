---
type: Addendum
title: "Runtime 24x7 addendum — durable browser and voice execution on Cloudflare"
description: "RT-2 design for durable browser and voice execution on Cloudflare that continues after the student closes the website; companion to the browser-agent and learner-memory addenda."
tags: [runtime, addendum]
x-lms-profile: "1"
x-lms-id: lms.design.runtime-24x7
x-lms-status: draft
---
# RUNTIME_24X7_ADDENDUM.md — durable browser and voice execution on Cloudflare

**Revision:** RT-2, 2026-11-29. Companion to the browser-agent, learner-memory and per-user optimization addenda; preserves the supplied originals. **Status:** design for implementation. The browser service, Durable Object bindings, school takeover, paid voice and Cloudflare deployment described here have not been demonstrated by this review. Repository observations below are pinned to `5ce66f422ba796a0016691347302f66457ba97d5`; they are not a claim about a later main tip.

## 0. Constitution, premises and decisions

**Said:** the owner wants a browser-only agent separate from the chat-leading agent, conceived as operating **24/7**, and now adds real-time voice. The corrected reference is **OpenBot**, with Vercel's browser/desktop tools informing interaction. **Decider** is the component name; its existing choice port uses **`gpt-6.1-terra`**. Lecture STT is **`microsoft/mai-transcribe-2` through OpenRouter**. Existing decisions remain: Soongsil only; server-side per-user execution; LangGraph/LangChain; Markdown vault + SQLite; GitHub → Cloudflare; five Workers; one action gateway; the shared **US$5/user/day model, STT and voice test limit**. Attendance remains quiet and opt-in; assignment/exam submission has no agent executor.

**Implied:** browser activity must continue or wait durably after the student closes the website. Chat cannot own its only execution lifetime. A merged fixture-based module does not establish an actual browser, authenticated school session or deployed service. Browser state, credential authority and task state have different lifetimes.

**Inferred — estimate of intent:** “24/7” means persistent identity and recoverable scheduled work, with compute started when needed. It is not a promise that a tab/process stays alive indefinitely. An explicit requirement to retain an unsaved live tab continuously would disconfirm this reading and require a separately measured warm-browser operating policy.

| Principle | Decision and reason |
|---|---|
| One owner for scheduling | Implement the already-designed gateway `UserRuntimeDO`; browser/media executors accept work but do not independently schedule it. Duplicate schedulers create duplicate effects and spending. |
| Persist before dispatch | Store task, scope, attempt and checkpoint references before starting compute; a restart must distinguish pending work from a new request. |
| Authority stays deterministic | Identity, action admission, control ownership, caps and completion remain code-owned. A model choice cannot renew a lease or declare login success. |
| Preserve completed work | Reuse receipts/artifact revisions and reconcile uncertain outcomes; retry is not permission to repeat an unknown click. |
| Durable secrets have one owner | `UserSecretDO` is the durable authentication authority. A browser profile is an active materialization, not a second credential database. |
| Memory has one content authority | Neural Wiki in `UserKnowledgeDO` owns learner state and tuning content; runtime pins validated snapshot/overlay references. |
| Continuous voice needs bounded exposure | Debit a proven upper charge before purchase. A local stop timer is useful control, but cannot establish a provider-enforced lifetime. |
| Evidence names its scope | Local fixture, local browser, deployed synthetic and live SSU observations are separate evidence labels. |

**Free/creative zones:** helper names, fixed process supervisor, UI presentation, measured resource size and the bounded tuning values in §5. These can change with reasons and measurements. Adding another data recipient, raising the cap, weakening tenancy or granting new school actions is outside those zones. No new production-hardening programme or PR approval gate is introduced.

## 1. Amendments to the supplied architecture

The current repository already contains useful modules. Its [runtime entrypoint](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/packages/runtime/src/main.ts) currently probes tools, runs synthetic ffprobe and exits; [browser.ts](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/packages/runtime/src/browser.ts) scopes in-memory handles and checks binary presence. The [gateway entrypoint](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/workers/gateway/src/index.ts) still uses request-envelope identity and a memory audit for its ping scaffold. These are starting components, not the live runtime this addendum requires.

| Baseline/current seam | Amendment and reason |
|---|---|
| DESIGN §§0/2 still enumerate seven physical owners | Follow ARCHITECTURE §§1–2's explicit reconciliation to five Workers. Preserve logical responsibilities inside gateway modules. |
| ARCHITECTURE §2 places runtime under `packages/core/src/runtime/` | Use the now-implemented `packages/runtime/`; avoid a second runtime tree. |
| ARCHITECTURE §6 assumes no Wrangler setup | Preserve and extend the existing five `workers/*/wrangler.toml` files. [The gateway file](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/workers/gateway/wrangler.toml) is presently a binding-free skeleton. |
| `UserRuntimeDO` is described as a scheduler | This remains the design owner, but the actual DO/controller must still be implemented and wired. |
| OpenBot retains mounted profiles/workspaces | Adopt the narrower auth-state/workspace bridge in §3, explicitly without claiming full OpenBot profile persistence. |
| Container disk is scratch | Retain that working rule. Current Cloudflare snapshots exist, but auth-bearing snapshots are not adopted. |
| Agents SDK/Workflows suggested as the 24/7 form | They are optional hosting conveniences, not prerequisites or additional schedulers; §7 explains the tradeoff. |
| The browser choice backend was previously open | Use the existing `DecisionPort.choose` and Terra adapter under the latest owner decision. |
| Counter serializes one paid request | Add one bounded voice slot to that same meter, so continuous audio can overlap serialized backend calls; §8 defines the admission proof. |

The fourteen-unit demo order stays intact. Browser units extend its access/runtime boundaries and reuse U18/U19/U29/U30/U31. Reinstalling CI, redoing the scaffold or reopening merged units is unnecessary.

## 2. Five Workers, one per-user computer

```mermaid
flowchart TB
  UI["Student UI and chat"] --> G["Gateway: authenticated entry and brokers"]
  G --> D["UserRuntimeDO: admission and schedules"]
  D -->|"Bounded slice grant"| R["Per-user Node computer"]
  R -->|"Scoped calls and receipts"| G
  G --> C["Collector: school plans and verification"]
  C -->|"Typed plans and source results"| G
```

The browser thread has its own `BrowserTask`, checkpoint and observation history. The chat/voice agent receives status/results and can request tasks; it does not share the browser loop's working context. All use the same authenticated gateway and paid counter. `media`, `digest` and `study` retain their existing responsibilities. Voice audio uses the browser's microphone and provider connection; it does not require keeping the school-browser container warm.

| Physical Worker | New or retained ownership in this addendum |
|---|---|
| gateway | App identity, single action gateway, runtime/secret/knowledge brokers, voice session and memory APIs; hosts the existing per-user DO roles |
| collector | SSU session/API reads, source-specific browser plans and positive authentication/body checks |
| media | Existing extraction/audio/chunk/stitch plans; validates selected MAI results through the gateway speech broker |
| digest | Notice/calendar transforms over scoped source evidence; voice can request a proposal through the gateway |
| study | Existing study generation plus notebook chat and learner adaptation over separately pinned evidence and memory |

The four private Workers keep their MCP service-binding boundary. Voice and memory are capabilities within these owners; neither adds a sixth Worker or a second orchestration core.

| Path | Implementation responsibility |
|---|---|
| `packages/contracts/src/browser.ts` | Define `BrowserTask`, `BrowserObservation`, `BrowserCandidate`, `BrowserStepReceipt`, `BrowserProfileRef`, `TakeoverLease` once. |
| `packages/contracts/src/runtime.ts` | `RuntimeSlice`: task/attempt/lease/checkpoint references, deadline and remaining limits; no credentials or executable shell text. |
| `workers/gateway/src/durable/user-runtime.ts` | Proposed DO/controller: durable admission, schedules, control ownership, receipts and checkpoint ports. |
| `workers/gateway/src/browser-broker.ts` | Proposed authenticated runtime and takeover bridge; use existing action/audit and secret ports. |
| `workers/collector/src/browser-plan.ts` | School-specific plans, origin/service checks, positive authentication probes and body readback. |
| `packages/core/src/browser-graph.ts` | Portable LangGraph factory parameterized by ports; collector owns its domain behavior, Node executes it. |
| `packages/core/src/decider.ts` | Decider facade using injected `DecisionPort`; existing `packages/providers/src/terra.ts` supplies `TerraDecisionAdapter`. |
| `packages/runtime/src/main.ts`, `server.ts`, `browser.ts` | Replace probe-and-exit with the serving loop; preserve useful dispatcher/stage logic and add the typed agent-browser driver. |
| `packages/runtime/Dockerfile` | Owned pinned Node/browser/display image, retaining fixed media tools. |

`lms-watch` requests a bounded child task through `BrowserPort`; it does not call another plugin or start another crawler. The container cannot change tenants. Its private HTTP service accepts only gateway-issued scoped requests. It exposes readiness, bounded slice execution, observations and takeover transport—not arbitrary shell, SQL or CDP access.

Use Vercel **agent-browser** for structured snapshots and fixed allowed commands. Its refs belong to a particular observed page and must be refreshed after navigation/DOM changes; the CLI's broader command set is not the application's allowed-action set. [Upstream behavior](https://github.com/vercel-labs/agent-browser) supplies the mechanism, not SSU selectors or authority.

## 3. Storage ownership and the narrower profile contract

| Owner | Durable data | Excluded material |
|---|---|---|
| `UserRuntimeDO` | Runs, schedules, browser control epoch, pending effects/receipts, checkpoints, action audit, shared paid counter/voice slot, profile refs, takeover expiry, nonsecret session metadata and pinned learner/overlay references | Cookie values, passwords, learner-memory content authority or secret-bearing screenshots |
| `UserSecretDO` | Encrypted credentials, service-scoped portable auth state, auth-state version and revocation binding | Shared notes, general browser workspace |
| Collector session logic | U19 `SessionStore` semantics, service probes and opaque handles; persisted through narrow gateway metadata operations | General remote SQL or plaintext session storage |
| `UserKnowledgeDO` + existing Markdown/R2 vault | Immutable source artifacts, allowed workspace, Neural Wiki entries, learner notes, notebooks, episodic search, tuning candidates/evaluations/activations and snapshots | Authentication exports, raw browser profiles or an independent hidden adaptation store |
| Active container | Disposable Chromium profile, command files and working copies | Assumed durable state after stop |

Follow **LEARNER_MEMORY_ADDENDUM.md** and **PER_USER_RSI_ADDENDUM.md** for content schemas. `USER.md`/`MEMORY.md` are readable projections of approved wiki entries; source evidence remains separate and linked. When that branch exists, admission freezes a course/notebook-scoped `LearnerSnapshot` and allowed overlay revision. Before it exists, browser runs use the versioned shipped baseline and explicitly empty learner context; the original browser path is not blocked on memory/RSI implementation. New learning or tuning does not rewrite a running task's snapshot. Agents propose durable personal memories for user confirmation. Allowed RSI activations remain derived, visible and reversible machine configuration; activation is not user confirmation of a personal fact. No memory Worker or second database is added.

OpenBot's [current Compose wiring](https://github.com/CopilotKit/OpenBot/blob/e0de3fe1c99100c99cb8f44305a9be4682eeaa49/docker-compose.yml) uses mounted `/profiles` and `/workspace`. Our owned runtime instead restores the **minimum portable authentication state proven necessary for the selected SSU flow** and retrieves workspace objects from R2. This is an explicit demo substitution, not equivalent full-profile recovery. Importing the complete OpenBot binary/application is not required; current Cloudflare compatibility of that image remains unproven.

`BrowserProfileRef` is stable identity plus service/auth revision references. It is not a Chromium process handle. Decrypt current permitted auth state only for that tenant's active operation. State-save files and Chromium may temporarily write plaintext to private tenant scratch: `/tmp` is not claimed to be RAM. Remove temporary exports after transfer and discard the active profile on revocation/stop; never back it up into ordinary R2 artifacts or a Cloudflare filesystem snapshot.

Restore into a **fresh disposable profile**, because loading state into a dirty browser may merge with stale credentials. Record unsupported/skipped origins and require the actual service probe before accepting restoration. The inspected [agent-browser state format](https://github.com/vercel-labs/agent-browser/blob/3f43a2affd9944298104b7bb39d5f241aef85e91/cli/src/native/state.rs) covers cookies, localStorage and sessionStorage, not every Chromium store; it does not establish IndexedDB or complete OpenBot-profile equivalence. State export/import may navigate and therefore runs under the same exclusive browser control as other actions. Source-specific state sufficiency remains `____ (live verification required)`.

Cloudflare snapshots capture filesystem state rather than live processes/memory, are image-bound and have a 30-day refreshable retention window with no current deletion API. They do not supply the baseline's revocation contract. [Snapshot documentation](https://developers.cloudflare.com/containers/guides/snapshots/) supports using them for an appropriate future workload, not silently adding a durable copy of school authentication here.

## 4. Start, execute, interrupt and recover

**Admission.** The gateway obtains identity from the application session, never from request JSON. `UserRuntimeDO` commits the task, frozen source/course scope, current profile revision, cumulative limits and dispatch identity. Existing action admission writes its allow/deny audit before execution. An identical transport retry receives the existing state/receipt; an uncertain in-flight effect enters reconciliation.

**Startup.** Bind the owned image to `UserRuntimeDO` using Cloudflare's `durable_object` scheduling policy. Start with the configured image reference and measured instance size, then probe `/health`; neither a returned `start()` nor `running: true` proves that HTTP or Chromium is ready. The direct API provides `getTcpPort(...)` for private access and `setInactivityTimeout(...)` for bounded retention; reapply the latter when the DO restarts around a running container. [Container API](https://developers.cloudflare.com/containers/api/durable-object-container/) Use one named image for this deployment, without reviving multi-image retention. `durable_object` is currently public beta; the default policy is deprecated, so record the selected API/configuration versions. [Scheduling policies](https://developers.cloudflare.com/containers/configuration/scheduling-policy/)

**Execution.** Proposed private `POST /runtime/slices` acknowledges accepted work with HTTP 202. Its Node executor runs only the issued graph slice, then reports a `BrowserStepReceipt`, output references and checkpoint. It has no cron, durable admission or independent retry policy. This avoids a Worker waiting synchronously for a runtime that must call its brokers. The controller alone schedules the next slice.

The process launcher owns the browser/display/bridge children and their shutdown. Closing an HTTP request or CLI connection is not evidence that its browser action stopped; the executor must report actual drain or an uncertain outcome. Readiness includes runtime/version identity so the gateway can reject an incompatible slice contract.

**Checkpoint.** Save serializable task/profile/observation references, pending effects and cumulative counters. Never checkpoint a live browser object, cookie, provider key or file descriptor. At a slice boundary, keep the browser briefly warm when permitted; after process loss, recreate it and obtain a fresh observation. An old element ref cannot survive recovery by assumption.

**Interruption.** `waiting_user` and `waiting_budget` are durable run states. Browser phase `awaiting_auth` maps to scheduler `waiting_user` with reason `reauth_required`; it does not masquerade as a generic retry. Budget wait releases idle browser compute after safe export; it does not purchase another decision. On cancellation, close new admissions, revoke the current control epoch and stop outstanding work; retain incurred usage and completed outputs. Unknown action outcome is a recovery state, not a failed click that may automatically be repeated.

Cloudflare does not guarantee an active container will run uninterrupted; its disk is ephemeral by default. [Lifecycle/FAQ](https://developers.cloudflare.com/containers/faq/) makes recovery necessary even when no idle timeout has fired. This design promises recoverable work and explicit reauthentication, not an immortal tab.

## 5. Initial operational bounds

These are **inferred demo settings**, stored in runtime configuration rather than AGENTS.md. They are chosen to make resource use and stalled work visible, not presented as measured SSU limits.

| Setting | Initial choice and reason | Evidence that changes it |
|---|---|---|
| Collection wakeup | Every **60 minutes**, coalesced; run only when enabled and bound courses exist | Measured freshness needs or source throttling |
| Time interpretation | `Asia/Seoul`; persist absolute instants, display local schedule meaning | A later explicit owner timezone change |
| Browser task bound | **24 cumulative action-dispatch attempts**, including retries; never reset by slicing/resume | A measured valid flow needs more, with an explicit revised bound |
| Execution slice | At most **60 seconds** before receipt/checkpoint/yield | Measured operation latency requiring a named exception |
| Human takeover | Absolute **10-minute** input lease | Observed accessibility/login need; renewal must be explicit |
| Idle compute grace | **120 seconds**, only with no browser/media slice or takeover owning compute | Cold-start measurements or actual cost/usage |
| Browser mutation | One exclusive owner per user computer | A demonstrated need for separately isolated contexts and their contract |

A source session's real expiry is not the 10-minute takeover lease or two-minute idle grace. U19's injected handle policy remains distinct from a positive LMS/Canvas/u-Saint authentication observation.

Keep one schedule table and the next-due DO alarm. Missed hourly periods coalesce into one current collection request; do not replay every missed poll. A tick during an active run records one pending refresh, not another concurrent browser. An auth-blocked task remains visibly paused until verified continuation; routine ticks do not repeatedly click smartID.

DO alarms are at-least-once, with bounded platform retries. Persist due-work and retry state, re-arm the next alarm, and deduplicate job admission and paid dispatch. [Alarm semantics](https://developers.cloudflare.com/durable-objects/api/alarms/) are not exactly-once browser effects. No LLM is called merely because an hourly timer fired; use the verified session/API path first.

## 6. Same-browser human takeover

Use headed Chromium on the user's private virtual display. An authenticated noVNC/WebSocket bridge carries the human's screen/input to that **same browser**; it is not a second local browser login. noVNC is a browser VNC client requiring a compatible server/WebSocket transport. [Upstream requirements](https://github.com/novnc/noVNC) do not provide LMS-BOT identity or lease enforcement.

The controller and runtime sidecar implement this handoff:

1. Close bot admission and invalidate its control epoch. Wait for the sidecar to acknowledge that actual in-flight browser actions have drained.
2. Only then issue `TakeoverLease`, bound to authenticated user, task, computer, epoch and absolute expiry. The sidecar enforces human input ownership too.
3. On handback, revoke new human input and drain the bridge. Keep automation paused while collecting a fresh observation, positively probing authentication and committing exported state with an expected-version check.
4. Export may itself navigate. Obtain a final fresh observation afterward, issue a new bot epoch and resume the named task from its checkpoint.

If draining times out or outcome is unknown, remain in recovery; never grant the other controller blindly. Expiry removes input authority and releases the browser when safe. A disconnected UI can reconnect to the remaining lease, but disconnect does not extend it. A lost browser requires a new verified session/takeover.

Expose no general agent terminal, public CDP endpoint or unscoped VNC port. Read-only observation uses a fixed RPC surface that actually restricts methods. Audit control changes and verification results; do not record passwords, keystrokes or login screenshots as ordinary evidence. Chat stays usable while the browser task waits.

## 7. Platform choices and honest costs

The [Agents SDK scheduler](https://developers.cloudflare.com/agents/agent-class/schedule-tasks/) can replace a custom schedule implementation if it demonstrably simplifies the controller. It is not added alongside it. [AgentWorkflow](https://developers.cloudflare.com/agents/agent-class/run-workflows/) offers durable steps/retries/waits, but layering it over each LangGraph browser step would duplicate recovery ownership. Reconsider only for a specific independent job whose recovery gap it resolves.

[Browser Run](https://developers.cloudflare.com/browser-run/reference/browser-binding-api/) with [interactive Live View](https://developers.cloudflare.com/browser-run/features/live-view/) is a viable later driver alternative. It does not supply the owned Linux workspace/media runtime. Its sessions still expire or are recycled and continue consuming browser time until closed. The current choice reuses the computer already needed for media rather than introducing another browser lifecycle.

Eligible hibernating DO time avoids duration billing, but outstanding I/O/streams may prevent hibernation, and requests/storage remain separate. [DO lifecycle and billing](https://developers.cloudflare.com/durable-objects/platform/pricing/) must not be summarized as a free 24/7 browser. Running Containers charge provisioned memory/disk and active CPU, with additional platform/network charges; stopping compute changes that bill. [Container pricing](https://developers.cloudflare.com/containers/platform/pricing/) is the source for implementation-time estimates.

The **$5/user/day model/STT/voice ceiling is not an infrastructure ceiling**. Every browser choice goes through `DecisionPort.choose` and Terra using the shared paid counter. Keep a separate operational readout of browser/container and active voice-controller time. Selected instance size, account quotas and measured duty-cycle cost remain `____`. No periodic keepalive is added merely to advertise “always on.”

## 8. Real-time voice: selected architecture and admission boundary

### 8.1 Choice, reason and alternatives

**Inferred decision:** use **GPT-Live `gpt-live-1.1` over WebRTC with client delegation**. Its conversation frontend can continue while LMS-BOT independently executes Terra/backend work. This fits the existing ownership model and leaves memory selection, tools and receipts inside our gateway. [Live integration](https://developers.openai.com/api/docs/guides/live) documents that separation.

The current rates are **$0.05 per active minute / $0.02 per standby minute**; backend usage is additional. The latter applies to paused WebRTC inference, not a muted microphone. [Live model/pricing](https://developers.openai.com/api/docs/models/gpt-live-1.1) Realtime 2.1 and mini remain explicit alternatives, at audio input/output **$32/$64** and **$10/$20 per million tokens**, respectively; they use the Realtime API and combine voice/reasoning differently. [2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1), [mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) Reconsider only if measured Korean task quality/latency or a proven spending constraint defeats Live. Do not silently switch APIs/models or purchase fallback work.

Pin the exact IDs `gpt-live-1.1`, and only if separately selected, `gpt-realtime-2.1` or `gpt-realtime-2.1-mini`. The old `gpt-realtime`/`gpt-realtime-mini` aliases are excluded under the owner's migration instruction.

### 8.2 Concrete interfaces and tool mediation

| Proposed path | Responsibility |
|---|---|
| `packages/contracts/src/voice.ts` | `VoiceSessionState`, `VoiceDelegation`, `VoiceUsage`, `VoiceExposureBound`; the injected `VoicePort` |
| `packages/providers/src/live.ts` | Live creation, sideband events and close; no direct tool execution |
| `workers/gateway/src/voice-broker.ts` | Authenticated start/stop, scoped transcript/context assembly and delegation admission |
| Existing `UserRuntimeDO` | One voice session/uncertain creation per tenant, lifecycle/deadline, same paid meter, task links and receipts |
| Existing `packages/vault/src/paid-counter.ts` | Small same-counter voice extension described below |

On an explicit mic action, the UI obtains permission and sends an SDP offer to gateway. After paid admission, gateway uses the vault key to call `POST /v1/live/sessions` with this body builder. It attaches a trusted sideband at `/v1/live/sessions/{id}/attach` and returns the SDP answer. Wait for `session.started`; do not issue a second WebRTC `session.start`. [WebRTC contract](https://developers.openai.com/api/docs/guides/voice-webrtc)

```ts
export function liveCreateBody(offer: string) {
  return {
    session: {
      model: "gpt-live-1.1",
      delegation: { type: "client" },
      store: false,
      triggers: [],
      client: {
        data_channel: {
          allowed_client_events: [],
          allowed_server_events: [
            { type: "session.started" },
            { type: "session.closed" }
          ]
        }
      }
    },
    transport: { type: "webrtc", sdp: offer }
  };
}
```

Set `session.client.data_channel.allowed_client_events: []` and allow only `{type:"session.started"}` / `{type:"session.closed"}` in `allowed_server_events` for the demo. Audio still uses the negotiated WebRTC media transport. Close/mute and other controls go through the authenticated app route to the trusted sideband; the gateway sends validated transcript/status updates to the UI. This concrete restriction keeps `session.update`, context appends and backend/configuration changes server-owned. Omitted event restrictions default to broad permissions. [Create reference](https://developers.openai.com/api/reference/resources/live/methods/create/) A frontend-supplied session ID is never authority.

`session.delegation.created` identifies the request but contains no task text. Build context from saved transcript revisions, current task and frozen `LearnerSnapshot`. Treat fragments/corrections as provisional; only a validated final intent reaches action admission. Typed intents use deterministic routing; ambiguity goes to the existing **Terra Decider**, not another native Decisions integration. Return receipt-backed concise results using `session.commentary.append` with the matching delegation ID; limit each append to 500 tokens. [Delegation contract](https://developers.openai.com/api/docs/guides/live-delegation)

Transcript revisions are episodic/task evidence governed by the memory document's retention and deletion rules; they are not automatically learner facts. The selected `store:false` path does not adopt provider recording/fork storage. UI playback and a stored transcript remain distinct observations.

The following are **proposed voice-visible wrapper names**, implemented over registered capabilities rather than unrestricted remote MCP:

| Wrapper | Allowed result/effect |
|---|---|
| `read_course_context`, `get_task_status` | Scoped source/memory references or an existing task receipt |
| `request_collection`, `request_browser_task` | Admit a named bounded task under current capability and source scope |
| `prepare_study_page`, `propose_calendar_event` | Draft/proposal artifacts with provenance |
| `propose_learner_memory` | Confirmation proposal; never direct durable fact insertion |
| `request_takeover`, `cancel_task`, `close_voice` | Existing control transitions with actual drain/close readback |

Voice has no submission executor, credential-read tool, raw terminal, arbitrary MCP endpoint or direct provider-hosted tool bypass. A spoken “done” cannot replace a tool receipt. Speech interruption stops playback; it does not undo or silently repeat an already admitted school operation.

### 8.3 Same $5 counter, concurrent voice and serialized backend

The actual counter has one ordinary paid-call marker. Holding it for the entire voice stream would prevent the delegated Terra/STT work. Extend it with **one fixed voice slot**, not a renewable reservation ledger: admission ID, budget day, debited bound, provider ID when known, expiry proof/reference, lifecycle status and cumulative usage. Its content is operational state; Neural Wiki remains the learner/tuning authority.

Before creation, atomically debit the **entire proven upper billable exposure** into the same daily used amount. Price unknown active/standby mix conservatively at the active rate, including startup/failure exposure according to the provider contract. Any temporary startup latch is released only by its owner; voice admission never clears another paid invocation's marker. It does not retain that latch for the live stream. Terra and STT continue serially, each checking the remaining balance. One voice slot prevents duplicate/overlapping creation. A transport retry after an unknown create does not purchase another session.

Usage events replace cumulative totals. Authoritative final usage settles/refunds the bound once; an unknown outcome retains the debit. Missing active/standby breakdown is conservatively priced all-active; missing final usage does not justify a refund. Do not reset that slot on process restart, elapsed local lease or midnight. Initially admit only a proven provider lifetime wholly inside the current `Asia/Seoul` budget day; cross-day attribution is outside this small extension. If actual usage exceeds the proven bound, record the overrun and freeze spending; that is incident handling, not a successful cap guarantee.

**Documented limitation:** `session.expires_at` is a provider-assigned expiry returned after creation. No configurable hard lifetime or universal WebRTC pre-create upper exposure was verified. The REST `/live/sessions/{id}/hangup` reference is SIP-specific. Neither may be turned into an invented WebRTC timer or kill switch. [Expiry schema](https://developers.openai.com/api/reference/resources/live/primary-websocket), [hangup scope](https://developers.openai.com/api/reference/resources/live/subresources/sessions/methods/hangup)

Therefore the pre-create maximum exposure remains **`____`** and paid Live admission is **disabled / `not_run`** until documented provider assurance plus conformance establishes it. An unexpectedly long returned expiry cannot retrospectively authorize spending. Contract and synthetic implementation proceed now. This is a provider-proof gap, not a request to weaken the owner's cap.

### 8.4 Stop, recover and verify

The trusted sideband sends `session.close`; keep receiving until `session.closed`, which confirms final usage. On sideband loss, attempt authenticated reattachment/close; retain an uncertain state if finalization is unconfirmed. Browser disconnect initiates the same controller path. Never report closure from an HTTP timeout, a dropped socket or a local flag. [Sideband contract](https://developers.openai.com/api/reference/resources/live/sideband-websocket)

**Inferred tuning estimates:** a five-minute local conversation lease requests server closure. Add the documented WebRTC speech-wake/30-second idle configuration in VX04 after validating its transport schema; the minimal body above makes no standby assumption. Standby is a cost optimization, not the proven worst-case debit. Default initialization includes 15 billable seconds credited into running duration; avoid counting that amount twice. [Cost semantics](https://developers.openai.com/api/docs/guides/voice-latency-cost) Open sidebands/controller I/O can incur DO duration; voice is not free idle infrastructure.

Before enabling paid voice, record the pre-create bound source, account/model availability, returned expiry, dropped-browser/sideband behavior, server-confirmed close and same-counter usage. Build injected fixtures to prove delegation, restrictive event policy, duplicate receipt handling, concurrent voice debit plus serialized Terra, cap exhaustion and midnight refusal. Mark those **synthetic**; CI green does not imply a paid voice session was run. The unresolved provider proof is stated in §8.3; no paid session or synthetic implementation test was executed by this design commission.

## 9. Selected lecture transcription

**[Said]** The speech provider is decided: `microsoft/mai-transcribe-2` through OpenRouter, with diarization and word timestamps on. **[Retained measured workflow]** Preserve mono 16 kHz / 64 kbps MP3, 600-second chunks, zero overlap, clean style, three-second spacing, ordered stitching and empty-chunk abort. These come from ORIGINALS_FIELDS §4; the later provider decision closes its model blank.

Add `packages/providers/src/openrouter-mai-transcribe.ts` behind the existing `SpeechPort`. The gateway resolves the vault-held OpenRouter key and invokes the provider through its paid speech broker. Media/Node prepare the bytes and validate/stitch results through existing U37–U39. A plugin never receives the key.

The selected documented wire is `POST https://openrouter.ai/api/v1/audio/transcriptions` with a bearer key and JSON:

```json
{
  "model": "microsoft/mai-transcribe-2",
  "input_audio": {
    "data": "<raw base64 of MP3 bytes; no data-URI prefix>",
    "format": "mp3"
  },
  "response_format": "verbose_json",
  "timestamp_granularities": ["segment", "word"],
  "provider": {
    "options": {
      "azure": {
        "diarization": {"enabled": true},
        "enhancedMode": {
          "modelOptions": {"transcribeStyle": "clean"}
        }
      }
    }
  }
}
```

Include `language: "ko"` or `"en"` only when the source configuration specifies it; otherwise omit it. OpenRouter's [model page](https://openrouter.ai/microsoft/mai-transcribe-2) and [STT guide](https://openrouter.ai/docs/guides/overview/multimodal/stt) support this route. Chat provider filters `order`/`only`/`ignore` are not applied to this endpoint; do not claim an Azure pin from those fields.

**Normalization [Inferred]:** preserve each raw chunk response as a source artifact. Map `segments`/`words` and their second-based times into the existing contract; add the measured chunk offset exactly once. Speaker identity is `{chunkId, providerSpeakerId}`, because matching labels across independent chunks do not establish the same person. Preserve unknown labels. Require usable requested timing/diarization structures; missing features are visible conformance failures. Retain the generation header and requested configuration; do not invent a returned model echo. A missing/empty required chunk blocks final assembly while committed chunks remain reusable.

**Price and evidence:** current OpenRouter pricing is $0.10/hour, equivalent to about **$1.67/1,000 minutes**. Microsoft's [launch terms](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/mai-transcribe-2-highest-quality-transcription-at-the-fastest-speed-and-lowest-c/4550972) run through **2026-12-31**. [Artificial Analysis](https://artificialanalysis.ai/speech-to-text/non-streaming?error-rate=word-error-rate-by-open-weights) lists **AA-WER 2.04%** on the checked date; this is not a measured SSU/Korean lecture or diarization error rate.

Use the same counter with a dated, conservative duration bound. At the rounded owner rate a 600-second chunk is $0.0167 before any separately established charge; verify billing rounding before paid admission. Settle from valid finite `usage.cost` and retain the debit when billing is unknown. Capture `usage.seconds` and `X-Generation-Id` for readback. Retries are new metered attempts, not invisible SDK repeats. Stop using the launch rate when expired; do not invent the post-promotion price.

**Conformance still required:** the current inline size ceiling and upstream timeout do not prove that every 600-second diarized Korean chunk succeeds. A measured-format chunk is approximately 4.8 MB before base64. Microsoft's [MAI reference](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/mai-transcribe) also cautions about diarization duration. ST01 records a short two-speaker proof and a bounded 600-second proof, with timing/speaker shape, completeness and paid receipt. None was run in this design commission. Failure preserves completed chunks and the chosen provider; it does not disable diarization/timing silently.

## 10. Build, deploy and read back at demo scale

Use the companion roadmap's units: BA03 controller admission; **BA04.1** HTTP protocol and **BA04.2** process/listener lifecycle; BA05 driver; BA06 auth bridge; BA09 takeover; BA13 service composition; BA14 scheduling/recovery; BA15 integrated proof. BA01 contracts and BA02 application identity precede any authenticated live connection. BA08 supplies the portable graph. Reuse current CI and packages; shared contracts/configuration remain single-writer resources.

Voice follows the roadmap's **VX01–VX07** branch: contracts, microphone UI, meter extension, Live adapter, gateway delegation, controller lifecycle and acceptance. Memory supplies the scoped snapshot contract, and the fixed STT provider follows ST01; neither creates another Worker. Synthetic voice work is independent of the unresolved paid-admission proof.

Future deployment order, after these units exist:

1. Pin/build the owned image and exercise one actual local browser/HTTP request. Add Chromium/display/noVNC requirements to `packages/runtime/Dockerfile`; the old binary probe is insufficient.
2. Extend existing Wrangler configurations with gateway DO/container/R2 bindings and private Worker services. Apply additive storage migrations; configure credentials outside Git.
3. Deploy private collector/media/digest/study services from the intended main revision, then gateway/controller/static assets and its one configured image. Keep new browser dispatch disabled during incomplete wiring.
4. Verify health/version plus one synthetic task through actual MCP/runtime/storage boundaries; then enable the demo browser path. Use the owner's established authorized SSU path for a separately labelled live readback.

There is no staging requirement or new approval/reviewer/branch-protection gate. `ci` + `policy` and a clean merge remain the merge rule; deployment observations do not retroactively turn fixtures into live evidence. A failed connection keeps dispatch disabled and preserves checkpoint/receipt data.

BA15's concise readback packet belongs in its PR and existing decision ledger:

| Proof | Required observation |
|---|---|
| Real computer | Image/runtime revision, private readiness, fresh page observation, one action and its verified result |
| Durable scheduling | Duplicate alarm admits one logical job; an interrupted slice resumes without resetting counters |
| Takeover | Bot drains before human input; human drains before bot resume; fake “done” fails the actual auth probe |
| Profile authority | Fresh restoration succeeds or reports its missing state; revocation prevents an old materialization from returning |
| Boundaries and costs | Two synthetic users demonstrate one denial; one decision receipt/counter readback; idle shutdown is observed |
| Evidence honesty | Actual command/output, tested SHA, ALL/SELECTED/SMOKE scope, and explicit local/deployed/live label |
| Voice, when separately enabled | Proven pre-create exposure, one same-counter debit, delegated Terra receipt, authoritative close/usage; otherwise explicitly `not_run` |
| Learner context | Run receipt identifies the frozen Neural Wiki snapshot/overlay; later edits do not alter the original receipt |

Follow current pstack: own-words goal → architect contracts → actually observed RED and matching GREEN where applicable → prove-it-works output/readback → blast radius and reasoned `decisions.tsv` row. One unit is one PR and may contain multiple typechecking commits; split before approximately 400 changed lines. This addendum introduces neither an evidence bureaucracy nor a claim that the live browser agent already exists.
