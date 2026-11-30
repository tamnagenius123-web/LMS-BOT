---
type: Consolidated response
title: "Astra Round 2 consolidated response"
description: "Cover response of the Round 2 commission, consolidating eight follow-ups and the Decider correction into three memos: BYOK/Decider dispositions, Prime/Foundry/feedback research, and Lean/INORI/sparse-memory research."
tags: [astra, round-2]
x-lms-profile: "1"
x-lms-id: lms.design.round2-response
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.byok-decider-memo}
  - {kind: cites, target: lms.design.prime-foundry-feedback}
  - {kind: cites, target: lms.design.lean-inori-sparse-memory}
---
Completed the consolidated work as three separate memos, incorporating all eight follow-ups and the latest Decider correction.

| Document | Contents |
|---|---|
| LMS_BOT_DELTA_BYOK_DECIDER_MEMO.md | The four explicit dispositions, first-class BYOK architecture, corrected Perplexity Decider, credential handling, and metering. |
| LMS_BOT_PRIME_FOUNDRY_FEEDBACK_RESEARCH.md | Prime Agent source findings, Python tool SDK and isolation, refinable tools/skills, Foundry/ontology, and implicit feedback. |
| LMS_BOT_LEAN_INORI_SPARSE_MEMORY_RESEARCH.md | Ranked theorem program, proof/implementation boundaries, CI integration, INORI source gaps and enforcement, and sparse-attention memory. |

The review uses the actual LMS-BOT artifacts at commit `82f3f4b9654cfd234b879eaee24c18b7a11af416`. I read the three required ontology repositories and four supporting repositories at pinned commits, distinguish Said, Implied, and Inferred, and identify what would overturn the consequential recommendations. These are completed design and research deliverables. They do not report newly executed provider calls or new benchmark runs.

# 1. Delta review, BYOK, and the corrected Decider

## The four dispositions

| Item | Disposition | Decision and reason |
|---|---|---|
| Cloudflare facets | Adapt, deferred from the demo path | DO ownership roles are not a substitute for facets. Facets can provide separately persistent child state under a supervisor, with mediated calls and shared durable state — but there is no public evidence that facets are generally available. The demo therefore stays on plain Durable Objects, with the facets design preserved for a later migration. [FC01] |
| Honcho | Adapt its semantic function; omit a separate backend | Wiki plus episodic FTS does not fully reproduce semantic user modeling. Add bounded semantic interpretation and selection over the existing Wiki/episodic store; do not add a separate Honcho backend. Honcho's contribution is a bounded interpretation layer, not a new store. |
| Realtime transcription models | Reject an additional current transcription stream | Keep MAI for lecture transcription. `gpt-realtime-whisper` has no selected role; `gpt-live-transcribe` remains an optional, user-supplied live-caption route if a separate live caption is later needed. No second transcription purchase is made for the selected lecture path. |
| SSU BAZE | Adopt as a first-class BYOK generation route; reject Jev as this Decider | Students' existing accounts make BAZE useful for onboarding and the SSU demonstration. That does not make it a Decider; Jev is rejected as this Decider. BAZE is a generation route, not a judgment route. |

Facets supply a child Durable Object with isolated SQLite state under a supervisor. They do not provide a cross-object transaction, a shared-memory model, or a general migration path. The memo keeps a later FC01 evaluation as a bounded experiment — FC01, after BA15, to test child isolation, restart, cancellation, and mediated calls if persistent child state is later needed — rather than treating facets as a prerequisite for the demo.

Honcho's additional semantic modeling is a real distinction, not merely another storage format. My review of the current Honcho documentation found the same core: a bounded interpretation layer that adds semantic structure — inferred topics, preferences, and relationships — to stored episodes. The memo therefore adopts a bounded semantic layer over the existing Wiki/episodic store, with the same evidence and revision discipline as other memory writes. It does not add a separate Honcho backend, a second memory store, or a second retrieval path.

For voice, the selected GPT-Live session already provides transcript fragments. Buying a second transcription stream would duplicate that work. The memo therefore keeps the selected lecture path — `microsoft/mai-transcribe-2` through OpenRouter — with the remaining lecture-length, diarization, and Korean conformance work preserved. `gpt-live-transcribe` remains available only as a user-supplied live-caption route, not as a second lecture transcription purchase.

## Decider: one explicit implementation, honest capability gaps

The reference implementation is now:

`perplexity/pplx-decider-v1.3` → OpenRouter Decisions API

The existing port shape stays:

`DecisionPort.choose({tenantId, requestId, stateJson, question, choices}) → {choiceId, rationale, receipt}`

The adapter sends a native typed choice question to `POST /api/alpha/decisions`, validates the returned choice against the permitted set, and records its probability and usage. Native Decisions responses do not contain explanatory prose. Therefore, `rationale` becomes an application-written selection summary — selected option, reported probability, and accepting policy revision — not an invented explanation of the model's reasoning. No extra chat call is purchased to manufacture one.

Terra remains available for generation, summaries, and code authoring. It is not a Decider fallback.

| User-supplied connection | General generation | Pinned Decider | Selected MAI lecture STT |
|---|---|---|---|
| SSU BAZE | Compatible catalog models, after connection admission | Unavailable on current evidence | Unavailable on the selected route |
| OpenAI API | OpenAI models, including Terra | Unavailable | Unavailable |
| Anthropic API | Supported Anthropic models | Unavailable | Unavailable |
| OpenRouter | Supported catalog models | Available when the account supports the exact endpoint/model | Available through the existing adapter |
| Sign in with ChatGPT | Only officially granted integration capabilities | Unavailable on current evidence | Unavailable |

For users without OpenRouter, known deterministic collection recipes continue. Ambiguous branches become a user selection or browser takeover. A user bringing only an OpenAI key can generate study content from existing sources, but must connect OpenRouter or supply a transcript for the selected lecture-transcription workflow.

There is no prompt imitation labelled "Decider," no silent Flash substitution, and no floating `latest` alias. Pin changes are recorded decision-layer changes with conformance and replay evidence.

One observation remains visible: the public unsuffixed Perplexity page redirected to a `:free` variant during this review. The memo preserves the owner's selected ID and supplied list-price profile pending exact-route conformance; it does not infer a free entitlement or change the model identifier.

## BYOK storage and runtime binding

Adopt: extend U18's envelope mechanism under `UserSecretDO` to store typed provider credentials, separately from university login credentials and browser sessions.

The existing U18 material is shaped for a login ID and password. Reusing its cryptography is appropriate; disguising an API key as a school password is not. The delta introduces:

- Nonsecret `ProviderConnection` metadata: owner, route, connection ID, credential version, capability observations, status, pricing revision, and selection revision.
- Typed encrypted payloads for API keys and officially supported OAuth tokens.
- A trusted composition root that binds the selected user connection to the existing `ModelPort`, `DecisionPort`, or `SpeechPort`.
- Dispatch-time checks against the current credential and control epochs.

Keys stay out of prompts, Python packages, browser state, learner memory, and evidence artifacts. Route switching applies to subsequent calls; in-flight calls retain their original billing and receipt identity.

There is one necessary supporting-type change: the current `ProviderId` union has only `openai | anthropic | openrouter`. First-class BAZE needs an additive identity. Preserving the port shape does not justify falsely labelling a gateway request as a direct OpenAI request.

## Metering becomes user protection

Inferred recommendation: retain the existing US$5 per user per Asia/Seoul day as LMS-BOT's default self-protection ceiling, covering generation, Decider, STT, voice, and RSI. Users can lower it; route sub-budgets partition the total rather than multiply it.

The ledger records native units and a conservative admission equivalent. Switching keys does not reset it. Unknown outcomes retain their reservation.

Under the workshop formula supplied by the owner:

$$\text{credits} = 5 + 1000 \times \frac{p_i T_i + p_o T_o}{1{,}000{,}000}$$

US$5 corresponds to 5,000 accounting-equivalent credits, including base fees. Base fees alone consume that allowance after 1,000 calls.

However, current general Mindlogic documentation describes account-specific credit conversion, exchange rates, and no universal minimum charge. The memo therefore requires a versioned SSU account pricing profile, checked against catalog, estimates, and billing receipts. It does not hardcode the workshop formula as universal gateway behavior.

For subscription connections, native entitlement/quota usage is not a per-call dollar invoice. The existing mandatory `accountedUSD` field must use an explicitly labelled, versioned protection-equivalent profile. Missing exposure or receipt guarantees leave bounded admission unavailable; the adapter must not fabricate zero costs or token counts.

The operator still meters Cloudflare compute, container duration, storage, egress, and concurrency.

## Onboarding and failure behavior

Before a model key is connected, the product can expose existing artifacts, fixtures, source management, and read-only views. It must not promise generation, Decider, or transcription work it cannot yet perform.

Connections expose capability gaps before users start dependent work. Validation uses a documented non-billing probe and a short capability check; it does not spend a Decider call to prove a connection works.

Failures remain route-specific:

- Invalid or expired API credentials require reconnection.
- Exhausted credits pause the affected route.
- BAZE rate limits respect the documented member-level limit and retry guidance.
- Revoked ChatGPT consent disables renewal and future dispatch.
- Local disconnect invalidates credential versions and controllable sessions.
- Uncertain requests retain their accounting and are reconciled before retry.

BAZE BYOK removes the shared-owner-key constraint, but server-side product embedding permission still needs verification. If refused, the connection type is disabled for product execution. Temporary failures may use only a documented, user-approved fallback route.

There is no implicit operator-key subsidy. The owner can demonstrate using their own ordinary BYOK account; the product does not silently fall back to an operator key.

# 2. Prime Agent, refinable tools, Foundry, and implicit feedback

## Prime Agent's canonical implementation has changed

The inspected current main at `546aacfa…` is a Rust host with a Python runtime. TypeScript/`pi` is the historical implementation represented by v0.9.8. The memo separates current-main findings from the inspected v0.10.5 release instead of treating them as interchangeable. [Pinned current source]

There is also a useful correction to "IPython kernel": current `repl.py` is a persistent CPython runner with a retained namespace and asynchronous execution support. The one-tool surface is the default architecture, not a guarantee that the host cannot expose other tools. [Pinned runtime]

The transferable parts are programmatic composition, demand-driven discovery, executable skill packages, durable refinement history, and rollback. The parts to reject are a second independent scheduler, direct credential-bearing MCP execution inside the kernel, and treating a refiner's expected outcome as measured evidence.

## Python gets a separate container, under the existing gateway

Adapt: add `PythonKernelDO` and an isolated Python container, exported through the existing gateway Worker. Keep `UserRuntimeDO` as scheduler and the current Node/browser computer for browser and fixed media operations.

Generated Python must not share the browser computer's filesystem. Cloudflare explicitly documents that processes in a container share files and system capabilities; a different Linux user is not the required isolation boundary. [Cloudflare Sandboxes docs]

The call path is:

General model → bounded Python cell → trusted external tool bridge → existing action gateway → authorized service

The Python container gets no provider keys, browser profile mounts, direct R2/SQLite credentials, or general HTTP proxy. Public network access stays disabled; only the registered bridge is intercepted. The bridge derives tenant/task identity from trusted container state, not Python-supplied headers. Audit-before-dispatch, reservations, permission checks, and postconditions remain outside the kernel. [Cloudflare Containers docs]

The proposed initial limits—one active kernel, sequential cells, a 60-second cell bound, bounded output, and a short idle grace—are explicitly reversible defaults. Cancellation is enforced externally; stopping an agent loop does not guarantee that a running cell stops, so the kernel owner must cancel the cell and reclaim its container. [Cloudflare Containers docs]

"Persistent" means variables survive cells in a living kernel. Durable artifacts survive restarts; a kernel does not. A cell that needs durable state must write it through the bridge as an artifact, not rely on kernel memory.

## The tool SDK and RSI boundary

The SDK has concrete authoring, registration, discovery, and testing paths:

- Canonical manifest and request/result schemas in `packages/contracts`.
- Generated Python bindings in `packages/tool-sdk/python`.
- Pinned image/runtime in `packages/python-runtime`.
- External lifecycle and bridge code in `workers/gateway`.
- Immutable tool and skill bundles in the user's artifact namespace.

The model receives one `python.exec` tool, a short SDK overview, and a scoped skill index. Python can read only the artifacts and packages the gateway explicitly supplies; it cannot reach the host filesystem, browser profile, or provider keys.

The owner's new direction creates a narrow, explicit exception to the old configuration-only RSI scope: per-user Python tool artifacts and their coupled skill documents become refinable. Trusted Worker code, the gateway, the kernel image, and the SDK contracts remain configuration-only and are not refinable by the model.

Promotion binds the exact code/manifest/document bundle to the evaluated base, runtime image, registry revision, and evidence. A bad update is contained by the user's bundle pointer and isolated execution environment. Rollback restores the previous bundle pointer; it does not rewrite history.

## Foundry: a connected operational model inside the existing stack

The useful Foundry idea is objects, links, governed actions, and observed outcomes feeding subsequent operations. That does not make an LMS request and a SQLite transaction atomic; external effects still need idempotency keys, reconciliation, and explicit failure states.

The mandatory repository dispositions are:

| Reference | What to adapt | What to reject |
|---|---|---|
| Helix Foundry | Source-scoped ontology drafts, validation against source identifiers, provenance into materialization, and governed publication. | Its full Go/database/service stack and automatic publication as a substitute for LMS confirmation. |
| operational-ontology | Small TypeScript objects, links, ownership, action contracts, preconditions, and audit. | Self-declared identity, unscoped audit, or treating external-first writeback as distributed atomicity. |
| Semantica | Frozen context views, eligibility before ranking, citation-aware budgets, decision lineage. | A new graph/vector platform, confidence-to-truth promotion, or a replacement Decider. |

These recommendations come from the representative implementations, not their star counts. [Helix ontology] · [Operational core] · [Semantica grounded context]

The four additional inspected references reinforce selected mechanisms:

- BKN Foundry: plan digests and execution permits. Its licensing is mixed; useful governance files are custom-licensed, so reuse needs a license check before copying.
- Omnigraph: typed schemas and exact effect/revision binding. Branch merging is not learner confirmation.
- NVIDIA Auto Ontology: grounded compilation and explicit readiness/unverified states. Its compilation includes model calls; the memo therefore treats compilation as a governed, evidence-producing step, not a free preprocessing pass.
- CortexDB: SQLite graph/FTS and eligibility patterns. Its unscoped search fallback and heuristic shortlist cannot replace eligibility checks or exact retrieval.

The complete audit and pinned sources are in the research memo. In particular, the actual OpenBKN license contains hosted-use conditions that matter before any future code reuse.

For LMS-BOT, the graph connects Course, Notice, Assignment, SourceRevision, learner entries, tool revisions, and experiment assignments. ExperimentAssignment is a distinct object from an LMS Assignment.

Raw evidence and code remain artifacts. The Neural Wiki holds learner state and optimization pointers, not raw evidence or executable code.

Worldmonitor, Osiris, and OpenPlanter are explicitly excluded as Foundry-platform references. Unidentified or unpinned Foundry claims are not used as design evidence.

## Implicit feedback and experiments

Adopt with explicit consent and minimization.

Personal usage learning starts off; shared-population learning is a separate, initially off choice.

| Signal | Retain | Do not infer |
|---|---|---|
| Option selection | Option/variant IDs, exposures, selection and reversal counts | A permanent personal preference |
| Mouse/keyboard interaction | Named-control activation, backtrack, shortcut, and focus-transition counts | Raw keys, typed text, coordinates, or biometrics |
| Dwell | Coarse foreground-active duration bucket | Understanding or satisfaction |
| Corrections and abandonment | Artifact revision, correction category, stage, cancel/disconnect/unknown status | Motivation or dislike without evidence |
| Repeated work | Registered action sequences across completed runs | Permission to automate |

Raw behavior is not streamed into model context. Local aggregation produces bounded summaries linked to an explicit experiment or automation proposal; raw interaction logs are not retained as model context.

The proposed demo experiment policy is one experiment per user, two variants, balanced assignment per user, and a fixed horizon of 40 eligible exposures or 14 days. These are design estimates, not statistical guarantees. Primary metrics concern verified completion, correction, and abandonment; secondary metrics concern latency and token exposure.

Every assigned-and-exposed run stays in the denominator. Failures remain failures; unknowns remain unknowns. There is no post-hoc exclusion of failed runs.

Repeated work can produce an automation proposal, showing trigger, scope, effects, frequency, cost estimate, and rollback. Automation is registered only after explicit user confirmation; it is never inferred from repetition alone.

## Token efficiency is a measurement plan

The memos do not claim measured savings.

An illustrative schema inventory of 6,000 tokens replaced by a 1,000-token kernel/index/selected-helper set saves 5,000 input tokens on an affected call. Keeping a 12,000-token intermediate table in Python and returning a 600-token summary saves 11,400 more on a call that previously included the table.

Those scenarios exclude new costs that must also be counted: generated code, subsequent replay of the same cell, tool-call overhead, and the cost of the Python runtime itself. Token efficiency is therefore a measurement plan, not a claimed saving: the memo requires per-call token accounting, a baseline, and a comparison before any efficiency claim is made.

# 3. Lean, INORI, and sparse retrieval

## Three primary proof bundles

The theorem program is deliberately small.

| Value priority | Proposed theorem bundle | What it establishes | What it does not establish |
|---|---|---|---|
| 1 | canonical_memory_consumption_safe | Eligible tenant/scope/revision consumption; source ownership; deletion cannot re-enter later context. | Truth of a learner claim or educational benefit. |
| 2 | promotion_preserves_boundary | Exact evaluated bundle/base binding; current evidence; promotion cannot expand protected authority. | Universal correctness or usefulness of generated code. |
| 3 | governed_execution_preserves_exposure | Matching audit/admission before dispatch, current authority, bounded reservations, and cap preservation. | Provider billing correctness, cloud isolation, or exactly-once external effects. |

A fourth, optional theorem concerns exact indexed retrieval equivalence. It is justified only when candidate pruning is complete or has sound score bounds. A heuristic sparse shortlist cannot support an equivalence claim; it can support only a bounded-recall claim with a measured miss rate.

The action theorem requires the same operation digest, task, attempt, tenant, and current authority—not merely some earlier "allow" record. Decider selection cannot create a grant.

The budget model uses fixed-point NanoUSD and explicitly handles unknown outcomes, duplicate settlements, and reservations. Day exposure is defined as:

day exposure = settled on that day + held reservations + unresolved earlier-day carry

For a fixed-cap epoch initialized within its cap, accepted transitions preserve the bound. If the user lowers the cap, the new bound applies to subsequent admissions; in-flight reservations are not retroactively cancelled.

The memory theorem adds an implementation obligation that is easy to miss: deleting a database row is not enough. Deletion must also remove the revision from every live index, cache, and snapshot that could return it; otherwise a deleted revision can re-enter context through a stale pointer.

## Proof status and CI remain honest

The proposed project lives under `formal/`, with separate trace, action, budget, memory, promotion, and retrieval modules. Each module declares its roots and imports; no module imports a proof it does not declare.

CI checks declared theorem roots, warnings, transitive axioms, and statement identity. Lean's own documentation describes the same validation discipline: a proof is checked from its stated assumptions, and an undeclared axiom or a changed statement is a failure, not a warning to ignore.

A proved abstract model plus finite TypeScript conformance tests is model verification with conformance evidence, not a proof of every production execution.

All checks stay inside `ci`:

- ALL: all declared roots and relevant suites ran.
- SELECTED: exact roots and suites are listed.
- SMOKE: no claim about proofs that were not run.

CI policy remains structural. The merge rule stays `ci green + policy green + clean merge`.

## INORI: preserve the name and leave its semantics blank

The canonical grade names, axes, ordering, promotion thresholds, and autonomy mapping remain ____ in the memo. I did not invent G0–G5 or substitute another taxonomy.

The operational design separates:

1. Lifecycle: whether the revision is proposed, probing, provisional, active, or suspended.
2. Grade assessment: what the pinned canonical rubric concludes from evidence.
3. Execution grant: what the task may actually do now.

Until the source is connected, generated skills display "Ungraded — INORI definition pending." They can undergo isolated probes and explicitly supervised use; they do not acquire unattended authority, new credentials, or expanded scope.

Effective capability is the intersection of the task grant, platform policy, declared capability, and applicable grade restrictions. A grade can narrow a grant; it cannot create credentials, origins, actions, provider access, or budget.

Assessments pin the exact bundle, runtime, fixtures, evaluator, relevant model dependencies, and catalog revision. Code changes invalidate prior eligibility. Cross-context reuse needs evidence covering that context; per-user success is not global certification.

## Sparse retrieval: anchors, distant blocks, exact leaves

Adapt the sparse-attention idea at the retrieval layer. Longformer and BigBird are model architectures; their guarantees do not transfer merely because LMS-BOT arranges a prompt sparsely. RAPTOR's coarse-to-fine retrieval is the closer application pattern.

The proposed retrieval path is:

1. Resolve the current task/notebook/course and consider a small set of confirmed anchors.
2. Search the whole eligible retained index through FTS, exact identifiers, and typed Wiki relations.
3. Rank compact block descriptors with a released, versioned preset.
4. Expand a few exact leaves and justified distant links.
5. Publish a receipt identifying the snapshot, selected revisions, exclusions, intent estimate, and token use.

An illustrative memory budget is 4,000 tokens: 600 anchors, 600 recent context, 400 descriptors/pointers, and 2,400 expanded excerpts. Source evidence, system/tool text, user input, and output reserve have separate allocations.

"Keep everything" is explicitly interpreted as keeping authorized retained material outside the active context—not repealing deletion, retention, or caps.

Rough instructions produce a visible estimate when material: "I read this as the same cited study-page format for Course X, week 8." Current wording and source evidence override remembered preferences. Uncertain external effects require the narrow missing choice; a high Decider probability is not authorization.

# 4. Implementation order and remaining evidence

The full memos provide per-unit dependencies, paths, failure cases, and readback requirements. The branch order is:

| Branch | Units | Main work |
|---|---|---|
| BYOK foundation | BK01–BK08; BA07.1/BA07.2 | Connections, envelopes, route binding, accounting, BAZE, official subscription lifecycle, native Decider. |
| Python and refinable artifacts | PK01–PK05; TR01–TR03 | Isolated kernel, trusted bridge, SDK/discovery, packages, probes, activation and rollback. |
| Ontology and feedback | FO01–FO02; FB01–FB02; EX01–EX02; AU01–AU02 | Ownership/lineage, minimized signals, experiments, confirmed automation registration. |
| Grades and retrieval | IG01–IG04; SR01–SR05 | Canonical catalog binding, eligibility, anchors/block index, sparse planner, deletion-aware consumption. |
| Formalization | FM01–FM06 | Trace model, action/budget/memory/promotion proofs and optional exact-index refinement. |
| Deferred options | FC01; possible VX08 | Facets evaluation and standalone live captions, only if their need is established. |

Each remains a verifiable unit of approximately ≤400 changed lines, with architect contracts, meaningful red→green evidence, actual readback, blast radius, and a decision on the next step.

Two repository readback discrepancies are recorded for the builder: the inspected paid counter is in `packages/vault/src/paid-counter.ts`, despite the supplement naming another package, and root `roadmap/units.json` was absent at the inspected SHA despite the supplement's landing statement. The next implementation run starts by reproducing those checks before building.

The outstanding inputs are narrow: canonical INORI material, BAZE product-use/account pricing evidence, official ChatGPT integration capabilities, exact Decider-route conformance, and the existing voice exposure bound. They do not block contracts, synthetic fixtures, isolated execution scaffolding, or the memory and feedback design.
