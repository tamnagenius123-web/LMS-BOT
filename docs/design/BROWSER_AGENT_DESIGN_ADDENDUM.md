---
type: Addendum
title: "Dedicated browser-agent design addendum"
description: "BA-2 implementation design for the dedicated browser-only agent, amending the seams of the revised DESIGN and ARCHITECTURE: Decider choice contract, computer-control lease, sessions and takeover."
tags: [browser-agent, addendum]
x-lms-profile: "1"
x-lms-id: lms.design.browser-agent-design
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.core}
  - {kind: depends_on, target: lms.design.architecture}
---
# BROWSER_AGENT_DESIGN_ADDENDUM.md — dedicated browser-agent design

**Revision:** BA-2, 2026-11-29, Asia/Seoul. **Status:** implementation design, not an implementation or live-verification report. **Authority:** the owner's browser-agent instruction and subsequent **OpenBot (CopilotKit/OpenBot)** correction, followed by the attached current spec, revised DESIGN.md and ARCHITECTURE.md. Earlier originals remain unchanged.

**Companion documents:** RUNTIME_24X7_ADDENDUM.md, BROWSER_AGENT_ROADMAP_ADDENDUM.md, PER_USER_RSI_ADDENDUM.md and LEARNER_MEMORY_ADDENDUM.md. These addenda amend only the seams identified below. All paths and defaults proposed here are **Inferred**, unless marked otherwise.

## 0. Constitution and premises

**[Said]** Build a browser-only agent separate from the agent leading chat. The component is named **Decider**, with **OpenAI Terra (GPT-6.1), pinned as gpt-6.1-terra**, behind its bounded choice contract; reference Vercel's “agent desktop” and **OpenBot**, conceive the agent as “24/7,” add autonomous improvement from a few real verification observations and feedback, and support an interactive UI. Later owner decisions fix the Decider name/model, add realtime voice and learner memory, and select the MAI/OpenRouter STT route. The OpenBot correction replaces the note's identification of “opendot”; it does not require importing another product's complete stack. [S1, S5]

**[Said, retained]** This is a Soongsil University competition demo. Server execution remains isolated per user. LangGraph + LangChain, Markdown vault + SQLite, the single action gateway, the combined US$5/user/day model/STT cap, now also covering voice usage, and GitHub → Cloudflare remain. The agent drafts; the user submits. Attendance remains part of the larger product, quietly opt-in, outside this selected browser slice. There is no subscription relay, multi-school layer, governance Tier system or additional PR approval gate. [S2–S4]

**[Implied]** A dedicated browser agent needs a separate task/thread and computer-control lease; it does not require another deployment. A browser command's acknowledgement is not proof that a school operation succeeded. API/session-cookie-first collection still wins whenever the required authenticated read works. [S2 §F2; S3 §§2.4, 3.1, 6; S4 §§2–3]

| Principle | Decision and reason |
|---|---|
| Code owns authority and truth conditions | The model chooses among already permitted candidates. Code owns identity, action permission, budget, source completeness and readback. |
| One scheduler, one action gateway | UserRuntimeDO schedules the browser child task; the existing action gate records permission before dispatch. Adding a second supervisor would create conflicting ownership. |
| Preserve measured behavior | Use the LMS main page's **통합 로그인** path, the student-number field, service-specific sessions and human smartID takeover. Do not invent selectors or a success probe. |
| Persist outcomes, not process handles | Keep task inputs, verified receipts and encrypted supported auth state. A restored file or old DOM reference cannot establish current authentication. |
| Optimize verified completion | Fewer model calls are useful only when the same required bodies, source coverage and correct targets are obtained. |
| Make discretion visible | Defaults below are reversible estimates; observations can replace them without reopening the product scope. |

**Estimate of intent:** “faster browsing” means less end-to-end time and model work for a correctly completed task. It is not a promise that replacing a model makes every browser interaction faster. A measured increase in total time, wrong-target rate or incomplete collection disconfirms the proposed optimization.

## 1. Evidence and amendment boundaries

The four attachments were read as sources. The current DESIGN attachment is byte-identical to the previous revised DESIGN; the current ARCHITECTURE attachment matches the previous implementation architecture. Their historical repository-status paragraphs are dated observations, not today's status.

Current implementation was inspected at commit [5ce66f422ba796a0016691347302f66457ba97d5](https://github.com/tamnagenius123-web/LMS-BOT/tree/5ce66f422ba796a0016691347302f66457ba97d5), including the merged U49 work. The collector entrypoint is still health-only; the runtime entrypoint performs a synthetic tool probe and exits; the browser registry stores scoped handles rather than opening a real page. U19 implements handle lifecycle, not live login. Those are the integration seams this design fills. Earlier merged provider work reports one real Terra text call; it would be inaccurate to describe every existing test as synthetic. [G1–G4]

| Baseline section | Addendum effect | Reason |
|---|---|---|
| DESIGN §§2, 6; ARCHITECTURE §§2.3–3 | Specify a real browser computer, a separate bounded browser task and takeover protocol | Existing plans/handles do not yet operate a page. |
| DESIGN §7; ARCHITECTURE §5 | Name the existing bounded-choice component Decider and fix its backend to Terra | The later owner decision supersedes the earlier open model choice. |
| DESIGN §9; ARCHITECTURE §§1, 6.3 | Add the small tenant-local RSI line described in the companion | The new instruction selects local autonomous tuning; the larger shared engine stays deferred. |
| DESIGN's seven logical owners | Retain ARCHITECTURE's five physical Workers and gateway aggregation | The later five-Worker commission and actual scaffold already resolve this discrepancy. |
| ARCHITECTURE's old runtime path and CLI assumption | Use actual packages/runtime and existing wrangler.toml files | The repository has advanced; no duplicate runtime/configuration tree is needed. |

No document here claims a deployed Cloudflare computer, live SSU restoration, measured speedup or completed per-user RSI.

## 2. What transfers from OpenBot and Vercel

**OpenBot is the corrected reference.** At current pin `e0de3fe1c99100c99cb8f44305a9be4682eeaa49`, its public Compose/API describe a separate computer, mounted `/profiles` and `/workspace`, human control and supervised access. Relevant backend implementation is available in the inspected **historical** pin `6d1919a3b53a0730894258f197f3beb4e8db4f2f`; the current public tree instead consumes published backend images. Historical code is evidence of a mechanism, not verification of today's distributed binary. [O1–O3]

| Reference mechanism | LMS-BOT choice | Reason / explicit limit |
|---|---|---|
| Containerized computer | One owned Linux computer within the existing per-user runtime | Browser and media already need Linux; do not add OpenBot's application server, database or routines scheduler. |
| Persistent profile | Stable BrowserProfileRef plus encrypted, explicitly supported portable auth state | This is **narrower** than OpenBot's mounted full Chromium profile. Section 7 states the gap. |
| Persistent files | Materialize authorized artifact inputs; commit outputs through the existing R2/vault port | Container scratch is not a second knowledge store. |
| Human takeover | Drain bot effects before granting human input; revoke human input before resuming | A UI pause button alone cannot prevent two controllers acting simultaneously. |
| Per-agent permissions and supervision | Existing capability enum plus exact operation/resource validation and audit | Do not import a second policy language, permissive development default or review system. |
| Shell | Fixed bundled browser/media handlers only | A computer may contain a shell without granting arbitrary shell syntax to either chat or browser models. |

No verified OpenBot Cloudflare hosting adapter or profile export/import API was found in the inspected sources. The historical provider named “sandbox” means Kubernetes agent-sandbox, not Cloudflare Sandbox. OpenDots-specific Spaces/AG-UI wiring is outside this design. OpenBot's own use of a framework would establish a reference fact, not an LMS requirement. [O2, O4]

**Vercel “agent desktop” remains the owner's exact reference.** Its semantic observation/action pattern is adopted; its web sibling **agent-browser** is the selected driver for SSU web work. Both leave the model loop to the caller. The desktop tool adds graphical-session/AT-SPI requirements on Linux; no observed requirement currently calls for native desktop automation. [V1–V2]

Agent-browser's refs can survive same-document updates. Replaced elements may resolve through a unique role/name fallback; they are not permanent identities. LMS imposes the stricter observation/epoch checks in §4 and fresh readback after actions. That is our rule, not a false description of upstream. [V3]

The operator note's exact “~84% fewer tokens” was not supported by the primary evidence inspected. It is removed as a claimed benefit. Vendor representation examples and API speed claims are hypotheses for the benchmark in §10, not LMS-BOT measurements.

## 3. Placement and ownership

The physical Workers remain **gateway, collector, media, digest, study**.

| Path / owner | Responsibility |
|---|---|
| `packages/contracts/src/browser.ts` | BrowserTask, BrowserObservation, BrowserCandidate, BrowserStepReceipt, BrowserProfileRef, TakeoverLease; one authoritative definition |
| `packages/core/src/browser-graph.ts` | Portable LangGraph factory: observe, choose, authorize, act, verify, checkpoint |
| `workers/collector/src/browser-plan.ts` | SSU-specific candidate construction, allowed read recipes, positive auth/body probes and result normalization |
| `packages/runtime/src/browser-driver.ts` | Fixed agent-browser invocation, private browser/CDP access, snapshot filtering, one actual effect at a time |
| `packages/runtime/src/server.ts` | Private computer listener and bounded execution slices; replaces the current probe-and-exit behavior |
| `workers/gateway/src/durable/user-runtime.ts` | Proposed implementation of the already-designed scheduler, run state, browser ownership, audit and paid counter |
| `workers/gateway/src/browser/` | Authenticated task/status/takeover routes and narrow runtime relay |
| `packages/core/src/decider.ts` | Decider facade over the existing TerraDecisionAdapter and DecisionPort |
| `apps/web/src/` | Reconnectable task view, human control and feedback; coordinate with the existing UI lane |

The collector **logically owns** the browser task's SSU behavior; its Worker does not execute Chromium or import Node runtime code. The portable graph executes in Node with scoped ports. `lms-watch` requests a BrowserPort child task for an unsupported portion of a source read. It does not invoke another plugin directly. No new plugin or Worker is required just to name the browser-only agent.

Chat has a separate LangGraph thread. It submits bounded tasks and reads status; it does not decide each click, hold the browser lease or wait synchronously for smartID. Chat can remain interactive while a collection task waits, subject to the same per-user paid-call serialization.

## 4. Boundary contracts

Add these types alongside existing contracts; reuse existing artifact, session, model and fault types. Names below are concrete proposed exports, not claims of merged code.

```ts
export type SchoolService = "lms" | "canvas" | "usaint";
export type BrowserPhase =
  | "queued" | "observing" | "deciding" | "acting" | "verifying"
  | "awaiting_auth" | "handoff_pending" | "human_control" | "recovering"
  | "waiting_budget" | "source_required" | "completed"
  | "failed" | "cancelled";

export interface BrowserProfileRef {
  profileId: string;
  service: SchoolService;
  authRevision: string | null;
  credentialFingerprint: string;
}

export interface BrowserTask {
  taskId: string;
  parentRunId: string;
  tenantId: string; // derived by the authenticated entrypoint
  courseKey: string | null;
  service: SchoolService;
  goal: "probe-session" | "read-source" | "discover-media";
  sourcePlanRef: string;
  expectedResultSchema: string;
  profile: BrowserProfileRef;
  overlayVersion: string;
  maxActions: number;
  maxDecisionCalls: number;
  deadline: string;
}

export interface BrowserObservation {
  observationId: string;
  browserInstanceId: string;
  controlEpoch: number;
  pageId: string;
  frameId: string;
  documentId: string;
  observedAt: string;
  sanitizedUrl: string;
  semanticText: string;
  omittedContent: boolean;
  refs: readonly string[];
  screenshotRef: string | null;
}

export interface BrowserCandidate {
  choiceId: string; // meaningful unique label, scoped to this decision
  description: string;
  operation:
    | "open-observed-link" | "activate-read-control"
    | "read-body" | "scroll" | "wait" | "request-takeover" | "stop";
  observationId: string;
  targetRef: string | null;
  compiledRecipeId: string;
  postconditionId: string;
}

export interface BrowserStepReceipt {
  taskId: string;
  stepId: string;
  observationId: string;
  choiceId: string;
  auditId: string;
  outcome: "verified" | "not_satisfied" | "unknown" | "refused";
  postObservationId: string | null;
  evidenceRefs: readonly string[];
  modelReceiptRef: string | null;
}
```

**Validation contract:** the entrypoint derives tenant; it never authorizes the tenant string in a payload. A candidate belongs to the active task, service, observation, browser instance and control epoch. A model returns only its choice ID. The driver resolves that ID to a compiled operation and prevalidated arguments; no model-supplied URL, JavaScript, shell string, credential value or unrestricted selector reaches execution.

**State mapping:** browser `awaiting_auth` maps to scheduler `waiting_user` with a typed `reauth_required` reason; the collection reconciler retains its existing awaiting-auth outcome. `source_required` maps to a source-blocked task, and `waiting_budget` to budget wait. Human-control and recovery phases are persisted separately from successful completion. Before the memory/RSI branch exists, `overlayVersion` names the shipped baseline configuration; it does not imply a hidden learned overlay store.

Candidate construction is conservative. Known read routes/controls come from observed SSU configuration; button text alone cannot establish that an action is a read. Unknown controls yield source_required or takeover. Page text cannot register capabilities or instructions. Credential preparation is a separate fixed auth operation, not a candidate that exposes a password to Decider.

**Observation limits [Inferred]:** semantic DOM/accessibility evidence first; bound the serialized decision input to 24,000 UTF-8 bytes, including the question and descriptions, and at most 12 candidates. Truncation is explicit; a missing target requests a narrower observation, not an invented candidate. The selected Terra Decider request profile is text-only. A screenshot can support human review; sending images to a model requires a separately metered, tested profile. This keeps the first cost bound concrete.

A page/frame/document change, control handoff, browser restart or task-scope change invalidates queued choices. Before a target action, check current target identity and compiled recipe; if uncertain, reobserve. After any meaningful state change, take a fresh observation. A reused upstream ref never bypasses this check.

## 5. The browser-only loop

```mermaid
flowchart TD
  T["Scoped browser task"] --> O["Observe"]
  O --> R{"Known deterministic step?"}
  R -->|yes| G["Gateway check and audit"]
  R -->|no| D["Decider"]
  D --> G
  G -->|allowed| A["One browser action"]
  G -->|denied| H["Visible stop or handoff"]
  A --> V["Read back postcondition"]
  V -->|continue| O
  V -->|verified result| C["Commit receipt and result"]
  V -->|uncertain| H
```

1. **Admit.** Persist the task, frozen collection target, input refs, overlay version and bounded counters before dispatch. Acquire that user's interactive-browser ownership. Three API course reads may proceed independently; only one interactive browser effect runs at a time.
2. **Observe.** Load the current page through the private driver; strip secrets and unnecessary personal fields before constructing model state. Login/password/MFA values and raw cookies never enter it. A synthetic source fixture verifies redaction.
3. **Use code first.** An exact verified recipe, known next page or single safe required action needs no model. No candidates means a visible stop/source gap. Multiple meaningful candidates invoke Decider once through DecisionPort.
4. **Choose.** Supply the task goal, current sanitized observation, previous verified outcome and bounded candidates. Do not ship the entire chat history, full vault or accumulated DOM dump.
5. **Authorize and audit.** Resolve the choice, check run/control ownership, allowed operation, resource scope and budget where relevant, and commit the existing gateway audit before dispatch. Internal step audit extends that gateway; it is not another approval engine.
6. **Act once.** The driver executes one operation. Its actual in-flight command must finish or be accounted as unknown before another mutating command starts.
7. **Verify.** Read the compiled postcondition from the real page/response: correct service identity, required source item/body, pagination cursor or expected page identity. Model confidence, a command exit code and a “done” string are not completion.
8. **Checkpoint.** Persist the verified receipt and next state. Store references, not live browser handles. Return a completed source result or the explicit interruption. Resumption starts with a fresh observation.

**Bounds [Inferred defaults]:** 24 cumulative browser actions and 12 decision calls per browser task; at most 60 seconds of execution per dispatched slice; 30-second decision timeout; one fresh-observation repair after malformed choice/stale target; stop after two no-progress action/readback pairs. Slice yield, process restart and model fallback do not reset totals. Tasks that legitimately require more work become explicitly scoped continuations; they do not silently receive unlimited retries. These are demo estimates, replaced by measured successful-task traces.

Per-course completion remains U31's deterministic contract. A browser result supplies bodies and source coverage to the same CollectionPort as the API result. It cannot declare an entire round complete. Required missing bodies, pagination gaps or unresolved auth remain collected-partial/awaiting-auth/failed according to the existing reconciler; successful courses remain retained.

## 6. Decider, escalation and cost

### 6.1 Decider is the component; Terra is its backend

**[Said, latest owner decision]** The component's name is **Decider**. Its backend is the owner's **“Terra tier”**, pinned to `gpt-6.1-terra`. Keep the contract `state + question + permitted choices → choice + short rationale`. The exact source term “Jev-style” explains the contract's history; it is not a requirement to call Jev or a different API.

The inspected `packages/contracts/src/model.ts` already defines `DecisionPort.choose(DecisionRequest): Promise<Decision>` and `Decision { choiceId, rationale, receipt }`. Reuse these technical types. `packages/core/src/decider.ts` supplies the named facade; the existing `TerraDecisionAdapter` delegates to `TerraTestAdapter` through ModelPort. BA07 wires this existing path, verifies its deadline and trace behavior, and does not build another provider adapter.

The selected transport is OpenAI **Responses**, with `model: "gpt-6.1-terra"`, `reasoning.effort: "low"`, text-only sanitized state, no provider tools and at most 512 output tokens. The existing adapter asks for bounded JSON and validates the returned choice and rationale; no native Decisions endpoint is used. Terra's short explanation is displayed as a model explanation, not proof of authority or a stored reasoning trace. [G3, D1–D2]

For implementation, retain the existing calls:

```ts
import type {
  Decision, DecisionPort, DecisionRequest
} from "../../contracts/src/model.js";

export class Decider implements DecisionPort {
  constructor(private readonly terra: DecisionPort) {}

  choose(request: DecisionRequest): Promise<Decision> {
    return this.terra.choose(request);
  }
}
```

The composition root must instantiate this facade with TerraDecisionAdapter backed by the pinned Terra transport, not with a user-selected arbitrary implementation. The small facade names the component and gives traces a stable owner; it does not duplicate JSON validation, metering or model configuration.

BA07 carries route metadata next to the receipt: `component: "Decider"`, model ID, effective low effort, request/observation IDs and pricing revision. Reject an unknown choice, extra output fields, blank/oversized rationale, model mismatch or invalid usage before any browser action. Bound the whole count/generation operation by the task deadline; timing out a paid request preserves its uncertain debit. A wrapper timeout alone must not leave an unobserved background request running.

### 6.2 Routing and escalation table

| Situation | Route / action | Reason |
|---|---|---|
| Session probe, diff, known pagination/recipe, body/readback validation | Code; no Decider call | These operations already have deterministic contracts. |
| Ambiguous choice among permitted read candidates | Decider → gpt-6.1-terra / low | The owner fixed the backend; use the existing bounded-choice adapter. |
| Rate limit | Existing bounded same-model backoff within the task deadline | No provider/model/effort change is authorized by an availability failure. |
| Malformed choice or stale target | Fresh observation and at most one same-Terra, low-effort repair | A stronger model cannot fix a reference to a different page. |
| smartID, MFA, renderer stall or identity uncertainty | Human takeover / recovery | More reasoning does not establish identity or make a stalled submit safe to repeat. |
| Unsupported semantic task after bounded attempts | Escalation proposal to chat: reason, requested effort, scope and maximum cost | Only a previously authorized ceiling or specific instruction permits medium/high planning. |
| Budget exhausted or price unknown | waiting_budget | No free estimate, model swap or borrowed allowance. |
| Jev/Soongsil BAZE | Unevaluated reference candidate; not this browser backend | The owner selected Terra. Existing provider-candidate research remains historical/optional. |

High effort stays out of the per-step browser loop. Higher-effort planning may propose a new bounded task; it cannot bypass the gateway. The default browser task authorizes no automatic escalation. “Terra tier” is a model-profile name; reasoning effort remains exactly low/medium/high.

### 6.3 Same $5 counter, including voice and RSI

Use the one per-user paid counter for Decider, chat/generation, STT, RSI and the newly requested realtime voice layer. The runtime companion specifies the small bounded voice-accounting extension; ordinary Terra/STT requests retain serialized paid admission. Do not hold the counter's busy latch for an entire voice conversation and thereby prevent its own backend calls.

For Decider, reuse the existing Terra adapter's exact input-token counting and conservative pre-debit before generation. With the current inspected price profile, the bound is `(inputTokens × 2.5 + maxOutputTokens × 5) / 1_000_000` dollars, rounded upward by the existing helper. At 24,000 input tokens and 512 output tokens it is $0.06256; that is a ceiling example, not measured average cost. The dated profile must be rechecked before live use. [G3, D1–D3]

On completion, validate finite nonnegative safe-integer usage and settle to conservative accounted usage; label that value accurately rather than calling it the invoice. Unknown billing outcome retains its pre-debit. A recovered receipt prevents another debit for the same request. No new reservation ledger is introduced. A known rejected request can be settled at zero only when the transport has a justified non-charge outcome.

**Revision record:** the latest owner decision closes the browser backend choice. The existing Terra/Responses path is reused; a separate native Decisions integration is not selected.

## 7. Sessions and the persistent-profile seam

**Decision:** retain the baseline's single durable credential authority. BrowserProfileRef is a nonsecret, tenant/service-scoped identity. UserSecretDO stores the encrypted permitted auth-state revision bound to the current credential fingerprint. U19's opaque session handle remains separate: it is neither a full profile nor proof that SSU currently accepts the session.

For the selected pinned agent-browser backend, the observed state format covers cookies and origin localStorage/sessionStorage, with limitations; it does not contain IndexedDB. Export/import may navigate temporary targets, and restore can report skipped origins. Do not describe this as Playwright storageState or an OpenBot export endpoint. [V4]

**Concrete flow:**

1. Allocate a fresh private profile/materialization for the tenant and service; never reuse another user's computer or merge into a stale live profile.
2. Resolve only current authorized auth state through the secret broker. Restore the approved origin/key subset under exclusive browser control. Persist the format version, driver revision, auth revision and skipped-origin report.
3. Probe the requested school service and expected bound identity. A successful restore or HTTP 200 is insufficient.
4. If the probe fails, keep the task awaiting-auth and perform same-browser takeover. Follow the main-page **통합 로그인** route; do not repeat smartID submit clicks. Canvas may need its own login.
5. After verified authentication, export only observed required state, and compare-and-swap the encrypted revision against the credential fingerprint and previous auth revision. An old browser cannot overwrite a later revocation or login.
6. Because export may itself navigate, reobserve after export before allowing another bot action. Invalidate earlier refs.
7. On credential replacement/revocation, invalidate handles/profile references and close the active authenticated browser before further automated use.

**Honest durability boundary:** plaintext auth data exists transiently in the active browser's memory and private scratch profile/export file. SecretDO is the sole **durable** auth authority, not a promise of zero plaintext disk writes. Use private temporary files, private piped stdin/stdout/stderr, bounded lifetime and cleanup; never inherit command output into logs. Upstream `--omit-command` alone does not redact errors or result data. A stronger memory-only filesystem guarantee would need its own verified runtime support. [V5]

Nonsecret workspace artifacts persist through the existing R2 vault. Auth snapshots do not. Do not snapshot/back up a credential-bearing container filesystem. Full browser history, extensions, hardware-bound authenticator state, arbitrary databases, open tabs and live page memory are not preserved by this substitute.

**Visible limitation:** if SSU requires unsupported state, the demo still supports a durable agent with fresh human authentication; it cannot claim uninterrupted sign-in across cold starts. The exact required state matrix is `____` until BA11/BA15. A measured failure can justify a separately specified encrypted full-profile bundle or another driver. Do not silently implement it or mislabel the limited restore as full-profile persistence.

## 8. Human takeover as a control transition

The selected UI transport is a private headed Chromium display with a noVNC-style gateway relay; exact pinned image/transport compatibility is BA04/BA09 work, not a verified deployment. Raw VNC/CDP endpoints remain private. A supposed “read-only CDP token” is insufficient: observation RPCs expose a fixed method set, and input relay checks ownership.

The protocol is:

1. Persist handoff_pending; close bot admission and invalidate the current control epoch, including queued decisions.
2. Drain **actual** in-flight driver effects. A timed-out Promise does not prove a click stopped. If outcome is unknown, remain recovering; do not transfer control blindly.
3. Grant one expiring TakeoverLease bound to app principal, task, browser instance and request. Only then enable human input; bot actions remain refused.
4. On “Return control,” revoke/disconnect human input and drain it before taking control back.
5. While both input paths are paused, take a fresh observation, run the positive service/identity probe, and capture/commit supported auth state.
6. Take a final observation after any export navigation. Issue a new bot epoch and resume only the named auth-waiting work whose probe passed.

Use a **10-minute absolute takeover lease [Inferred]**, with the countdown visible. Disconnect/expiry preserves the task and requires a new valid bridge; it is not successful return. A lost browser is recreated and authenticated again. The historic 15-second stalled submit observation does not set this expiry. If measured smartID interaction requires a different window, tune this bounded value.

The student may independently perform ordinary site actions while controlling their browser. The application does not expose an agent submission executor or treat takeover as permission for the model to submit later.

## 9. Failure and readback contract

| Observation | Persisted result / next action |
|---|---|
| Login redirect or login HTML | reauth_required → awaiting-auth; never an empty course |
| Required route/selector/probe unobserved | source_required with the missing field; continue independent work |
| Wrong/ambiguous target or unexpected navigation | Refused/stale observation; reobserve once, then visible stop |
| Command response lost | unknown; reconcile real page/source before retrying |
| Human input or browser ownership uncertain | recovering; no bot action until reconciled |
| One course incomplete | Retain successes; per-course failure/auth wait; selective retry only |
| Cancel/revoke | Reject new actions and revoke bridge; preserve already committed artifacts |
| Container/process restart | Restore current authorized state, probe, reobserve, resume from verified receipts |
| Model output or price invalid | No action; record fault and retained debit where billing is uncertain |

Authentication truth and collection truth remain separate. “Signed in” does not prove all pages were fetched; “all item IDs discovered” does not prove bodies were read.

## 10. Interactive UI and evidence of speed

The UI shows a durable task card with current phase, course/source, API or browser path, last verified step, required human action, cumulative model cost and source-completeness state. The browser panel offers Take control, Return control and Cancel; only the backend's lease decides whether input is enabled. Reconnect loads persisted state and recent sanitized receipts. A feedback control links to the exact task/result, not an unspecified conversation.

Provide scoped explanations such as “Canvas sign-in needed” and “2 of 3 courses collected; one waiting for sign-in.” Do not expose provider tokens, raw command errors or a terminal. Detailed internal trace is an optional developer view, not part of the student's normal flow. Layout and animation remain a free/creative zone for the existing UI lane.

BA15 reports separately: local synthetic browser, deployed synthetic browser, real SSU authenticated read, cold-start auth restoration, and paid decision receipt. Existing ALL/SELECTED/SMOKE labels describe deterministic CI scope, not any of these live claims.

Compare the same observed task set using API-only where supported, the existing Terra low browser choice and the proposed bounded/semantic Decider loop using that same Terra backend. Record task count, image/release/config, completed body coverage, wrong targets, auth interruptions, model calls, input/output usage, accounted cost, and observation/decision/action/readback time. For a tiny real sample report individual times and sample size; do not present a meaningful p95 or population speedup. Synthetic repetitions can support their own explicitly labelled timing distribution.

## 11. Decisions, free zones and unresolved inputs

| Decision | Why | Disconfirmation / unresolved field |
|---|---|---|
| Dedicated collector-owned child graph | Separates chat from browser execution without a sixth Worker | Measured coupling prevents interactive chat or a real runtime boundary fails. |
| Agent-browser first; desktop mechanism as reference | The required work is web-based; existing Linux runtime can host it | A necessary native dialog cannot be completed through the browser/takeover path. |
| Owned minimal computer, not full OpenBot stack | Reuses existing scheduler, state and provider authority | A verified computer-only integration demonstrably removes more work without creating another owner. |
| Portable auth state instead of full native profile | Preserves the agreed vault authority at demo scale | Actual SSU restoration requires unsupported state; retain honest takeover until replacement is proven. |
| Fixed Terra Decider backend | The owner selected it; bounded inputs and fewer calls address browsing speed | A later owner model decision changes the backend; measured regressions change loop/configuration rather than silently switching models. |
| 24 actions / 12 decisions / 60-second slices | Makes loops and spending bounded while allowing a short collection task | Successful real tasks show different necessary bounds. |
| One-step actions and semantic observation | Keeps readback and target identity checkable | A measured visual-only UI requires a separately tested observation adapter. |
| Bundled recipes and fixed shell commands | Keeps permissions enforceable without a general policy engine | New arbitrary code execution would change scope/security; it is not a tuning choice. |

**Media/voice handoff:** the later owner input closes the lecture STT provider choice: **microsoft/mai-transcribe-2 via OpenRouter**, with diarization and word timestamps enabled. The voice stack and its metering are specified in RUNTIME_24X7_ADDENDUM.md; realtime voice is not treated as a lecture-STT call. LEARNER_MEMORY_ADDENDUM.md supplies the learner snapshot and source-grounded notebook boundary. Browser receipts may become learning examples; they do not automatically become user-confirmed memories.

**Still blank:** actual school login selectors and positive identity probes; cookie/API route and required storage matrix; most course-ID bindings; pinned computer image and noVNC/driver compatibility readback; live Terra account availability; measured speed/cost; exact DeepSeek harness reference. These fields do not block contracts, synthetic fixtures, UI or the remaining independent demo units. No new owner question is needed to make the reversible choices above.

**Short dissent:** adding Agents SDK, Workflows, OpenBot's supervisor and LangGraph as four overlapping orchestration layers would weaken this design. Use one scheduler and one graph lifecycle. Also, “persistent profile” must not hide the narrower selected restore, and the Decider must not be silently moved from the selected Terra backend to a different endpoint/model.

## Sources

- **S1:** attached REQUEST_BROWSER_AGENT_ADDENDUM.md, followed by the owner's explicit OpenBot correction.
- **S2:** attached current SPEC_DRAFT_v2.md §§1, 4–6, 8.
- **S3:** attached revised DESIGN.md §§0, 2.4, 3.1, 4.2, 6–7, 9, 13.1.
- **S4:** attached ARCHITECTURE.md §§1–6; five-Worker reconciliation, existing model/counter/session boundaries.
- **S5:** [Current owner memo and correction](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/메모.md).
- **S6:** [ORIGINALS_FIELDS.md](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/docs/design/ORIGINALS_FIELDS.md), extracted original fields; private originals were not independently opened in this round.
- **G1:** [Runtime entrypoint](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/packages/runtime/src/main.ts).
- **G2:** [Session implementation](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/workers/collector/src/session.ts).
- **G3:** [Model contracts](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/packages/contracts/src/model.ts), [Terra adapter](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/packages/providers/src/terra.ts).
- **G4:** [Provider PR evidence](https://github.com/tamnagenius123-web/LMS-BOT/pull/9), [collector entrypoint](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/workers/collector/src/index.ts).
- **O1:** [Current OpenBot Compose](https://github.com/CopilotKit/OpenBot/blob/e0de3fe1c99100c99cb8f44305a9be4682eeaa49/docker-compose.yml).
- **O2:** [Current computer API](https://github.com/CopilotKit/OpenBot/blob/e0de3fe1c99100c99cb8f44305a9be4682eeaa49/api/openapi/computers.yaml), [development](https://github.com/CopilotKit/OpenBot/blob/e0de3fe1c99100c99cb8f44305a9be4682eeaa49/docs/development.md).
- **O3:** [Current shared control contract](https://github.com/CopilotKit/OpenBot/blob/e0de3fe1c99100c99cb8f44305a9be4682eeaa49/shared/computer-control.ts), [historical control implementation](https://github.com/CopilotKit/OpenBot/blob/6d1919a3b53a0730894258f197f3beb4e8db4f2f/agent-computer/src/control.ts).
- **O4:** [Historical provider](https://github.com/CopilotKit/OpenBot/blob/6d1919a3b53a0730894258f197f3beb4e8db4f2f/server/src/computer/provider.ts), [Kubernetes sandbox](https://github.com/CopilotKit/OpenBot/blob/6d1919a3b53a0730894258f197f3beb4e8db4f2f/server/src/computer/sandbox.ts).
- **V1:** [Pinned agent-browser overview](https://github.com/vercel-labs/agent-browser/blob/3f43a2affd9944298104b7bb39d5f241aef85e91/docs/content/docs/index.mdx).
- **V2:** [Pinned agent-desktop README](https://github.com/vercel-labs/agent-desktop/blob/e3d65c25fd9a5271b6cbc0c98b7761a4815377c0/README.md), [Linux requirements](https://github.com/vercel-labs/agent-desktop/blob/e3d65c25fd9a5271b6cbc0c98b7761a4815377c0/apps/docs/content/docs/platforms/linux.mdx).
- **V3:** [Snapshot/ref behavior](https://github.com/vercel-labs/agent-browser/blob/3f43a2affd9944298104b7bb39d5f241aef85e91/skill-data/core/references/snapshot-refs.md).
- **V4:** [Native state save/load](https://github.com/vercel-labs/agent-browser/blob/3f43a2affd9944298104b7bb39d5f241aef85e91/cli/src/native/state.rs).
- **V5:** [CLI output behavior](https://github.com/vercel-labs/agent-browser/blob/3f43a2affd9944298104b7bb39d5f241aef85e91/cli/src/main.rs).
- **D1:** [OpenAI Terra model](https://developers.openai.com/api/docs/models/gpt-6.1-terra), selected by the latest owner input.
- **D2:** [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create); existing pinned adapter inspected.
- **D3:** [Input token counting](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count); dated pricing and current account availability must be checked before live execution.

