---
type: Research memo
title: "Prime Agent, refinable tools and operational feedback"
description: "Research memo on Python-authored tools and executable skills with programmatic discovery, Foundry-style objects/actions/feedback, and learning from minimized implicit signals."
tags: [research, tools, feedback]
x-lms-profile: "1"
x-lms-id: lms.design.prime-foundry-feedback
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.byok-decider-memo}
---
# LMS-BOT — Prime Agent, refinable tools and operational feedback

**Research memo 1 · 2026-11-29 · proposed design, not implementation.** This addresses follow-up 5 and the reference collections in follow-ups 7–8. It consumes the BYOK/Perplexity Decider correction in the companion delta memo. No donor code was executed, copied into LMS-BOT or deployed; source/test inspection is not a successful runtime test.

## 0. Constitution, premises and dispositions

**Said:** build Python-authored tools and executable skills with programmatic discovery; refine tools and skill documents through evidence; use Foundry-style objects/actions/feedback; learn from minimized implicit signals; user confirmation still governs new automations. Credentials, origins, permissions, model/provider choice, effort ceilings, daily cap, required coverage and shared principles remain outside RSI.

**Implied:** the latest directive supersedes the landed configuration-only exclusion for a narrowly contained class of per-user tool artifacts. It does not authorize agent edits to trusted Workers, the browser computer, protected fixtures, SOUL.md or AGENTS.md. Implicit feedback removes the requirement for an explicit feedback item to trigger learning, not the requirement to authorize actions.

**Inferred design:** retain LangGraph/TypeScript orchestration, five Workers, the existing vault/SQLite and Neural Wiki. Add an isolated Python execution attachment and explicit artifact/feedback contracts. Free zones are package layout, UI arrangement and measured resource limits; security authority and claimed source facts are not free zones.

| Element | Disposition | Reason |
|---|---|---|
| Python programmatic tool surface | **ADAPT** | Large intermediate data can stay in a kernel; all effects must still cross the existing gateway. |
| Typed SDK, versioned packages, demand-driven discovery | **ADOPT** | Makes authoring/testing/inspection concrete without loading every tool schema into each prompt. |
| Prime's whole host, direct MCP/auth and independent scheduler | **REJECT** | Duplicates or bypasses LMS ownership boundaries; the canonical host is now Rust. |
| Continual Harness/refinement history | **ADAPT** | Useful proposal/history/rollback mechanics; independently measured improvement remains LMS's responsibility. |
| Per-user tool and skill refinement | **ADAPT** | New mandate is feasible for sandboxed artifacts, not trusted application self-modification. |
| Foundry object/action/feedback pattern | **ADAPT** | Connects evidence to operations and outcomes inside existing storage. |
| Implicit-feedback optimization | **ADOPT within consent and a bounded experiment envelope** | Can improve personal defaults without converting behavioral guesses into permission or personal facts. |

## 1. Prime Agent: what the source actually establishes

Canonical `PrimeIntellect-ai/prime-agent/main` was inspected at **`546aacfa3ed50e89bea6bd535909b74f2eb2d189`**. It is a **Rust host plus Python runtime**: root Cargo workspace and current AGENTS say so. The TypeScript/pi implementation is the historical `v0.9.8` reference, commit `7d442aafa985f9342134fac16c2ef41f03fb45c1`. The release API returned `v0.10.5`, resolving to `033eea1705c5ae953fe7cd7a5e7e7c45317e0dfe`; main-only behavior is not automatically a release claim. [Current source](https://github.com/PrimeIntellect-ai/prime-agent/tree/546aacfa3ed50e89bea6bd535909b74f2eb2d189) · [Historical package](https://github.com/PrimeIntellect-ai/prime-agent/blob/7d442aafa985f9342134fac16c2ef41f03fb45c1/package.json)

The owner reference's “IPython kernel” describes the persistent-Python shape, but current `prime-agent-runtime/src/rlm/repl.py` is a **CPython** stdio REPL with a retained namespace, asyncio loop and top-level await. Its core prompt selects `python_repl` as the single programmatic entry point; the host still supports configurable additional tools. “One tool” is a default design, not a proof that the engine cannot expose another tool. [Core prompt](https://github.com/PrimeIntellect-ai/prime-agent/blob/546aacfa3ed50e89bea6bd535909b74f2eb2d189/crates/pa-core/src/prompts/layers/core.md) · [REPL](https://github.com/PrimeIntellect-ai/prime-agent/blob/546aacfa3ed50e89bea6bd535909b74f2eb2d189/prime-agent-runtime/src/rlm/repl.py)

Executable user/bundled skills are prepared/imported; repository skills do not automatically execute. MCP schemas are discoverable through Python rather than all being native model tools. However, donor MCP code opens external sessions and handles credentials inside its runtime. Copying that dispatcher would bypass LMS's single action gateway. `rlm.spawn` creates real child sessions; LMS must wrap that pattern with its own task/budget admission. [MCP implementation](https://github.com/PrimeIntellect-ai/prime-agent/blob/546aacfa3ed50e89bea6bd535909b74f2eb2d189/prime-agent-runtime/src/rlm/mcp.py) · [RLM API](https://github.com/PrimeIntellect-ai/prime-agent/blob/546aacfa3ed50e89bea6bd535909b74f2eb2d189/prime-agent-runtime/src/rlm/__init__.py)

Continual Harness CRUD, revision history, conflict checks and rollback are implemented. `/refine` can propose small updates and apply them to supplemental state. **Its recorded expected outcome is not a measured regression result:** the planner places proposal rationale/expected outcome into event evidence/outcome fields. Retain LMS's independent evaluator. Upstream also warns that its kernel/worker processes are not a security sandbox. [Planner](https://github.com/PrimeIntellect-ai/prime-agent/blob/546aacfa3ed50e89bea6bd535909b74f2eb2d189/crates/pa-core/src/refinement/planner.rs) · [Executor](https://github.com/PrimeIntellect-ai/prime-agent/blob/546aacfa3ed50e89bea6bd535909b74f2eb2d189/crates/pa-core/src/refinement/executor.rs) · [README](https://github.com/PrimeIntellect-ai/prime-agent/blob/546aacfa3ed50e89bea6bd535909b74f2eb2d189/README.md)

## 2. Python placement and call path

### 2.1 A separate execution attachment

**Decision:** add `PythonKernelDO` and a separate per-user/session **Python container**, exported by the existing gateway Worker. `UserRuntimeDO` remains the scheduler; `UserSecretDO` remains the credential authority. The existing Node/browser computer retains Chromium, media command execution and its `CommandSandbox`. No sixth Worker or replacement Rust daemon is selected.

The separation is necessary: Cloudflare documents that processes in one container share its system and that changing Linux user does not remove root capabilities. A virtualenv, subprocess or different UID cannot protect the browser's cookie/profile files from generated Python in that same container. [Sandbox security](https://developers.cloudflare.com/sandbox/concepts/security/)

Use an application-owned persistent CPython cell runner. This is an **estimated reading** of the requested IPython shape: persistence and programmatic tools are required; IPython-specific magics are not. A need for those magics would justify a compatible implementation behind the same protocol. Python runs in the container, not the Worker isolate.

```mermaid
flowchart TD
  A[General model and UI] --> G[Gateway admission]
  G --> R[UserRuntimeDO]
  R --> K[PythonKernelDO]
  K --> P[Isolated Python container]
  P --> B[Trusted tool bridge]
  B --> G
  G --> N[Node browser computer]
  G --> M[Provider brokers]
  G --> V[Vault and knowledge owner]
```

The bridge runs outside the kernel. Register only `lms-tools.internal` with `container.interceptOutboundHttp`, binding the container identity through `ctx.exports` props, then start with **`enableInternet:false`**. The bridge derives the admitted tenant/task/epoch from trusted state; headers or JSON supplied by Python cannot name their own authority. It calls the existing action gateway after schema/operation/scope checks. The current platform explicitly supports blocked public egress plus intercepted HTTP/HTTPS traffic. [Outbound traffic](https://developers.cloudflare.com/containers/configuration/outbound-traffic/)

No credentials, browser mounts, general HTTP proxy, raw SQL/R2 access or provider binding enters this container. Python may manipulate its own scratch data; consequential operations, fixed shell/media recipes, MCP calls and subagent creation go through the bridge. Tampering with the Python SDK cannot bypass the external gate. Audit-before-dispatch, cost reservation, idempotency and independent postconditions remain code-owned.

### 2.2 Persistence, bounds and recovery

“Persistent” means variables survive cells in the same living kernel. Durable artifacts, tool revisions and run checkpoints survive in the vault; process memory does not. Rehydrate only validated data and approved package revisions after restart, not an arbitrary pickle or blind replay of effectful cells. Context reset is visible.

**Inferred starting limits:** one kernel per active user session, one cell at a time, 60 seconds per cell, 1 MiB captured output, 120 seconds idle grace. The prompt-facing result is smaller—normally a bounded summary/handle—and large output remains an artifact. These are tunable within release ceilings after measurement, not platform guarantees.

An external deadline revokes the bridge epoch and destroys the entire container if interruption does not conclusively stop execution. Current Container API documentation says process kill/abort need not kill children, and cancelling an HTTP request is not process termination. Preserve uncertain gateway attempts; do not rerun them to restore Python variables. [Container API](https://developers.cloudflare.com/containers/api/durable-object-container/)

**Migration cost:** an additional image/DO binding, Python SDK/build lockfile, registry loader, external bridge, termination/egress tests and explicit variable-reset UX. There is also operator compute/storage cost, separate from user BYOK inference. Keep deterministic F1–F5 paths running unchanged; use the kernel only where programmatic composition or large-data processing earns its overhead. Live deployment/resource creation remains subject to the existing deployment authority.

## 3. Tool SDK and discovery contract

Proposed paths:

| Path | Responsibility |
|---|---|
| `packages/contracts/src/tool-artifact.ts`, `python.ts` | Canonical manifest/cell/receipt schemas; reuse ArtifactRef, EvidenceRef and action types. |
| `packages/tool-sdk/python/src/lms_tools/` | Typed Python requests/results and scoped `discover`, `describe`, `call`, `read_artifact`, `propose_artifact`, `spawn` clients. |
| `packages/python-runtime/` | Pinned image, sequential cell protocol, health/readiness and bounded result encoding. |
| `workers/gateway/src/python-kernel-do.ts`, `python-tool-bridge.ts` | External lifecycle/identity/dispatch enforcement. |
| `packages/core/src/tool-registry.ts`, `tool-discovery.ts` | Inspectable approved registry and relevance-scoped descriptors. |
| Tenant vault `tools/<id>/<revision>/` and `skills/<id>/<revision>/` | Immutable source/manifest/SKILL.md bundles and parent/evidence references. |

A **ToolManifest** contains ID, semantic version, immutable bundle hash, Python module/entrypoint, input/output schema refs, fixed dependency/image ABI, declared action IDs, source/readback obligations, fixture refs and lifecycle. A **SkillBundle** couples instructional Markdown, executable module refs and examples to that exact manifest. Declared actions are requests for a subset of an existing grant, never authority supplied by the bundle itself.

Keep contracts single-sourced: generate Python DTO/schema bindings from the existing canonical contract schema; tool-specific schema additions are versioned registry entries consumed by both host and Python. Validate input/output at the trusted boundary. Type hints alone do not enforce semantics. Packages include `pyproject.toml`, source, manifest, SKILL.md and tests; dependencies are locked at trusted image build, not installed from a model-provided URL at runtime.

**Authoring flow:** scaffold package → define typed input/output and a source-backed failing example → implement → run deterministic fixtures and capability-denial tests → create immutable bundle → register as proposed → probe → eligible activation. A runtime-authored package starts in quarantine even if it imports successfully.

**One model-facing tool:** a general agent receives `python.exec(cell, expectedKernelEpoch)` plus a short SDK overview and selected skill index. It does not receive all MCP/action schemas. Inside Python, `discover(query)` returns a bounded descriptor list; `describe(id, revision)` retrieves one schema/help text; approved modules are pre-imported only for the admitted skill set. The underlying MCP registry is cached/paginated by trusted code and calls resolve to registered capabilities. Do not promise zero tool-related prompt tokens: selected help and callable names still cost tokens when inspected.

The **Decider is separate**: it returns typed choices and cannot author Python. General ModelPort routes produce code/prose; the pinned Perplexity model may choose among already validated plans. `spawn` creates a child through UserRuntimeDO, inheriting tenant, scope, route and remaining budget; no free-form model/provider/effort or independent recursive spending allowance is accepted.

## 4. Tools and skills inside per-user RSI

**Narrow supersession:** replace “no editable tool code” with “only versioned per-user code/skill artifacts executed in the isolated kernel may be refined.” Shared action implementations, Node/browser commands, gateway/SDK enforcement, evaluator code and permission manifests remain release-owned. Skill prose cannot instruct the host to ignore that boundary.

A general-model refiner proposes a small diff from a bounded trajectory/evidence pack. A qualifying proposal identifies a reproducible defect, repeated friction or a predeclared experiment outcome; includes exact failing input/result refs; states intended behavior and affected callers; and supplies a held-out case or independent regression target. A fabricated success claim, a popularity score or one unexplained dwell event is insufficient.

Use the existing lifecycle: **proposed → isolated probe → eligible → provisional → active**, with reject/suspend/supersede/rollback. Store executable and instructional changes atomically as one bundle. The evaluator outside candidate control checks protected fixtures, source coverage, authority denials, operation/cost bounds, cancellation, duplicate delivery and actual output/audit. Candidate-provided tests supplement, never replace, protected tests. Probe both variants with synthetic effects; never execute both live workflows merely to score them.

Activation is a compare-and-swap of one user's active bundle reference, pinned to its evaluated base, image, registry, relevant model and evidence revisions. Existing tasks keep their admitted version unless revoked for a dangerous regression. Three ordinary successful uses may complete the landed provisional phase; a verified regression suspends and restores the previous good version for new work. Rollback cannot undo a completed external effect.

The new INORI assessment seam is specified in research memo 2. Until its canonical rubric is mapped, newly generated code is ungraded and limited to isolated probes or explicitly supervised use; existing released tools continue normally. No automatic grade or test result expands permissions.

Keep the existing RSI evaluation envelope—at most two evaluations/day, eight paid calls and $0.25 per evaluation as already proposed—inside the common $5 limit. Do not increase it merely because code generation was added. The independent host also bounds kernel CPU/duration. If the envelope is insufficient, report a paused experiment and retain the baseline.

## 5. Foundry reference reconciliation and the connected graph

Palantir's useful pattern is a shared object/link model with governed actions and outcomes that inform subsequent operations. Its transactional terminology does not make an LMS request and local SQLite commit atomic; external effects still require idempotency and reconciliation. [Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts) · [Why an ontology](https://www.palantir.com/docs/foundry/ontology/why-ontology) · [Action consistency](https://www.palantir.com/docs/foundry/action-types/consistency-guarantees)

### 5.1 Mandatory repository comparisons

All three READMEs and representative implementation/test bodies were read. Stars are discovery metadata, not architecture evidence.

| Reference and pin | Disposition; what transfers | What does not transfer |
|---|---|---|
| **HelixDB/helix-foundry** `750f616a1b4ef53c918438bed1980b2987c51cc5` | **ADAPT:** source-scoped draft ontology, validation against source IDs, versioned materialization and inspection of originating rows/quotes. `backend/ontology/ontology.go`, generation/load handlers and worker contracts implement these seams. | No Go/MySQL/HelixDB stack or per-course regeneration of the SSU schema. Its authorized `load_when_ready` path means manual review is not universal upstream; LMS retains its own confirmation rules. |
| **gura105/operational-ontology** `cd8dea35e4084f52792dd43ea88382b6ff5e7f57` | **ADAPT:** the smallest useful specimen. `src/core.ts` declares objects, links, state ownership, action parameters/preconditions, writeback and audit; `src/mcp.ts` exposes the same model. | Its self-declared actor/no-auth example and unscoped audit are not acceptable LMS identity boundaries. External-first writeback is not distributed atomicity. Redact secrets and preserve unknown-outcome states. |
| **semantica-agi/semantica** `a71639c3b6456dce8fde70108970459f54cf42f7` | **ADAPT:** `grounded_context.py` captures snapshots, filters provenance before ranking, budgets citation dependencies and rejects stale views; decision recording links contexts/outcomes; erasure reports incomplete copies. | No full graph/vector stack, trust-tier system, automatic confidence-to-truth rule or latest-policy fallback. A decision recorder is not the Perplexity Decider. |

Primary inspected modules: [Helix ontology](https://github.com/HelixDB/helix-foundry/blob/750f616a1b4ef53c918438bed1980b2987c51cc5/backend/ontology/ontology.go), [Helix load admission](https://github.com/HelixDB/helix-foundry/blob/750f616a1b4ef53c918438bed1980b2987c51cc5/backend/api/loads.go), [Operational core](https://github.com/gura105/operational-ontology/blob/cd8dea35e4084f52792dd43ea88382b6ff5e7f57/src/core.ts), [Semantica grounded context](https://github.com/semantica-agi/semantica/blob/a71639c3b6456dce8fde70108970459f54cf42f7/semantica/context/grounded_context.py).

### 5.2 LMS-BOT mapping

Use existing canonical artifacts and SQLite projections, with explicit state ownership:

| Objects/links | Owner and operational meaning |
|---|---|
| Course, Notice, Assignment, SourceRevision | Source-owned facts. `belongs_to_course`, `supersedes`, `cites` resolve exact source revisions; wiki edits cannot change an LMS deadline. |
| LearnerEntry, Notebook, confirmed AutomationRegistration | User/application-owned state with existing confirmation and deletion semantics. |
| ToolRevision, SkillRevision, Evaluation, Experiment, ExperimentAssignment | Immutable proposed/evaluated operational artifacts; registry and active pointers are code-governed. ExperimentAssignment/allocation IDs are distinct from LMS Assignment IDs. |
| Run, DecisionReceipt, ActionAttempt, Outcome, FeedbackSummary | `used_revision`, `selected`, `authorized_by`, `executed`, `verified_by`, `evaluates` connect the complete operational trail. A decision probability is not a verified outcome. |
| Summary, concept link, inferred learner interpretation | Derived/proposed material. It points to evidence; provenance and confirmation determine permitted consumption. |

Data flow: **source artifact → constrained mapping/link proposal → schema/source validation → required confirmation → immutable publication → SQLite projection → governed action → independent result → minimized feedback → next evaluated revision**. Existing deterministic source extraction need not demand confirmation for every row; personal claims and new automations do.

Keep schema/action definitions in released code. Agent-generated ontology changes are bounded instance/link proposals, not new executable capabilities. Neural Wiki holds the learner's structured state and optimization pointers; raw source bodies, code bundles and run evidence remain vault artifacts. One registry drives UI, voice, Python, browser and MCP entry points. The same rejected operation returns the same typed refusal and attributable receipt on each surface.

## 6. Implicit feedback and experiments

### 6.1 Signals, minimization and consent

Collect only within LMS-BOT, under an explicit **Personalize from my usage** switch, initially off. A separate, initially off **Help improve shared defaults** choice governs any later population aggregate. No consent prompt per click; no silent default enrollment. Essential security/task/cost receipts remain distinct from optional personalization telemetry.

| Signal | Retained summary | Interpretation limit |
|---|---|---|
| Presented option selected | Option-set/variant IDs, exposure, selection and reversal counts | Position bias and temporary intent remain possible; not a durable preference. |
| Mouse/keyboard use | Activation/backtrack/shortcut/focus-transition counts on named controls | No coordinates, pointer paths, raw keys, typed text, clipboard or biometrics. |
| Dwell | Coarse foreground-active bucket; hidden/idle time excluded | Neither understanding nor satisfaction. |
| Corrections/undo | Field category, affected artifact revision and counts | Meaning comes only from the deliberate edit/artifact, not inferred motivation. |
| Abandonment | Started/last stage/cancel/disconnect/unknown outcome | Unknown is not failure or dislike. |
| Repeated manual work | Sequence of registered action IDs across completed runs | Evidence for a proposal, never execution permission. |
| Verified result/assessment | Source coverage, postcondition, assistance and assessment refs | One success is not durable mastery. |

Aggregate locally per task/feature interaction; send an allowlisted summary joined to a server-issued assignment/exposure ID. Exclude connection, credential and takeover surfaces at capture. The model receives at most a bounded aggregate such as “7/9 eligible selections; one reversal; two unknown results,” never event streams. Client reports are untrusted evidence, not action authorization.

**Inferred retention:** discard raw local buffers after aggregation; summarized behavioral episodes inherit the current 30-day bound and deletion rules. Long-lived personal interpretations require confirmation; active derived settings have inspectable evidence references and can be reset. Opt-out stops ingestion/new experiments, restores explicit settings or the shipped default for future runs, and offers deletion of learned summaries/configurations. It cannot undo effects already dispatched.

### 6.2 Experiment discipline

Store an `ExperimentDefinition` with exact baseline/treatment hashes, tenant, eligible task family, hypothesis, one primary metric, practical improvement margin, assignment algorithm, fixed horizon, guardrails, consent/action-registration refs, budget and rollback pointer.

**Inferred demo policy:** one active experiment/user; two variants; balanced 1:1 assignment by eligible task run, persisted before exposure and sticky across reload/retry. Compare like task families. UI experiments may compare presentation variants; workflow experiments may compare only already-authorized action sequences. Do not change both independently in the same trial or attribute learning carryover to a simple crossover comparison.

Primary metrics should be verified completion, manual corrections or necessary interaction steps for a specified task. Use dwell/clicks diagnostically. Hard guardrails are source coverage, tenant/permission boundaries, submission ownership, required confirmations, cost admission and duplicate-effect prevention. Accessibility, latency, cancellation/reversal and missing-result rates are experience/data-quality guards. A faster incomplete collection loses.

**Concrete reversible trial rule:** stop at 40 eligible exposures or 14 days; require at least 10 valid outcomes per arm for a predeclared descriptive comparison. A practically better, guardrail-preserving result can become **provisional per-user**, then follow the landed three-successful-use phase. Otherwise retain baseline and label inconclusive. These sample counts are a design estimate, not statistical proof or evidence of an individual optimum. Monitor safety continuously, but do not repeatedly peek and declare a winner early. [Microsoft experimentation guidance](https://www.microsoft.com/en-us/research/articles/patterns-of-trustworthy-experimentation-during-experiment-stage/)

Primary completion uses **every eligible assigned-and-exposed run** as its denominator. Explicit failure stays failure; unverified outcome stays unknown and is separately counted, never dropped to improve a variant's rate. Show assignment/exposure/completion/failure/unknown counts for each arm. Predeclare an unknown-rate guard and missing-data handling; broken joins or a breached guard pause or invalidate the comparison. The minimum outcome count is an evidence sufficiency check, not permission for survivor-only scoring.

Kill on an authorization/source/budget violation, duplicate effect, explicit revert or reproducible task regression. Pause on broken assignment joins, missing outcomes, stale revisions or budget exhaustion. Population learning is post-demo, separately consented and analyzed; one person's private graph or preferred executable code never becomes another person's default automatically.

### 6.3 From repeated work to registered automation

After, for example, three comparable completed sequences across two sessions, propose an automation using released trigger/action templates. Show: trigger, course/notebook scope, action IDs and bounded parameters, allowed variants, frequency, route/cost envelope, expiry, postconditions, retry/unknown-outcome behavior and Pause/Revoke.

The user confirms the **exact registration hash** through Enable/Edit/Dismiss. Neural Wiki holds the canonical registration and reasons; the scheduler pins its validated reference. Every run rechecks current scope, consent, route and budget. A new effect, trigger or broader scope requires a new confirmation. Testing a variant requires coverage by that registration; implicit feedback cannot supply it. Existing ordinary user requests remain valid authorization for their stated actions.

Every consequential gateway dispatch, including resumed work, rechecks the registration version/revocation epoch or a grant bound to it. Revocation stops new dispatch; already-sent work is reconciled and never replaced by a replay of the baseline. Opting out of personalization stops learning/new trials and restores future settings; revoking an automation separately stops that automation's future actions.

## 7. Token efficiency: accounting before claims

There is **no measured token baseline for the proposed tool/feedback system**. Record actual baseline and candidate model calls before claiming savings. Current deterministic API paths already need no model tool selection; adding a kernel there would be overhead.

For model-mediated tasks, compare:

`old input = fixed prompt + tool schemas + retrieved memory + intermediate payloads`;

`new input = fixed prompt + one kernel schema + compact index + inspected help + selected memory + emitted summaries`.

Count generated Python, retries, subagent inputs and periodic refinement separately; one tool does not make those free. Cache-hit savings affect dollars/latency differently from logical context size.

Generated code costs output tokens when authored and input tokens again when a later model request replays it. Count both occurrences, along with inspected help, rather than treating the persistent kernel as a free transcript cache.

**Illustration only:** if a wide schema inventory costs 6,000 tokens, and the kernel schema/index/selected help cost 200 + 250 + 550 = 1,000, the saving is 5,000 input tokens per affected call. Keeping a 12,000-token intermediate table in Python and returning a 600-token summary/refs saves another 11,400 on a call that formerly included the table. Conversely, a 500-token generated program costs output tokens and may make a simple task slower. These are arithmetic scenarios, not observed LMS metrics.

An implicit-feedback batch might reduce hundreds of UI events to a ≤300-token summary. Deterministic aggregation and A/B assignment consume no model tokens. Spend tokens on one bounded candidate proposal, selected semantic interpretation or a genuinely ambiguous Decider choice—not every click. Reuse revision-keyed caches; invalidate on source/deletion/policy changes.

Measure paired tasks with identical sources/model pins: input/output/cached tokens, paid cost, wall latency, calls, required coverage, corrections and successful readback. Adopt only the parts that improve that scorecard. A lower token total with worse source fidelity is a regression.

## 8. Document deltas and new work units

**Exact amendments:** runtime §§2–5/7/10 adds the kernel attachment, bridge, lifecycle and infrastructure accounting; browser §§3–6/9 adds programmatic callers without changing browser authority. Memory §§2/2.1/4/5/6/8 adds tool/skill/evaluation/experiment pointers and user controls. RSI §§0/1/3/4–7 replaces configuration-only scope and explicit-feedback-only trigger with the bounded artifact/implicit loop above. DESIGN §§2.4/3/4/9 and ARCHITECTURE §§2–5 gain the ownership/ontology/bridge contract. CI_PLAN's affected selection covers Python, registry/schema, images, evaluator and experiment definitions; `policy` remains structural. Roadmap adds this branch without reopening the completed demo chain.

All IDs below are proposed. Each unit is one observable PR, approximately ≤400 changed lines including tests/docs; split before implementation when broader. Every unit requires architect contracts, meaningful red→green, real readback, blast radius and a decision row.

| Unit / dependencies | Output and decisive readback |
|---|---|
| **PK01**, BK01/BA01 | Cell/tool/skill manifest contracts; unknown effects, stale epochs and malformed refs rejected. |
| **PK02**, PK01/BA03 | Image and PythonKernelDO lifecycle; variables persist between cells, reset after destruction; stubborn child termination verified. |
| **PK03**, PK01/BA03/BK03–04 | External tool bridge; denied egress, cross-user request and forged identity cause zero external dispatch. |
| **PK04.1**, PK01/MY02 | Immutable package/skill registry and loader; digest/ABI mismatch and self-activation rejected. |
| **PK04.2**, PK03/04.1 | Typed Python SDK and bounded discovery; selected help only, MCP call still produces gateway audit. |
| **PK05**, PK02–04 | One end-to-end pure source-processing skill plus one authorized read wrapper; large data stays in kernel, exact refs/readback survive. |
| **TR01**, PK05/RI01–02 | Small tool/skill diff proposals; prohibited manifest or shared-code edits rejected; no direct activation. |
| **TR02**, TR01/RI03 | Isolated protected probe runner; deceptive stdout, skipped source body and increased capability fail independent checks. |
| **TR03**, TR02/RI04/IG03 | Per-user bundle activation/reset/rollback; evaluated hash must match dispatch; another user's pointer remains unchanged. |
| **FO01**, MY01/02 | Source-owned/application-owned/derived object/link contracts; invalid source IDs/dangling links refused. |
| **FO02**, FO01/BA03.2 | Run/decision/action/outcome/evidence lineage projection; reindex preserves owned state and unknown external outcomes. |
| **FB01**, MY01/BA02 | Client aggregation and typed ingestion; raw keys/coordinates/text and credential-surface events never emitted. |
| **FB02**, FB01/MY03–04 | Consent, retention, opt-out/reset; deletion removes learning eligibility and prevents old-event replay. |
| **EX01**, FB02/FO02/RI01 | Stable assignment/exposure registry; retry/reload cannot switch arms or multiply exposures. |
| **EX02**, EX01/RI03–04 | Fixed scorecard, provisional promotion and kill/revert; better dwell alone cannot win; unknown outcomes stay unknown. |
| **AU01**, FO01/MY03–04 | Automation proposal/exact-confirm registration; repeated manual behavior alone schedules nothing. |
| **AU02**, AU01/EX02/BA14 | Scheduler/gateway registration binding and revocation; changed scope needs a new confirmation, one live branch executes. |

**Dependency order:** BK foundation → PK01 → PK02/03 → PK04 → PK05 → TR01/02 → grade-aware TR03. In parallel: MY foundations → FO01/02 → FB01/02 → EX01/02 → AU01/02. Source-only research and synthetic development proceed while cloud entitlement/deployment evidence is pending. Shared entrypoints/migrations keep one writer.

**Disconfirmation:** remove the kernel from tasks where it adds latency/tokens without better outcomes; retain default UI when exposure volume or carryover prevents meaningful comparison; keep ontology generation as a proposal if source identifiers cannot be validated. None of those failures licenses broader permissions, retention or spending.

## 9. Full reference-collection treatment

The mandatory top three receive code-level dispositions in §5.1. The following supporting audit and collection triage are appended below. Uninspected collecting-team fit notes remain **Said/unverified**, not implementation evidence. No project is selected because of its star count; no complete platform is being imported.

### 9.1 Four supporting repositories inspected

| Reference and inspected pin | Disposition and useful pattern | Limit that LMS must preserve |
|---|---|---|
| [openbkn-ai/bkn-foundry](https://github.com/openbkn-ai/bkn-foundry/tree/e6c4c8910ffdeaa781cf094d2f7db0619473d0f2), `e6c4c891…` | **ADAPT** plan-digest binding, single-use execution permits and final current-state authorization. | Interface contracts are not proof of implementation; a Redis claim does not ensure exactly-once external effects. Keep unknown-outcome reconciliation. |
| [ModernRelay/omnigraph](https://github.com/ModernRelay/omnigraph/tree/ae474788503a8848cfa49f22dcec1915c2e54a4f), `ae474788…` | **ADAPT** typed schema, exact effect/revision binding and applied-policy checks. | A graph branch merge is not learner confirmation. Retain exact-base confirmation and SQLite transactions; do not introduce Rust/Lance as another graph store. |
| [NVIDIA/auto-ontology](https://github.com/NVIDIA/auto-ontology/tree/0089efcc5806180b740e78de85925f45c2883638), `0089efcc…` | **ADAPT** grounded semantic compilation, curated MCP discovery and readiness checks that distinguish unavailable from unverified. | Compilation includes LLM generation, even in `deterministic.py`; readiness and coverage do not prove an answer correct. Do not transplant Postgres/pgvector and enterprise ingestion. |
| [liliang-cn/cortexdb](https://github.com/liliang-cn/cortexdb/tree/aedb3b9e47ae4af362dd30af57b1a212184b8db6), `aedb3b9e…` | **ADAPT** SQLite graph/FTS, typed ontology constraints and eligibility filters. | Require tenant scope: its empty-scope search can broaden. Automatic context writes lack LMS confirmation. Its 4×top-K shortlist is heuristic, not an exact-retrieval proof. |

Representative implementation evidence: BKN [governance contract](https://github.com/openbkn-ai/bkn-foundry/blob/e6c4c8910ffdeaa781cf094d2f7db0619473d0f2/adp/bkn/ontology-query/server/interfaces/action_governance.go); Omnigraph [authorization](https://github.com/ModernRelay/omnigraph/blob/ae474788503a8848cfa49f22dcec1915c2e54a4f/crates/omnigraph-cluster/src/authorization.rs); NVIDIA [readiness](https://github.com/NVIDIA/auto-ontology/blob/0089efcc5806180b740e78de85925f45c2883638/mcp/auto_ontology_mcp/readiness.py) and [compiler](https://github.com/NVIDIA/auto-ontology/blob/0089efcc5806180b740e78de85925f45c2883638/auto_ontology/semantic/compile.py); CortexDB [search](https://github.com/liliang-cn/cortexdb/blob/aedb3b9e47ae4af362dd30af57b1a212184b8db6/pkg/agentmem/search.go). These are bounded source inspections, not donor-system test results.

**BKN license finding:** its [license](https://github.com/openbkn-ai/bkn-foundry/blob/e6c4c8910ffdeaa781cf094d2f7db0619473d0f2/LICENSE-OPENBKN.txt) distinguishes Apache upstream files from custom-licensed OpenBKN modules. The custom text includes restricted-hosted-service authorization, commercial-entitlement and frontend-branding conditions. Useful governance/authz files carry that custom license. Therefore use the architectural ideas as a reference; any future code reuse requires per-file provenance and applicability review. Do not label the whole repository Apache-2.0. This design imports no donor code.

### 9.2 Remaining collection: explicit triage, not an implied audit

The following repositories are **owner-supplied references not independently source-inspected for this memo**. Their names and suggested uses are retained so the selection is traceable; license/activity statements remain the collecting team's observations.

| Reference | Disposition for this branch and reason |
|---|---|
| `u485349-coder/OpenFoundry` | **REJECT code adoption**; no established license and stale status in the supplied collection. An optional structure sketch adds no present requirement. |
| `syzygyhack/open-foundry` | **ADAPT as a later pattern reference**, not a dependency; operational digital-twin scale exceeds this per-user graph. |
| `cloudbadal007/foundry-ontology-open` | **ADAPT later export ideas** if an OWL/SHACL consumer appears; no export unit now. |
| `Przyval/openfoundry` | **REJECT runtime adoption**; claimed OSDK compatibility is unverified and LMS has no Foundry tenant dependency. |
| `smilebank7/OpenFoundry` | **ADAPT composition idea only**; the existing stack already has selected components and ownership boundaries. |
| `databrickslabs/ontobricks` | **ADAPT promotion-pipeline questions only**; enterprise Context Factory and unconfirmed license do not justify code import. |
| `YANG-DB/yang-db` | **ADAPT ontology-as-query-contract idea**; reject an OpenSearch/Java service for this scope. |
| `Leading-AI-IO/palantir-ontology-strategy` | **ADAPT vocabulary alignment only**; an explainer is not implementation evidence. |
| `palantir/ontology-starter-react-app` | **ADAPT later app-shape reference**; actual-tenant requirement does not suit this independent demo. |
| `jaymd96/PalantirOntologyGenerator` | **REJECT present dependency**; stale toolkit adds no missing capability after the inspected source-to-draft references. |
| `DonatNathan/foundry-atlas` | **ADAPT visualization ideas only** if graph navigation testing shows a need; a force graph is not the default learner UI. |

**Explicit exclusions:** `koala73/worldmonitor` and `simplifaisoul/osiris` are dashboard references in the supplied collection, not ontology platforms. `ShinMegamiBoson/OpenPlanter` is an investigation-agent reference, not a Foundry substitute. Neither the unidentified “GEODES” nor screenshot-only “Open Ontologies” has enough source identity to support a claim. None informs the ontology disposition. The collecting team's language/social-media sweep is not generalized into a claim about the entire ecosystem.

**What would change this selection:** a concrete missing LMS capability, a reproducible advantage over the existing SQLite implementation, a workable per-user deployment plan and compatible licensing. Popularity or a social-media “Palantir alternative” label alone changes no decision.
