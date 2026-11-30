---
type: Memo
title: "Delta, BYOK and Decider disposition memo"
description: "Round 2 memo recording the four explicit dispositions, the first-class BYOK architecture, the corrected Perplexity Decider pin, and credential handling and metering."
tags: [byok, decider, memo]
x-lms-profile: "1"
x-lms-id: lms.design.byok-decider-memo
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.addenda-supplement}
---
# LMS-BOT — Delta, BYOK and Decider disposition memo

**Date:** 2026-11-29 (Asia/Seoul). **Status:** proposed amendments, not repository edits or deployed behavior. This memo incorporates follow-ups 1–4; the two research memos are separate branches.

## 0. Governing premises

**Said:** user-owned credentials are the normal service path; SSU BAZE is first-class alongside OpenAI, Anthropic API, OpenRouter and conditionally available **Sign in with ChatGPT**. The latest correction pins **Decider = `perplexity/pplx-decider-v1.3` through OpenRouter Decisions**. It supersedes Terra-as-Decider and the withdrawn TypeSafe attribution. Terra remains a general model route. MAI/OpenRouter remains the selected lecture STT. The established subscription-policy verdicts are inputs, not reopened questions.

**Implied:** connecting one provider cannot confer capabilities sold by another. Multiple connections must be possible. A missing capability must remain visible; it cannot silently borrow the operator's key or impersonate the Decider with a chat prompt.

**Inferred design decisions** are identified below. Their implementation is reversible. Five Workers, the single action gateway, code-owned authorization/verification, tenant isolation, and `ci + policy + clean merge` remain the foundation.

**Readback basis:** landed addenda and `ADDENDA_SUPPLEMENT.md`, plus current contracts and credential/provider code, inspected at [LMS-BOT `82f3f4b9654cfd234b879eaee24c18b7a11af416`](https://github.com/tamnagenius123-web/LMS-BOT/tree/82f3f4b9654cfd234b879eaee24c18b7a11af416). The supplement confirms one short synthetic MAI live call and narrows ST01 to remaining lecture-length/diarization/Korean conformance. That is not proof of all those cases.

## 1. Explicit dispositions of the four omissions

### 1.1 Cloudflare facets — ADAPT, outside the demo dependency path

The named DO roles were **not an equivalent substitution for facets**. The runtime deliberately chose one scheduler; it left the facet option unstated. Roles define ownership, whereas facets provide child execution/state instances.

Facets provide isolated SQLite state under a supervising DO; SDK subagents can run independently, while physical alarm ownership remains with the parent. They do not isolate a Chromium profile, cookies or browser-control lease. [Cloudflare facets](https://developers.cloudflare.com/dynamic-workers/usage/durable-object-facets/) · [Subagents](https://developers.cloudflare.com/agents/agent-class/sub-agents/)

**Decision/reason:** retain the existing browser child graph and bounded API fan-out. One exclusive browser mutator does not yet justify another child lifecycle/storage mechanism. **Disconfirmation:** independently persistent child histories or measured controller contention that facets demonstrably solve.

**Exact delta:** runtime addendum §§2/3/7 explicitly distinguishes roles from facets; roadmap §§3/6 records optional **FC01**, after BA15, for a fixture-only child facet proving isolation, cancellation, restart and mediated calls. It is not a required demo unit. No second scheduler, secret owner or paid allowance is introduced.

### 1.2 Honcho — ADAPT its semantic function; omit the separate backend

**Wiki + episodic FTS is not full Honcho equivalence.** Honcho adds semantic retrieval and inferred user modeling, including conclusions and contextual synthesis. FTS retrieves matching text; storing a wiki does not itself implement that reasoning. Hermes can automatically synchronize turns and inject provider context—behavior LMS-BOT must not inherit silently. [Honcho](https://hermes-agent.nousresearch.com/docs/user-guide/features/honcho) · [Memory providers](https://hermes-agent.nousresearch.com/docs/user-guide/features/memory-providers)

**Decision/reason:** implement bounded semantic proposal/selection over the existing wiki and episodes using an available general `ModelPort`. Personal interpretations become evidence-linked proposals; confirmation and frozen snapshots still govern durable learner claims. Keep one canonical learner-state store. An external Honcho service would add a second retention/deletion and data-recipient boundary without demonstrated benefit at demo scale.

**Exact delta:** memory addendum §§1.1/2/4.1/6 names this distinction. MY03.1 covers semantic proposals; MY05.2 covers scoped selection; MY06/MY09/MY10 test paraphrases, distant context, contradiction, unconfirmed inference and deletion. The separate sparse-retrieval memo develops this mechanism. **Disconfirmation:** measured retrieval failures that a replaceable Honcho adapter improves while preserving confirmation, deletion, provenance and cost controls.

### 1.3 Realtime transcription — REJECT as an additional current stream

`gpt-realtime-whisper` has no selected role. `gpt-live-transcribe` is a possible later standalone caption/dictation feature, not a MAI fallback. OpenAI recommends the latter for continuous transcription; it does not supply the word timestamps and speaker labels required by the selected lecture flow. [Migration guide](https://developers.openai.com/cookbook/examples/migrating_from_whisper_to_gpt_transcribe) · [Realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription)

The selected GPT-Live session already emits input/output transcript fragments. A second stream adds cost and reconciliation without an established need. Those fragments have no transcript-done event and cannot independently authorize an action. [Live sideband](https://developers.openai.com/api/reference/resources/live/sideband-websocket)

**Exact delta:** runtime §§8.1/8.2/9 records both dispositions; VX04–VX06 verify fragment ordering and no duplicate STT purchase. ST01's provider remains unchanged. Only an actual standalone-caption requirement would create **VX08**, after voice identity/metering and BYOK binding, with its own explicit usage display. The approximately $0.017/min transcription rate is distinct from MAI's lecture pricing.

### 1.4 SSU BAZE — ADOPT as a first-class BYOK model route; REJECT Jev as this Decider

**Ordinary model calls:** adopt a `BazeModelAdapter` over the documented gateway protocols and an account-specific model allowlist. Workshop familiarity makes onboarding materially easier; it is a valid SSU demo advantage, not evidence of endorsement or model quality. The gateway documents model discovery, multiple model protocols and member-based limits. [Overview](https://docs.mindlogic.ai/docs/general/api-gateway/getting-started/overview) · [Models](https://docs.mindlogic.ai/docs/general/api-gateway/getting-started/models)

**Decider:** the gateway's Jev is a different model and is not an alternative implementation of the corrected Decider. Current gateway documentation lists Jev/OpenAI decision routes, not proof of the pinned Perplexity route. A future BAZE transport qualifies only if it demonstrably serves the same pinned model and compatible contract. [Gateway decisions](https://docs.mindlogic.ai/docs/general/api-gateway/reference/decisions)

**Before enabling BAZE product calls:** verify third-party server-side use of each student's own key, applicable SSU organization/model permissions, data handling, actual price/credit profile, output limits, usage receipts and failed-request charges. BYOK resolves shared-owner-credit dependence; it does not by itself establish embedding permission. Do not block construction of the adapter or fake-transport tests on these observations.

Apply the documented **120 requests/60 seconds/member**, including multiple keys for that member. Respect `Retry-After`; other applications may consume the same member limit. [Errors and limits](https://docs.mindlogic.ai/docs/general/api-gateway/reference/errors)

**Fallback:** if embedding is refused, disable this connection type for product execution. If temporarily unavailable, use only a user-configured, capability-compatible fallback connection within the same budget/effort ceiling, with the route change visible. Otherwise pause. Decider absence follows §2, never a Jev/chat substitution.

**Exact delta:** replace the unevaluated-candidate row in browser §6.2 and DESIGN §7.1 with this evaluated disposition; amend ARCHITECTURE §5 and roadmap provider/BYOK units below. Keep unverified entitlement as a visible connection-admission condition.

## 2. Corrected Decider and capability matrix

Keep `DecisionPort.choose({tenantId, requestId, stateJson, question, choices}) → {choiceId, rationale, receipt}`. The reference adapter calls **`POST https://openrouter.ai/api/alpha/decisions`**, using the pinned model and one named `choice` question whose `criteria` maps permitted IDs to descriptions. Validate the returned type, model resolution, selected ID, probability data and usage; refusal or malformed output yields no action. [Decisions API](https://openrouter.ai/docs/guides/features/decisions)

The native model does not generate prose explanations. Preserve `rationale` as an **application-written selection summary**, such as “selected X; reported probability p; accepted by policy revision R.” Store the distribution and policy/input/model revisions in the audit sidecar. Do not invent model reasoning or purchase a chat call to simulate it. Code still authorizes, executes and verifies postconditions.

Remove Terra-specific Responses prompts, `reasoning.effort`, output-token allowance and Terra pricing arithmetic from BA07. `low/medium/high` remains the general-generation policy; the native Decider has no invented effort setting. V1.3's `locate` uses the separate **Extractions API**, not this choice port. [Extractions](https://openrouter.ai/docs/guides/community/extractions)

| User connection | General generation | Pinned Decider | Selected MAI lecture STT |
|---|---|---|---|
| SSU BAZE key | Enabled compatible catalog models, after admission checks | Unavailable on current evidence | Unavailable on selected route |
| OpenAI API key | OpenAI models, including Terra | Unavailable | Unavailable |
| Anthropic API key | Supported Anthropic models | Unavailable | Unavailable |
| OpenRouter key | Supported catalog models | Available if account/endpoint permits the exact pin | Available through the implemented adapter |
| Sign in with ChatGPT | Only officially granted integration capabilities | Unavailable on current evidence | Unavailable |

**Real degradation:** known API/cookie collection and deterministic recipes continue. An ambiguous branch becomes a user choice or browser takeover; the UI says Decider is unavailable. A user with only OpenAI may connect OpenRouter or provide an existing transcript; recordings remain pending selected STT, not silently transcribed elsewhere. GPT-Live separately requires an eligible OpenAI API connection and its existing paid-admission proof; subscription or gateway access does not imply it.

**Version rule:** pin `perplexity/pplx-decider-v1.3`; no `latest`, Flash, V1.2 or TypeSafe substitution. A pin change requires a recorded decision-layer change, replay/conformance results and an updated route revision. RSI cannot perform it.

**Pricing/availability observation:** the public unsuffixed [model page](https://openrouter.ai/perplexity/pplx-decider-v1.3) redirected to `:free` during this review. Preserve the owner's unsuffixed pin and supplied $0.02/M input, output-free list profile pending exact-route conformance; neither infer a free entitlement nor silently change the ID. The page confirms the Perplexity lineage, November 12 release and 262K context.

## 3. BYOK credential and runtime delta

**ADOPT.** Add `ProviderConnection` metadata: connection ID, tenant/user, credential kind, provider route, secret reference/version, capability observations, status, pricing revision and route-selection revision. Store only nonsecret metadata in the index. Put API keys and official OAuth tokens in **U18 envelope storage under UserSecretDO**, distinct from school passwords/session material. U18 currently validates `loginId/password`; reuse its cryptographic mechanism with an explicit typed provider payload, not a key disguised as a school password. Bind new envelopes to owner, connection, credential kind and version. Preserve existing envelopes during migration.

At admission, freeze `(connectionId, credentialVersion, routeRevision, modelPin)` for the call. The trusted composition root resolves the current secret just before dispatch and injects a tenant-bound adapter. Keys never enter prompts, tool packages, browser state, Neural Wiki or artifacts. `ModelPort`, `DecisionPort` and `SpeechPort` retain their methods and payload structure. Provider failures are mapped to existing visible faults; connection-status detail lives beside those ports.

**One necessary compatibility qualification:** the actual `ProviderId` union currently allows only `openai | anthropic | openrouter`. First-class BAZE needs an additive identity value; ChatGPT authentication needs a distinct connection kind even if its result provider remains OpenAI. **Estimated intent reading:** preserve port shape, while extending supporting identity/credential enums. Do not falsely report a BAZE request as a direct OpenAI call to avoid this small type change.

The Connections surface lets users choose separate generation, decision, transcription and voice routes. It shows missing capabilities before starting a dependent workflow. Switching updates the next-call route revision; in-flight calls retain their receipt/billing identity. Switching keys never resets the daily counter, retries an unknown request, changes a model pin or transfers authorization between tenants.

## 4. Metering after BYOK

**ADAPT [Inferred]:** keep $5/user/Asia-Seoul-day as the default, hard **LMS-BOT self-protection limit**, covering generation, Decider, STT, voice and RSI. Users may lower it; keep the existing $5 test-scale ceiling until its policy is explicitly changed. Route sub-budgets partition this total, not multiply it. This counter controls LMS-BOT requests; it cannot cap the user's purchases through other clients.

Maintain one ledger with native units plus the conservative USD-equivalent used for admission. Record connection/version, payer=user, reservation, settled/unknown status and receipt. Unknown billing retains the bound. Subscription usage records entitlement/quota units, not fabricated per-call dollar charges; any reference-dollar envelope must be labelled an estimate. If no bounded usage profile is known, paid/autonomous admission remains unavailable.

The subscription adapter must populate the existing mandatory `receipt.accountedUSD` and `accounting: "conservative-upper-bound"` from that versioned, explicitly labelled **protection-equivalent profile**. Actual monetary charge remains unknown/native-quota-only in the sidecar. Do not emit a fictional $0 charge or silently reuse direct API prices. Without a valid profile, bounded admission stays disabled.

Likewise, mandatory request/usage receipt fields must be supported by the official integration; do not fabricate token counts to satisfy the port. An entitlement that cannot supply the necessary usage or exposure guarantees remains unavailable for this bounded adapter until its contract is resolved.

For the **workshop credit formula supplied by the owner**, with catalog input/output prices `pᵢ,pₒ` in USD per million and token counts `Tᵢ,Tₒ`:

`credits = 5 + 1000 × (pᵢTᵢ + pₒTₒ) / 1,000,000`.

Thus $5 corresponds to **5,000 accounting-equivalent credits**, including every base fee; 1,000 calls exhaust that allowance on base fees alone. Mixed routes obey `direct USD + gateway credits/1000 ≤ 5` under that profile. Do not count token cost twice.

**Visible discrepancy requiring account verification:** current general Mindlogic pricing docs describe account/FX-based conversion and no minimum charge, rather than a universal five-credit base. Store a versioned SSU account pricing profile and compare `/models`, `/estimate` and usage/billing receipts before applying the workshop formula. “5,000 credits” is conditional, not a universal cash conversion. [Pricing](https://docs.mindlogic.ai/docs/general/api-gateway/reference/pricing) · [Usage](https://docs.mindlogic.ai/docs/general/api-gateway/reference/usage)

The operator still meters Cloudflare compute/container duration, storage, egress and concurrency. BYOK does not pay those infrastructure costs. Use independent operator resource ceilings; do not disguise them as user model charges. The existing GPT-Live maximum-exposure blank is not resolved by changing who supplies the key.

## 5. Connection, failure and revocation behavior

**API-key flow:** choose route → enter key over the authenticated connection screen → envelope-store → validate with a documented non-generation account/model check where supported → show available capabilities, limits and default routes. Validation must not silently buy inference. BAZE additionally checks organization/catalog and credit profile; OpenRouter makes Decider and MAI capability status explicit. Missing validation permissions do not prove that a valid key is invalid: show the unverified capability and test it on an explicitly initiated bounded task.

**Subscription flow:** official registered **Sign in with ChatGPT** redirect/consent and supported token handling only; no password/cookie collection or reverse-engineered relay. Registration, scopes, usable model endpoints, renewal and quota evidence remain visible integration prerequisites. The owner's established policy permits an open-source registration path and requires partner review at commercial scale. Anthropic remains API-key-only; OpenRouter remains key plus credits.

**Before any model key:** users can inspect fixtures/existing artifacts, manage sources and confirmed memory, upload documents, and use deterministic functions. Separately authorized SSU login/API collection can operate without model inference; ambiguous browser work waits. AI generation, selected STT and voice show connection requirements.

**Operator-key demo mode:** no implicit subsidy or fallback. The owner can use their own account as an ordinary BYOK demo user. A synthetic preview needs no key. A shared sponsored mode is not selected; if later authorized, it needs a separate allowlisted demo tenant, explicit operator payer and fixed total allowance, with no public-user fallback.

**Failures:** invalid/expired OpenAI or Anthropic keys become `reauth_required`; account quota exhaustion pauses that route. OpenRouter insufficient credits pauses its generation, Decider and STT capabilities together. BAZE 401/key/admin revocation requires reconnection or administrator resolution; 402 credit/reservation shortage pauses; 429 waits. ChatGPT consent revocation or failed renewal disables the connection and stops future dispatch/renewal. Network errors preserve unknown-attempt accounting; no automatic retry of possibly executed effects. Local disconnect invalidates the credential version and leases, removes the envelope, and closes controllable live sessions. It does not claim to cancel an already billed provider request or revoke an external key unless that separate provider operation was requested.

## 6. Exact document and roadmap changes

All paths below are under `docs/design/` unless a package path is given. Append a governing delta/supplement; preserve historical originals.

| Target | Amendment |
|---|---|
| `BROWSER_AGENT_DESIGN_ADDENDUM.md` §§0/6.1–6.3/11 | Correct Decider identity/transport/rationale/cost; replace BAZE candidate row; state missing-route behavior. |
| `RUNTIME_24X7_ADDENDUM.md` §§2/3/7/8/9 | Facets disposition, user connection binding, account-aware accounting, native voice fragments and closed MAI decision. |
| `LEARNER_MEMORY_ADDENDUM.md` §§1.1/2/4/6; `PER_USER_RSI_ADDENDUM.md` §§3/6 | Honcho boundary; route pins in snapshot/run receipts; no credential/model/budget mutation through learner tuning. |
| `DESIGN.md` §§6/7/13; `ARCHITECTURE.md` §§4/5 | BYOK vault/connection lifecycle and evaluated BAZE route; replace generic/Terra decision defaults. |
| `BUILD_DRAFT.md` U18/U19/U38; `SNIPPETS.md` §2.4 and provider specimen | Annotate provider-secret bindings and remove TerraDecisionAdapter as reference Decider; keep Terra generation example. |
| `PRODUCTION_PLAN.md` U18/U19/U22–U28/U53; roadmap §§3/4/4A/4B/5 | Add the units below, preserve completed U history and rescope remaining BA07/ST01/VX/MY/RI work. |
| `ADDENDA_SUPPLEMENT.md` §§1/4/8; `decisions.tsv` | Preserve MAI readback; replace Terra-Decider/cost statements; record BYOK, native-model pin and dispositions. |

**New units** are proposed IDs, each one verifiable PR of approximately ≤400 changed lines, splitting further if necessary:

| Unit / dependencies | Deliverable and observable proof |
|---|---|
| **BK01**, U22/U22a | `packages/contracts/src/provider-connection.ts` and route registry; exact capability matrix and missing-route refusal fixtures. |
| **BK02**, BK01/U18 | Provider envelopes/version/revoke in `packages/vault`; transplant, old-version and cross-user reads fail; ciphertext-only readback. |
| **BK03**, BK02/U19/existing general-generation and speech adapters | Tenant-bound factories in `packages/providers`; generation/STT use chosen user's connection; provider revocation does not erase unrelated SSU sessions. BK03 does not depend on the new BA07 adapter. |
| **BK04**, BK01/U26/BA03.2 | Extend the existing counter/receipt sidecar for payer/native units/route budgets; switching cannot reset or double-charge; unknown outcomes stay reserved. |
| **BK05.1 / BK05.2**, BK03/04 | Connection/status API then UI; no inference during validation; route switch, reconnect and capability gaps read back correctly. |
| **BK06**, BK03/04 | BAZE adapter/catalog/rate-credit normalization; entitlement and price observations separately marked; no Jev fallback. |
| **BK07.1 / BK07.2**, BK02/03/04 | Official ChatGPT connection lifecycle then capability-limited model adapter; live parts blocked on program registration/verified contract. |
| **BK08**, enabled BK routes | Isolation, revoked-key/consent, credit exhaustion and reconnect proof across the enabled matrix; no operator-key fallback. |

**Existing units:** U18 gains typed provider secrets; U19 gains credential-version/revocation integration without mixing provider tokens into school jars. U22/U22a and U23–U28/B02.6 gain connection-aware composition and fault/budget handling. Split **BA07.1** (native Perplexity adapter/pin fixtures) from **BA07.2** (core facade/browser integration); require BK03/04. RI02 generates proposals through a general model, using Decider only for bounded choices. VX03–VX05 bind the user's voice/backend routes. MY05.2 pins route/snapshot revisions. ST01 stays residual conformance; reuse `packages/providers/src/openrouter-speech.ts`.

**Readback discrepancy to reconcile before coding:** at the inspected SHA, `SqlitePaidCounter` is actually in `packages/vault/src/paid-counter.ts`, despite supplement §4 naming `packages/providers`; root `roadmap/units.json` returned 404 despite the supplement's landing claim. Reuse the observed counter and reconcile the board against the recorded PRs; do not create a second counter or reset unit history from the archived snippet seed.

Builder order: BK01 → BK02 → BK03/BK04 → BA07 and connection UI; BAZE/subscription adapters branch from that foundation. Existing completed demo units remain completed. Each implementation PR supplies architect signatures, meaningful red→green, actual readback, blast radius and a decision row. No new merge tier or agent approval gate is introduced.
