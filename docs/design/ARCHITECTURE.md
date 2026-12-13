---
type: Architecture
title: "LMS-BOT demo implementation architecture"
description: "Implementation architecture for the demo: five Workers, gateway, Markdown vault and SQLite index."
tags: [architecture, baseline]
x-lms-profile: "1"
x-lms-id: lms.design.architecture
x-lms-status: draft
x-lms-relations:
  - {kind: implements, target: lms.design.core}
---

# ARCHITECTURE.md — LMS-BOT demo implementation architecture

**Status:** implementation architecture, 2026-11-29, Asia/Seoul. The revised baselines govern. This document describes the system to build; it does not claim that Workers, R2, a live school session, or a paid provider integration have been deployed. The separately verified snippet package exercises selected contracts locally.

> **Errata (2026-11-29):** (1) The paid counter's canonical implementation is `SqlitePaidCounter` in **`packages/providers`** (B02.6) — its placement under `packages/vault/src/` in the table below is superseded at the path level (ADDENDA_SUPPLEMENT §4). (2) The US$5/user/day ceiling in §0 covers **voice (GPT-Live) usage and RSI evaluation spend** in addition to model/STT (decisions.tsv 2026-11-29 19:55 KST; ADDENDA_SUPPLEMENT §4). The amount and the single-counter semantics are unchanged.

## 0. Constitution and premises

**[Said]** This is the competition demo prototype in SPEC §6-0. Implement the selected demo path, on the owner's Cloudflare account, through GitHub, with five Workers. Keep per-user server execution, LangGraph + LangChain, a Markdown vault and SQLite index, the API-key provider ports, and the US$5/user/day combined model/STT ceiling. Tests use the owner's vault-held OpenAI key and the owner's exact term **“Terra tier.”** Here that term identifies the test model profile; the reasoning controls remain only `low`, `medium`, and `high`. The merge rule is `ci` green + `policy` green + clean merge. [S1–S5]

**[Implied]** A demonstration must preserve the distinctions the owner learned manually: a title is not a fetched body; a completed HTTP request is not an authenticated school response; an inferred summary is not an original; and a successful course cannot hide a missing course. Sources and completed work must survive a retry. [S2, S6]

**[Inferred—estimate of intent]** The selected chain is a bounded working demonstration of the product, not a completion claim for F1–F5. One lecture, one notice/calendar update and one study page are enough to demonstrate the handoffs. Screenshot selection, offline `1:1` alignment, video-only comparison, attendance execution and the full chat/drafting experience remain backlog work. Their product requirements are preserved.

| Principle | Decision and reason |
|---|---|
| Contracts before code | Put every boundary type in `packages/contracts/`; parallel builders need one definition to compile against. |
| Deterministic controls | Code owns tenant scope, permissions, source identity, completion, prices and state. Models produce bounded proposals because they cannot supply those guarantees. |
| One action gateway | Await the SQLite audit before executing a plugin; record denial too. A UI check cannot protect an internal tool call. |
| One scheduler and one paid counter | A user's `UserRuntimeDO` owns run transitions and the combined ceiling; separate workers must not independently spend the same remaining balance. |
| Preserve evidence | Reference immutable revisions, course/week scope and source anchors; derived text must remain inspectable. |
| Demo-sized recovery | Keep completed artifacts, a current-image checkpoint and effect receipts. Multi-release retention and exhaustive crash verification stay outside this slice. |
| Reasons accompany choices | Explicit free zones and disconfirmation conditions below make the design replaceable without changing owner requirements. |

**Free/creative zones:** helper names, component presentation, bounded pool sizes, the lightweight app-session library, source adapters behind the existing ports, and prompt wording. Chosen starting limits are three concurrent course reads, one interactive browser operation, one heavy media task and one paid request per user. These are tuning estimates, not measurements. New data recipients, a higher spending ceiling, broader scope or weakened secret handling are not free zones.

## 1. Authority and the current scaffold

Precedence is the current commission and latest owner decisions → revised baselines → their referenced source artifacts → these reversible implementation choices. Older documents in `docs/design/original/` are historical comparison material. A stale paragraph inside a revised baseline does not override its explicit demo correction or a later owner decision.

The repository was read at [`a170f8ee0c2983418f7ea265c433d651e18e0775`](https://github.com/tamnagenius123-web/LMS-BOT/tree/a170f8ee0c2983418f7ea265c433d651e18e0775). The five Worker directories, four package directories, `apps/web`, `ci`, `tests`, and `.specify/specs` exist as a scaffold. Application source, package configuration and executable CI have not been established there. This architecture adds implementation beneath those folders; it does not create a second `src/workers` tree. [S5]

| Conflicting/stale detail | Governing reading and reason |
|---|---|
| Revised DESIGN still lists seven deployed owners | The latest request says five Workers and the repo has five. Merge the old web/orchestrator/secrets/knowledge/models owners into named gateway modules; do not delete their responsibilities. |
| The long unit ledger still mentions reservations, image retention and broad prerequisites | Apply its explicit §1.2 demo subset and DESIGN's local out-of-scope notes. Otherwise the revision would not actually reduce the work. |
| Earlier blank tables say the pipeline/page conventions are missing | The newly supplied `ORIGINALS_FIELDS.md` resolves many of them. Use those extracted fields and retain only its actual blanks; do not claim to have inspected the private originals themselves. |
| Browser progress in one source versus server progress in `school.md` | SQLite is authoritative; browser storage is a display cache. This matches the confirmed server-backed product and revised `page_progress` owner. |
| Production §5.2 describes a generated roadmap data file | SPEC §6-7 explicitly makes the data file canonical. Seed it from the ledger once; generate the graph from it thereafter. |

The product's agent framework is **LangGraph**, not a new Cloudflare framework. Cloudflare provides the hosting primitives. The owner's Harness^2 and “DeepSeek harness” direction informs later extensibility; it does not require a second runtime, an online self-modifying agent or the post-demo RSI engine.

## 2. Five deployments, four packages and one frontend

### 2.1 Worker responsibility map

| Worker / path | Owns in the demo | Representative internal operations | State/access |
|---|---|---|---|
| `lms-bot-gateway` — `workers/gateway/src/` | Public BFF, app session, action gate, run admission, scheduler, secret broker, knowledge broker and paid model/speech broker | `runs.start/get/resume/cancel`, `artifacts.read/commit`, `pages.publish/progress`, `models.generate/transcribe` | Hosts four per-user DO classes; sole R2 and credential-vault access; binds the four private Workers |
| `lms-bot-collector` — `workers/collector/src/` | SSU/u-Saint session probes, timetable/course binding, Canvas/LearningX body-bearing reads, source discovery | `collector.timetable`, `collector.listPage`, `collector.readBody`, `collector.probeSession` | Opaque session handles and scoped requests only; no stored school password or cookie jar |
| `lms-bot-media` — `workers/media/src/` | Video resolution, fixed download/audio/chunk plans, result validation, stitching | `media.resolve`, `media.prepare`, `media.complete`, `media.stitch` | Returns references/plans; does not run ffmpeg inside a normal Worker request or own a scheduler |
| `lms-bot-digest` — `workers/digest/src/` | Notice summaries, date candidates and deterministic calendar transforms | `digest.propose`, `digest.validateCalendar` | Uses supplied course/week evidence; sends commits through the gateway knowledge port |
| `lms-bot-study` — `workers/study/src/` | Study outline/unit/final transforms, integrity checks and exact-draft publication requests | `study.outline`, `study.unit`, `study.assemble`, `study.validate` | No direct R2 write or key access; final page commit and progress remain gateway-owned |

**Reason for aggregation:** a deployment boundary is not required for every logical owner. Five deployables satisfy the current scaffold while package/module boundaries preserve secret, scheduling and storage authority. The gateway is trusted application code; grouping modules there is not a claim of hostile-plugin sandboxing.

### 2.2 Repository paths and import direction

The retrieval design fits the five Worker deployments. The gateway owns the proposed RetrievalPort and scoped catalog reads. EmbeddingPort and optional RerankPort sit behind its provider boundary. The initial shared admission contract lives in `packages/contracts/src/retrieval.ts`. Worker bindings and provider adapters are separate roadmap units.

| Path | Contents / import rule |
|---|---|
| `packages/contracts/src/{artifacts,plugin,gateway,collection,model,speech,domain}.ts` | Portable data/port types; no Worker implementation, filesystem or secret resolution. |
| `packages/core/src/{action-gateway,action-graph,collection,plugin-registry,roadmap}.ts` | Deterministic dispatch/collection; LangGraph composition; bundled discovery; pure roadmap state functions. |
| `packages/core/src/runtime/` | Node entrypoint, fixed commands, checkpoint client and browser control. Runtime modules are not bundled into private Worker endpoints. |
| `packages/providers/src/` | OpenAI/Anthropic/OpenRouter transports behind `ModelPort`/`SpeechPort`, `DecisionPort`, LangChain bridge and pricing/routing configuration. Only the OpenAI Terra transport is supplied in this snippet slice. |
| `packages/vault/src/` | Distinct credential and knowledge modules, SQL adapters, R2 commit/index logic, progress, `SqliteAudit`, `SqlitePaidCounter`. It exposes scoped operations, not general decryption or SQL to a plugin. |
| `plugins/lms-watch/src/` | Manifest and collection implementation; other selected plugins follow the same shape only as their unit starts. |
| `apps/web/src/` | Claude's React/Vite UI, built into gateway static assets; it is not a sixth deployment. |
| `workers/<name>/src/index.ts` | HTTP/MCP boundary validation and port wiring; Workers call each other over bindings, not implementation imports. |
| `ci/{affected,policy}/`, `.github/workflows/`, `roadmap/` | CI selection/structure, trusted deployment, roadmap data/schema/view. Runtime never reads GitHub roadmap state as permission. |

Use public package entrypoints as the workspace develops. The snippet package uses explicit relative ESM imports to compile independently before a monorepo export map exists. That is a copyable bootstrap choice, not a second contract source. Keep `.specify/specs/<001–005>/` as the feature-plan home; paths left under plain `specs/` in the older ledger are not another active specification tree.

### 2.3 Durable Objects and the Node container

All four DO classes are exported by `gateway`; four classes do not mean four additional Workers.

| Class | Keyed by | Minimum persisted content |
|---|---|---|
| `UserIdentityDO` | Application tenant | Demo application identity/session, origin/CSRF state, school-binding observation. Keep it distinct from school credentials. |
| `UserRuntimeDO` | Application tenant | Runs, schedule/alarm, one run lease per active run, pending dispatch/effect receipts, checkpoint/pending-write records, action audit, one paid counter. It controls that tenant's Node container. |
| `UserSecretDO` | Application tenant | Encrypted credentials/provider keys and separate LMS/Canvas/u-Saint session jars; nonce/service/record version, revocation state. |
| `UserKnowledgeDO` | Application tenant | Artifact/revision and graph projection, per-source cursor/seen revisions/request budget, calendar, page progress, index head and FTS. |

Choose deterministic names from an internal tenant identifier, never an email or school ID. Bind identity before accepting credentials. A verified app session resolves the DO names; a client-supplied tenant does not select a different user's objects. A two-synthetic-user rejection test is part of the demo, not an exhaustive penetration test.

The runtime image contains Node, LangGraph/LangChain, the bundled plugins, browser support, curl/yt-dlp and ffmpeg/ffprobe. Container disk is scratch. A restart reconstructs inputs from persisted artifact references; browser handles and filesystem handles never enter a checkpoint. **A container never changes tenants.** Use one image per deployment, not an image-retention service.

> **Supplement — 2026-11-30 (addition to §2.3, from the Astra Round 4 design delta; claim/frontier vocabulary from the tracker commission, adopted by owner decision D19):** The `UserRuntimeDO` also persists the per-tenant task DAG state for the orchestration units (OR01–OR04): task/stage records, claim generations, frontier signalling and subagent resource limits. Claim discipline adopts the tracker commission's vocabulary, specialized to this per-user runtime: WorkItem states (Unclaimed · Ready · Assigned · Claimed · Working · Blocked · NeedsHelp · UnderReview · BlockedSource · Done) and Claim states (Offered · Active · Working · Stalled · AwaitingContact · Released · Transferred · Completed · Expired). A claim is fenced by a monotonic assignment epoch — a stale epoch cannot write; a released pair cannot be re-assigned immediately (pair re-assignment ban, 2-hour cooldown); a claim whose wake-mode heartbeat goes stale is demoted to `Stalled`. Claim state is a computed graph state, not a stored assertion. The ready frontier is prioritised by Algorithm A's lexicographic tuple (the tracker audit's substitution for Round 4's B=D×W×A formula, adopted in decision D19). Subagent lanes run under per-stage resource limits set by the effort/executor routers and hold no independent spend or state authority: their effects commit through the same DO lease and paid counter as the parent run. Source: `docs/design/astra-round4-original/ROUND4_DELTA.md` §§3.4, 7.3 and its audit (landing plan, §7.3 disposition table — the DAG-state part filed with PR #333's §2/§4 notes; the frontier/claim wording was held for the tracker vocabulary, which has since landed); tracker commission answer and audit §9; decision D19 (approved 2026-11-30).

### 2.4 MCP and asynchronous work

Only the gateway has a public application route. The private Workers expose version-pinned **MCP Streamable HTTP** at `/mcp` through Cloudflare HTTP Service bindings. The Node broker client reaches those bindings through the gateway's container-egress handler. Implement the actual MCP initialize/version/tool negotiation with the SDK; a handwritten JSON envelope with an `operation` field is not an MCP implementation.

The trusted broker context binds tenant, user, run, operation, plugin, allowed capability and expiry. Worker entrypoints validate that context and resource ownership; storage validates again. Raw passwords/cookies/provider keys are resolved only inside the broker for the specific authorized operation. A scoped browser process may receive the needed temporary school session; it cannot retrieve every stored credential. Keep the actual school domains/cookie matrix source-driven.

The single action gateway admits each plugin from the bundled registry and commits its allow/deny audit first. Internal port calls continue that authorized scope; they cannot create a new capability. Auth context and a prior collection snapshot are loaded by trusted entrypoints, not accepted as artifact bytes from browser JSON. Per-user enablement selects bundled modules; it does not install code.

Long media/browser operations return a fixed `ExecutionPlan` with input references and a command ID, then a later completion with output references. The Worker does not wait for a container that must call the same waiting Worker. Persist run admission and pending dispatch before waking the container; return HTTP 202 to the browser. The scheduler alone changes run state. Collector/media/digest/study return results; none starts its own retry loop or alarm scheduler.

**Out of scope here:** denied-egress enforcement as a separate hardening project, hostile third-party plugin isolation, detailed resource fencing generations, key rotation, passkeys and multi-region release coordination. Tenant checks, encrypted secrets, fixed commands and audit remain because the demo already depends on them.

> **Supplement — 2026-11-30 (addition to §2, from the Astra Round 4 design delta):** Round 4 adds orchestration modules inside the Gateway's existing `UserRuntimeDO` and the `packages/core` execution boundary: the task/stage contracts (OR01), the durable task DAG scheduler (OR02), retry/recovery and effect reconciliation (OR03), and stage receipts (OR04). No sixth Worker is created: the five Workers execute operations; they do not independently schedule, spend, or own the same user's state. The five deployments and four DO classes above are retained unchanged. Source: `docs/design/astra-round4-original/ROUND4_DELTA.md` §§0, 5.1, 7.3; audit check 1.

## 3. One complete collection round and its downstream handoff

The first input is the current normalized timetable and explicitly resolved course bindings. Freeze the ordered target set; a course-title match alone is insufficient. Each target names tenant, course, source and service.

```mermaid
sequenceDiagram
  participant UI as Student UI
  participant G as Gateway
  participant R as Node runtime
  participant C as Collector
  participant K as Knowledge DO
  UI->>G: Request collection
  G->>G: Bind tenant; persist admission
  G-->>UI: 202 and run ID
  G->>R: Start graph with frozen targets
  R->>G: Registered plugin dispatch
  G->>G: Commit allow or deny audit
  G-->>R: Authorized scoped ports
  loop Bounded course pool
    R->>C: Probe session; list page; read body
    C-->>R: Source body or explicit fault
    R->>K: Commit immutable revision and seen ID
    R->>K: Advance cursor after page bodies
  end
  R->>K: Persist reconciled round snapshot
  R-->>G: Collected, partial, awaiting-auth or failed
  G-->>UI: Course results and retained evidence
```

The diagram is logical ownership; the runtime-to-private-service/storage arrows are carried by the gateway-bound ports, not public cross-service credentials.

1. **Admit once.** A repeated trigger with the same intent/input key returns the existing logical run. Persist the inputs before graph execution. A run without its first checkpoint can restart from those inputs.
2. **Check the session.** Resolve a service-scoped opaque handle and probe the actual LMS/Canvas/u-Saint endpoint. A redirect to login or a 200 login page is `reauth_required`, not zero items. Distinguish denied access from expiry. The source extraction says enter from the LMS main page's **통합 로그인**, use the student number rather than vault email autofill, and avoid the failed direct `xn-sso` path. Canvas may need its additional smartID login. Literal selectors and a positive success probe remain unverified. [S2 §1]
3. **Interrupt once when needed.** Surface `waiting_user` and the same server browser session. The user completes smartID. The broker verifies the authenticated service before resuming the named job. No repeated submit clicks or raw CDP exposure. The historical 15-second stalled observation is not a timeout specification.
4. **Read body before diff.** Within the deterministic pool, consume a source-request unit, fetch a page, then fetch each body before comparing item ID + immutable revision. The hash includes fetched content, reported update identity and attachments; same-title edits produce a new revision. A body fetch failure preserves completed artifacts and leaves the cursor at that page.
5. **Commit before cursor.** Raw object/manifest publication is reconciled first; then SQLite records the revision and seen pair. Only after every body on a page has committed does the cursor advance. A crash between durable body publication and indexing is repaired idempotently by the same revision; do not mark seen first. Terminal `null` starts a later fresh scan from the beginning with revision deduplication.
6. **Account for every course.** Persist one result per initial target: `collected`, `awaiting-auth` or `failed`, including pagination/body coverage and artifact refs. The supplied `reconcileResults` rejects missing/duplicate coverage as a failure. No model decides whether a crawl is complete.
7. **Retry selectively.** A linked `retry-failed` round dispatches failed targets only and retains prior success/auth-wait results. Verified takeover creates explicit `resume-auth` with named awaiting course keys and the same target set. Neither path rewrites the previous snapshot. The server loads that prior snapshot by scoped reference.
8. **Pass evidence forward.** U35–39 consume one verified media item; U43–44 consume notice bodies/transcript spans; U49–51 consume a course/week pack and publish one reviewed page. An incomplete source round may still produce clearly scoped useful output. It cannot support the post-demo `video_only_as_of` assertion without U45's comparison contract.

For media, retain source video → mono 16 kHz/64 kbps MP3 → 600-second chunks with zero overlap → raw chunk responses → transcript/global timestamps. Empty chunk output prevents final assembly, while completed chunks remain reusable. Use the source's three-second inter-chunk spacing and stitch rules. Terra text generation cannot substitute for the missing compatible speech profile. [S2 §4]

## 4. Storage: knowledge vault, SQLite and credentials

### 4.1 Physical and logical layout

Use one private R2 bucket, proposed name `lms-bot-demo-vault`, and tenant prefixes. The gateway is its only binding owner. Tenant-prefixed paths make objects attributable; authorization still comes from trusted tenant context, not from string prefixes alone.

| Key/path | Content / authority |
|---|---|
| `tenants/<tenant>/objects/<sha256>` | Immutable raw sources, audio/video, transcript JSON and rendered page bytes. |
| `tenants/<tenant>/vault/<term>/<course>/<kind>/<artifact-id>/<revision>.md` | Immutable Markdown revision with frontmatter IDs, provenance and source links. |
| `tenants/<tenant>/manifests/<manifest-hash>.json` | Parent manifest, committed revision references, logical paths and operation idempotency key. |
| `tenants/<tenant>/head.json` | Authoritative current manifest pointer, advanced conditionally against the previously read ETag. |
| `tenants/<tenant>/progress/<snapshot-id>.json` | Separate durable progress snapshot; operational progress is not inferred from note prose. |
| Export `vault/<term>/<course>/<kind>/<artifact-id>.md` | Materialized current notes for an Obsidian-like network. Export rewrites stable internal links to portable relative links. |

Source locators retain canonical item identity; strip credential-bearing query parameters and keep expiring fetch tokens in scoped broker handles. Credentials/session ciphertext belong only in `UserSecretDO`; they never enter those objects or the knowledge graph. Authenticate encryption with associated tenant/record/service/version data. A service-held wrapping secret is configured outside Git. Replacing/removing a credential invalidates its sessions. No general `decrypt` MCP tool exists.

### 4.2 Minimum SQLite records

The following names are implementation targets. SQL uses parameters; never interpolate a course title into a query.

| Store | Tables and essential keys |
|---|---|
| Knowledge projection | `artifacts(artifact_id, current_revision)`, `revisions(artifact_id, revision_id, kind, course_key, week_key, object_key, provenance)`, `nodes(node_id, kind, artifact_id, revision_id)`, `edges(edge_id, from_id, to_id, relation, evidence_state, source_ref)`, `evidence_refs(owner_ref, source_ref, anchor_json)`, `index_state(head_hash)` and FTS over allowed note text. |
| Collection state | `source_sync(source_id, cursor)`, `source_seen(source_id,item_id,revision_id)` with a unique composite key; `source_budget(source_id,day,request_limit,requests_used)`; stored `CollectionSnapshot` revision references. These budgets count requests, not a second $5 allowance. |
| Calendar/progress | `calendar_events(event_key,revision_id,course_key,occurrence,state,source_refs)`; `page_progress(page_id,page_revision,unit_id,item_id,checked,updated_at)` with the full identity as key. |
| Runtime | `runs`, `dispatch_outbox`, `effect_receipts`, `checkpoints`, `pending_writes`, `interrupts`, `schedules`, one run-lease record, `action_audit`, `paid_counter(tenant,day,used,busy,frozen)`. No reservation table. |

Knowledge indexes rebuild from the committed manifest chain. Runtime state, credentials and the paid balance cannot be rebuilt from Markdown. User-confirmed progress is also separate durable state; export its own snapshots. A changed page inherits progress only for stable items whose identity/content is retained. A static shared page has no saved progress, matching the supplied rule. [S2 §5; S1 DESIGN §4.1]

### 4.3 Commit and readback

Write immutable bodies and a parent-linked candidate manifest. Conditionally advance `head.json`. **Publication commits only when that head advances.** Uploading an orphan candidate does not publish it. Project the committed head into SQLite; expose `indexing` if the index trails it. On a lost response, read the head and idempotency identity before retrying. R2 and SQLite are not one transaction. A cursor/seen update follows reconciliation of the corresponding committed revision, never precedes it.

Use one normal publish/readback test and one idempotent rerun for the demo. The exhaustive crash-point matrix is deferred. This keeps the revised protocol without turning it back into a production storage program.

### 4.4 Evidence and the visible graph

Every artifact/claim has `original`, `derived` or `user-confirmed` provenance. Every graph edge separately records `observed`, `inferred` or `confirmed`. Neither a user confirmation nor a model-generated link mutates the captured original. Retrieve course/week packs using exact revision references, then verify that cited anchors trace to an original member. A missing/cyclic/cross-course reference fails source attribution.

A calendar candidate can cite a transcript time span and a notice revision. The transcript cites its original recording. Study-unit links open those artifacts. Concept links inferred by the model remain visibly inferred. For this specimen, use sources explicitly assigned to the selected week. A course-wide material without that scope stays outside the pack until its scoped-view adapter is implemented with U46/U47.

UserKnowledgeDO owns derived chunk manifests, index coverage and an index registry mapping profile generations to optional Vectorize bindings. Exact course spans, learner revisions and episode turns have separate authority. Search consumers pin the source-set revision and profile in a retrieval receipt and recheck current access and deletion before returning content. A new index may be rebuilt from committed publications.

> **Supplement — 2026-11-30 (addition to §4, from the Astra Round 4 design delta):** The commit protocol of §4.3 extends to task artifacts: every task stage emits a receipt (stage, timing, intervention, cost, outcome — Round 4 unit OR04), and task outputs are committed as progressive immutable revisions under the same parent-manifest and conditional-head discipline as §4.3, so a first usable draft and its later refinements are successive committed revisions, never in-place edits. Source: `docs/design/astra-round4-original/ROUND4_DELTA.md` §§7.2 (OR04), 7.3; audit check 5.

## 5. Providers, deterministic routing and the test cap

Embedding and optional reranking have their own released capability, payer and pricing revisions. A paid route goes through the shared gateway meter before dispatch. Incompatible query/document profiles require a compatible index generation. Provisioning the binding, selecting a paid provider and measuring quality are tracked separately from the admission contract.

`ModelPort.generate` and `DecisionPort.choose` are the common boundary. The supplied `TerraTestAdapter` implements OpenAI's Responses transport with `gpt-6.1-terra`; the fake HTTP transport in tests verifies the request/usage mapping without consuming the owner's key. The official model page documents text/image support but no audio/video input; this snippet intentionally accepts text only. [E1]

| Input/stage | Decision |
|---|---|
| Typed collection, session, diff, storage | Code; no model call. |
| Daily chat or untyped bounded-choice routing | Low. Known tasks skip the choice model. |
| Notice summary/date extraction | Medium, followed by deterministic date/source validation. |
| Study outline/final assembly | High. |
| Bounded study unit writer | Medium, per the supplied reference supplement. |
| Speech | `SpeechPort` with verified model/capabilities/pricing; no reasoning-effort field. |

`DecisionPort` receives sanitized state, one choice question and a bounded list. It returns one allowed ID and a short rationale. The core maps that ID to a registered action; it does not let a model grant capability or choose an arbitrary effort. This is the Jev-style interface; the actual Jev/BAZE service is not required. BAZE stays `{ status: "unevaluated" }` in the candidate registry until catalog, authentication, permitted product use, capabilities and pricing are observed. No subscription relay exists.

For this first slice, use one preselected Terra route and no automatic provider fallback. The revised design allows bounded same-effort fallback; zero retries is a valid bounded initial policy and avoids undocumented candidates. A later enabled fallback must keep capabilities, effort and authorized cost/data scope, then use the same meter. No failure silently changes the model or effort.

**Counter implementation choice [Inferred]:** serialize paid generation and STT per user. Before an asynchronous paid call, atomically debit its conservative upper charge in the single SQLite counter; on known completion reduce to accounted usage. A timeout/error retains the conservative debit, not zero. A crash leaves the active marker for receipt readback. If actual cost exceeds the bound, freeze new paid dispatch and reconcile. This is one counter with one active marker, not the removed reservation ledger.

The text specimen first counts exact input tokens, limits input/output to 24,000/4,096, and uses a dated conservative standard-route pricing profile. It sets no paid tools, Fast or regional route. The profile is a ceiling calculation, not a representation of an invoice; reverify it before a paid rehearsal. Its `service_tier: "default"` field is OpenAI's wire parameter, not a project Tier system. Paid speech requires its own valid bound and shares the same counter. Unknown pricing becomes `waiting_budget`/`speech_provider_required`, never estimated-free dispatch. [E1–E3]

For a demo day, use the server's Asia/Seoul calendar date, reset the single counter when the prior call is inactive, and preserve a frozen discrepancy across dates. This is a reversible display/admission convention; no historical billing ledger or rollover reconciliation is introduced. Cloudflare compute/storage charges are outside the model/STT counter. The owner has authorized test-scale hosting; any actual provider plan/account restriction is observed during setup rather than guessed.

## 6. Cloudflare shape and GitHub deployment

### 6.1 Provisioning configuration

Use one pinned `cf` CLI toolchain, with `workers/<name>/cloudflare.config.ts` for each deployment and a root script invoking them in order. There is no existing Wrangler configuration to migrate. Cloudflare's typed configuration uses `defineConfig`, `defineContainer`, `exports.durableObject({ storage: "sqlite", container })`, `bindings.worker(...)`, `bindings.r2(...)`, and `bindings.durableObject(...)`; source entrypoints can be literal paths. Reproduce those settings against the pinned CLI at B02 before a deployment claim. [E4]

| Setting | Concrete demo target |
|---|---|
| Account | `CLOUDFLARE_ACCOUNT_ID` for the owner's account; actual value `____` until configuration readback. Do not copy a personal ID from an unrelated account. |
| Worker names | `lms-bot-gateway`, `lms-bot-collector`, `lms-bot-media`, `lms-bot-digest`, `lms-bot-study`. |
| Gateway bindings | `COLLECTOR`, `MEDIA`, `DIGEST`, `STUDY` via `bindings.worker({worker: name})`; `VAULT` R2; the four DO classes above; wrapping/deployment secrets only as needed. |
| Private endpoints | `workersDev: false`, `previewUrls: false`; no public routes. Bindings still reach `/mcp`. |
| Frontend | React/Vite client build shipped with gateway. `cloudflare.config.ts` assets settings govern serving behavior, not an `assets.directory` field; use the configured build's asset output. |
| Container | One `lms-bot-runtime` application, `schedulingPolicy: "durable-object"`, a single Dockerfile/image; attach to `UserRuntimeDO`. Proposed `maxInstances: 2` supports the synthetic isolation check; actual account capacity is unverified. |
| Compatibility | Pin Node/pnpm, dependencies, `cf` and a tested compatibility date together. No `latest` in the committed release definition. |
| Secret inputs | User OpenAI key enters the credential vault, not a committed env file or general frontend binding. CF deployment credentials belong to the trusted deployment job. |

Do not put a raw school password or provider key in a Worker URL, roadmap record or example configuration. Browser/media operations execute in the container; normal Worker limits are not treated as a full Linux environment. Cloudflare documents DO-controlled containers and object-private SQLite, but the account's actual bindings/runtime remain a required implementation readback. [E5, E6]

### 6.2 Ordered deployment

1. Bootstrap the reproducible workspace and deterministic workflows. Normal PRs use fake provider/SSU fixtures and structural policy. No real secrets are sent to PR code.
2. Merge when `ci` and `policy` are green and the merge is clean. Manual main-green observation and roadmap state are informative; neither becomes a third condition. Main executes ALL against its event SHA.
3. A trusted deployment job consumes the successful main CI run for the intended SHA and verifies its repository/workflow/run identity. Build all five Worker bundles, the frontend and the one runtime image from that same checkout. Deployment is already authorized at test scale; no new approval-review gate is inserted.
4. Create the account resource graph idempotently: private R2, gateway DO classes/container attachment and service bindings. Allocate migrations through the one designated writer. With cyclic resource references, create the named resources first and wire bindings second; never turn a resource dependency into a synchronous request cycle.
5. Pause admission during the demo update, apply compatible schema additions, deploy collector/media/digest/study, then gateway/runtime/frontend. One presenter and one release do not need staged cutover. Do not start new work against a partially deployed incompatible contract set.
6. Read back five version/health responses, the gateway's four bindings, one scoped artifact write/read, and the runtime release/checkpoint compatibility. Activate the demo only after those deployed components match. These are deployment readbacks, not PR merge conditions.
7. On a failed rollout, leave new dispatch paused and restore compatible Worker code/current image. Retain input/effect references; restart an unreadable checkpoint visibly. Code rollback does not undo data migration. No promise of resuming old images across future releases is made.

**Out of demo scope:** staging/U56, named-image retention/U55a, exhaustive recovery/U60, pre-approved live-staging gate/U62, and production release governance/U63. Testing one live course during the owner's existing workflow can follow setup; it is not a renamed mandatory U62.

### 6.3 CI and roadmap observability

The roadmap data uses exactly `unclaimed`, `claimed`, `pr_open`, `ci_running`, `merged`, `blocked_source`, `blocked_authorization`. Ready is derived from unclaimed + merged predecessors. The supplied 18-node seed includes B00/B01/B02, the fourteen selected U units and U61; it makes no claim that work has started. Expand broad bootstrap/feature nodes into child nodes and redirect dependencies before claiming them. Do not invent an automatic parent merge.

Events wake a reconciler that fetches current PR/check facts; they are not trusted incremental state mutations. Use current evaluated-head and policy-body freshness; retain the evaluated base as provenance and an advisory when main advances, because `pull_request_target`'s workflow SHA is not the evaluated PR head. Claims need an actual persisted revision compare-and-swap. Graph readiness coordinates builders; only the two checks and clean merge determine merge eligibility.

CI labels retain their literal scope: **ALL** means the registered deterministic universe at that revision; **SELECTED** means the reported affected subset plus required static checks; **SMOKE** means the explicit non-runtime smoke path. None means live school or provider correctness. Local snippet tests are reported as local tests, not an installed GitHub ALL result. The offline fixed-fixture regression loop is available for future prompt/harness changes; the post-demo U57–59 engine is not built here.

## 7. Dissent, open fields and replacement criteria

**Short dissent — generated main commits.** The revised roadmap procedure explicitly calls for generated-only bot commits with `[skip ci]`, while AGENTS generally requires PR-only main changes. Preserve the source's narrow bot-generated-output exception as an **estimate of the owner's specific intent**, record it in the ledger, and guard both author and changed paths. `[skip ci]` alone does not stop `workflow_run` loops; the reconciler must ignore its own permitted generated writeback. A generated-only main tip may consequently have no main CI; manual main-green is **not confirmed**, without becoming a merge blocker. My preferred later change is artifact/branch publication to avoid this tension, but this draft does not silently adopt it. Runtime/code changes never receive that skip token. [S3, S4, S6]

**Short dissent — apparent STT readiness.** The demo-path arrow U37→U38 is not proof that the Terra test profile supplies audio transcription. The extracted original requires speech behavior not established for an available adapter. Keep U38's contract and synthetic proof executable; a live rehearsal needs the missing profile. Quietly downgrading word timing/diarization or describing a fixture as live would invalidate the demonstration.

| Important inferred choice / visible blank | What would disconfirm or resolve it |
|---|---|
| Five deployments with gateway aggregation | A measured incompatible runtime/size boundary or a later owner instruction justifies moving a module; it does not silently add a sixth Worker. |
| One serialized paid call per user | A measured demo latency problem plus a safe counter implementation can justify bounded concurrency; preserve the same $5 hard admission semantics. |
| SQLite progress authority | A later owner/source correction explicitly mandates local-only progress; amend this choice and affected acceptance together. |
| Current-image checkpoint/restart | The selected demo requires pausing across incompatible releases; then expose that requirement before reinstating post-demo image retention. |
| Login selectors, positive probes, cookie/API matrix, most course IDs: `____` | Observe actual SSU routes with the authorized account; publish synthetic/redacted fixtures, not the session. |
| smartID/browser idle expiry: `____` | Measure one interaction and choose an explicit bounded value; do not repurpose the historical 15-second observation. |
| STT provider/model/capability/pricing profile: `____` | Verify the original wrapper or an equivalent adapter against diarization, word timing, cleaning and the chunk fixture. A genuinely different external provider requires its applicable authorization. |
| Account availability, container capacity, live credit and CF limits: `____ (not tested)` | Read the owner's actual account configuration during implementation. SPEC's dated credit-expiry note is not a live balance query. |
| Exact “DeepSeek harness” source: `____` | Supply/identify the original; it does not block the bundled plugin demo. |

No unanswered design question here requires stopping the independent demo work. The genuinely live-dependent fields wait at their own boundary and remain visible in the UI/status and PR evidence.

## Sources

- **S1:** attached revised `DESIGN(1).md`, especially §§0, 2.4, 3.1, 4, 6, 7.4, 10 and 13.1; current commission resolves five-Worker precedence.
- **S2:** repo `docs/design/ORIGINALS_FIELDS.md`, read at the pinned repository revision; extracted source fields, not independently opened private originals.
- **S3:** attached revised `CI_PLAN(1).md`, especially §§6–8 and roadmap §7.1.
- **S4:** repo `docs/spec/SPEC_DRAFT_v2.md` §§5, 6-0, 6-7–6-9, 8; existing `decisions.tsv`.
- **S5:** repo `README.md`, `AGENTS.md`, current tree and attached revised `SPECKIT_PLAN(1).md`/`PRODUCTION_PLAN(1).md`.
- **S6:** repo `docs/design/REFERENCE_SUPPLEMENT.md`; provenance/gateway/completion/RSI/BAZE additions.
- **E1:** [OpenAI Terra model](https://developers.openai.com/api/docs/models/gpt-6.1-terra), consulted 2026-11-29.
- **E2:** [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) and [input token counting](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count), consulted 2026-11-29.
- **E3:** [OpenAI speech guide](https://developers.openai.com/api/docs/guides/speech-to-text); model/capability matching remains an implementation observation.
- **E4:** [Cloudflare typed configuration](https://developers.cloudflare.com/cf/projects/cloudflare-config/) and [CLI guidance](https://developers.cloudflare.com/cf/agents/), consulted 2026-11-29.
- **E5:** [Cloudflare Containers](https://developers.cloudflare.com/containers/get-started/).
- **E6:** [Durable Object SQLite](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/).
- **E7:** [LangGraph graph API](https://docs.langchain.com/oss/javascript/langgraph/graph-api); actual snippet dependencies were locally typechecked and executed as recorded in `SNIPPETS.md`.
