---
x-lms-scope: excluded
---
# LMS-BOT — Astra Round 4 Design Delta

Commission accepted
Round 4 · 30 November 2026
Design authority: Astra Pro
Repository: tamnagenius123-web/LMS-BOT
Scope: Task orchestration, dynamic reasoning effort, executor routing, parallel execution, student productivity, backend architecture and roadmap.

## 0. Executive decision

Round 4 establishes one unified control plane for LMS-BOT.

The architectural distinction is:

- Orchestration decides what work must happen, in what order, and what constitutes completion.
- Effort routing decides how much reasoning capacity a task receives.
- Agent routing decides which executor or agent performs each operation.
- Model routing decides which registered provider/model executes a model call.
- Verification determines whether the resulting artifact is actually acceptable.

These are five separate decisions. They must not be collapsed into one LLM call.

In particular, the pinned Perplexity Decider remains restricted to ambiguous choices. It does not select models, executors or effort levels.

### 0.1 The architecture to adopt

Student Workspace
Request · deadline · course · desired artifact · user constraints

Task Intake & Classification
Task contract · difficulty · stakes · deadline · reversibility

Effort Router
8K–128K reasoning budget

Executor Router
Main · subagent · browser · Python

Model Routing Registry
BAZE · OpenAI API · Anthropic API
Artificial Analysis · price efficiency · task difficulty

Five-Worker Execution Plane
Gateway · Collector · Media · Digest · Study
Task DAG · parallel lanes · action gateway · paid counter

Independent Verification & Artifact Assembly
Source fidelity · calculations · tests · integrity · receipts

Student Delivery
Usable draft first · refinements · final user approval

The architecture retains five Workers. The orchestration engine is a logical service inside the existing Gateway Worker.

### 0.2 Five design laws

1. A task is a graph of verifiable operations, not a single prompt.
2. Reasoning effort is selected before execution and can be escalated using observed evidence.
3. Executors and models are independently selectable.
4. Parallelism is permitted wherever dependencies and shared-state constraints permit it.
5. A usable first artifact should arrive before optional refinements, but never before mandatory safety and quality gates.

## 1. Current repository state and design implications

I reconciled the Round 3 design against the latest repository state rather than relying on the earlier 134-unit snapshot.

Roadmap readback

134 Units
43 Merged
37 Revision

Current units.json readback; the roadmap document reports 43 merged and 6 claimed at its latest generation.

Relevant existing work:

| Existing family | Round 4 significance |
|---|---|
| BA | Browser task identity, execution and recovery |
| BK | Provider connections and model dispatch |
| MY / RI | Neural Wiki, memory and per-user RSI |
| PK | Python execution environment |
| TR | Refinable artifacts |
| RAG / SR | Retrieval and evidence selection |
| GW | Google Workspace integration |
| HZ / VS | Humanizer and speech-style processing |
| VX | Recording and MAI transcription |
| FM | Formal verification |

Two important implementation facts change the backend design.

First: deployment stage 2 has been executed, but deployment is not equivalent to a functioning application.

Second: the routing registry is being built separately. Round 4 therefore defines its consumer contract rather than rebuilding the registry.

The design must not interpret an available Worker as proof that its storage or authorization dependencies are implemented.

## 2. Routing registry reconciliation — BK10

A significant development is already present in the repository's open work.

BK10 — Model-routing registry
Open PR #128
Branch: muse/bk10-model-routing · Head ca6426a2

| Catalog element | Current registry evidence |
|---|---|
| BAZE model IDs | 145 |
| BAZE models with complete USD prices | 69 |
| BAZE models with published AA Intelligence Index | 24 |
| Direct API routes | OpenAI + Anthropic |
| Chat defaults | Terra / Sonnet, medium |

Read from the open PR, not assumed to be merged into main.

Inspect BK10 PR #128

The registry is a good foundation, but it is not yet a complete Round 4 routing contract.

I identified four consequential gaps.

1. Benchmark granularity. A single Artificial Analysis Intelligence Index is not sufficient for every assignment. A coding task, a Korean literary analysis and a financial modelling task need different benchmark evidence.
2. Effort comparability. The registry records the exact AA effort variant measured, but its assignment function maps low/medium/high to a single reasoning tier without preserving the measured variant. A benchmark measured at Low effort cannot be treated as evidence for High-effort execution.
3. Cost efficiency. The existing cost key adds input and output prices per million tokens. That is transparent, but it is not an expected-cost estimate for a specific task. A task with a large input and a small output has a different cost profile from a task with the reverse distribution.
4. Modality. gpt-image-2.5-sunburst appears in the catalog but is unpriced and has no AA Intelligence Index. It is therefore excluded from text-model routing until a separate image billing profile exists.

The resolution is to preserve BK10 as the source of model identities and price evidence, while adding task-specific capability profiles, effort compatibility and modality-specific dispatch contracts.

The routing registry should remain the sole model catalog. Round 4 adds consumers and policy layers, not another competing registry.

---

# LMS-BOT — Astra Round 4 Design Delta

## Orchestration, Dynamic Routing & Scenario-Driven Backend Architecture

Revision: R4.1
Date: 2026-11-30 (KST)
Design authority: Astra Pro
Repository: tamnagenius123-web/LMS-BOT
Status: Design decisions and implementation handoff
Scope: T1–T6

# 0. Executive decisions

Round 4 establishes a task-oriented orchestration architecture above the existing five-Worker execution system.

The principal decision is that LMS-BOT must stop treating a user's request as one undifferentiated model call. Instead, every request becomes a typed, versioned, recoverable task graph. The graph determines what work happens, in what order and what constitutes completion. Task classification is the shared first operation for every substantive request. A failed classification is recorded as missing evidence, not filled by invention.

## 0.1 The six decisions

| Area | Disposition | Decision |
|---|---|---|
| T1 — Orchestration | ADOPT | Task DAGs, typed stages, explicit dependencies, checkpoints and independent verification. |
| T2 — Thinking routing | ADOPT + ADAPT | Five-level thinking budget, difficulty/stakes-based escalation, measured receipts and budget admission. |
| T3 — Executor routing | ADOPT | Main agent, parallel subagents, browser agent, Python kernel and restricted Decider, each with a defined capability contract. |
| T4 — Student productivity | ADOPT | Reusable skills, artifact plugins, image generation, progressive delivery and semester-aware precomputation. |
| T5 — Backend architecture | ADAPT | Implement the existing logical architecture around actual student situations, explicitly binding missing resources and interfaces. |
| T6 — Roadmap | ADOPT | Five additional version stages, v1.1.0–v1.5.0, with predecessor-controlled units. |

## 0.2 The governing separation

The following distinction is mandatory.

| Layer | Question it answers | Authority |
|---|---|---|
| Task orchestration | What operations must happen, and in what order? | Task DAG and scheduler |
| Thinking-level routing | How much reasoning capacity does this operation require? | Effort policy |
| Executor routing | Which execution environment should perform it? | Executor registry |
| Model routing | Which registered model should perform its model call? | BK10 model registry and task policy |
| Decider | Which option should be selected when a genuine ambiguity exists? | Perplexity Decisions API |
| Verification | Did the operation actually achieve its required result? | Deterministic checks and independent verification |

These layers may exchange typed records, but they must not share authority.

In particular:

- The Decider cannot choose its own replacement.
- A model cannot grant itself a higher effort budget.
- An agent cannot create an external action capability by proposing one.
- A completed model response is not evidence of task completion.
- A generated assignment is never automatically submitted.
- An expensive model cannot bypass the daily paid counter.

## 0.3 Architecture

The architecture remains five Workers.

| Worker | Responsibility |
|---|---|
| Gateway | Orchestration, sessions, action authorization, provider/model routing, paid admission and artifact assembly |
| Collector | LMS, Canvas and course-source acquisition |
| Media | Audio/video processing, MAI transcription and recording lifecycle |
| Digest | Notice interpretation, calendar candidates and communication context |
| Study | Research synthesis, assignment drafting, study-page production and artifact assembly |

No sixth orchestration Worker is created.

The orchestration engine belongs inside the Gateway's existing UserRuntimeDO and the existing packages/core execution boundary.

The five Workers execute operations. They do not independently schedule, spend or own the same user's state.

---

# 3. T3 — Agent routing and parallel orchestration

## 3.1 Executor types

| Executor | Assignment rule | Permitted work |
| Main agent | Small tasks, user coordination, task planning and integration | Task graph ownership and user interaction |
| Subagent lane | Independent work with a clear input/output contract | Research groups, essay sections, slide groups, notebook units, code tasks |
| Browser agent | Any operation requiring authenticated visual/web interaction | LMS, Canvas and approved web UI operations |
| Python kernel | Deterministic calculations, data processing and file generation | Spreadsheet modelling, numerical checks, structured transformations |
| Decider | Only ambiguous choices among predefined options | Intent disambiguation and bounded decision questions |
| Deterministic plugin | Known and reproducible operation | Pagination, diff, validation, file conversion and state readback |

An executor is selected per stage, not necessarily once for the whole task. For example, spreadsheet modelling can use:
- Main agent for task planning.
- Subagent for independent formula review.
- Python kernel for calculations.
- Spreadsheet plugin for workbook creation.
- Independent verifier for numerical comparison.

The Decider is not used to choose among these executor types when a deterministic task rule already applies.

## 3.2 Agent routing contract

ExecutorAssignment contains:
- taskId
- stageId
- executorType
- executorProfileId
- capabilitySet
- inputArtifactRefs
- outputArtifactContract
- tenantScope
- effortReceiptRef
- deadline
- retryPolicy
- verificationPolicy

The executor receives only the artifacts and capabilities necessary for its stage. Subagents do not receive:
- School passwords or cookies.
- Provider API keys.
- General SQL access.
- Unrestricted R2 access.
- Cross-tenant memory.
- Submission capabilities.

All external effects go through the existing trusted action gateway.

## 3.3 Parallel execution policy

Adopt parallel execution with explicit resource limits.

### Per-user initial concurrency limits

| Resource | Maximum |
| Logical subagent lanes per task | 4 |
| Concurrent course reads | 3 |
| Interactive browser mutations | 1 |
| Heavy media tasks | 1 |
| Ordinary paid model calls | 1 |
| Active recording sessions | 1 |

These are conservative implementation defaults, not measured platform maxima. The existing single paid-call marker is preserved. Multiple logical agents may work on deterministic, cached or read-only operations in parallel, but only one paid model call may be in flight at a time for a given user. A later increase requires measured concurrency and resource evidence.

## 3.4 Claim discipline

The build experience establishes that board claims work when ownership is explicit. Adopt:
Claim = (unitId, owner, generation, leaseExpiry, heartbeat, expectedOutput)

Rules:
1. Claim before modifying the unit's owned output.
2. A claim has a generation/fencing token.
3. Every completion is bound to that generation.
4. Expired claims can be reassigned.
5. A stale generation cannot publish a result.
6. Completed work is recorded independently of the worker's continued availability.
7. A task is never considered claimed merely because an agent was told about it.

A retry creates a new attempt identity, not a duplicate logical task.

## 3.5 Preventing critical-path stalls

The approximately 90-minute stall around one gating unit, which blocked roughly 75 descendants, exposed a structural weakness: the system had no explicit critical-path or bottleneck signalling. The scheduler must calculate:
- Number of blocked descendants.
- Number of ready descendants.
- Whether the blocker is source-dependent.
- Whether the blocker is owner-gated.
- Whether the blocker can be split into independent contracts.
- Current claim owner and lease age.
- Expected completion or next review time.

Introduce a BottleneckPriority value:
[ B(u)=D(u)×W(u)×A(u) ]
Where:
- (D(u)) = number of dependent unfinished units.
- (W(u)) = critical-path weight.
- (A(u)) = age/claim-stall multiplier.

This score ranks coordination attention. It does not authorize bypassing a genuine owner or source gate.

### Required response

When a blocker has many descendants:
1. Prioritize its interface and contract work.
2. Split independent child work where possible.
3. Allow downstream fixture construction against the frozen contract.
4. Keep source-dependent acceptance blocked.
5. Reassign abandoned claims after lease expiry.
6. Notify the affected lanes of the exact blocking dependency.

A source blank must never be replaced with an invented value to unblock descendants.

## 3.6 Shared ledger contention

The shared append-only decision ledger caused chronic tail contention. Adopt a single-writer materialization pattern.
Parallel lanes
├── Lane A decision patch
├── Lane B decision patch
├── Lane C decision patch
└── Single-writer materialization
    ↓
Validated append-only ledger

Each lane creates an independently identifiable append proposal. The writer validates:
- Five-column schema.
- Timestamp format.
- Unique decision identity.
- Provenance.
- Append-only prefix preservation.

A union merge is the reconciliation method for independent append contributions. The same principle applies to any shared hot file: do not let every agent race to modify one mutable file. Per-user task state is serialized through the owning DO transaction; independent immutable artifacts are not serialized.

## 3.7 Independent verification lanes

The dropped-document merge-tree defect is a critical lesson. A successful merge is not sufficient proof that every intended artifact survived. Every significant artifact-producing task must have an independent readback step. The verifier must:
1. Read the actual final commit/tree or artifact manifest.
2. Compare it against the expected file/path manifest.
3. Verify each required file exists.
4. Verify its hash and content.
5. Read the actual output rather than trusting the producer's completion statement.
6. Record missing, altered or unparseable artifacts.

The verifier operates from the output contract and source manifest, not the producer's assertion that work is complete. For high-stakes calculations, the verifier should use an independent method. For essays and study pages, it checks source support and coverage. For presentation decks, it checks slide count, rendering, references and asset presence.

## 3.8 Ready-frontier signalling

The scheduler must never leave lanes idle without a visible reason. Whenever a dependency changes, it recalculates the ready frontier. Events:
- unit_ready
- unit_claimed
- unit_lease_expiring
- unit_blocked
- unit_unblocked
- unit_completed
- frontier_empty
- frontier_changed
- bottleneck_escalated

If no unit is ready, the scheduler emits:
frontier_empty(blockedUnits, reasons, nextExpectedEvent)
It then waits for a relevant state change or scheduled lease/heartbeat event. It must not silently keep a lane idle or repeatedly poll an unchanged board without an operational reason.

---

# 4. T4 — Speed × quality for students

## 4.1 Adopt a dual-path delivery model

Student productivity requires two parallel outcomes:
1. A usable first artifact as early as possible.
2. A quality-improved artifact that continues through verification and refinement.

These are not competing modes. They are separate milestones of the same task.
Task intake
↓
Minimum evidence acquisition
↓
First usable draft
├── Delivered to student
[Harvest note: the diagram as extracted from the page displayed only up to "Delivered to student"; the branches after it did not appear in the extraction and were not reconstructed.]

The first draft is delivered as a draft, not as a final approved artifact.

### Critical-path quality gates

These cannot be skipped:
- Required source acquisition.
- Source attribution.
- Mathematical/formula correctness where applicable.
- Mandatory notation constraints.
- Citation integrity.
- Assignment requirements.
- Draft-only authority.
- Human approval before externally consequential actions.

### Off-critical-path refinements

These can continue asynchronously:
- Alternative visual themes.
- Optional imagery.
- Layout polish.
- Additional examples.
- Further stylistic revisions.
- Expanded speaker notes.
- Optional additional source comparisons.

A failed mandatory quality gate prevents final acceptance but does not destroy the earlier usable draft.

## 4.2 GitHub skill reuse survey

The adopted policy is to reuse well-maintained, licensed skills where they offer a genuine operational advantage, and to build LMS-specific capability where no suitable upstream skill exists.

### Survey criteria

Every candidate is evaluated on:
1. Exact upstream repository and commit.
2. Per-skill license.
3. Task relevance.
4. Output quality and reproducibility.
5. Tool/API assumptions.
6. External network and secret requirements.
7. Tests and example artifacts.
8. Compatibility with the LMS-BOT artifact contracts.
9. Maintenance and provenance.
10. Whether the skill duplicates an existing LMS-BOT skill.

### Candidate survey

| Family | Candidate | Disposition | Reason |
| Documents | anthropics/skills — docx | ADOPT | Official Apache-2.0 skill, with creation, editing, extraction and validation workflows |
| Slides | anthropics/skills — pptx | ADOPT | Structured deck creation, XML editing and rendering/validation guidance; Apache-2.0 |
| Spreadsheets | anthropics/skills — xlsx | ADOPT | Formula discipline, workbook inspection and mandatory recalculation; Apache-2.0 |
| PDF | anthropics/skills — pdf | ADAPT | Useful extraction and document-processing patterns; audit the exact license and tools before vendoring. |
| Document co-authoring | anthropics/skills — doc-coauthoring | ADAPT | Useful iterative drafting and reader-testing process; exact redistribution/license status must be checked before vendoring. |
| Research | Exa connector + LMS-specific research skill | ADOPT | Better provenance and source retrieval than importing an unverified generic research bundle |
| Image generation | BAZE image route + LMS-BOT image artifact contract | ADAPT | The actual model route exists; the general OpenAI imagegen skill repository is deprecated |
| Study-page generation | Existing study-page-builder / INORI material | ADOPT | Existing house format is authoritative and must not be replaced by a generic external template |
| Large skill mirrors | daviszhen/agent-skills and similar collections | REJECT as a runtime dependency | Third-party mirror provenance and heterogeneous upstream licenses create unnecessary supply-chain risk. |
| Provider-specific office suite | OpenSenseNova/SenseNova-Skills | CANDIDATE TO CHECK | Interesting image, PPT, Excel and research pipelines, but tied to its own provider and runtime assumptions. |
| Provider-specific office suite | SkyworkAI/Skywork-Skills | REJECT as a dependency | Its APIs and execution assumptions do not match the three registered LMS-BOT model routes |
| OpenAI legacy skills | openai/skills | REJECT for adoption | The repository itself is marked deprecated; its historical imagegen skill is not the current integration route. |

Verified upstream references: Anthropic skills repository; DOCX skill; PPTX skill; XLSX skill; PDF skill; OpenAI legacy skills repository; SenseNova skills; Skywork skills.

### Vendor policy

Vendor each adopted skill as an immutable versioned bundle:
skillId + upstreamCommit + skillHash + license + NOTICE + LMS-BOT adapterRevision
The build process:
1. Fetches the pinned upstream skill.
2. Validates its license.
3. Audits scripts, dependencies and network access.
4. Removes unsupported credential/network assumptions.
5. Adds LMS-BOT artifact contracts.
6. Runs skill-specific fixtures.
7. Registers the bundle in the immutable skill registry.
8. Assesses the bundle through the INORI process.

Never clone arbitrary upstream skills at runtime.

## 4.3 Image generation

The existing live BAZE route is:
gpt-image-2.5-sunburst
This is an image-generation capability, not a text-generation model candidate. Design decision: add a separate image generation port under the existing provider broker.
ImageGenerationPort.generate(imageRequest) → ImageArtifact + ImageUsageReceipt
The image request includes:
- Tenant and task ID.
- Prompt revision.
- Source/reference image hashes.
- Requested dimensions/aspect ratio.
- Output count.
- Model ID.
- Route.
- Intended artifact use.
- User authorization.

### Accounting

Image generation must use the same US$5/user/day ceiling. However, do not calculate image charges using the text model's input/output token price key. Use the actual BAZE image billing profile and its settlement receipt. The current BK10 catalog marks the model as unpriced, so no text-price inference is permitted. Image pricing/settlement must be registered separately.

### Where images enter the product

- Presentation slides.
- App illustrations and interface assets.
- Study-page explanatory diagrams where a raster illustration is appropriate.
- Assignment supporting visuals.
- Optional visual summaries.

Do not use generative images as the authoritative representation of:
- Syntax trees.
- Mathematical notation.
- Financial formulae.
- Data tables.
- Exact chart values.

Those should be generated from structured data and deterministic vector/code tools. Every generated image is an immutable artifact with prompt hash, model, source, cost and output hash.

## 4.4 Semester-aware caching and precomputation

Seven courses generate repeated tasks and repeated source material. Adopt a tenant-scoped precomputation system.

| Material | Precompute/cache | Invalidation |
| Course inventory | Course/source manifest | Course binding or term changes |
| LMS notices | Body, classification and date candidates | Source revision |
| Lecture transcripts | Chunk index and timestamp map | Recording/transcript revision |
| Course embeddings | Versioned vectors | Source/profile/deletion revision |
| Study-page outlines | Reusable structure and unit mapping | Course material changes |
| House-format templates | Immutable study-page schema | Explicit template revision |
| Assignment skill bundles | Validated artifact workflow | Skill version |
| Confirmed preferences | Neural Wiki projection | User revision/deletion |
| Research sources | Source hash and retrieval metadata | Source availability/revision |

Cache keys must include:
tenant + sourceRevision + taskType + skillVersion + model/profileRevision + policyRevision
No cross-tenant cache may contain personal course evidence, private notes or user style profiles. The shared immutable skill bundle itself can be reused across tenants. The resulting benefit is substantial: a weekly study-page task should reuse already-collected course evidence, existing transcripts and stable outlines rather than rebuilding them from the live LMS each time.

---

# 5. T5 — Scenario-driven backend architecture

## 5.1 Canonical state ownership

Round 4 preserves the architecture already specified in ARCHITECTURE.md.

| Component | Authoritative responsibility |
| UserIdentityDO | App identity and session state |
| UserRuntimeDO | Task graph, leases, checkpoints, dispatch, effect receipts, audit and paid counter |
| UserSecretDO | Encrypted LMS and provider credentials, revocation and session state |
| UserKnowledgeDO | Evidence/artifact manifest, Neural Wiki, progress, calendar and knowledge index |
| R2 | Immutable recordings, source bodies, transcripts, documents, images and rendered artifacts |
| SQLite/FTS | Queryable per-user state and projections |
| Five Workers | Domain execution |
| apps/web | User-facing workspace, served through Gateway assets |

D1 decision: D1 is not required by the current canonical architecture. Do not create a second authority for per-user durable state.

## 5.2 Scenario A — First-run onboarding

Goal: connect the student and make the first useful course workspace.
Web app → Gateway → UserIdentityDO → UserSecretDO → provider connection validation → LMS authentication → course inventory → workspace assembly

| Dimension | Design |
| Orchestration | Short chain |
| Effort | Low for setup, Medium for irregular input interpretation |
| Model route | Owner chat default or an available measured route |
| Executor | Main agent + browser agent for LMS |
| State | IdentityDO, SecretDO, KnowledgeDO |
| Human gate | LMS login takeover, provider connection and daily-cap configuration |

If Google OAuth is not registered, Drive/Gmail/Calendar features remain disconnected. If the school login is unavailable, manual source/recording upload remains a degraded path. If the app-session implementation is missing, the hosted product cannot establish its required tenant context.

## 5.3 Scenario B — Routine weekly study

Goal: update seven courses and produce study material without rebuilding the semester.
Weekly trigger / user request → Collector fan-out across courses → Digest notice processing → Media transcription where required → Study-page generation → delivery

| Dimension | Design |
| Orchestration | Fan-out/fan-in |
| Effort | Low for deterministic collection; Medium for notices; High for study production |
| Model route | BK10 task profile, subject to effort-compatible conformance |
| Executor | Collector, Digest, Media and Study |
| State | RuntimeDO checkpoints, KnowledgeDO projections, R2 artifacts |
| Human gate | Only exceptional source/auth/date conflicts and final publication approval |

Missing Vectorize does not stop the workflow. Exact SQL and lexical retrieval remain available. Missing MAI blocks new transcription, not study from existing transcripts.

## 5.4 Scenario C — Exam-week cramming

Goal: synthesize several courses into a prioritized revision workspace.
Exam-week request → seven-course inventory → deadline extraction → study material retrieval → prioritized revision plan → study material generation → delivery

| Dimension | Design |
| Orchestration | Fan-out/fan-in |
| Effort | High; XHigh where evidence conflicts or repeated failures occur |
| Executor | Multiple subagents, Python for deterministic study statistics |
| Models | Task-specific AA-scored model selection |
| State | RAG artifacts, Neural Wiki, per-task receipts |
| Human gate | User chooses priorities and approves the final plan |

A low-budget user receives cached material, lexical retrieval and a smaller first artifact. Required quality gates still apply.

## 5.5 Scenario D — Assignment deadline crunch

Goal: generate a usable draft quickly while verification continues.
Assignment prompt → task classification → requirements and source inventory → task DAG → first usable draft → verification → refined artifact

| Dimension | Design |
| Orchestration | Chain + fan-out/fan-in |
| Effort | High baseline; XHigh/Max on hard or repeatedly failing stages |
| Executor | Main agent, subagents, Python, artifact plugins |
| State | Immutable drafts and revision receipts |
| Human gate | Requirement clarification where necessary; final user review |

The user can see a usable draft while optional refinements continue. The agent never submits the result.

## 5.6 Scenario E — Presentation preparation

Goal: deliver the application, deck and reflection as one coordinated assignment package.
Brief
├── Research
├── Application build
├── Slide narrative
└── Reflection draft
↓
Application, slides and reflection assembled and verified → delivery

| Dimension | Design |
| Orchestration | Multi-branch DAG |
| Effort | High, escalating to XHigh/Max for hard coding or presentation failures |
| Executors | Coding subagents, Python/Node, browser agent, slide/document plugins |
| Image route | BAZE image generation |
| State | R2 app assets, PPTX, source and test artifacts |
| Human gate | Narrative, rehearsal, application behavior and final approval |

If image generation is unavailable, use the planned text/diagram fallback. If the app build fails, the slide draft remains available and vice versa.

## 5.7 Scenario F — Low-budget user near the daily ceiling

Goal: preserve usefulness without overspending.
Task admission → remaining budget read → cached/local operation selection → estimated-cost calculation → user decision → execution or deferral

| Dimension | Design |
| Orchestration | Budget-aware DAG |
| Effort | Policy-required effort; optional refinements can be deferred |
| Model route | Cheapest qualified and effort-compatible connected route |
| Executor | Deterministic tools, cache, Python where available |
| State | One paid counter and reservation receipts |
| Human gate | User chooses whether to wait or proceed with a reduced optional scope |

The user cannot borrow another tenant's credits. Switching provider routes does not reset the counter. If the required stage cannot be reserved, it waits. It is not run at an unapproved lower quality setting.

## 5.8 Scenario G — Contributor / second-user tenant

Goal: provide the same capabilities without cross-user data contamination.
Contributor session → own UserIdentityDO → own UserSecretDO → own UserRuntimeDO → own UserKnowledgeDO → own R2 namespace → delivery

| Dimension | Design |
| Orchestration | Same task DAG |
| Effort | Same policy |
| Model route | Only contributor-authorized routes |
| Executor | Same executor registry |
| State | Entirely tenant-scoped |
| Human gate | Contributor's own LMS authentication and approvals |

Forbidden:
- Owner API-key fallback.
- Shared personal memories.
- Shared private recordings.
- Cross-tenant progress.
- Cross-tenant task receipts.
- Shared budget.

Immutable public skill bundles and public course-independent templates can be reused.

## 5.9 Scenario H — Recording a lecture on a phone

Goal: record and see the transcript without first uploading a file manually.
Mobile web app → explicit microphone consent → Media capture → Gateway chunk admission → R2 → MAI transcription → rolling transcript → final stitch

| Dimension | Design |
| Orchestration | Streaming-like chunk chain; completed chunks fan out to MAI |
| Effort | STT profile, no reasoning budget for transcription |
| Executor | Browser capture + Media Worker |
| State | UserRuntimeDO recording session, R2 chunks/transcripts |
| Human gate | Explicit start/stop and transcript correction |

If MAI is unavailable, the audio remains safely stored and transcription becomes pending. If the browser loses connection, it resumes from the last acknowledged chunk. If the site itself is not served, the recording experience is unavailable. This is not solved by allowing an unrelated origin to capture the session.

---

# 6. Remaining blanks and exact closure evidence

| Blank | Exact closure evidence | Scenario affected |
| Durable Object implementors | Four deployed classes with actual storage read/write, tenant-key derivation and cross-tenant rejection | All authenticated scenarios |
| BrowserAuthEnv ports | Implementations/readback for APP_SESSIONS, BROWSER_TASKS, BROWSER_ADMISSION and BROWSER_AUDIT | LMS onboarding and browser-dependent scenarios |
| R2 resource/binding | Private bucket binding, tenant-scoped upload/readback, conditional manifest publication and deletion | Recording, collection and artifact delivery |
| D1 | No D1 is required by the current design; any proposed use needs a distinct authority contract | None under current design |
| Web serving | Vite production build served by Gateway, SPA route fallback, authenticated API requests and asset revision handling | All hosted scenarios |
| Worker secrets | Exact deployment secret-name inventory, registration, presence checks and a non-disclosing cryptographic presence check | Provider and tenant authentication |
| Google OAuth application | Registered client, redirect URI, consent screen, approved scopes and successful per-user token readback | Drive/Gmail/Calendar |
| Sign in with ChatGPT | Official grant, eligible application registration, approved capability list and real authorized integration readback | Only the ChatGPT connection path |
| Vectorize | DEPLOY_PREP update, separate owner deployment authorization, index binding and namespace-isolation proof | Dense retrieval; exam/study quality path |
| MAI rolling latency | Real phone/laptop measurement from chunk completion through transcript display; p50/p95 and failure handling | Mobile live recording |
| BAZE conversion arithmetic | Current gateway specification or paired billing example establishing conversion/fee order and rounding | Exact independent BAZE cost estimation |
| BK10 merge/conformance | Merged registry, exact effort-variant evidence, route conformance and complete task profiles | Automatic model routing |
| Image billing profile | Actual image request and settlement receipt, model/card identity, unit semantics and counter reconciliation | Image-based presentation/app workflows |
| Python kernel runtime | PK02–PK05 runtime, cancellation, artifact and resource-limit readback | Spreadsheet, diagrams and coding assignments |
| Skill vendor manifest | Pinned source revisions, license files, NOTICE and executable fixtures | Artifact production |

### 6.1 Explicit architectural interpretation

The session/task-store blank is not permission to invent a sixth Worker. The existing four DO classes already describe the required authority:
- IdentityDO owns app session.
- RuntimeDO owns task execution and admission.
- SecretDO owns encrypted credentials.
- KnowledgeDO owns learner/evidence projections.

The missing work is implementation and binding. The existing architecture also specifies R2 as the immutable artifact store. D1 should not be added as a second store.

---

# 7. T6 — Roadmap units and implementation handoff

## 7.1 Version placement

The existing ladder ends at v1.0.0. Round 4 extends it without changing the previous version assignments.

| Version | Theme |
| v1.1.0 | Task orchestration and durable execution |
| v1.2.0 | Thinking policy and effort-aware model routing |
| v1.3.0 | Executor routing and parallel orchestration |
| v1.4.0 | Artifact productivity, skills, progressive delivery and caching |
| v1.5.0 | Backend binding and scenario integration |

The MVP gate at v0.5.0 remains unchanged.

## 7.2 Unit definitions

### v1.1.0 — Orchestration

OR01 — Typed task and stage contracts. Predecessors: B02, BA02. Define TaskEnvelope, TaskStage, dependencies, task state, artifact contracts, deadlines, verification requirements and human gates.

OR02 — Durable task DAG scheduler. Predecessors: OR01, MY01, U19.2. Implement scheduling inside UserRuntimeDO, including ready-node selection, dependency checks, task ordering, checkpointing, resumption and failure isolation.

OR03 — Retry, recovery and effect reconciliation. Predecessors: OR02, BA03.2, BK04. Implement separate transport retry and external-effect retry semantics. Persist idempotency identities and reconcile uncertain external effects before retry.

OR04 — Task progress and stage receipts. Predecessors: OR02, OR03. Emit stage, timing, intervention, cost and outcome receipts for every stage. Provide incremental progress and a final task receipt.

### v1.2.0 — Effort and model routing

ER01 — Five-level thinking-budget contract. Predecessors: BK10, BK04. Introduce the 8K/16K/64K/96K/128K budget schema, provider-effort compatibility and model-effective-effort reporting.

ER02 — Deterministic effort policy. Predecessors: ER01, OR01. Implement base task budgets, evidence/stakes/failure escalation, hard-work classification and the flash-tier Max rule.

MR01 — Task-specific benchmark and model registry adapter. Predecessors: BK10, ER01. Extend the existing registry consumer contract with benchmark identity, effort variant, model capability, modality and cost-profile fields.

MR02 — Model assignment and budget admission. Predecessors: MR01, ER02, BK04. Implement cheapest-qualified selection, route availability checks, conservative cost estimates, counter reservation and settlement.

### v1.3.0 — Executors and parallel orchestration

AR01 — Executor registry. Predecessors: OR02, BA02, PK01. Register main agent, subagent, browser agent, Python kernel, deterministic plugin and Decider as distinct executors with capability and authority boundaries.

AR02 — Parallel task lanes and claim leases. Predecessors: AR01, OR03. Implement task fan-out/fan-in, bounded lane concurrency, generation/fencing tokens, heartbeat and stale-claim reassignment.

AR03 — Ready frontier and bottleneck scheduler. Predecessors: AR02. Calculate ready units, blocked descendants, bottleneck priority, claim expiry and frontier_empty notifications. Eliminate silent lane idling.

AR04 — Independent artifact verification. Predecessors: AR02, OR04. Implement independent readback of repository trees and generated artifact manifests, hash checks, source-coverage verification and missing-artifact detection.

### v1.4.0 — Productivity and quality

SK01 — Skill vendor and provenance pipeline. Predecessors: TR01, PK01. Create immutable vendor manifests, license checks, upstream commit pins, NOTICE records, supply-chain audits and INORI assessment.

SK02 — Assignment artifact skill bundles. Predecessors: SK01, PK05, GW01. Integrate documents, slides, spreadsheets, research and existing study-page workflows behind common artifact contracts.

IM01 — Image generation broker and accounting. Predecessors: BK04, BK09.1, BK10. Implement the separate image port, BAZE image route capability, image usage receipts, budget reservation and settlement.

PD01 — Progressive delivery and quality gates. Predecessors: OR04, AR04, SK02. Implement first-usable-draft milestones, asynchronous refinement, revision comparison and mandatory quality gates.

CA01 — Semester precomputation and cache lifecycle. Predecessors: OR02, RAG-01, RAG-02. Implement tenant-scoped cache keys, source-revision invalidation, transcript/index reuse, house-format templates and preference projections.

### v1.5.0 — Backend and scenarios

BE01 — Durable Object and BrowserAuthEnv implementation. Predecessors: B02, BA02, OR02. Implement the four DO classes and the four BrowserAuthEnv ports. Add tenant binding, persistence, revocation and cross-tenant rejection.

BE02 — R2 vault and artifact commit/readback. Predecessors: BE01, U18, MY01. Bind the private R2 bucket, implement immutable object writes, content hashes, manifest publication, conditional readback and deletion.

BE03 — Gateway web serving. Predecessors: BE01, BE02. Connect the actual apps/web production build to Gateway static assets. Implement authenticated app routing, SPA fallback, API requests and asset revision handling.

BE04 — Deployment secrets and connection registration. Predecessors: BE01, BK01, BK04. Implement the service-secret inventory, trusted deployment registration, per-user credential storage and provider connection validation.

BE05 — Scenario integration acceptance. Predecessors: BE03, BE04, OR03, MR02, AR04, PD01, CA01. Run the eight canonical scenarios in §5 using real backend bindings where authorized, and deterministic fixtures elsewhere.

## 7.3 Supplement corrections to Rounds 1–3

The following changes are required when the Round 4 design lands.

| Existing document | Proposed correction |
| DESIGN.md §7.2 | Replace the fixed three-level effort-only table with the Round 4 task taxonomy and five-level effort policy. |
| DESIGN.md §7 | Clarify that the Decider, model router, executor router and effort router are separate components. |
| ARCHITECTURE.md §2 | Add orchestration modules inside Gateway/UserRuntimeDO; retain five Workers and four DO classes. |
| ARCHITECTURE.md §2.3 | Add task DAG state, claim generations, frontier signalling and subagent resource limits. |
| ARCHITECTURE.md §4 | Add task artifact receipts and progressive immutable revisions to the R2/SQLite commit protocol. |
| PER_USER_RSI_ADDENDUM.md | Explicitly exclude provider routing, effort budgets, benchmark thresholds, model selection and paid-counter policy from RSI promotion. |
| RAG_SUPPLEMENT.md | Add source-revision-aware cache invalidation and semester precomputation while preserving evidence and retrieval guarantees. |
| LIVE_VERIFICATION_PROTOCOL.md | Extend stage receipts to include task DAG, effort selection, executor, model route, first-draft latency and progressive-delivery events. |
| ROADMAP_VERSIONS.md | Regenerate the version ladder and graph from the updated units.json. |

These are proposed supersessions, not claims that the documents or implementation have already been updated.

---

# 8. Final acceptance matrix

| Requirement | Acceptance evidence |
| T1: all eleven task types | Registered task contract, pipeline, connections, retry semantics and human gate |
| T2: five thinking levels | Deterministic effort planner and model-effective-effort receipts |
| T2: flash Max rule | Hard-task fixture rejects non-Max flash execution |
| T2: budget integration | Reservation failure prevents dispatch; uncertain settlement remains accounted |
| T3: executor routing | Every task stage resolves to a permitted executor |
| T3: parallel execution | Fencing-token, concurrency and idempotency tests |
| T3: stall prevention | Critical-path alert and frontier-empty event readback |
| T3: independent verification | Dropped/missing artifact fixture detected after readback |
| T4: skill reuse | Licensed, pinned bundles with verified artifacts |
| T4: speed × quality | First draft delivered before optional refinements; mandatory gates remain enforced |
| T4: image generation | Actual BAZE image receipt reconciled with the paid counter |
| T4: semester caching | Repeated unchanged tasks reuse valid source artifacts; changed sources invalidate them |
| T5: onboarding | Tenant identity and provider/LMS connection readback |
| T5: weekly study | Seven-course partial-failure recovery and study-page production |
| T5: exam week | Multi-course fan-out and verified revision output |
| T5: deadline crunch | First draft plus asynchronous quality revision |
| T5: presentation | App, slides and reflection assembled and independently verified |
| T5: low budget | No overspend or silent quality downgrade |
| T5: contributor | Cross-tenant isolation demonstrated |
| T5: phone recording | Consent, server persistence, rolling transcript and final stitch |
| T6: roadmap | All units registered with predecessor and version checks |

---

# 9. Final design judgment

The most important architectural improvement in Round 4 is not the introduction of more agents. It is the introduction of a disciplined relationship between work, capacity, execution and proof.

A student asking for a bond bootstrap workbook should not receive the same execution strategy as a student asking for a one-line course-notice summary. A student preparing a five-work comparative essay should not have to wait for every optional formatting refinement before seeing a usable draft. A model that scores well on coding benchmarks should not automatically be assigned a Korean literary-analysis task. A subagent that claims it completed a file must not be trusted until another execution lane reads the file back. A task that runs out of budget must not quietly spend another user's resources or reduce mandatory verification.

The product should therefore behave as a student-oriented, evidence-driven orchestration system. Its intelligence is distributed across:
- A deterministic task graph.
- An effort-aware model-routing policy.
- A capability-constrained executor registry.
- Independent artifact verification.
- A versioned skill and knowledge ecosystem.
- A durable, recoverable backend.

The five-Worker architecture remains sufficient. The missing work is to bind its existing logical components to the implemented backend. Round 4's implementation priority should be OR01–OR04, ER01–ER02 and MR01–MR02, followed by AR01–AR04 and the productivity units. Without these, the student-facing artifact plugins will remain isolated capabilities rather than a coherent product. No implementation, deployment or acceptance test is claimed by this memo.

---

## 10. Source references

LMS-BOT primary sources
- DESIGN.md
- ARCHITECTURE.md
- PER_USER_RSI_ADDENDUM.md
- RAG_SUPPLEMENT.md
- LIVE_VERIFICATION_PROTOCOL.md
- BK10 model-routing PR #128

External technical references
- Artificial Analysis Intelligence Benchmarking methodology
- OpenAI reasoning controls
- Anthropic effort controls
- OpenRouter reasoning and provider routing
- LangGraph graph API
- LangGraph interrupts
- Cloudflare Durable Objects
- Cloudflare R2

My final implementation recommendation: land the orchestration and effort contracts before building additional assignment-specific agents. The existing BK10 work should be reconciled first, particularly its benchmark-effort compatibility and image-modality exclusion. This prevents the project from accumulating sophisticated executors on top of an incomplete routing and scheduling foundation.

[Harvest completed 2026-11-30 02:47 KST: chunks 2–9 (§3–§10) appended to the previously harvested chunk 1, completing ROUND4_DELTA.md. One known extraction gap: the §4.1 dual-path diagram's branches after "Delivered to student" were not visible in the page extraction and are marked in place.]
