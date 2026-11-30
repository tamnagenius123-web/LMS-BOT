---
type: Plan
title: "PRODUCTION_PLAN — LMS-BOT"
description: "Production plan scheduling implementation demo-first under the SpecKit constitution, with unit sizing, dependency order, lane split and per-unit evidence steps."
tags: [production, plan]
x-lms-profile: "1"
x-lms-id: lms.design.production-plan
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.speckit-plan}
---
# PRODUCTION_PLAN.md — LMS-BOT

Status: proposed production foundation, 2026-11-29, Asia/Seoul. This document schedules implementation; it does not assert that SpecKit, CI, infrastructure, integrations, or deployment have been implemented. Design authority: Astra Pro. Spec compilation: Muse.

> Revised 2026-11-29 (Muse audit revision; original preserved in docs/design/original/). This revision adopts the owner's demo-first posture (spec §6-0), adds the CI-driven roadmap graph (spec §6-7, new §5.2), defers production release engineering to POST-DEMO, and compresses the evidence and formalism apparatus to demo level. Unit sizing, dependency order, lane split, and the §6 pstack evidence steps are unchanged.

## 1. Constitution, premises, and decision authority

The constitution in `SPECKIT_PLAN.md` applies the existing `AGENTS.md`; it does not create another amendment path. This plan starts with the principles against which its task order must be judged. Sources are the supplied request, the owner's eight standing working instructions, `SPEC_DRAFT_v2.md` §§1–6 and 8, and the actual attached `AGENTS.md`. The other attachments have the roles assigned in `CONTEXT_MAP.md`.

The constitution in `SPECKIT_PLAN.md` (derived from `AGENTS.md`) governs this plan and is not restated here. Production-specific deltas only:

- **Idempotency and one writer per hot file** (`make-operations-idempotent`, `separate-before-serializing-shared-state`): one scheduler, fenced effects, one writer per shared file — replays and concurrent agents must not duplicate effects or overwrite shared state.
- **Evidence per unit** (`sequence-verifiable-units`, `tdd`, `prove-it-works`): each bounded change carries observable failure/success and persisted-state readback per §6; a feature label or a successful command alone proves nothing.
- **Do not block on the owner**: choose reversible implementation details, record the reasons, and continue other ready units when a required artifact is absent.

**[Said]** SSU only; server-side per-user isolation; LangGraph execution with LangChain abstraction; Markdown vault + SQLite index; multiple MCP-connected Cloudflare Workers; GitHub → Cloudflare; OpenAI/Anthropic/OpenRouter API keys; only `low / medium / high` reasoning; attendance status, reminders and enabled execution; the user submits; `ci` + `policy` alone govern merging. Attendance is not a headline feature. No Tier system, multi-school adapter, or subscription-relay path is to be built. Security/domain invariants and the existing AGENTS RSI boundary remain intact.

**[Implied]** Measured source behavior must be recovered before claiming equivalent login, downloads, transcription, attendance, or study pages. The attached repository manual and the home-directory `~/AGENTS.md` are different artifacts. Runtime code enforces permissions, identity, spending, state and provenance; model output cannot confer authority.

**[Inferred—estimate of intent]** “full work foundation” calls for handoffs that a builder can execute without reconstructing the design. That reading motivates exact output paths and failure proofs below; a later owner request for a high-level roadmap would disconfirm the intended level of detail, not the confirmed product boundaries.

**[Inferred—production choices]** Adopt DESIGN's seven-Worker split and per-user Node runtime, prove feasibility before multiplying dependent code, and use synthetic CI followed by separately authorized live verification. These are design choices, not claims of owner-specified topology or already working infrastructure. A failing feasibility observation triggers a replacement design and ledger correction before dependent implementation expands.

> **Addendum revision (2026-11-29):** The "seven-Worker split" above is superseded as the physical topology: the governing split is the five Workers (gateway/collector/media/digest/study); the knowledge service and per-user container host are deferred design items with no packages in the repository, and U55's "seven Worker bundles" reads accordingly. The five skeleton Workers are deployed live on workers.dev at health scope (2026-11-29). See ADDENDA_SUPPLEMENT.md §3.

### 1.1 Explicit free/creative zones

| Free/creative zone | Agent may decide autonomously | Bounds and reason |
|---|---|---|
| Ready-unit scheduling | Pick any unit whose predecessor receipts and required sources exist. | Four seats, declared dependencies and hot-file ownership remain binding; this reduces idle time without hiding prerequisites. |
| Local implementation | Choose private helpers, parser organization, caching details and fixture construction; split an oversized unit. | Preserve public contracts, effects and original evidence. Reversible details belong beside code, not in AGENTS. |
| Model-assisted transformations and UI | Experiment with prompts, highlight scoring, review layout and visual graph presentation. | Use fixed evidence/replay cases; keep lecturer/material attribution, effort/cost controls and attendance presentation boundaries. |
| Harness improvement | Propose alternative versions of the eight components and compare replay results. | No live self-modification, permission expansion or automatic AGENTS rewrite; the existing RSI loop governs principles. |

No free zone authorizes scope changes, spending, deployment, credential use, or weaker security posture. If an existing session already authorizes an action, reuse that authorization rather than asking again. This assignment itself produces design documents only; prepare any later release fully before raising genuinely missing owner-gated authorization.

## 1.2 Demo posture and the demo path

**[Said — spec §6-0]** This plan serves a competition demo prototype, not a production launch: the goal is a demo path that actually runs end to end. Security hardening and verification rigor are held to the level the demo needs; production-grade requirements (penetration defense, exhaustive verification, full edge-case coverage) are explicitly out of scope. The one hygiene rule that costs nothing stays: credentials never appear in code or logs.

**Demo path.** The minimal chain of units that makes the demo reachable end to end, in dependency order:

`U18 → U19 → U29 → U30 → U31 → U35 → U36 → U37 → U38 → U39 → U43 → U44 → U49 → U51`

- Session and timetable: U18 (credential storage), U19 (session jars), U29 (timetable/course binding).
- Collection: U30 (Canvas inventory), U31 (bounded fan-out/diff).
- One media path: U35 (video resolution), U36 (download protocol), U37 (audio extraction), U38 (STT dispatch), U39 (transcript stitching/indexing).
- Digest and calendar: U43 (notice/date extraction), U44 (calendar update).
- One study page: U49 (study-page draft), U51 (versioned publishing/progress).

Enabling prerequisites (CI bootstrap U01–U02a, toolchain U04a, contracts U08–U09, storage U15–U16, provider/speech contracts U22/U22a, budget U26) are built only to the depth this chain requires. The **demo milestone** is U61 executed over this demo-path subset — an end-to-end synthetic trace over F1 session/timetable, F2 collection, F3 media→transcript, F4 digest/calendar, and one F5 study page — not U61's full dependency closure. U60's tenant-isolation spot-checks are folded into the demo milestone as demo-level checks; U60 does not gate the demo.

**POST-DEMO.** The following units are deferred until after the demo milestone, with their content in §5 kept intact: U55a and U56 (release-image engineering), U57–U59 (harness self-improvement trio), U60 (tenant/privacy/recovery replay), and U62–U63 (authorized live smoke and exact-SHA production release). They are tagged POST-DEMO in the §5 ledger.

## 2. Source recovery and parallel-start boundary

U00 records source location, role, revision/hash, availability, redaction, and consuming features. Never replace a missing original with a summary and label it verified.

| Required original | Recovered revision/hash | Exact behavior still unverified | Work that can proceed independently |
|---|---|---|---|
| `~/AGENTS.md` | ____ | Unified-login route/selectors; smartID signal; LearningX/CDN and Canvas attachment patterns | Session state machine, isolation, contracts, synthetic takeover |
| `~/workspace/scripts/lms_video_pipeline.sh` | ____ | Downloader/audio parameters and STT chunk/stitch rules | Media lifecycle, synthetic extraction, timestamp contracts |
| `~/workspace/custom-skills/study-page-builder/SKILL.md` | ____ | Required page units, dale-ui, progress and integrity rules | Provenance, rendering boundary, versioned publication |
| `~/memory/topics/school.md` | ____ | Measured timetable/course bindings and attendance-correction context | Parser fixtures, unknown-status handling, course-resolution UI |

The blanks mean **not recovered**, not “use a plausible default.” The named files were absent at the inspected local paths. U00 maintains this table as the source record — no separate lock-file apparatus — and reconciles recovered copies against provenance here. CI_PLAN separately records original Workroom inspection at its pinned commit; retain that provenance without presenting historical timings as LMS-BOT measurements. Keep private archives and student content outside the public repository; commit sanitized fixtures and source metadata only.

Additional operation inputs remain visibly blank: deployment account/entitlement `____`; authorized spend envelope `____`; user model/STT caps `____`; verified model IDs/pricing snapshot `____`; live SSU readback `____ (not run)`. These are required before their corresponding paid/live operation, not before independent design or synthetic work. A unit with a missing required input records `blocked_source` or `blocked_authorization`, names the exact blank, and yields its seat to another ready unit.

## 3. Lanes, ownership, and shared files

There are four concurrent seats: design/integration plus three builders. Muse is a separate responsibility, not a fifth concurrent seat; when active, Muse occupies a seat or works in a separate scheduling window.

| Lane | Owner responsibility | Primary paths |
|---|---|---|
| A | Design authority/integrator: contracts, orchestration, CI, release | `src/contracts/`, `src/core/{scheduler,checkpoints,plugins,authz}/`, `src/runtime/`, `src/workers/orchestrator/`, `.github/` |
| B | Acquisition builder: credentials, SSU, attendance | `src/workers/{secrets,ssu}/`, corresponding `plugins/<id>/` |
| C | Model/media builder: providers, budgets, routing, semantic transforms | `src/workers/{models,media}/`, `src/core/{router,budget}/`, corresponding plugins |
| D | Knowledge/product builder: storage, calendar, graph, study UI | `src/workers/{knowledge,web}/`, study-page plugin |

A owns shared contracts, workspace/lockfiles, migration numbering, the `src/generated/plugin-registry.ts` generator, Worker bindings, and release manifest. C owns `config/{models,routing,limits}.json`. A assigns one writer per hot file. A unit's explicit output assignment temporarily overrides these primary-path defaults when a feature crosses lanes; the other lane does not edit that file concurrently. Integration preserves concurrent ledger appends without rewriting history. Callers import contracts from their single definition.

Ownership one-liners (the mechanisms themselves are defined in `DESIGN.md` only): the orchestrator owns scheduling and admission; `UserRuntimeDO` owns run state; `UserSecretDO` owns all credential/session ciphertext; SSU owns logical session state, probes and opaque handles; Knowledge owns R2 manifests and the SQLite projection; Media/SSU Workers prepare and complete tasks, and the user's Node Container runs fixed local commands.

<!-- supplement: spec §6-7 roadmap, added in Muse audit revision 2026-11-29 -->
Roadmap claims (§5.2) are subordinate to lane ownership: a claimed unit's files are owned by the claimant for the duration of that unit, and the hot-file single-writer rule still applies.

## 4. Bootstrap and dependency order

First PR: U00–U01 establishes minimal dependency-free checks and a temporary `pull_request` policy workflow because no trusted base checker exists yet. It receives no secrets or write token. Use pinned Node's script checks and `node --test` over `tests/bootstrap/*.test.mjs`; application builds/typecheck are explicitly N/A until U04a introduces that scaffold. Record this bootstrap limitation explicitly; it is not the steady-state security model.

After merge, run the first complete `ALL` main baseline. Second PR: U02 switches to base-controlled `pull_request_target`, removes the temporary event, and verifies the exact current main SHA and check provenance. Only after that cutover and a successful main `ALL` baseline may product-code lanes fan out. Do not report an earlier main commit as green when it never had these checks.

Then resolve three early risks: isolated Node Container/browser lifecycle; internal MCP/lease transport; and LangGraph checkpoint/interrupt persistence. Local simulations prove their own boundary only. A claim about deployed Cloudflare behavior needs a separately authorized development-environment readback. A failed spike stops dependent units and produces a design correction, not a silent runtime substitution.

The order is deliberate: CI bootstrap establishes the shared verification mechanism; source reconciliation exposes unavailable behavior; feasibility tests challenge the runtime choice; contracts let independent builders agree before implementation; durable state precedes retryable effects; provenance precedes semantic derivation; live staging evidence precedes release. U33a's deadline reminders depend on U44's calendar output even though U33a appears earlier numerically. Unit numbers are stable identifiers, not a promise of strictly numeric execution.

**Destructive innovation applied:** replace a checklist-only feature plan with the typed unit handoff below; replace “attendance check is enough” with U34's actual executor; replace optimistic “video-only” absence with U45's coverage-qualified comparison; replace blanket retry with attempt-bound receipts and explicit new reservations. These replacements correct weak structures without reopening scope or weakening controls.

## 5. Verifiable work-unit ledger

Each row is one observable work boundary. **[Inferred—size estimate]** Target 150–350 changed lines, counting additions plus deletions across code, tests, configuration, documentation and generated files. Actual size remains `____` until a diff exists. Split a projected over-400-line unit into named children, e.g. `U38.1` SpeechPort transport and `U38.2` chunk dispatch; each child owns a testable contract and lists the previous child as a dependency. Downstream consumers use the predecessor column below; a parent unit is complete when all its children are complete (§5.1). Do not split by arbitrary line ranges or leave a non-typechecking commit.

An unavoidable atomic generated lockfile must be its own mechanical unit: report the actual over-limit count, regeneration command and reason in `decisions.tsv`, and keep handwritten changes out. This is a disclosed approximation exception, never a claim of ≤400-line compliance; try a smaller dependency set first. Reversible decomposition needs no owner permission.

Before coding, the assigned builder adds a unit card to the feature's `tasks.md` with five fields: `unit_id`, predecessors, output paths, planned proof entrypoint, and size estimate. Exported signatures are recorded by the architect step (§6), not pre-registered here. “Source” prerequisites additionally require the relevant recovered U00 original. All executable units require U04a's reproducible toolchain. Documentation/bootstrap units identify their applicable checker instead.

The following paths and proof cases are **planned outputs**, not assertions that files/tests already exist. Use `tests/<suite>/<unit>.test.ts` for the unit's initial behavioral proof (`contracts` by default; `runtime` for U05–U07/U13–U14; `replay` for U12/U26/U28/U34/U60–U61; `smoke` for U56/U62). Documentation-only units specify N/A with a reason. Alternate names or shared suites are a free/creative zone if the card records the exact replacement and consumers resolve it. Every row requires §6 evidence and its populated per-feature spec/plan/tasks.

| ID | Lane | Input prerequisites / deliverable | Planned output path or artifact | Decisive proof/readback |
|---|---|---|---|---|
| U00 | A/Muse | Source manifest and missing-source ledger; none | §2 source table (this plan); private-source blanks | Every required locator resolves or is explicitly unavailable |
| U01 | A | Minimal `ci`, temporary PR `policy`; U00 | `.github/workflows/{ci,policy}.yml`; `scripts/ci/{policy,aggregate}.mjs` | Missing structural evidence fails; valid example passes |
| U02 | A | Trusted-base policy cutover/main baseline; U01 | `.github/workflows/policy.yml`; `scripts/ci/main-green.mjs` | PR code never executes in policy; exact main `ALL` succeeds |
| U02a | A | Affected-test selector and graph; U02,U04a | `scripts/ci/{select-tests,build-test-graph}.mjs`; `tests/test-deps.json` | Deleted/renamed/unmapped/toolchain paths force ALL; unavailable diff fails |
| U03 | A/Muse | Constitution mapping and `.specify/` templates; U02 | `.specify/memory/constitution.md`; `.specify/templates/` | AGENTS unchanged; constitution preserves existing principles |
| U04 | A/Muse | F1–F5 spec/plan/tasks seeds; U03 | `specs/<five-feature-folders>/{spec,plan,tasks}.md` | Source/acceptance/task links resolve; uncertainties remain labeled |
| U04a | A | Pinned pnpm/TS workspace and minimal web/runtime build; U02 | `package.json`; `pnpm-workspace.yaml`; `tsconfig.json`; minimal entrypoints | Frozen install and typecheck/build are reproducible; isolate oversized generated lockfile |
| U05 | A | Per-user Container/browser feasibility; U04a | `src/runtime/isolated-host.ts`; `tests/runtime/U05.test.ts` | Two synthetic users cannot share process/session state |
| U06 | A | Private MCP/lease feasibility; U05 | `src/runtime/mcp-client.ts`; broker transport probe | Wrong tenant/audience rejected; valid task completes |
| U07 | A | LangGraph saver/interrupt feasibility; U05 | `src/runtime/checkpoint-probe.ts`; `tests/runtime/U07.test.ts` | Restart resumes the correct thread and pending work |
| U08 | A | Artifact IDs, versions, provenance and execution/fault envelopes; U04,U04a | `src/contracts/{artifacts,provenance,execution,fault}.ts` | Invalid references and tenant mismatches rejected |
| U09 | A | Manifest schemas and bundled registry; U08 | `src/contracts/plugin.ts`; `src/core/plugins/manifest.ts`; `scripts/plugins/build-registry.ts`; generated registry | Unknown tools/contracts rejected; build output reproducible |
| U10 | A | Capability envelope/authz boundary; U06,U08 | `src/contracts/capability.ts`; `src/core/authz/authorize.ts` | Forged subject and unauthorized operation denied |
| U10a | D | Application identity/passkey challenge boundary; U08,U10 | `src/workers/web/{passkeys,user-identity}.ts`; UserIdentityDO schema | Replayed/wrong-origin challenge rejected; identity readback succeeds |
| U10b | D | Application sessions/CSRF/revocation; U10a | `src/workers/web/app-session.ts`; UserIdentityDO session records | Session binds tenant; revoked session or forged write fails |
| U11 | A | Durable run admission/idempotency; U07,U09,U10 | `src/core/scheduler/admit.ts`; `src/workers/orchestrator/user-runtime.ts` | Duplicate trigger creates one logical run |
| U12 | A | Lease, retry and outbox transitions; U11 | `src/core/scheduler/{leases,outbox,receipts}.ts` | Same operation/attempt/payload returns receipt; concurrent run fences remain valid |
| U13 | A | Production saver and pending writes; U07,U11 | `src/core/checkpoints/store.ts`; `src/runtime/remote-saver.ts` | Checkpoint reload preserves required graph state |
| U14 | A | Interrupt/resume/cancel binding; U12,U13 | `src/core/scheduler/interrupts.ts`; resume/cancel methods | Replayed or stale resume cannot execute another job |
| U15 | D | R2 artifact/manifest commit; U08,U10 | `src/workers/knowledge/commit-manifest.ts` | Head CAS alone publishes; losing/unreferenced candidates remain invisible |
| U16 | D | SQLite projection and reconciliation; U15 | `src/workers/knowledge/{projection,reconcile}.ts` | Rebuild follows only the head-reachable parent chain; orphan objects are ignored |
| U17 | D | Markdown/link/graph materialization; U16 | `src/workers/knowledge/markdown.ts`; graph link queries | Reindex reproduces canonical node and evidence links |
| U18 | B | Encrypted credential storage/revoke; U10 | `src/workers/secrets/{credentials,leases}.ts`; UserSecretDO schema | Credential/session ciphertext stays in UserSecretDO; revoked lease cannot decrypt |
| U19 | B | Session jars/expiry detection; U18 | `src/workers/ssu/session.ts`; opaque session-handle contract | SSU stores opaque handles only; auth redirects never become empty results |
| U20 | B | Measured unified-login driver; U19,Source | `src/workers/ssu/login-plan.ts`; source-derived route allowlist | Observed login route matches source-derived fixture |
| U21 | B | smartID takeover bridge; U14,U20 | `src/workers/web/takeover.ts`; `src/runtime/takeover.ts` | Verified authenticated completion resumes exact paused job |
| U22 | C | Provider contract/model registry; U08 | `src/contracts/provider.ts`; `config/models.json` schema | Unsupported capability/effort pair rejected before dispatch |
| U22a | C | LangChain BrokerChatModel and SpeechPort contracts; U10,U22 | `src/runtime/broker-chat-model.ts`; `src/contracts/speech.ts` | Graph calls traverse broker; generation-only credentials cannot imply STT support |
| U23 | C | OpenAI API adapter; U18,U22 | `src/workers/models/openai.ts` | Request, errors and usage normalize through fake transport |
| U24 | C | Anthropic API adapter; U18,U22 | `src/workers/models/anthropic.ts` | Supported effort mapping and refusals retain semantics |
| U25 | C | OpenRouter API adapter; U18,U22 | `src/workers/models/openrouter.ts` | Exact model/route constraints survive outbound request |
| U26 | C | Atomic spend reservation/settlement; U11,U22 | `src/core/budget/{reserve,settle}.ts`; reservation persistence | Concurrent reservations respect cap; a new paid attempt needs its own reservation |
| U27 | C | Deterministic routing/choice interface; U22a,U23–U26 | `src/core/router/{rules,choice}.ts`; `config/routing.json` | Typed tasks skip classifier; unknown choices fail validation |
| U28 | C | Fallback and escalation authorization; U27 | `src/workers/models/fallback.ts`; attempt/authorization checks | Transport replay does not redispatch; new paid attempt cannot reuse settled reservation |
| U29 | B | Timetable/Canvas course binding; U19,Source | `plugins/timetable-sync/graph.ts`; CourseBinding output | Same-name sections remain distinguishable or unresolved |
| U30 | B | Canvas pagination/body inventory; U19,Source | `src/workers/ssu/canvas.ts`; CollectionSnapshot output | Missing body/page marks crawl incomplete |
| U31 | B | Bounded course fan-out/diff; U12,U29,U30 | `plugins/lms-watch/graph.ts`; normalized RawItem revisions | Partial success retained; duplicate item revision deduplicated |
| U32 | B | Browser/attachment fallback; U21,U30 | `src/workers/ssu/attachments.ts`; browser fallback plan | Unsupported API segment falls back with source/hash readback |
| U33 | B | Authoritative attendance parser; U30,Source | `plugins/attendance/status.ts`; AttendanceStatus output | 100% progress without `출석` remains unconfirmed |
| U33a | B | Scheduled in-service attendance/deadline reminders; U12,U33,U44 | `plugins/attendance/reminders.ts`; calendar/attendance reminder receipts | Replayed schedule emits one reminder; acknowledgment reads back |
| U34 | B | Opt-in attendance executor; U14,U33 | `plugins/attendance/execute.ts`; AttendanceAttempt receipts | Revocation stops action; actual outcome read back before replay |
| U35 | C | Source-backed video resolution; U32,Source | `plugins/video-ingest/resolve.ts`; source-derived media reference | Resolved media belongs to the intended lecture revision |
| U36 | C | Download prepare/complete protocol; U12,U15,U35 | `src/workers/media/download.ts`; MediaBundle completion receipt | Interrupted bytes cannot become a completed media artifact |
| U37 | C | Fixed-command audio extraction; U05,U36 | `src/runtime/commands/extract-audio.ts`; audio artifact | Synthetic clip produces linked audio with correct duration |
| U38 | C | Metered STT chunk dispatch; U22a,U26,U37,Source | `src/workers/models/speech.ts`; `plugins/transcribe/chunks.ts` | Chunk boundaries, reservations and failures remain attributable |
| U39 | C | Transcript stitching/indexing; U38 | `plugins/transcribe/stitch.ts`; Transcript output | Overlap deduplicates; global timestamps remain ordered |
| U40 | D | Offline upload/course attribution; U15,U39 | `src/workers/media/offline-upload.ts`; attributed recording artifact | Offline input works without an online-video session; replay deduplicates |
| U41 | C | Highlight candidate/selection stage; U28,U39 | `plugins/video-highlights/select.ts`; HighlightSet candidate | Selected spans cite transcript and remain within duration |
| U42 | C | Screenshot capture/linking; U36,U41 | `src/runtime/commands/capture-frames.ts`; verified frame references | Screenshot, transcript span and playback position agree |
| U43 | C | Notice/date candidate extraction; U28,U30 | `plugins/notice-digest/graph.ts`; CalendarCandidate output | Unsupported dates remain unresolved with source spans |
| U44 | D | Calendar update/cancellation; U16,U29,U43 | `src/workers/knowledge/calendar.ts`; versioned CalendarEvent output | Stable event updates affect the correct class occurrence |
| U45 | C | Video-only notice comparison; U31,U39,U43 | `plugins/lecture-announcement-detect/graph.ts`; comparison state | Incomplete notice coverage prevents exclusive-source tag |
| U46 | D | Material edition/page anchors; U15,U32 | `src/workers/knowledge/materials.ts`; edition/page anchors | Anchors survive projection rebuild and preserve edition |
| U47 | C | Transcript/material alignment; U28,U39,U46 | `plugins/offline-mapping/graph.ts`; MappingResult output | One primary anchor or unresolved; candidates retained |
| U48 | D | Correction/alignment review; U40,U47 | `src/workers/web/ui/alignment-review.tsx` | Original speech, suggested edits and material text differ visibly |
| U49 | C | Study-page draft generation; U28,U42,U43,U45,U47,Source | `plugins/study-page-builder/graph.ts`; StudyPageDraft output | High-effort draft satisfies recovered content requirements |
| U50 | D | Page integrity checks; U49,Source | `plugins/study-page-builder/validate.ts`; integrity report | Broken anchors and missing required units fail validation |
| U51 | D | Versioned publishing/progress; U50 | `src/workers/knowledge/{publish,progress}.ts` | Approval binds draft version; progress survives reload |
| U52 | D | Calendar/knowledge graph view; U17,U44 | `src/workers/web/ui/{calendar,graph}.tsx` | Nodes/events open their source evidence |
| U53 | D | Connection/takeover/status UI; U10b,U21,U26,U33 | `src/workers/web/ui/{connections,status}.tsx` | Expiry, partial results and budget waits remain actionable |
| U54 | C | Chat and assignment draft workflow; U27,U31 | `plugins/{qa-chat,assignment-draft}/graph.ts` | Chat low/draft high; submission operation absent and denied |
| U55 | A | Release manifest/Worker packaging; U02,U10 | `cloudflare.config.ts`; `scripts/release/manifest.mjs` | Seven Worker bundles agree on contracts; tenant active image remains pinned |
| U55a (POST-DEMO) | A | Named-image registry/retention gate; U14,U55 | `src/workers/orchestrator/release-images.ts`; named-image configuration | Nonterminal run's image key/contracts cannot be removed or remapped |
| U56 (POST-DEMO) | A | Staging/cutover/rollback procedure; U14,U55a | `scripts/release/{stage,rollback}.mjs`; release runbook | After two releases, cold restart of waiting-user run reads back its retained image/version and effect receipts |
| U57 (POST-DEMO) | A | Harness component inventory/versioning; U09 | `harness/manifest.json`; eight component references | `harness/{system,guardrails,memory,tools,subagents,skills,scripts}/` and plugins resolve |
| U58 (POST-DEMO) | A/C | Harness propose/probe/compose loop; U57 | `scripts/harness/probe.mjs`; fixed-model candidate report | Candidate evaluated against fixed-model replay evidence |
| U59 (POST-DEMO) | A/Muse | Lesson accumulation/RSI candidate flow; U58 | `docs/harness/lessons/`; proposed RSI record, not AGENTS edits | Rejected lessons retained; no automatic AGENTS rewrite |
| U60 (POST-DEMO) | A/B | Tenant/privacy/recovery replay; U10b,U14,U18,U34,U51 | `tests/replay/U60.test.ts`; tenant/recovery receipts | Cross-user access and interrupted effects fail safely |
| U61 | A/D | Complete F1–F5 synthetic demo; U33a,U34,U45,U48,U51,U52–U54 | `tests/replay/U61.test.ts`; F1–F5 synthetic trace | End-to-end trace connects inputs, outputs and readbacks |
| U62 (POST-DEMO) | A/B | Authorized live SSU smoke in staging; U56,U60,U61,Source | `docs/evidence/U62/manifest.json`; private live readback references | Same-release live outcomes reported separately from synthetic CI |
| U63 (POST-DEMO) | A | Authorized exact-SHA production release; U55,U59,U60–U62 | `docs/evidence/U63/manifest.json`; exact-SHA deployment receipts | Current main `ALL`, bindings and deployed versions verified |

U04's five exact folders are `001-account-access`, `002-timetable-collection`, `003-lecture-review`, `004-calendar-alignment`, and `005-study-pages`, all beneath `specs/`. U09's generated output is exactly `src/generated/plugin-registry.ts`; U20's observed routes belong in `config/ssu/observed-routes.json`. Shared DO migrations are allocated through A, then included in the owning unit's changed-line count. Builders must not silently create a second migration owner.

U55a (POST-DEMO) uses `scheduling_policy: durable_object`, an explicit named `images` map, and an immutable release-to-key mapping consumed through `ctx.container.images`. Retain every image and compatible broker contract referenced by a nonterminal run; block an incompatible rollout/removal. A digest written in SQLite alone cannot guarantee that a future start can select that image. The [image-management documentation](https://developers.cloudflare.com/containers/guides/image-management/) and [Container API](https://developers.cloudflare.com/containers/api/durable-object-container/) describe this selection mechanism. U56 must verify configuration, Container inspection and the runtime's reported release after a cold restart; an empty image field or `running` alone is not successful version/readiness proof. These are required future checks, not tests already run.

The critical build path runs from bootstrap/feasibility through shared contracts, source acquisition, transcript/material evidence, study production and release. Independent provider, knowledge and collection lanes begin as their prerequisite receipts become available. A missing original remains a blank for source-fidelity acceptance; synthetic contract implementations may proceed with that limitation recorded. Scaffold existence alone never establishes feature readiness.

### 5.1 Mandatory slicing before broad units execute

The ledger contains **71 logical work boundaries**, not a claim that every boundary already fits a measured commit. The following broad boundaries must expand into concrete child cards before execution. This replaces an optimistic all-at-once scaffold with independently checkable changes; each child's actual changed-line count and §6 evidence remain required.

| Parent | Required child units | Why / completion of parent |
|---|---|---|
| U03 | `U03.1` pinned generator/provenance; `U03.2` derived constitution; `U03.3` local template overrides | Separate generated adoption from policy content; parent completes only when generated output is inventoried, AGENTS is unchanged and all overrides resolve |
| U04 | `U04.1` F1; `U04.2` F2; `U04.3` F3; `U04.4` F4; `U04.5` F5, each its own spec/plan/tasks seed | Five feature handoffs should not become one oversized commit; each seed independently resolves its sources and explicit missing fields |
| U08 | `U08.1` IDs/provenance + artifact envelope; `U08.2` execution/fault envelopes + cross-reference fixtures | Keep two contract families testable; each new feature later adds its own artifact payload schema through the single contract owner |
| U54 | `U54.1` qa-chat; `U54.2` assignment-draft and absence-of-submission contract | These have separate outputs and effort rules; neither can use the other's successful test as its proof |

U03's children run in order because the overrides depend on the pinned scaffold and constitution. U08.2 follows U08.1 because execution references use those IDs. U04's five children and U54's two children may run in parallel after their parent's external prerequisites, subject to the shared-file rule; their independent outputs do not justify an artificial sequence. Downstream parent references resolve through the §5 predecessor column, expanded to the child units. If even one child exceeds the approximate 400-line budget, split it again at a behavior boundary. U03.1's generated output follows the disclosed mechanical-file rule above; it cannot conceal large handwritten changes. No final commit count or completion percentage is asserted before the child cards and actual diffs exist.

### 5.2 Roadmap graph

<!-- supplement: spec §6-7 roadmap, added in Muse audit revision 2026-11-29 -->

The roadmap is data, not a picture. `roadmap/units.json` is generated from the §5 ledger — one record per unit: `unit_id`, predecessors, lane, state — and the graph view is regenerated from that file; the ledger remains the source the file is generated from.

Unit state is driven by CI events: `unclaimed → claimed → pr_open → ci_running → merged`. The non-CI states `blocked_source` and `blocked_authorization` (§2) are set manually in the data file; the graph never invents a state CI cannot observe.

**Ready** = every predecessor is `merged` and the unit is `unclaimed`. An agent claiming a ready unit is the division-of-labor act; this mechanizes the §1.1 ready-unit free zone. Every PR must carry its unit ID — that link is what makes CI events addressable to roadmap nodes. On each merge, a bot regenerates the graph view and commits it with `[skip ci]` in the commit message, so regeneration cannot retrigger CI.

> **Addendum revision (2026-11-29):** Status since this plan's revision: the §1.2 demo path is **complete — 15/15 units merged** (PR #11–#32). The post-demo branches from the landed roadmap addendum (BA, ST, VX, MY, RI) are registered in units.json revisions 2–3. Units that depend on still-blank ORIGINALS_FIELDS items — BA11 (measured part), BA12.1, BA15, and VX03/VX04/VX07 (paid GPT-Live admission) — were registered **blocked**; VX03/VX04/VX07 have since been rescoped to recording + rolling MAI transcription and unblocked to `unclaimed` (ROUND3_SUPPLEMENT; decisions.tsv), while BA11, BA12.1 and BA15 remain `blocked_source`. See ADDENDA_SUPPLEMENT.md §2 and §7.

## 6. Evidence required for every unit

Evidence lives in the PR and the decision record, at workroom level: the PR body carries the blast-radius section and the red→green output, a `decisions.tsv` row records the decision, and a short readback note in the PR records the persisted effects that were reread. No separate per-unit manifest files, readback hashes, or sanitized-log archives are kept — the PR and CI already record them. Until evidence is actually produced, task cards display the proof as `____ (not produced)`, not fabricated paths. Completion requires real resolvable artifacts or an explicit N/A. This plan creates none of those execution receipts.

<!-- supplement: spec §6-7 roadmap, added in Muse audit revision 2026-11-29 -->
The completion note for each unit records its terminal state (`merged`) so the roadmap graph (§5.2) and the evidence record cannot drift apart.

| pstack step | Required evidence |
|---|---|
| in-your-own-words, architect | Goal restated; exported types/signatures and module placement recorded before implementation; no duplicate contracts or exported `any` |
| tdd | Actual red→green behavioral evidence, then the same behavior passing; every committed unit typechecks |
| prove-it-works | Exercise the implementation boundary and reread persisted effects; label fake transport, local runtime, deployed synthetic, or live SSU explicitly |
| blast-radius | PR `## Blast radius` names changed producers, callers/consumers, failure exposure, and covering tests |
| show-me-your-work | Append `decisions.tsv` row using its exact existing columns: `시각`, `결정`, `이유`, `주체`, `근거`; include unit ID, why, and evidence |
| sequence-verifiable-units | One observable unit per commit; measured diff count; preserve typecheck and affected-test evidence |
| explain-the-number, guard-the-context-window | Identify the measured quantity and SHA; keep concise summaries with full sanitized outputs in the receipts |

Normal verification is typecheck + `test:affected` + readback. Follow `CI_PLAN.md` for ALL/SELECTED/SMOKE semantics. Never describe selected or synthetic tests as complete live verification. A documentation-only unit may record “N/A: no runtime behavior changes” for runtime red/green; unexplained omissions are incomplete. Public evidence must exclude credentials, cookies, provider keys, student schedules, recordings, and raw course bodies.

**Builder acceptance:** another builder can open the PR, locate the actual output and exact source/fixture revision, reproduce the command, inspect the readback note, and identify unresolved blanks without a clarifying question. That is a handoff-quality criterion, not an inter-agent PASS condition. Under `fix-root-causes`, a failed boundary test changes the defective design/implementation; do not remove the assertion to produce green. Under `never-block-on-the-human`, complete ready reversible work while recording the precise blocker elsewhere.

## 7. Acceptance coverage and completion

Per-feature acceptance for F1–F5 is fixed in `SPEC_DRAFT_v2.md` §4 and in each feature's `spec.md`; it is not restated here. This section keeps only the cross-cutting deltas and the inferred estimates this plan adds.

**[Inferred—estimate of the owner's `1:1` intent]** One accepted primary material anchor per transcript span, preserving alternative candidates and unmapped spans; repeated speech may share an anchor. This permits inspectable correspondence without inventing matches for digressions. Contrary owner examples disconfirm the interpretation. Lecturer speech, material-derived explanation, STT correction suggestions, and suspected textbook typos remain distinct.

**[Inferred—estimate]** Study-page publication binds to a user-reviewed version, following the draft's reported manual workflow; a contrary original rule or owner instruction changes that gate. Submission is always performed by the user: register no submission tool, including an approval-enabled variant.

Complete cross-cutting acceptance includes cost reservation for classifiers, STT, retries and fallback; only low/medium/high reasoning; no silent escalation; idempotent recovery; source provenance; and per-user isolation. Configure the actual authorized budget; do not import another project's spending allowance.

The three §6-2 decisions remain reasoned design defaults: bundle plugins so the deployable registry and permissions are inspectable; use a generic low-effort choice model because Jev product entitlement is unverified; enforce hard caps because notification cannot prevent concurrent overspend. Contrary installation requirements, verified Jev entitlement, or an explicit budget-policy change trigger a recorded revision. These choices do not require an owner question merely because the earlier reference left them open.

U62–U63 (POST-DEMO) occur only with the relevant deployment, spending, and live-session authorization. A release is complete when its exact SHA, Worker versions, readbacks, known limitations, and rollback target are recorded. Green CI certifies the declared checks; live SSU support is claimed only for behavior actually observed.
