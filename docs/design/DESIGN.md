---
type: Design
title: "LMS-BOT architecture"
description: "Design baseline defining the implementation contracts for LMS-BOT."
tags: [design, baseline]
x-lms-profile: "1"
x-lms-id: lms.design.core
x-lms-status: draft
---

# DESIGN.md — LMS-BOT architecture

**Status:** design baseline, 2026-11-29, Asia/Seoul. **Design authority:** Astra Pro. **Specification owner:** Muse. This document defines implementation contracts; it does not report an implementation, installation, paid execution, deployment, or repository change.

**Revised:** 2026-11-29, Muse audit revision — demo-posture trims (audit CUT/COMPRESS items) and reference supplements (§2.4, §3.1, §4.2, §7.1) applied. The original is preserved unchanged in `docs/design/original/`.

## 0. Working constitution and premises

These principles apply the owner's standing working instructions to this design. They are a reading framework for the decisions below; adopting this document does not amend repository `AGENTS.md` or bypass its **RSI** loop.

**Demo posture (Said, SPEC §6-0):** this product is a competition demo prototype, not a production service. Security and verification are calibrated to the demo path — the level at which the demonstrated flows genuinely run. Production hardening (threat defense, penetration-grade controls, exhaustive verification, full edge-case coverage) is out of scope; where the audit revision removed such machinery, the omission is marked as deliberate, not designed in. Costless hygiene is retained: credentials never enter code, logs, or the public repository.

| Principle | Reason | Consequence for a builder |
|---|---|---|
| **Intent over wording**, with the owner's exact terms retained | A short instruction can identify an outcome without specifying its data model | Preserve the term, put an **estimate of intent** beside any operational interpretation, and record what evidence would replace that estimate |
| **Every decision carries its reason** | A rule without a reason cannot be evaluated or improved | Read the local rationale or the decision register in §13 before implementation; record changes with reasons in `decisions.tsv` |
| Original evidence controls behavior | The product must reproduce the owner's measured workflow | A summary may locate a source; missing originals remain visibly blank in §1.2 and do not become invented login/media/page rules |
| Code owns authority; models propose content | Model output is not proof of identity, attendance, permission, or an affordable request | Keep authorization, source completeness, effect receipts, cost admission and publication validation in deterministic code |
| Preserve per-user boundaries and recoverable work | Server execution must not mix students or lose completed lecture work on restart | Bind every resource to a tenant, persist references before dispatch, and reconcile uncertain outcomes before another action |
| Name the **free/creative zones** and proceed within them | Reversible implementation choices should not consume the owner's attention | Use §0.2 defaults and change them with evidence; surface actual scope, spend or security-posture changes as owner questions |
| **Feedback means destructive innovation** | Keeping a weak structure can preserve the failure that caused the feedback | Replace the defective contract, migrate its callers, and remove the obsolete path; §12 records actual replacements and reasons |
| **Completion is judged by the reader** | A design is useful only if a builder can produce and check its result | Start with the named contract, input, output and failure state; report source gaps or observed results rather than claiming unavailable behavior works |

**Said premises:** Soongsil University only; server-side per-user isolation; Markdown vault + SQLite index; LangGraph execution core + LangChain abstraction; multiple Cloudflare Workers through MCP; GitHub → Cloudflare; the three named API providers; `low / medium / high`; enabled direct online attendance within the quiet course-automation surface; the agent drafts and the user submits; `ci` + `policy` are the merge gate; no Tier system. These are fixed by the current commission and SPEC §§6–6-1, 8. Their status does not depend on the design rationales below.

**Implied premises:** source evidence must survive transformation; retries must preserve completed work; private credentials/content cannot enter the public repository; concurrent builders need a single contract definition and ownership of shared edits. The supplied material describes a workflow, not a running service to which these documents have already been applied.

### 0.1 Exact owner terms and estimated readings

| Exact owner term | Working interpretation and its status | Why this reading / what would disconfirm it |
|---|---|---|
| **“1:1”** | **Inferred — estimate of intent:** each accepted transcript span has one primary material anchor; alternatives and unresolved spans remain visible | Locating the spoken lesson is useful even when a lecturer returns to a page. Original examples requiring one whole recording per one whole document, or a strict bijection, replace this interpretation; preserve “1:1” in the feature spec meanwhile |
| **“DeepSeek harness”** | **Inferred — estimate of intent:** a plugin-extensible harness direction; no implementation is attributed to that name | The commission names the concept but supplies no exact source/revision. A supplied reference can change the decomposition; until then its source field stays blank |
| **“Harness^2”** | Use the named `google-research/harness2` reference for its eight editable components and two recursion loops; §9 retains the name | The supplied spec identifies the source and intended reference role. It does not authorize importing its entire benchmark runner or changing model weights |
| **“Obsidian-like network graph”** | **Inferred — estimate of intent:** portable Markdown links plus an inspectable, provenance-bearing graph | The user chose Markdown + SQLite, not an Obsidian runtime dependency. Original examples requiring a particular Obsidian plugin interaction would refine the UI/export contract |
| **“Jev-style decision interface”** | `state + choice question → choice + rationale`, with deterministic validation and routing afterward | The commission specifies the interface. A requirement to call Jev itself would need verified embedding entitlement; the reference draft explicitly leaves that unresolved |
| **“MCP-based split into Cloudflare Workers”** | **Inferred — estimate of intent:** domain capabilities use private MCP endpoints across multiple Workers; ordinary page delivery and orchestration transport need not be model tools | This preserves the named split while keeping credentials and internal storage operations out of the tool surface. An owner requirement that every internal message use MCP would change the transport plan, not the product scope |

### 0.2 Free/creative zones and their boundaries

These are explicit areas of design discretion, not unassigned work. The named default is the current implementation choice; a builder may make a reversible substitution, record its reason and evidence, and keep moving within the stated boundary.

| Free/creative zone | Chosen default and reason | Boundary / evidence that warrants replacement |
|---|---|---|
| Language, UI framework, package layout | TypeScript + pnpm + Vite/React; one language shares contract definitions across Workers, Node and UI | Preserve pinned contracts and source-derived page rules. A failed runtime feasibility proof or existing compatible repository stack warrants another choice |
| Worker/module placement | Seven owners in §2.1, because keys, school access, media, scheduling and knowledge have different authority and workloads | Moving a pure transform is reversible. Combining trust boundaries, exposing a broker publicly or adding another host requires explicit security/deployment treatment |
| Collection cadence and throughput | Initial sync; daily during course correction; weekly reconciliation otherwise; manual refresh; three reads, one browser mutation and one media task per user | These are starting estimates, not measured SSU limits. Tune from complete-source observations, throttling and workload evidence within the authorized infrastructure ceiling |
| Highlight and graph presentation | Evidence-linked timestamp cards, source-opening graph nodes and replaceable emphasis/slide/exam heuristics | Color, layout and ranking are free; source anchors, raw evidence and the recovered study-page-builder requirements remain binding |
| App-auth implementation | The simplest working account/session separates tenant identity from a typed student number; passkey-backed identity is deferred beyond the demo | Library choice and UI are free. Any substitute must keep each session bound to exactly one tenant; weakening tenant isolation is owner-gated |
| Alignment and publication UX | Visible alternative anchors, explicit upload, exact-draft confirmation | These reversible defaults avoid hidden matches and accidental publication. Source evidence or explicit user behavior may replace them; no assignment submission path follows from page publication |
| Model candidates and routing tuning | Pinned capability-qualified IDs under §7, with task-based effort and metering | Candidates may change within authorized provider/data/cost/effort limits. Unknown IDs remain blank; a new data recipient, spend ceiling or effort increase needs the applicable authorization |
| Internal identifiers and test organization | Stable IDs, immutable revision references and boundary tests | Names/test files may change with callers together. Do not introduce a second contract definition, second scheduler or an unexplained permanent abstraction |

## 1. Authority, sources, and unresolved evidence

**Said** means the owner's current instruction or confirmed decision. **Implied** means a necessary consequence of that context. **Inferred** means a design choice made here. All proposed paths, interfaces, defaults, and component placements below are **Inferred**, unless explicitly marked otherwise. Important choices have disconfirmation conditions in §13.

The premises in §0 come from the current commission, owner addendum and supplied `SPEC_DRAFT_v2.md` §§1, 6, 6-1, 8 and `AGENTS.md`. **Observed** below means an artifact was actually read; it is not interchangeable with Said or Inferred. A technical reference establishes a documented capability, not a verified live LMS-BOT integration.

### 1.1 Source inventory

The six supplied files were read in the requested order. The live repository was inspected at commit [`0ef7d98e9d246bbee69594107572d397f778efc2`](https://github.com/tamnagenius123-web/LMS-BOT/tree/0ef7d98e9d246bbee69594107572d397f778efc2). It contained `AGENTS.md`, `decisions.tsv`, and `docs/REQUEST_TO_ASTRA.md`; no application, SpecKit setup, or CI configuration was present. The attached AGENTS file matches repository blob `193459b6b71afac6bb88f4bd051e76652cac3b99`.

| Source ID | Supplied file | Authority and use |
|---|---|---|
| S1 | `SPEC_DRAFT_v2.md` | Compiled requirements; current owner corrections outrank earlier text |
| S2 | `CONTEXT_MAP.md` | Source roles and locators; summaries are navigation, not substitutes |
| S3 | `WORKROOM_CI_PROCEDURE.md` | Transplant reference; original mechanics are reconciled in CI_PLAN |
| S4 | `plugin-and-routing.md` | Reference proposal only; disagreements are explicit in §12 |
| S5 | `subscription-auth.md` | Supplied provider verdict research; current commission fixes the product boundary |
| S6 | `AGENTS.md` | Existing work manual, pstack, invariants, and RSI amendment process |

The following original behavioral sources were **not available** at their named local paths or in the inspected LMS-BOT tree. The source-recovery unit must obtain them privately and produce sanitized fixtures. This limits claims about exact mechanics, not completion of this design.

| Required original | Details still source-dependent |
|---|---|
| `~/AGENTS.md` | Exact unified-login route/selectors, smartID completion signals, LearningX content-ID/CDN and Canvas attachment patterns |
| `~/workspace/scripts/lms_video_pipeline.sh` | Downloader options, audio conversion, STT chunking/stitching behavior |
| `~/workspace/custom-skills/study-page-builder/SKILL.md` | Complete page specification, dale-ui usage, progress and integrity rules |
| `~/memory/topics/school.md` | Measured timetable/course-ID bindings and attendance-correction context |

The supplied repository `AGENTS.md` is not the first file in that table. The original 13:15/13:27 conversation is also not reproduced in the packet; this commission supplies the current operative decisions. Do not invent routes, selectors, model IDs, or source passages to fill these gaps. Track role, locator, revision/hash, access status, and redaction in `docs/requirements/sources.lock.json`.

### 1.2 Visible blanks and the work they hold

`______` means **UNVERIFIED / not supplied**, not a suggested value. The source-recovery unit U00 records these blanks and proceeds with unrelated contracts and synthetic fixtures. Only the dependent behavior waits; no builder needs to ask which work can continue.

| Missing field | Value | Evidence required to fill it | Dependent work / visible result until filled |
|---|---|---|---|
| Unified-login origins/selectors, student-ID transform, smartID success probe | `______` | Original `~/AGENTS.md` + sanitized observed login flow | U20–21 live login remains `source_required`; use synthetic auth tests |
| Attendance action sequence and authoritative marker selector | `______` | Original `~/AGENTS.md` + `school.md` attendance-correction evidence | U33–34 real execution remains disabled; literal-marker contract tests proceed |
| LearningX content-ID/CDN rules, Canvas cookie/API/attachment route matrix | `______` | Original `~/AGENTS.md` + operation-specific sanitized response fixtures | U30/U32/U35 real collection/download route is disabled, not guessed |
| Downloader/audio/STT chunk, overlap and stitch options | `______` | Original `lms_video_pipeline.sh` and fixture output | U36–39 can implement contract scaffolding; cannot claim workflow equivalence |
| Study-page unit schema, dale-ui rules, progress/integrity procedures | `______` | Original `study-page-builder/SKILL.md` and its referenced assets | U49–51 generic draft plumbing may proceed; F5 source-fidelity acceptance stays open |
| Timetable/course-ID bindings and attendance-correction examples | `______` | Original `school.md`, sanitized to the needed facts | U29/U33–34 measured SSU acceptance remains open; no real student IDs are published |
| Specific “DeepSeek harness” source and revision | `______` | Owner-provided locator or identified original | Reference-dependent claims remain unverified; bundled harness design proceeds |
| Concrete model IDs, speech profile, supported settings and pricing revision | `______` | Current primary provider catalogs, original STT pipeline, conformance evidence | U22–28/U38 paid dispatch remains configuration-blocked |
| Infrastructure ceiling; per-user model/STT caps; media retention limits | `______` | Owner deployment authorization and user settings | Local/synthetic work proceeds; paid/live dispatch is held at admission |
| smartID interaction expiry and browser-idle limit | `______` | Original login workflow plus measured interaction/compute costs | U21 uses an explicit synthetic timeout; live takeover requires a configured, bounded expiry |

Every filled blank records the source hash/date, observed fact, resulting decision and its reason. Do not “resolve” a blank by copying this design's estimate into the source field.

> **Addendum revision (2026-11-29):** The speech row of this table is closed. The STT provider is `microsoft/mai-transcribe-2` via OpenRouter (owner decision, PR #34); the adapter is merged behind the speech gate (PR #38) with a live-call verification, and the chunk reserve bound is $0.01837 (list price $0.0167 + 10% headroom for whole-second billing) — U38 paid dispatch is no longer configuration-blocked on the provider. Separately, `ORIGINALS_FIELDS.md` now stands at **23 resolved / 9 blank**; any 21 resolved / 11 blank figures are superseded. See ADDENDA_SUPPLEMENT.md §0–§1.

## 2. Runtime and repository layout

**Inferred decision:** TypeScript monorepo, pnpm, Vite/React frontend, seven Workers, per-user Node execution containers, private R2 objects, and SQLite-backed Durable Objects. The shared language reduces contract duplication; the Node container gives browser/media processes and LangGraph one recoverable tenant execution host; Workers provide narrow service boundaries; private R2 holds large immutable content and SQLite holds transactional state/indexes. LangGraph runs inside the user's container; it does not depend on a complete LangChain installation fitting the Workers runtime. Cloudflare documents explicitly named containers controlled by Durable Objects, and object-private transactional SQLite [E1, E2]. U05–07 must prove this composition before its dependent implementation expands.

> **Addendum revision (2026-11-29):** The governing physical split is **five Workers** — gateway, collector, media, digest, study — per the landed addenda. The seven owners in §2.1 are the logical ownership map: the knowledge service (`lms-knowledge`) and the per-user container host are **deferred design items with no package in the repository**, and their ownership is aggregated into the gateway module meanwhile. The five skeleton Workers are deployed live on workers.dev at health scope (2026-11-29). See ADDENDA_SUPPLEMENT.md §3.

| Path | Responsibility |
|---|---|
| `src/contracts/` | Versioned schemas and generated types; only definition of cross-module contracts |
| `src/core/{scheduler,checkpoints,plugins,router,budget,authz}/` | Deterministic controls and portable policies |
| `src/runtime/` | Node LangGraph host, remote checkpoint saver, LangChain `BrokerChatModel`, fixed-command executor |
| `src/workers/{web,orchestrator,secrets,ssu,media,knowledge,models}/` | Worker entrypoints and service-owned behavior |
| `plugins/<id>/` | Manifest, graph factory, prompts, fixtures, domain transforms |
| `src/generated/plugin-registry.ts` | Build-generated static imports and registry digest |
| `harness/{system,guardrails,memory,tools,subagents,skills,scripts}/` | Versioned harness resources; plugin component lives in `plugins/` |
| `config/{models,routing,limits}.json` | Validated runtime policy, with no secrets |
| `config/ssu/observed-routes.json` | SSU-only source-derived route/operation allowlist |
| `tests/{unit,contracts,runtime,replay,smoke}/` | Deterministic verification suites |
| `cloudflare.config.ts` | Cloudflare application/resource configuration; exact CLI version locked at bootstrap |

The repository has no existing Wrangler configuration. Use the current Cloudflare CLI (`cf`) for this new project, following the current new-project guidance, and validate its actual commands and package versions in the feasibility unit [E14]. The image-management reference also shows Wrangler syntax; U05/U55a must prove that the chosen CLI can express the required named images, service bindings and migrations. If it cannot, replace the CLI/config choice with a supported pinned toolchain and record that reason; do not maintain two competing deployment configurations. Tool choice is a free/creative zone, not a request to the owner.

### 2.1 Worker ownership

| Worker | Owns | Representative internal MCP operations |
|---|---|---|
| `lms-web` | Static UI, application sessions, BFF, authorized job/event and takeover views | Calls orchestrator; it is not a public universal MCP proxy |
| `lms-orchestrator` | Admission, schedules, leases, retries, budget reservations, checkpoints; `UserRuntimeDO` and its container | `runs.start`, `runs.resume`, `runs.cancel`, `runs.get`, `checkpoints.*`, `budget.*` |
| `lms-secrets` | All credential/session ciphertext and key versions in `UserSecretDO`; narrow credential/session leases | Broker-only `credentials.store`, `credentials.revoke`, `credentials.leaseForOperation`, `sessions.leaseForOperation` |
| `lms-ssu` | SSU login plans, logical session state/probes and opaque session handles; Canvas/LearningX/u-Saint collection and attendance semantics | `ssu.fetchCourse`, `ssu.prepareBrowserStep`, `ssu.completeBrowserStep`, `ssu.attendanceStatus` |
| `lms-media` | Validated media plans, upload acceptance, audio/chunk/frame/STT contracts | `media.prepareTask`, `media.completeTask`, `media.transcribe` |
| `lms-knowledge` | R2 publication manifests, SQLite graph projection, calendar, pages and progress | `artifacts.read`, `artifacts.commit`, `graph.query`, `calendar.apply`, `pages.publish` |
| `lms-models` | Generation/STT provider transports, capability negotiation, pricing snapshots, usage receipts | `models.generate`, `models.transcribeAudio`, `models.capabilities` |

Only the orchestrator schedules jobs. SSU/media operations return quickly: a signed `ExecutionPlan` identifies a bundled command, input hashes, tenant/run, lease generation, operation ID and expiry. The runtime executes that command, then submits result references for verification. No arbitrary shell string is accepted. This prevents a synchronous Worker→container→same-Worker wait cycle and a second retry scheduler.

**Why these owners:** web owns application identity because it authenticates the student's session; orchestrator owns the run/budget admission transaction because concurrent work must share one decision point; secrets owns ciphertext because revocation and decryption must have one authority; SSU owns school semantics because only that broker can validate a school result; media owns large-file plans because byte/time limits differ from text; knowledge owns publication because notes, graph and progress must agree; models owns provider transports because settings, keys and charges must be recorded together. The worker count is a reversible design choice, not an owner-specified number.

```mermaid
flowchart TD
  UI["Web application"] --> O["Orchestrator and UserRuntimeDO"]
  O --> R["Per-user Node container"]
  R --> B["Authenticated MCP brokers"]
  B --> S["SSU and media"]
  B --> M["Models and secrets"]
  B --> K["Knowledge and R2 vault"]
  O --> C["Durable checkpoints and budgets"]
  K --> I["Per-user SQLite graph"]
```

A container never changes its tenant. Browser/media child processes share only that user's boundary. Container disk is temporary; restarts recover from durable references. Bundled plugins are trusted application code: a JavaScript manifest is not a hostile-code sandbox. Capability enforcement lives at the brokers, and third-party installation is excluded from release one.

### 2.2 MCP transport and access

Use version-pinned MCP Streamable HTTP at internal `/mcp` endpoints, carried over HTTP Service bindings. Container outbound interception routes broker calls through those bindings. This is our integration composition, to be proven by a transport contract test; MCP alone does not establish authorization [E3].

Every call carries `schemaVersion`, `releaseId`, `runId`, `callId`, `operationId`, `attemptId`, `operation`, `resourceRefs`, `payloadHash`, `idempotencyKey`, `runLeaseGeneration`, and `deadline`. The broker derives tenant identity from a short-lived execution grant issued by the orchestrator. Tenant strings in arguments confer no authority. The broker checks that the grant was issued by the orchestrator and that the referenced resources belong to the grant's tenant. Repeated identical `(tenant, operationId, attemptId, payloadHash)` calls return the stored receipt; reuse with a changed payload fails. `callId` traces a transport exchange and is not permission to create a second effect.

Only `lms-web` has ordinary public routes. No school cookie, provider key, secret decryption method, arbitrary SQL, arbitrary URL fetch, or arbitrary filesystem operation is exposed as a plugin tool. Resource links are tenant-checked handles, not reusable credentials. Binary transfer uses scoped upload/download handles rather than JSON-encoded video.

Out of demo scope: a denied-egress / intercept installation-and-verification regime is penetration-grade hardening, and calls already leave the container only through the brokers and fixed commands above, so no separate egress regime is designed in. One hygiene rule stays: never forward a school cookie to a newly encountered CDN by default.

### 2.3 Builder contract for broker results

Define base contracts in `src/contracts/{artifacts,provenance,execution,fault}.ts` (U08), plugin contracts in `plugin.ts` (U09), grants in `capability.ts` (U10), model contracts in `provider.ts` (U22), and speech contracts in `speech.ts` (U22a), before their service consumers. Names may change in the free/creative zone, but there must be one authoritative schema for each boundary. Every MCP domain operation has an input schema, capability, resource-ownership check, idempotency behavior and output schema recorded in its service contract. The method tables in §2.1 name the starting surface; adding a method requires those same fields.

Return either `{ok: true, value, receiptRef}` or `{ok: false, fault: {code, retryable, evidenceRefs, partialOutputRefs, retryAt?}}`. A receipt records the operation/attempt, payload hash, authenticated tenant, release, outcome and any usage/effect references, with no credentials. Standard fault codes include `source_required`, `configuration_required`, `speech_provider_required`, `reauth_required`, `permission_denied`, `stale_lease`, `waiting_budget`, `source_unavailable`, `invalid_output`, and `outcome_unknown`. The orchestrator maps faults to run transitions; a broker never schedules its own retry. A source/configuration gap detected before admission returns the relevant fault without creating a pretend running job. A mid-run fault preserves successful artifacts.

**Entry condition:** contract schema and a synthetic request/response fixture exist. **Output:** validated result or an explicit fault, plus receipt. **Completion evidence:** one smoke fixture per broker reads back the expected state and returns the named artifact revision; the secrets and SSU brokers additionally cover another tenant's reference case. This closes the boundary without requiring a live credential or invented source route.

<!-- supplement: REFERENCE_SUPPLEMENT §2, added in Muse audit revision 2026-11-29 -->
### 2.4 Single action gateway

Every plugin execution passes one core gate before it runs: the gate checks the manifest permission (an enum check plus a SQLite audit record — no policy engine) and writes that record **before** dispatch; a refusal is recorded with its reason. The gateway binds the authenticated user to the task, and the same scope is re-verified between workers and storage, so an out-of-scope write is stopped at the tool boundary rather than in the UI. Takeover, approval-waiting, failure and resume states are surfaced to the frontend as they are. Even though the demo runs one real account, cross-tenant blocking is verified once with two synthetic users.

## 3. Plugin contract and registry

Use one bundled graph factory plus a declarative manifest per plugin. This keeps independently enabled behavior close to its prompts and fixtures while giving the scheduler a deterministic contract to validate. A plugin may consume multiple artifact types and emit several related outputs; forcing every graph to a single type conversion would distort lecture processing.

```ts
type ReasoningEffort = "low" | "medium" | "high";
type ComputePolicy =
  | { kind: "code" }
  | { kind: "stt"; profile: string }
  | { kind: "llm"; effort: ReasoningEffort; taskType: TaskType };

interface PluginManifest {
  id: string; version: string; contractVersion: string;
  inputs: ArtifactSchemaRef[]; outputs: ArtifactSchemaRef[];
  triggers: TriggerSpec[]; capabilities: Capability[];
  stages: Record<string, ComputePolicy>;
  retryPolicyRef: string; resourceLimitsRef: string;
}
interface PluginModule {
  manifest: PluginManifest;
  createGraph(ports: CorePorts): CompiledPluginGraph;
}
```

Types named above are defined once in `src/contracts/`; these signatures specify the boundary, not a claimed compilable implementation. `CorePorts` exposes artifacts, scoped tools, model requests, interruption and status reporting. It exposes neither database connections nor secrets. Permissions distinguish `read-source`, `write-internal`, `publish-study-page`, and `execute-attendance`. There is no submission capability.

**Discovery:** `scripts/plugins/build-registry.ts` scans source folders at build time, validates manifests, resolves static imports, rejects unknown schemas/capabilities and unbounded event cycles, then writes the generated registry and digest. Static imports make the exact shipped code reviewable and keep an on/off setting from becoming arbitrary code installation. `tools/list` advertises only registry-approved operations. Per-user enablement selects from this bundle; it cannot install code. Runs pin release, plugin version, schema and registry digest. With one container per tenant, release cutover is per tenant: paused runs resume from their checkpoints on the current image. A new image must not reinterpret an old checkpoint silently; if a checkpoint cannot be read by the current image, the run restarts from its retained inputs and effect receipts.

**Image retention (demo scope):** pin one image per deployment; a paused run resumes from its checkpoint on the current image. The multi-release named-image retention protocol and the old-image cold-restart proof are out of demo scope — the demo runs one presenter on a single release, and retention across a fleet of releases is a production requirement, not a demo one.

### 3.1 Included plugins

| Plugin | Main contract | Trigger / compute |
|---|---|---|
| `timetable-sync` | SSU timetable → `Timetable`, `CourseBinding` | Scheduled/manual; code |
| `lms-watch` | One course → body-bearing `RawItem`, `CollectionSnapshot` | Scheduled/manual; code; bounded fanout by core |
| `attendance` | Video/course → `AttendanceStatus`, optionally `AttendanceAttempt` | Event/manual/schedule; code; separate enabled execution capability |
| `video-ingest` | Video item → `MediaBundle` | Event/manual; code |
| `transcribe` | Online/offline audio → `Transcript` | Event/manual; STT |
| `video-highlights` | Transcript + media → `HighlightSet` | Event/manual; medium selection, code capture |
| `notice-digest` | Notice/assignment bodies → `NoticeDigest`, `CalendarCandidate` | Event; low classification, medium extraction |
| `lecture-announcement-detect` | Transcript + notice snapshot → `LectureNoticeComparison` | Event; medium |
| `offline-mapping` | Transcript + material anchors → `MappingResult` | Upload/manual; high |
| `study-page-builder` | Selected evidence bundle → `StudyPageDraft` | Manual/event; high |
| `assignment-draft` | Assignment + sources → `AssignmentDraft` | Explicit request; high; user submits independently |
| `qa-chat` | User input + retrieved evidence → answer or typed task request | Chat; low by default |

A zero-plugin core can authenticate, persist and manage jobs. Collection requires `lms-watch`. Plugins never invoke other plugins directly: committed artifact events cause the scheduler to create dependent runs, so cancellation, retries, concurrency and paid admission keep one owner. Deduplicate an event trigger by `(tenant, plugin version, trigger version, input revision set)`; a repeated commit notification cannot start the same work again. A graph may iterate internally with an explicit bound, but an artifact event must not trigger an unbounded self-producing cycle.

<!-- supplement: REFERENCE_SUPPLEMENT §3, added in Muse audit revision 2026-11-29 -->
**Per-course collection completion contract.** A collection round fixes its target course set at start. Each course returns one of collected / awaiting-auth / failed, and at round end the per-course results are reconciled against the round's `CollectionSnapshot`: a partial failure is never reported as full success, and a missing course is not a pass. Retries cover only the failed courses, and item ID + revision dedup prevents double ingestion. Concurrency is a deterministic worker pool with per-source caps; no LLM planner decides collection completion.

## 4. Core artifact schemas and knowledge graph

Every artifact envelope contains `schemaVersion`, `tenantId`, stable `artifactId`, immutable `revisionId`, `kind`, `courseKey?`, `weekKey?`, `observedAt`, `sourceOccurredAt?`, `contentHash`, `producer` (release/plugin/run/model receipt), `inputRefs[]`, `evidenceRefs[]`, and `state`. References identify an exact revision; a mutable latest-pointer is not a citation. Original time wording is retained alongside UTC and the `Asia/Seoul` interpretation.

| Artifact | Required payload / invariant |
|---|---|
| `Timetable`, `CourseBinding` | Term, section, meeting occurrences, original identifiers, LMS match state; duplicate titles never imply identity |
| `RawItem` | Source item ID, reported modification time, fetched body/hash, attachments, type and fetch status; body absent means pending interpretation |
| `CollectionSnapshot` | Course, scope/time window, pagination completion, discovered IDs, body-fetch coverage, failures and captured-at time |
| `MediaBundle` | Original video/audio hashes, duration, codecs, extraction revision and segment index; partial files cannot be complete |
| `Transcript` | Raw segments with start/end offsets, audio revision, STT receipt and separate correction proposals |
| `HighlightSet` | Each frame hash, media time, transcript-span reference and selection reason |
| `NoticeDigest`, `CalendarCandidate` | Source spans, event kind, date expression, resolved/candidate time, confidence and conflict state |
| `CalendarEvent` | Stable semantic event key, exact occurrence, source revisions, confirmed/proposed/cancelled/superseded state |
| `LectureNoticeComparison` | Utterance anchor, compared snapshot, matches, `matched`, `video_only_as_of`, or `comparison_pending` |
| `MappingResult` | Transcript span, material edition/page/block anchors, candidates, primary anchor or unresolved state; speech/material attribution |
| `StudyPageDraft`, `AssignmentDraft` | Content and source map, generation revision, integrity results; publishing approval references the exact page hash |
| `AttendanceStatus`, `AttendanceAttempt` | Literal observed marker and time, source evidence, opt-in version, attempt state and authoritative post-action observation |

Graph nodes cover courses, weeks, items, lectures, transcript spans, material blocks, concepts, events and pages. Edges include `belongs_to`, `derived_from`, `supports`, `aligns_with`, `announces`, `supersedes`, and `links_to`. Each edge records its source and whether it was observed, inferred or confirmed. A model-proposed concept link is visibly inferred.

### 4.1 Storage and publication

The **credential vault** and **Markdown knowledge vault** are different services. Secrets never enter notes. R2 is private. Logical exported paths are `vault/<term>/<course>/<kind>/<artifact-id>.md`; media and raw sources are linked objects. Markdown frontmatter contains IDs/revisions/provenance; links use stable artifact IDs. This provides an Obsidian-like portable note network without introducing a second graph database.

`UserKnowledgeDO` holds SQLite tables `artifacts`, `revisions`, `nodes`, `edges`, `evidence_refs`, `calendar_events`, `page_progress`, `index_state`, and FTS. SQL is parameterized; tenant identity is already fixed by object routing. Index tables are rebuildable from vault objects/manifests. Runtime jobs, credential records and budget balances are separate operational stores and cannot be reconstructed from Markdown.

Publication: write immutable body/media objects and a manifest naming its parent revision, then advance the authoritative vault-head pointer to that manifest. **Commit occurs at successful head advancement**, not when a manifest object is uploaded. The SQLite projection is rebuildable from vault objects/manifests; a crash or lost response is reconciled by hash and idempotency against the current head, and readers see `indexing` while the projection trails the committed head. A candidate that never reaches the head is never published. Export progress records through their own durable snapshots.

R2 and SQLite are **not one transaction**; the head-pointer rule above is the reconciliation contract. Unknown write outcomes are reconciled by hash and idempotency, never assumed absent. R2's documented strong consistency and conditional operations support this protocol; the protocol itself is our design [E5]. A crash-point test matrix for every publication stage is exhaustive verification and out of demo scope.

<!-- supplement: REFERENCE_SUPPLEMENT §1, added in Muse audit revision 2026-11-29 -->
### 4.2 Provenance states, evidence packs, and per-source sync state

**Information states.** Every artifact and derived claim carries one of three provenance states — `original` (the captured source as-is), `derived` (produced by a code or model transformation), or `user-confirmed` — alongside the edge-level observed/inferred/confirmed marks above. Derived content never presents itself as original.

**Scoped evidence packs.** Retrieval for `qa-chat` and study-page production assembles an evidence pack scoped by course and week. A pack is traceable end to end: a calendar candidate traces back through its source spans to video timecodes and the exact notice revisions it came from. A claim that cannot be traced to pack members is not presented as sourced.

**Per-source sync state.** `lms-watch` keeps explicit per-source sync state — a cursor, a seen-ID dedup set, and a daily budget — and `CollectionSnapshot` names the cursor and the seen-ID set as fields. What counts as new (diff judgment) and where cost caps bite are therefore structural properties of the sync state, not model judgment calls. Storage stays the confirmed Markdown vault + SQLite; no external memory engine or vector database is introduced.

## 5. Durable scheduling and recovery

`UserRuntimeDO` owns `runs`, `leases`, `schedules`, `dispatch_outbox`, `effect_receipts`, `checkpoints`, `pending_writes`, `interrupts`, `budget_reservations`, and sanitized audit events. Commit admission plus immutable input references and dispatch outbox **before** calling LangGraph. An admission with no checkpoint can restart from its original input; it is not lost just because the first node never checkpointed.

Run states are `queued`, `running`, `waiting_user`, `waiting_budget`, `retry_wait`, `succeeded`, `partial`, `failed`, and `cancelled`. One run lease scoped to `(tenantId, runId)` guards handoff and recovery; it is not tenant-global, because simultaneous course runs must not invalidate one another. Refresh and browser work check the same run lease rather than separate fencing generations. Effect dispatch validates the run lease. At-least-once wakeups, alarms and delivery do not imply exactly-once external actions. One schedule table and the next-due alarm support multiple per-user schedules because the object must service more than one course reminder/sync deadline.

The orchestrator is the sole state-transition writer: admission creates `queued`; a granted run lease creates `running`; verified interrupt/budget conditions create the corresponding wait state; an explicitly authorized wakeup returns it to `queued`; retry policy creates `retry_wait`; validated completion produces `succeeded` or `partial`; exhausted failure produces `failed`; cancellation produces `cancelled`. `partial` is terminal and names successful outputs and failed units. Retrying a failed part creates a new linked run referencing retained outputs, not an in-place rewrite of history. Reject stale/terminal transition requests.

The DO-backed LangGraph saver implements the pinned `BaseCheckpointSaver` contract, including `put`, `putWrites`, `getTuple`, and `list`; preserve pending fanout writes and checkpoint namespaces [E6]. Checkpoints hold references and serializable state, never cookies, provider keys or browser/file handles. An interrupted graph resumes with a validated resume command; a crashed graph resumes pending work. These are distinct from submitting new input.

Each logical effect carries an idempotency key over `(tenant, operation, source revision, intent version)` and a payload hash; a transport retransmission returns the stored receipt and never creates another dispatch. For an unknown outcome — attendance, publication, or model billing — read back the authoritative state before any new attempt; only an explicit new attempt under the retry policy may dispatch again. This prevents a network retry from duplicating an action or disguising a second charge. Cancellation revokes the lease, prevents new paid requests/effects and stops child processes, while settling already-incurred costs and preserving completed artifacts.

Persist a checkpoint before releasing compute for `waiting_budget`. For `waiting_user`, keep the interactive browser only until the configured takeover expiry; then stop the process and retain the paused run and durable references. Resume restores only still-valid session material, probes authentication again and creates a new takeover when required. Retaining a checkpoint/image identifier is not a promise that an idle browser stays alive indefinitely. Exact timeouts remain blank in §1.2 until bounded settings are supplied and tested.

Initial **Inferred tuning**, stored in configuration: up to three concurrent course reads per user (enough to demonstrate parallel collection without an unmeasured large fanout), one mutating browser/attendance operation per user (shared interactive state must not race), one heavy media task per user (bounds simultaneous CPU/disk use), and origin-wide backoff when throttled (many tenants must not amplify a source throttle). These are free/creative zone defaults, not measurements. Establish measured limits in the feasibility unit. A course failure yields partial sync with individual errors; it never erases successful courses or becomes an empty-success response.

## 6. SSU credentials, sessions, and takeover

### 6.1 Credential boundary

The application identity is distinct from the SSU identity. **Inferred choice:** for the competition, use explicit application onboarding with the simplest working account/session, because typed student numbers do not authenticate ownership and the service needs a stable tenant before storing school secrets. Passkey-backed identity is deferred beyond the demo; at demo level the isolation requirement is that every application session is bound to exactly one tenant. `lms-web` owns identity/session records in a SQLite-backed `UserIdentityDO`; application identity is established before accepting school credentials. Broker access uses an HttpOnly, Secure application session with CSRF/origin validation for writes. The exact auth library is a free/creative zone. Successful SSU verification binds the school identity to the application tenant.

Store one candidate SSU identity credential plus separate `lms` and `usaint` session records. Shared login credentials are an **Inferred convenience**, not proof that their sessions or MFA are interchangeable. `UserSecretDO` stores authenticated-encryption ciphertext, nonce and key version; associated data binds tenant, credential ID, service and version. A service-held wrapping key is configured outside Git. Generation and STT keys decrypt only for `lms-models`; a school password reaches only the fixed login process under an operation-specific lease. No unrestricted `decrypt` MCP operation exists.

Replacing or removing a credential overwrites its ciphertext and invalidates its sessions, so an old browser/model grant cannot outlive the user's revocation. A key-rotation protocol is production machinery and out of demo scope. All cookies and necessary browser-storage ciphertext live in `UserSecretDO`, partitioned by actual domain/path and service; SSU owns only handles, validity observations and refresh coordination. SSU may resolve a handle only for the authorized source operation; the fixed login/browser process receives the minimum temporary session material for that operation. This single ciphertext authority prevents divergent key rotation and revocation stores. Strip authentication headers, URL tokens, cookies, login captures and keys from traces. Debug evidence uses synthetic/redacted data because live login state would defeat the vault boundary.

### 6.2 Session-first access

**Inferred login-plan shape from SPEC F1 and CONTEXT_MAP #3; unverified against the missing original workflow:** **SSU LMS/u-Saint → integrated login → student-ID identity → smartID interaction when required → authenticated verification of each target service**. The supplied map names these concepts; it does not supply an observed end-to-end trace. Exact origins, selectors, service differences and success probes come from the recovered originals, not guessed Canvas defaults.

For every collection run: obtain a service-scoped session lease → probe validity → use observed session-cookie/API access → fetch all required bodies → use a scoped browser fallback only for unsupported portions. Session-cookie access is an observed-deployment strategy to verify, not a guarantee of the public Canvas API. Canvas documents token/OAuth authentication separately [E7]; do not invent a developer key or substitute a browser cookie as a bearer token.

Recognize authentication redirects, a `200` login page, `401`, and authorization-denied `403` distinctly, because only some failures are repaired by authentication. One refresh lock per tenant/service prevents a login storm. A failed login or expired session becomes visible `reauth_required`; repeated password submission stops after the bounded login policy. The initial default is one automated login attempt per detected expiry, then takeover or an explicit retry; this is an inferred conservative bound until the original flow is recovered, not a claim about SSU's lockout settings.

Canvas operations cover courses, assignments, announcements/discussion bodies, modules and files where verified available. Follow pagination links to completion and preserve snapshot scope [E8]. For changed candidates use `(source item ID, modification version)` plus body hash; a timestamp-less item gets a content revision. Treat same-title edits, pagination loss, missing bodies and changed source revisions explicitly. Material redirects are origin-checked and hashed. Course joins use term/section/observed IDs; ambiguous matches require resolution.

### 6.3 smartID interruption

Prepare an idempotent takeover record in a node preceding the interruption. Then interrupt with `{takeoverId, reason, expiresAt}`. The user operates the **same server browser session** through a restricted authenticated screen/input bridge. Never expose raw CDP, a shell, or a broad remote desktop.

The takeover is bound to the application session and expires. On return, the broker independently probes authenticated LMS/u-Saint state before resuming. A UI message saying “finished” is not authentication proof. LangGraph re-executes the interrupted node, so pre-interrupt side effects must be idempotent or separated [E9]. If the container dies, invalidate the old bridge and renew the interaction visibly while preserving the paused run.

### 6.4 Attendance and submission

Checking and reminders need only read access. The scheduler emits deduplicated in-service reminders for configured attendance/deadline windows and records whether each reminder was shown or acknowledged. Execution requires a stored opt-in scoped to course/term/action, with version, expiry and revocation. Immediately before dispatch, verify that opt-in, session, current status and lease. Execute the measured online attendance interaction, then read the literal authoritative `출석` status. Progress percentage, downloaded video, or an HTTP success cannot substitute. Unknown outcomes are reconciled before another attempt.

Place this capability under course automation settings and course status, with visible enablement and history. Do not use it as hero copy or a headline demo claim. Assignment and exam drafts offer export/copy and the original submission link. There is **no submission executor**, including after an approval prompt.

## 7. Provider abstraction, routing, and cost

> **Supplement — 2026-11-30 (addition to §7, from the Astra Round 4 design delta):** Four components that this section's earlier text sometimes runs together are separate, and Round 4 keeps them separate. The **Decider** chooses only among predefined options for genuinely ambiguous bounded questions; it does not select models, executors or effort levels. The **model router** is the BK10 registry policy (`packages/contracts/src/model-routing.ts`): deterministic assignment of the cheapest priced model clearing the tier bar, with the owner's chat defaults pinned. The **executor router** assigns each task stage to a permitted executor type (main agent, subagent lane, browser agent, Python kernel, deterministic plugin, Decider) under the capability boundaries of Round 4 §3.2. The **effort router** sets the thinking budget for a stage under the effort policy (Round 4 units ER01/ER02). A change to one component is not a change to the others, and none of them may bypass the paid counter or the draft-only boundary. Source: `docs/design/astra-round4-original/ROUND4_DELTA.md` §§0.2, 3.1, 7.3; audit checks 1 and 10.

### 7.1 One model interface

```ts
interface ModelRequest {
  taskType: TaskType;
  reasoningEffort: ReasoningEffort;
  messages: ModelMessage[];
  capabilities: ModelCapability[];
  outputSchemaRef?: string;
  maxOutputTokens: number;
  authorizationRef: string;
  idempotencyKey: string;
}
interface ModelResult {
  output: ValidatedModelOutput;
  provider: "openai" | "anthropic" | "openrouter";
  modelId: string;
  requestedEffort: ReasoningEffort;
  effectiveSettings: Record<string, JsonValue>;
  usage: UsageReceipt;
  costReceiptRef: string;
}
interface ModelPort {
  generate(request: ModelRequest): Promise<ModelResult>;
}
```

`BrokerChatModel` gives LangChain chains this interface without exposing keys. The models Worker performs provider-specific HTTP adaptation. `config/models.json` pins exact IDs, supported capabilities/effort mappings, pricing version, approved provider routes and fallback order. Implementation must populate it from current catalogs and run conformance fixtures; an unresolved model ID is a configuration error, not an implicit `latest` selection.

OpenAI uses the supported `reasoning.effort`; Anthropic uses its model-specific supported effort/thinking settings; OpenRouter uses explicit model and reasoning settings with required-parameter/provider restrictions. Effort and model identity are separate: OpenRouter is not simply “choose a more expensive model.” Unsupported settings fail visibly rather than being dropped. Current primary docs confirm model-dependent controls [E10–E12]. Record requested and effective settings for each call.

Only configured API keys are candidates. A missing key is a visible connection state. An optional future official OpenAI Sign in with ChatGPT integration needs its own registered feature and eligibility verification. There is no generic subscription slot or Anthropic subscription relay.

<!-- supplement: REFERENCE_SUPPLEMENT §5, added in Muse audit revision 2026-11-29 -->
**Unevaluated provider candidate — Soongsil BAZE gateway.** The school gateway (a model catalog plus the actual Jev decision endpoint, already used in the owner's workshop) is registered as an optional adapter candidate behind the same `ModelPort`/`DecisionPort` abstraction. Whether the gateway's personal key and credits may be embedded in a product is unverified, so the candidate is unevaluated and the default route (D02) does not change; if embedding is confirmed, the gateway swaps in through one adapter.

Speech is a separate `SpeechPort.transcribe(audioRef, profile, languageHints)` contract, implemented through `models.transcribeAudio`. Media owns chunking and stitching; the models broker owns authenticated STT dispatch and usage. A generation adapter does not imply speech support. Reconcile `speechProfiles` against the original pipeline and verified provider capabilities; a missing compatible speech credential yields `speech_provider_required`. Do not silently send recordings to an unconfigured service. Offline uploads can use this path without an online-video connection.

### 7.2 Routing table

> **Supplement — 2026-11-30 (supersedes the Compute/effort column of the routing table below, from the Astra Round 5 design delta):** The three effort labels used in this table (low / medium / high) are superseded by the computable five-level effort policy of Round 5 T0 (delta §1.5), the policy basis of the registered ER01/ER02 units. Levels and budgets: Low 8K (ordinal 0), Medium 16K (1), High 64K (2), XHigh 96K (3), Max 128K (4); the budget is the requested reasoning allowance, not a promise that a provider exposes an identical token control. Base level B(t) by task type: Collection Low; Transcription Low / STT-only; Notice and calendar extraction Medium; Study-page generation High; Essay drafting High; Presentation building High; Problem-set solving High; Spreadsheet modelling High; Professor-email drafting Medium; Recording/rolling transcription Low / STT-only; Live verification High. A stage may carry a different level from its parent task, and deterministic stages acquire no paid reasoning call merely because the parent is High. The selected level is **L = min(4, max(0, B(t) + D + S + R + E + F))**, where D is the difficulty adjustment (hard, independently evidenced: +1; unresolved: block if critical, otherwise +1), S the stakes adjustment (high: +1), R the reversibility adjustment (externally consequential: +1), E the evidence adjustment (partial but usable: +1; material conflict: +1, applied once per stage, not per conflicting source; missing-critical: block), and F the verified-failure adjustment (one substantive failure: +1; two or more: +2 — a transient network failure, authentication expiry, rate limit, cancellation or provider outage is not a substantive failure).
>
> A stage is hard when at least one criterion is independently established: its task-specific capability requirement exceeds the standard tier; its benchmark/evaluation contract identifies it as a hard case; it requires high-stakes numerical or formal verification; two substantive reasoning/verification attempts have failed; or a required cross-source reconciliation exceeds the registered standard complexity threshold (the numeric threshold is recorded in ER02's policy revision, never selected by the model during execution). **Flash rule: hard ∧ flash ⇒ L = Max** — if the flash model does not support Max it is excluded, and no lower effort is accepted as a substitute. Escalation follows newly verified signals; de-escalation is asymmetric — a successful verification does not lower the current stage, a retry returns to base only when the previous failure was non-substantive, a later task instance may step down only after two independently successful ordinary runs with no unresolved regression, a model's assertion of confidence cannot lower effort, and deadline pressure never lowers required effort. After selection, admission resolves BK10 candidates, task-capability evidence (MR03) and effort-variant eligibility (MR04), estimates exposure (MR05), and requests a BK04 reservation; dispatch happens only after the reservation succeeds, and an unreservable level leaves the stage `waiting_budget` rather than silently reducing effort. Every dispatch records an EffortExecutionReceipt, and `providerEffectiveEffortObserved=false` is an honest state when the provider does not report effective effort. The table below is retained unchanged as the historical record; where its labels and this policy disagree, this policy governs. Source: `docs/design/astra-round5-original/ROUND5_DELTA.md` §1.5; Round 5 `AUDIT.md` check 2 (the Round 4 audit's held §7.2 replacement is discharged in substance by T0).

| Task/stage | Route | Compute/effort | Why / authority |
|---|---|---|---|
| Normal chat and short factual retrieval | Known chat operation | low | **Said** owner example; avoid adding a routing call when the operation is known |
| Unknown free-text intent classification | Choice interface once | low | **Inferred:** bounded option choice should not consume study-production effort |
| Notice type/urgency classification | Named rule | low | **Inferred:** a narrow label decision with evidence retained |
| Notice summary, deadlines, cancellations | Named rule + date validator | medium | **Inferred:** reconcile body context and dates; validation still owns exact event identity |
| Video highlight selection | Named rule after code candidate extraction | medium | **Inferred:** combine emphasis and slide evidence after reducing the search space |
| Lecture-only notice detection/comparison | Named rule + snapshot gate | medium | **Inferred:** semantic matching needs judgment; completeness remains a code condition |
| Transcript/material alignment | Named rule | high | **Inferred:** cross-source alignment and suspected errors require detailed comparison |
| Study-page production | Named rule | high | **Said** owner example; source synthesis is central to the review product |
| Assignment draft | Explicit typed task | high | **Inferred:** sustained course-grounded drafting; effort grants no submission authority |
| Timetable irregular-input parsing assist | Named exception; validate against source | low | **Inferred:** parse only the irregular fragment; ordinary timetable handling stays code |
| Session, pagination, diff, attendance marker, persistence | Code | No effort field | **Said/Implied:** these are deterministic guarantees, so inventing a reasoning level is unnecessary |
| Audio transcription | STT profile | No reasoning-effort field; metered separately | **Inferred:** speech models have different capabilities and billing from text reasoning |

Typed plugin stages route without a classifier call. Length changes chunking and context requirements, not automatic permission to increase effort. Require explicit deterministic evidence before a route override; store rule ID and revision.

For untyped input, `DecisionPort.choose({state, question:{type:"choice", choices}})` returns `{choiceId, rationale}`. State is a minimal sanitized task description; choices are an allowed set such as chat, summarize, study-page, material-map, assignment-draft, clarify. The core maps the selected choice to the table and validates permissions/budget. The model cannot invent an operation, authorize a write, or assign itself a new effort. Invalid/ambiguous output leads to one bounded same-effort repair or clarification, never a high-effort catch-all. The rationale is a short decision explanation, not stored hidden reasoning. Jev compatibility is the interface pattern; the school gateway is not a release dependency.

> **Addendum revision (2026-11-29):** This choice interface is implemented by the component named **Decider** at `packages/core/src/decider.ts`, with the OpenAI Terra tier (`gpt-6.1-terra`) behind the injected `DecisionPort`. The interface shape above is unchanged; the BAZE gateway remains an unevaluated candidate behind the same port. See BROWSER_AGENT_DESIGN_ADDENDUM.md and ADDENDA_SUPPLEMENT.md §8.

> **Correction (2026-11-29, later the same day):** the Terra-backend reading in the note above was superseded at 20:17 KST. The Decider's backend is Perplexity **`perplexity/pplx-decider-v1.3`** via the OpenRouter Decisions API; Terra remains a general model route only, and no chat-model route may be presented as the Decider. See DECIDER_SKILL.md §0 and the decisions.tsv row of 2026-11-29 20:17 KST.

### 7.3 Fallback and escalation

Retry transient rate/availability errors with bounded backoff; then consider only pre-authorized candidates at the **same requested effort**, with required capabilities and acceptable data policy. Re-price before each attempt. Disable uncontrolled provider/model fallback inside OpenRouter; explicit routes must remain inside the same policy envelope. Do not retry invalid credentials as ordinary availability failures.

A schema/evidence failure permits a bounded same-effort correction. Further failure creates an explicit escalation proposal: current/new effort, reason, new maximum cost and affected output. Execute it only within a previously granted effort/cost ceiling or after the user grants that specific increase. Notify and record before dispatch. Failure never silently increases effort, tokens, provider authority or spend. At high, return a visible failed/partial result with preserved artifacts.

### 7.4 Hard budget admission

**Inferred decision on §6-2:** enforce a hard daily cap because parallel workers, retries and fallback can all spend before an after-the-fact notification is read. Before each classifier, generation, retry, fallback or STT dispatch, check the user's daily cap against a per-user usage counter in `UserRuntimeDO`: dispatch only while recorded usage plus the request's conservative maximum stays within the cap, and settle the actual usage afterward. This decides the enforcement mechanism; it does not invent or authorize the amount of money the user will spend.

> **Addendum revision (2026-11-29):** The canonical paid counter is the merged **`SqlitePaidCounter` in `packages/providers`** (B02.6). The "per-user usage counter in `UserRuntimeDO`" wording above is superseded at the path level: UserRuntimeDO pins and references the counter at execution time; it does not own a separate counter. The single-counter semantics (serialized admission; an unknown outcome keeps the full bound against the cap) are unchanged. See ADDENDA_SUPPLEMENT.md §4.

A request whose price is unavailable, or whose billing outcome is uncertain, counts against the cap until its actual usage is known; if the cap cannot be evaluated, the run waits as `waiting_budget` rather than spending on an estimated zero. Record overruns and stop new spending if actual charges exceed the estimate. Reservation ledgers, integer currency-unit accounting, local-day buckets and rollover reconciliation are production billing machinery and out of demo scope.

Onboarding requires the user's API/STT cap before paid execution; there is no borrowed budget from another project. Cloudflare storage/container costs use a separate owner infrastructure ceiling plus maximum media duration, byte size, parallelism and retention. Policy values and metering are visible in settings and audit records.

## 8. F3–F5 behavior and fidelity

**Video review:** retain original video, extracted audio, raw transcript and timestamp index as one revision-linked bundle. The source pipeline defines downloading, chunking and stitching. Fixed commands validate input types/duration and write complete outputs before publication. Highlight selection uses emphasis, slide transitions, exams and announcement candidates as replaceable inferred heuristics; deterministic checks bind every frame to its lecture, timestamp and transcript span.

**Calendar:** model output produces a candidate first. Code validates local time, source anchors, course and occurrence; unambiguous candidates can update the internal calendar under the user's sync setting. Ambiguous dates/conflicts remain proposals. Cancellation applies to an exact meeting occurrence and preserves the original timetable; edited notices supersede prior event revisions. A generated summary cannot overrule a contradictory source body.

**Video-only announcements:** compare against a complete, scoped, timestamped announcement snapshot. The tag means “not found in that captured set as of this time,” not universal absence. Failed pagination/body fetch yields `comparison_pending`. A later written announcement reconciles the earlier tag and event instead of creating a duplicate.

**Offline alignment:** start with mobile/browser file upload plus course/meeting selection. **Inferred decision:** explicit upload gives an observable association and avoids assuming background/mobile permissions; automatic upload remains a free/creative zone if source evidence calls for it. Preserve audio and raw STT. **Owner term: “1:1.” Estimated intent:** the reader can inspect the correspondence between a lecture span and the material being taught. **Proposed implementation:** one accepted primary anchor per transcript span, alternatives and `unmapped` states, and repeated spans pointing to the same page when the lecturer returns to it. This is an estimate, not a redefinition of “1:1.” A forced match would conceal genuine gaps; original examples requiring a different mapping unit replace this choice. Keep lecturer speech, material-derived explanation, proposed STT corrections and suspected textbook typos separate so each claim remains attributable.

**Study pages:** generate at high effort from selected, revision-pinned evidence. The recovered study-page-builder skill supplies the page schema; this design does not invent a substitute. Run its integrity checks plus link/source-attribution checks, then publish the exact user-confirmed draft hash. Confirmation is an **Inferred default** from SPEC §3's reported manual workflow, pending the actual skill: it lets the user judge the generated review page. Hash binding prevents approval of one draft from authorizing a later edit. Persist progress by user/page revision/stable unit ID and migrate progress only where units retain identity, so a changed section is not marked studied without evidence. Render a graph view whose nodes open the actual source or study unit. Frontend styling remains subordinate to the source skill.

## 9. Harness^2 and the RSI boundary

The owner selected **“Harness^2”** (`google-research/harness2`, also styled Harness² by the reference) as a reference. Its upstream description distinguishes task-level Propose–Probe–Compose from accumulation of evidence-supported improvement lessons, with fixed model weights [E13]. Adapt the pattern without importing its benchmark runner as a production dependency, because our unit of improvement is a versioned LMS workflow and its evidence rather than that research benchmark.

| Editable component | LMS-BOT location and scope |
|---|---|
| System prompt | `harness/system/`; context policy and task framing |
| Guardrails | `harness/guardrails/` for advisory guidance; hard controls remain broker code |
| Memory | `harness/memory/`; evidence retrieval and lesson-selection policy |
| Tool guidance | `harness/tools/`; descriptions and usage examples |
| Subagents | `harness/subagents/`; bounded role/parallelism declarations |
| Skills | `harness/skills/`; source-derived workflows |
| Scripts | `harness/scripts/`; fixed tested command definitions |
| Plugins | `plugins/`; versioned bundled graph modules |

Task loop: propose a bounded bundle edit → probe against the same synthetic/replay inputs with fixed model/config → compare behavioral evidence → compose a candidate. Probes cannot repeat live attendance, authenticate accounts, submit work, increase authority or spend outside an assigned experiment budget. Deterministic acceptance fixtures supplement the reference's behavioral comparisons; do not equate an LLM preference with a proof of fidelity.

Improvement loop: record candidate/adopted bundle hashes, observations and rejected alternatives in an append-only lesson ledger. Adoption is a normal tested PR. Only repeated repo-wide lessons that pass AGENTS' three first-principle tests enter its RSI amendment procedure. Security/domain invariant changes retain the owner confirmation required by AGENTS. Runtime refinement cannot weaken cost, tenancy, secret, submission or approval enforcement.

“DeepSeek harness” has no specific version/source in this packet. It informs the owner's extensibility direction, not a claim that an uninspected implementation was transplanted. The other projects in CONTEXT_MAP remain optional references, not extra requirements.

## 10. GitHub → Cloudflare release flow

1. Feature PR: deterministic `ci` and structural `policy`, tested SHA/selection receipt and ledger row. CI_PLAN defines bootstrap and main protection.
2. Main push: run the entire registered deterministic suite and build one immutable release manifest containing Git SHA, contract versions, registry digest, container image digest and Worker bundle digests.
3. A trusted deployment workflow consumes the successful **push-to-main** run and verifies repository, workflow identity, SHA, attempt and artifacts. PR code never receives production credentials. Deployment authorization is separate from merge; once the owner authorizes continuous deployment, do not add a per-release reviewer gate.
4. Demo scope: no staging deployment and no pre-approved SSU smoke gate — a staging environment and release-approval gates are production launch governance. Deploy from main and run local synthetic checks (two-user isolation, MCP negotiation, durable recovery, artifact readback); live SSU verification follows the owner's own established workflow path.
5. Apply backward-compatible storage expansions, deploy provider/domain services, then orchestrator/container, then web, because consumers must not invoke a new contract before its provider exists. Paused runs resume from their checkpoints on the current image (§3). Provision initial service bindings as an idempotent resource graph; cyclic bindings are resource creation, not permission for synchronous call cycles.
6. Publish a release-available record only after all seven health/version checks and readbacks pass. Each tenant switches its active image at cutover; paused runs resume from checkpoints (§3). Independent Worker git deployments must not activate incompatible mixtures, because deployment of one bundle does not prove the seven-service application is compatible.
7. On failure, stop activation/new dispatch and restore the prior compatible Worker/container release. Code rollback does not undo data migrations. Demo-period migrations are expand-only; with no production data, no separately reviewed forward-repair/backup plan is required.

> **Addendum revision (2026-11-29):** In step 6 above, "all seven health/version checks" reads as **five** — the physical Workers that exist (see the §2 addendum note). See ADDENDA_SUPPLEMENT.md §3.

Retain sanitized traces keyed by tenant-pseudonym/run/call, duration, source revision, model usage, failure category and release. Keep prompts/source bodies out of ordinary logs. User-facing states include reauthentication, partial sync, indexing, pending comparison and budget wait; none is silently converted to success.

## 11. Acceptance boundaries

The build plan must demonstrate: tenant A cannot retrieve tenant B's artifacts/session/budget; interrupted takeover resumes verified identity; complete body-bearing multi-course sync survives one-course failure; media timestamps survive chunking; progress without `출석` is not attendance; enabled attendance reads back the real marker; incomplete crawls cannot claim video-only notices; ambiguous alignment/date candidates remain unresolved; exact approved study drafts publish with durable progress; retry/fallback concurrency respects the daily cap; submission capability is absent.

Deterministic fixture tests demonstrate those contracts. They do not by themselves establish current SSU selectors, every professor's announcement semantics, or live provider/Cloudflare availability. Separate synthetic/local-runtime, staging and authorized live observations in every report.

## 12. Explicit departures from the reference draft

The first column describes what S4 actually says or omits. An omission is not attributed to the author as an affirmative claim. These replacements apply **“Feedback means destructive innovation”**: adopt the stronger contract and remove the contradictory route, rather than leaving both paths available.

| Reference proposal or omission | Replacement | Reason / evidence required |
|---|---|---|
| Runtime folder discovery (§1.3) | Build-time bundled registry and immutable run version | The deployed module set must be reproducible; validate manifest/import digest in U09 |
| Core collects with zero plugins (§0) while collection has a plugin (§1.6) | Core persists/authenticates; `lms-watch` owns collection | One implementation owns collection; zero-plugin fixture must make no source calls |
| One artifact-type transformation per plugin (§1.1) | One independently enabled graph with multiple declared inputs/outputs | Lecture review consumes transcript and media together; the contract should reflect its actual inputs |
| `default_tier` includes no-model values; classifier lies outside levels (§§1.2, 3.4) | `ComputePolicy` discriminates code/STT/LLM; LLM uses exactly three effort values | Avoid a hidden fourth level and meter the classifier; schema rejects unsupported effort values |
| OpenRouter level primarily mapped to model size (§2.2) | Model, supported effort, capabilities and cost are separate fields | A model choice alone does not prove settings support; adapter conformance checks effective settings |
| Two failures or “properly again” automatically promote (§3.3) | Bounded same-effort correction, then authorized escalation proposal | Failure text is not spending permission; concurrent budget/attempt tests must prevent silent escalation |
| Generic subscription adapter reservation (§2.4) | Remove the slot; API routes now, separately registered OpenAI option later | The current confirmed provider verdict supersedes the draft's pending investigation |
| `calendar-write` labelled external; `assignment-draft` labelled `needs-approval` for a draft file (§§1.2, 1.6) | Explicit internal publication capabilities; no submission capability | The calendar is in-service and approval of a draft must not imply an executable submission route; the draft already says it does not submit |
| Attendance plugin list covers checking (§1.6) | Add scoped enabled execution, revocation and post-action reconciliation | Later owner correction expressly includes direct execution; readback must prove the literal marker |
| Publication confirmation lacks a revision-binding contract (§1.6) | Approval binds the exact draft revision/hash | A changed draft must not inherit an earlier approval; stale-approval fixture rejects it |
| Video comparison lacks completeness/as-of semantics (§1.6) | Complete captured snapshot + `video_only_as_of` or `comparison_pending` | Partial collection cannot establish absence; failed-page fixture must withhold the tag |

**Replacements to this design's earlier formation:** two stores ambiguously owning sessions become one ciphertext authority; generic “retry” becomes distinct transport and effect attempts; manifest existence becomes head-reachable publication; retaining an old digest becomes one pinned image per deployment, with paused runs resuming from checkpoints. Each removes a concrete ambiguity that would otherwise let builders implement incompatible behavior. These are design corrections, not claims that an implementation was repaired.

## 13. Inferences, disconfirmation, and remaining inputs

All rows are **Inferred decisions**, not newly attributed owner requirements. Their default is adopted for planning; no response is needed for reversible work.

| ID / decision | Why this choice | What would disconfirm or change it |
|---|---|---|
| D01 Bundled plugins for v1 — SPEC §6-2 resolved | Supports extensibility without introducing untrusted tenant-installed code into the credential-bearing runtime | An explicit arbitrary-install requirement changes scope/security and requires a separate hostile-code boundary before activation |
| D02 Generic low-effort choice model — §6-2 resolved | Preserves the requested Jev-style interface without depending on unverified gateway product rights | Verified Jev embedding entitlement and measured reliability/cost justify a provider adapter |
| D03 Hard daily admission cap — §6-2 resolved | Parallel dispatch can outrun notification; an admission check against the usage counter prevents simultaneous oversubscription | An explicitly authorized cost-policy change; the numeric ceiling still needs the payer's setting |
| D04 Node Containers + DO/R2 | Browser/media subprocesses need an execution host; durable state belongs outside its temporary disk | Target account/runtime tests fail, SSU access is blocked, or measured workload exceeds permitted resources; resolve before dependent live implementation |
| D05 Shared SSU identity, separate sessions | The compiled spec infers common integrated login, while service sessions still have independent scope/expiry | Originals or live probes show separate credentials/MFA; split the credential references without adding a multi-school abstraction |
| D06 Timetable cadence in §0.2 | Timetables usually change less than announcements; allow manual refresh and reconciliation without an unmeasured polling load | The actual workflow or observed changes show missed updates; tune in configuration |
| D07 One primary material anchor per span — estimate for “1:1” | Shows a checkable correspondence without concealing unmatched speech or repeated material | Original examples establish another unit/cardinality; replace the mapping contract and its consumers together |
| D08 Confirm study-page publication | SPEC §3 reports manual checking; exact-hash confirmation makes that check meaningful | Recovered original skill or later owner instruction establishes automatic publication |
| D09 Explicit upload first | Provides a concrete course/meeting association without assuming background-upload permissions | Source evidence establishes automatic upload as necessary; implement it as an explicit feature within the allowed data boundary |
| D10 Simple app identity (passkey deferred) | Establishes tenant ownership before accepting school secrets without treating student-ID text as authentication | A stronger method such as passkeys can be adopted later without changing the tenant-binding contract |
| D11 One ciphertext authority | Session revocation, key rotation and access control should not disagree across stores | A measured need for a separate store with a fully specified equivalent revocation/encryption contract |
| D12 One pinned image per deployment, per-tenant cutover | Keeps paused jobs restartable from their checkpoints while other tenants adopt a release | Checkpoint readback fails on the current image; restart affected runs from their retained inputs |
| D13 Markdown manifests + SQLite projection | Satisfies the chosen portable knowledge store while giving queries transactional indexes | Rebuild/crash tests cannot preserve committed history; repair the publication protocol, not silently replace the owner's chosen store |
| D14 Task routing table | Avoids paid classification for known tasks and reserves deep synthesis for source comparison/production | Repeatable evidence shows a route misses its acceptance target; alter its rule within authorized cost/effort limits |

### 13.1 Owner-gated inputs, with recommendations

These are explicit questions for the point at which the named action becomes necessary; they do not block contract work, source recovery, synthetic tests or this design delivery.

| Owner question | Recommendation and reason | Until answered |
|---|---|---|
| Which Cloudflare account/environment may this service use, and what infrastructure spend ceiling is authorized? | Use isolated staging first, with bounded compute/media/storage settings; this lets the runtime proof establish costs before production | No paid provisioning or production deployment is claimed or authorized by these documents |
| What per-user daily model/STT amount is authorized? | The payer sets a visible hard cap at onboarding; classify/retry/transcribe against the same usage counter | Paid dispatch waits; fixture execution remains available |
| Which private channel and test account are authorized for the original workflow artifacts and later SSU live verification? | Supply only the necessary originals privately and produce sanitized public fixtures; never paste passwords or cookies into a document | Keep §1.2 blanks and live-source acceptance open, while unrelated implementation proceeds |

**Owner answers (2026-11-29, recorded in SPEC §6-8/§6-9):** (1) Cloudflare account/environment — the owner's own account; the service is not a production system yet, so test-level provisioning is sufficient. (2) Per-user daily model/STT amount — a test-scale cap of **US$5 per user per day** (set by Muse under the owner's delegation; adjustable). (3) Private channel and test account for the original workflow artifacts — arranged by Muse: original fields are supplied via `docs/design/ORIGINALS_FIELDS.md`, regression fixtures are synthetic, and any live-account regression uses only the owner's own account through vault-held credentials, never committed. **Test execution:** tests run on the owner's OpenAI API key (held in the vault) with the **Terra** model tier, which the owner judges sufficient for testing; the daily cap above is spent from that key's credit.

> **Addendum revision (2026-11-29):** The US$5/user/day cap's scope now also covers **voice (GPT-Live) usage and RSI evaluation spend**, in addition to model and STT spend. The amount is unchanged, and all covered spend draws on the same single counter. See ADDENDA_SUPPLEMENT.md §4.

The plugin-distribution, Jev and cost-enforcement questions from SPEC §6-2 are answered by D01–D03. Reopen only on their stated disconfirming evidence or an actual owner change; do not repeatedly ask for already confirmed scope/provider decisions.

## 14. Primary technical references

Source files S1–S6 and the pinned repository above support owner/project facts. External pages below were consulted for technical constraints on 2026-11-29; they do not prove a live LMS-BOT implementation. Pin dependencies and retain observed API contracts at implementation time.

- **E1:** [Cloudflare named container routing](https://developers.cloudflare.com/containers/configuration/scaling-and-routing/) and [container architecture](https://developers.cloudflare.com/containers/concepts/architecture/).
- **E2:** [SQLite-backed Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
- **E3:** [HTTP Service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/http/) and [MCP transports](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
- **E4:** [Container outbound traffic and intercepts](https://developers.cloudflare.com/containers/configuration/outbound-traffic/).
- **E5:** [R2 consistency and conditional operations](https://developers.cloudflare.com/r2/reference/consistency/).
- **E6:** [LangGraph checkpointers](https://docs.langchain.com/oss/javascript/langgraph/checkpointers).
- **E7:** [Canvas OAuth2 overview](https://developerdocs.instructure.com/services/canvas/oauth2/file.oauth).
- **E8:** [Canvas pagination](https://developerdocs.instructure.com/services/canvas/basics/file.pagination).
- **E9:** [LangGraph interrupts](https://docs.langchain.com/oss/javascript/langgraph/interrupts).
- **E10:** [OpenAI reasoning controls](https://developers.openai.com/api/docs/guides/reasoning).
- **E11:** [Anthropic effort controls](https://platform.claude.com/docs/en/build-with-claude/effort).
- **E12:** [OpenRouter reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) and [provider routing](https://openrouter.ai/docs/guides/routing/provider-selection).
- **E13:** [Harness² README](https://github.com/google-research/harness2).
- **E14:** [Cloudflare CLI for coding agents](https://developers.cloudflare.com/cf/agents/).
- **E15:** [Cloudflare named image management](https://developers.cloudflare.com/containers/guides/image-management/) and [Durable Object Container API](https://developers.cloudflare.com/containers/api/durable-object-container/). These document the primitives.
