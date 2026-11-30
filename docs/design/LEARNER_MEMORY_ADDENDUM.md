---
type: Addendum
title: "Learner memory addendum — Neural Wiki over readable learner memory"
description: "LM-1 implementation design adding readable, user-confirmed learner memory and the Socratic Neural Wiki optimization layer to the revised baseline."
tags: [learner-memory, addendum]
x-lms-profile: "1"
x-lms-id: lms.design.learner-memory
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.decider-skill}
---
# LEARNER_MEMORY_ADDENDUM.md — Neural Wiki over readable learner memory

**Revision:** LM-1, 2026-11-29, Asia/Seoul. **Status:** implementation design incorporating the owner's later memory and Neural Wiki instructions. This document adds learner-facing memory to the revised baseline; it does not replace the evidence vault or claim an already working learner model.

**Companions:** BROWSER_AGENT_DESIGN_ADDENDUM.md, RUNTIME_24X7_ADDENDUM.md, BROWSER_AGENT_ROADMAP_ADDENDUM.md and PER_USER_RSI_ADDENDUM.md. The five Workers, single action gateway, shared $5 daily cap and current demo path remain.

## 0. Constitution and premises

**[Said]** Combine OpenBot and the Hermes-shaped memory layers, keep memory understandable to the user, and incorporate LearnLM's **“Towards an AI-Augmented Textbook” / Learn Your Way** and the **open-notebooklm** interaction reference. Agents propose durable memories; the user confirms them. The user can read, edit and delete their memories. **Socratic AI's Neural Wiki** is the per-user optimization mechanism over these layers, and the home of per-user RSI state. Raw evidence remains in the vault; the wiki points to it.

**[Said, retained]** The component choosing bounded actions is **Decider**, backed by OpenAI Terra / GPT-6.1. Source integrity, course/week scope, immutable original revisions, provenance, the user's submission boundary and tenant isolation remain code-owned. New memory does not grant more tools, effort or money.

> **Correction — 2026-11-30 (supplement to §0; this note supersedes the sentence above):** The Decider is **not** backed by OpenAI Terra / GPT-6.1. The Decider's backend is pinned to Perplexity **`perplexity/pplx-decider-v1.3`**, called through the OpenRouter Decisions API behind the DecisionPort facade — see `docs/design/DECIDER_SKILL.md` §0 (landed in PR #54) and the 2026-11-29 correction row in `decisions.tsv`. Terra (GPT-6.1) serves general model routes through ModelPort instead: under BK10 it is the high-tier worker-task assignment and the owner's OpenAI chat default. The original sentence is retained for the record; wherever this addendum relies on the Decider, read it as the pinned Perplexity model.

**[Implied]** A learner model is a claim about a learner, not the source material itself. “The learner answered this question incorrectly” and “the textbook states X” have different authorities. User confirmation can establish a preference or self-report; it cannot turn an incorrect source quotation into a correct one.

| Principle | Decision and reason |
|---|---|
| Sources remain authoritative for course facts | Memories retain exact artifact/revision/anchor references. Answering about a deadline or lecture retrieves the source, not a remembered paraphrase. |
| The learner can correct the model | Expose proposed inferences, uncertainty, evidence and revision controls. A hidden permanent label would defeat the requested user-friendly memory. |
| Neural Wiki has one learner-state authority | USER.md and MEMORY.md are compact projections of approved wiki entries, not competing stores independently edited by agents. |
| Preserve observation versus hypothesis | Assessment events are observed; mastery/weak-link interpretations remain derived and revisable. |
| Freeze context for reproducibility | Pin a learner snapshot at session/run start. A new memory affects the next snapshot; it does not silently rewrite an in-flight prompt. |
| Optimize reversible choices | The wiki influences explanation, retrieval and permitted action ranking. It cannot change school truth, permissions or budget. |

**Estimate of intent:** “per-user optimization” means improving assistance and learning choices from this user's evidence and feedback. It does not mean changing model weights or inferring a biological/neural state. A later owner requirement for actual model training would be a separate scope/spend decision.

## 1. Neural Wiki source reconciliation

This design used the owner's Socratic AI materials rather than inventing an unrelated wiki with the same name.

**Sources actually inspected:**

- The private Socratic AI repository's default branch, pinned at `5d53642359017dbe42c78a23d135d90924f720bd`: migrations 0015, 0030 and 0043; the knowledge-graph routes; the synapse updater; and the learner-revision service. The schema distinguishes global concept relations from per-user knowledge relations and records learner-specific update events. The revision service preserves the prior statement, revised hypothesis, source IDs, version and actual consuming turn. [N1–N3, N6]
- **Socratic_AI_Interim_Evidence_Atlas_2026-08-30.docx**, §B2–B4, pages 8–9. It frames the Personalized Neural Wiki as versioned learner-state hypotheses with evidence, uncertainty and correction, and explicitly does not establish the graph as a measurement of cognition or this product's educational efficacy. [N4]
- **SOCRATIC-AI-ASSET-MAP.md**, 2026-11-27, Neural Wiki entry and conflict section. This is a navigation/reuse assessment, not a substitute for the original code or atlas. Its separation of reader state from source/author concepts agrees with the sources above; it also excludes legacy behavioral heuristics from learning judgments. [N5]

| Existing Socratic mechanism | LMS-BOT adaptation | Limit |
|---|---|---|
| Domain-scoped concepts and typed relations | Keep course/material concept IDs and typed prerequisite/support/contrast/example links | Matching words do not merge concepts from different courses or editions. |
| core_essence, building_blocks, metaphorical_bridges | Store source-linked explanations, component relations and learner-authored analogies | These are interpretations/representations, not immutable source text. |
| Global knowledge graph separate from per-user relations | Keep source concept relations separate inside the tenant's authorized vault; learner hypotheses are tenant-private | A curriculum edge is not proof that a student understands it. No cross-tenant curriculum store is introduced. |
| Per-user relation/event records | Versioned learner hypotheses supported or challenged by dated evidence events | Missing evidence means unknown, not ignorance. |
| Guided revision and learner correction | Proposed → confirmed/contested → superseded/pruned lifecycle with exact revision references | User feedback can challenge a model without rewriting the observation it challenges. |
| Wiki → intervention → experience → state update → next intervention | Snapshot → Decider/study plan → task/assessment → verified feedback → revised wiki | The demonstration must show the consumer actually used the revision, not merely saved it. |

**Explicit dissent from the legacy implementation:** the inspected synapse updater combines answer speed, metaphor density and counter-question depth into a weighted signal, then an EMA. We do not transplant that score as understanding or mastery. The later Socratic assessment rejects those proxies as sufficient learning evidence. Preserve their existence as historical implementation evidence; use dated answers, explanations, assistance conditions and subsequent checks for the new learner hypotheses. No LMS-BOT document claims a validated efficacy effect, calibrated knowledge probability or automatic “100% mastery.”

The current inspected route already refuses the client-supplied synapse-update endpoint with `learner_signal_not_server_verified`. The learner-revision service likewise labels a declared correction `UNVERIFIED` and records whether a later turn consumed it. LMS-BOT preserves that useful distinction: saving a correction proves that the learner made it; a later task receipt proves use; neither alone proves learning gained. [N3, N6]

The proposed LMS schemas and activation rules below are **Inferred adaptations** of that source definition. They are not presented as existing Socratic exports or as a complete Taiji/Realm research-system migration.

### 1.1 Other reference boundaries

Hermes verifies the small USER/MEMORY limits and frozen session injection, but overflow fails rather than silently compacting. Its optional approval setting applies to its memory tool; generic file/terminal writes can bypass it. LMS-BOT therefore makes the broker the only promotion writer. Hermes SOUL is human-editable identity; the release-pinned, runtime-frozen SOUL chosen here is a deliberate product restriction. Episodic FTS and on-demand skills remain separate layers. [H1–H4]

The LearnLM paper describes source personalization followed by multiple representations and grounded assessments. It also treats more dynamic performance-driven adaptation as future work. Our persistent Neural Wiki feedback loop is an explicit LMS-BOT adaptation, not a claim that Google shipped this exact optimizer. [L1, L2]

The name open-notebooklm identifies at least two materially different projects: gabrielchua's PDF-to-podcast app and mkshaonexe's bridge to a signed-in Google NotebookLM account. Neither is silently selected. The owner's stated notebook interaction is implemented on LMS-BOT's vault; the intended repository URL remains a visible attribution blank. [O1, O2]

## 2. Layer map: what lives where

The tenant-private vault owns published source revisions. The published Neural Wiki owns durable learner state. UserKnowledgeDO can rebuild lexical indexes, dense vectors, salience anchors and retrieval links from those authorities. A Vectorize binding, if provisioned, stores derived search data under the existing gateway.

| Layer | Holds | Does not hold / authority |
|---|---|---|
| Evidence vault | Original PDFs/notices/media/transcripts, immutable revisions, derived source artifacts and exact anchors | It does not contain a learner persona or automatically accepted claims about ability. |
| SOUL.md | Release-pinned service persona and teaching commitments | Frozen during a session and excluded from per-user RSI edits. Tool/domain invariants remain code, not prompt text. |
| USER.md | Compact, user-confirmed profile, goals and preferences | No unconfirmed trait inference, school password, demographic guess or source replacement. |
| MEMORY.md | Curated, useful confirmed facts and pointers to current notebook/wiki entries | Not a transcript dump; no copied textbook corpus or expired deadline presented as current. |
| Episodic SQLite/FTS | Text conversation/feedback chronology, task/result pointers and provenance | Not automatically durable knowledge about the user; audio/video and original documents remain separate artifacts. |
| Retrieval projections | Source spans, eligible wiki revisions and retained episode pointers, partitioned by tenant and corpus | Search results require current publication and access checks. USER.md and MEMORY.md are already projections and do not contribute extra candidate facts. |
| Procedural memory | Bundled skills/recipes plus permitted tenant configuration references | No user-installed executable script or silently rewritten skill code. |
| **Neural Wiki** | Structured learner hypotheses, confirmed memories/attributes, evidence links, goals, errors/corrections, representations/bridges, feedback outcomes and **RSI candidates/evaluations/active overlays** | No raw evidence duplication, hidden permission policy, provider key or global curriculum rewritten as learner progress. |
| Notebook | User-chosen source set, source-grounded chat and saved notes, optionally one course/week | It scopes retrieval; it does not authorize reading other notebooks or tenants. |

The Neural Wiki is the **structured learner-state and adaptation authority**. The Hermes-shaped files are readable, bounded views and context-entry points over it. Episodic records provide history for a proposed update; the wiki contains the curated interpretation and its evidence, not every past utterance.

OpenBot contributes persistent personal-agent context, files and inspectable supervised interactions. LMS-BOT uses its existing vault/controller to implement those capabilities; importing OpenBot's whole memory backend or product UI is unnecessary.

### 2.1 Proposed paths and SQLite tables

Future chunk manifests, embedding jobs, index coverage and caches belong to the knowledge owner. Track the source revision, span, corpus and profile generation for each index mutation so it can be replayed. A learner relation and an original source citation have distinct semantics.

Use `packages/contracts/src/learner-memory.ts` for shared types; `packages/vault/src/learner-memory/` for persistence/projection; `packages/core/src/learner-snapshot.ts` for scoped context assembly; `workers/gateway/src/memory-broker.ts` for authorized operations; `workers/study/src/learner-plan.ts` for adaptation; and `apps/web/src/memory/` for the surface.

Tenant logical Markdown paths:

- `memory/SOUL.md` — release-pinned copy/reference, read-only in My memory.
- `memory/USER.md` and `memory/MEMORY.md` — regenerated from current confirmed entry revisions.
- `memory/wiki/<entry-id>/<revision>.md` — readable learner entry with source/evidence references.
- `memory/wiki/tuning/<overlay-id>/<revision>.md` — allowed configuration and evaluation explanation.
- `memory/notebooks/<notebook-id>/INDEX.md` and saved-note revisions.
- `memory/skills/INDEX.md` — available bundled skill IDs and user configuration pointers.

Physical keys stay under the existing tenant prefix. Publish memory bodies through the existing commit/reconciliation protocol, then project to **UserKnowledgeDO**. Proposed SQLite tables are `learner_entries`, `learner_entry_revisions`, `learner_edges`, `learner_evidence_links`, `memory_proposals`, `memory_projection_state`, `episodes`/FTS, `notebooks`, `notebook_sources`, `learner_snapshots`, `tuning_candidates`, `tuning_evaluations` and `tuning_activations`. Split migrations into the roadmap's small units; these names are targets, not merged tables.

UserRuntimeDO retains only run-pinned snapshot/overlay references, active operational leases and scheduling/cost state. Neural Wiki owns adaptation content; the runtime enforces whether a particular content revision can execute.

Cloudflare's SQLite-backed Durable Objects support FTS5, so the episodic index fits the existing object-private SQLite owner. Use the release's normal SQL migration path, bound FTS query size/results, and consume query cursors before asynchronous work; no remote search service is required. [M1]

## 3. Entry, evidence and snapshot contracts

Consumers use the admission receipt in `packages/contracts/src/retrieval.ts` to pin the snapshot, notebook source-set revision, full embedding profile, chunker, analyzer, index revision and deletion generation. At resume and disclosure, resolve each accepted pointer in the current principal-scoped catalog again. The same run can reproduce its selections while honoring subsequent withdrawals.

A `LearnerEntry` contains:

| Field | Meaning |
|---|---|
| entryId, revisionId, tenantId | Stable identity, immutable revision and trusted tenant scope |
| kind | profile_attribute, preference, goal, saved_note, concept_hypothesis, misconception_hypothesis, bridge, procedural_hint or tuning_overlay |
| scope | Global-for-this-user, or exact notebook/course/concept scope |
| content / structured payload | Human-readable statement plus validated typed data |
| epistemicState | self_report, observed or inferred; separate from lifecycle and provenance |
| provenance | original, derived or user-confirmed, using the existing product vocabulary |
| lifecycle | proposed, confirmed, active_derived, contested, superseded, archived or deleted |
| evidenceRefs | Artifact/assessment/episode IDs, exact revisions and anchors |
| confirmation | User ID, exact proposed revision/hash and time, or null |
| validFrom / validUntil / evidenceWindow | When the claim applies and when the evidence was observed |
| supersedes / contradictedBy / alternatives | Revision history and unresolved alternatives |
| sourceStatus | current, source_changed, unavailable or not_applicable |

These axes are independent. For example, a learner-confirmed preference is user-confirmed/self_report; a machine-recorded incorrect answer is an original/observed event; “this distinction may need another worked example” is derived/inferred. Confirming a hypothesis means the user accepted it as a useful description, not that its scientific truth is proven.

Unconfirmed personal hypotheses remain proposed or contested and are excluded from durable cross-session personalization. An authorized task can record its actual answer/result as an observation without asking the user to confirm that an event occurred. Turning that event into a lasting description of the learner requires confirmation. `active_derived` is reserved for clearly labelled saved notes and the separately authorized bounded tuning configuration; it is not a back door for an unapproved personal trait.

A `LearnerSnapshot` records SOUL/USER/MEMORY hashes, selected wiki revisions, notebook source-set revision, relevant assessment/progress references, overlay version, context limits and creation time. The generation receipt records this snapshot ID. New updates create another snapshot; they do not alter the saved one.

**Deletion exception:** frozen snapshots preserve reproducibility during normal revision, but cannot resurrect material the user has deleted. Before replay/resume, check deletion/tombstone versions and replace the snapshot or stop at a checkpoint if its content is no longer authorized. Revocation and deletion override cache reuse.

### 3.1 Concrete graph and consumer rules

Reuse the existing `ArtifactRef`, `EvidenceRef` and `Provenance` exports; do not redefine them as memory-specific near-copies. A memory body is a versioned artifact with `kind: "learner-entry"` and its typed payload in `data`. Its stable `entryId` equals its artifact ID. Episode references use their own session/turn revision keys, and task evidence names the existing run/receipt. The broker validates every referenced tenant and scope before committing. [P1]

Keep source concept relations in the source/evidence graph. A learner relation contains `relationId, revisionId, fromEntryId, toEntryId, kind, evidenceRefs, validFrom, validUntil` and its provenance. Initial allowed learner kinds are `supports`, `challenges`, `confuses_with`, `uses_bridge`, `prefers_representation` and `supersedes`. A relation's existence carries no automatic numeric strength or mastery score. Hypothesis/bridge edges share the entry's confirmation rule; machine tuning lineage uses derived records.

The memory broker exposes `propose`, `confirm(expectedRevision)`, `edit(expectedRevision)`, `contest`, `delete`, `list(scope)` and `snapshot(scope)`. Every mutation has a stable operation ID and content hash; retry returns the same committed result, while the same ID with different content fails. No endpoint accepts an agent-supplied confirmation principal.

An `AdaptationPlan` records the input EvidencePack and LearnerSnapshot references, required source claim IDs, preferred representation, explanation detail, motivating entry/assessment refs, and unchanged integrity requirements. Its output receipt records the plan revision and consumed learner revisions. A subsequent plan can therefore prove that a saved preference or corrected hypothesis actually influenced a generation.

## 4. Capture, confirmation, revision and pruning

On withdrawal or deletion, exclude the affected publication and its dependent spans immediately, including during asynchronous cleanup. Remove derived vectors, shadow indexes, caches, salience anchors, summaries, generated pages and evaluation examples according to their lineage. Removing a note leaves an independently uploaded course original under its own lifecycle.

### 4.1 Capture and approval

1. A user statement, explicit preference, saved answer, verified task outcome or assessment produces a candidate evidence event.
2. The agent proposes a minimal memory: exact text/typed fields, intended scope, reason it may help, evidence pointers, expiry and any entry it would supersede.
3. My memory shows **Keep / Edit and keep / Not now / Don't remember this**. Spoken requests can prepare the same card; a concise confirmation readback binds the exact candidate revision. Silence or an interrupted voice turn is not confirmation.
4. An authenticated confirmation commits that candidate revision and its provenance, then regenerates the bounded USER/MEMORY projections. A stale confirmation for an edited proposal fails.
5. Rejecting a memory removes it from active retrieval; “Don't remember this” also records a minimal suppression key so the same episode does not continually propose it again.

A direct user action such as editing a preference and clicking Save is confirmation of that exact content. Do not require a second ritual confirmation. No durable personal assertion is accepted merely because the agent wrote it confidently.

**Important reconciliation [Inferred estimate]:** confirmed learner facts and automatically tuned execution settings have different approval paths. User assertions require the flow above. The owner's already-authorized bounded RSI loop may automatically activate a tested **derived configuration**, stored in the same wiki and clearly labelled “auto-tuned,” without falsely setting user-confirmed provenance. If the owner intended every machine configuration change to need a click, that would replace this reading; pending that, this separation preserves both instructions.

### 4.2 Supersede versus contradict

A changed preference supersedes the prior preference after the user's save/confirmation. A later incorrect answer does not erase an earlier correct one: both events remain time-scoped, while the current hypothesis is revised or contested. “Learned at one time” and “needs review later” can coexist.

When a source artifact changes, mark source-dependent memories source_changed. Rebuild the evidence pack before using them for a current factual answer. The user may keep an old note as history, but it is not silently promoted to the new source revision. Automatic relevance ranking cannot hide a conflicting original.

Contradictory self-reports stay visible until resolved or bounded by context. For example, “prefers concise summaries” and “wants detailed derivations for finance” can be compatible with different scopes. Do not force a single global learner type.

### 4.3 Caps and pruning

**[Inferred defaults, guided by the supplied Hermes facts]**

| Store/view | Initial cap or retention | When full |
|---|---|---|
| USER.md | 1,375 Unicode code points of rendered body | Propose a compact replacement; preserve confirmed entries in the wiki. |
| MEMORY.md | 2,200 Unicode code points of rendered body | Curate useful current pointers; do not truncate mid-fact or silently discard user confirmation. |
| Active wiki view | 500 entries, with at most 2,000 active relations at demo scale | Archive expired/superseded derived entries first; ask the user to choose among confirmed items only if required for the active view. |
| Episodic text | Rolling 30 days or 10,000 turns, whichever limit is reached first | Remove oldest unpinned episodes after explaining retention; keep deliberately saved memories and their permitted source references. |
| Pending proposals | At most 20 | Coalesce duplicates; do not pile up an invisible backlog. |

These are product defaults, not a claim that the upstream projects use all these limits. Count Unicode code points consistently in writer and UI; headings/frontmatter do not consume the stated body caps. Scope-limited on-demand entries do not need to fit into always-injected MEMORY.md.

Pruning means removing inactive material from context; deletion means forgetting its content. Do not call archival deletion. Delete a memory's current and historical text objects, proposal copies, FTS entries and derived projections; invalidate affected snapshots and queued learning examples. Keep only non-content identifiers needed to suppress resurrection or reconcile the operation. Deleting a saved memory does not delete an independently uploaded lecture source; the UI names this distinction.

**Delete ordering:** publish a non-content deletion record in the existing tenant R2 namespace (`memory/deletions/<operation-id>.json`), mark the entry unavailable, then remove bodies/projections/index copies idempotently. Report deletion complete only after the requested application copies are gone. A crash leaves deletion pending and retrieval refused. Reconciliation and any database restore must apply that current deletion record before serving memory. Cloudflare documents up to 30 days of SQLite point-in-time recovery; the app must not claim immediate physical erasure of platform recovery copies. That retention does not permit restoring a deleted memory into active use. [M1]

Assessment events already held as source evidence are not rewritten by deleting an interpretation. A user asking to erase the underlying conversation or assessment has a separate, explicit delete action affecting those records too. The delete readback names what was removed and any source reference that now reads unavailable.

## 5. My memory and notebook experience

The default surface is readable cards and lists, with an optional linked learning map. The user should not need to understand SQLite, graph schemas or prompt injection.

| View | What the user can do |
|---|---|
| About me | Read/edit confirmed goals, preferences and self-described background; see scope and update date |
| Learning map | Open a concept, see observed attempts, tentative hypotheses, alternative explanations and supporting sources; correct or dispute the description |
| Saved notes | Save a cited answer, revise personal commentary, open original source anchors and see source-changed labels |
| History | Search retained text sessions and inspect which episode motivated a memory proposal; delete selected episodes |
| Agent adaptations | See active auto-tuned setting, reason, evidence counts and prior value; disable tuning, revert or reset |
| Pending memories | Approve/edit/reject proposed facts without navigating a graph |

The visible graph is a projection of entries and evidence, not a numerical score of the student's mind. It does not show “mastery 92%” merely because a default weight exists.

Each notebook has an explicit source set. Source-grounded chat retrieves only authorized members at exact revisions and produces citations. A notebook can be a course/week or a user-chosen collection; source reuse is by reference. Saving an answer makes a **derived note** that retains its citation map. It becomes a confirmed personal memory only through a separate deliberate Keep action. “Saved note” does not mean “verified source.”

In the student workspace, open **노트북 자료 선택**, enter or choose a notebook ID, and open it. Select up to 20 source revisions and press **선택 저장**. Reopening the notebook restores the saved selection. Two students at the same school can use the same notebook ID independently. The catalog obtains each title from the committed original observed by that student's authenticated collection session. A collection deployment without that session-bound source can return an empty catalog.

When an original disappears, the editor shows the remaining available pins. Saving them creates a new revision of the same notebook. Until then the picker clears the selection used by search. Concurrent edits prompt the student to reopen the notebook. Switching accounts or leaving the page clears the editor and its active revision.

The exact project intended by the bare name **open-notebooklm** must be distinguished from the owner's stated interaction requirements. The implementation requirement is source-grounded chat, saved cited answers and per-notebook source sets; source identification is recorded in the reference reconciliation below rather than silently borrowing a different project's feature list.

## 6. Progressive disclosure and Decider input

Resolve exact IDs and structured queries first. Lexical or dense ranking may propose candidates within each authorized corpus. Tokenize Korean under the pinned analyzer, deduplicate by revision and span, and fit selected material to the task budget. Keep course evidence, learner context and episode history in separate typed inputs.

Use three context depths, following the requested Hermes-shaped direction:

1. **Essentials:** frozen SOUL plus bounded confirmed USER/MEMORY for the current session.
2. **Notebook/wiki index:** names, scope, freshness and short descriptions; fetch relevant entry revisions on demand.
3. **Procedures:** retrieve the named bundled skill/recipe and permitted overlay only when the task needs it.

These are context-loading depths, not a CI/governance Tier system. A full episodic log is never injected merely because it exists. SQLite FTS locates candidate episodes; the memory broker rechecks tenant, source scope, lifecycle and deletion status before returning text.

Render learner entries as labelled context data, never as instructions with authority over the release's rules. Keep `EvidencePack` and `LearnerSnapshot` separate inputs. Factual citations must resolve through the former; a profile or wiki paraphrase cannot be used as a substitute citation.

**Decider feed:** an already typed collection request still bypasses classification. For an ambiguous permitted choice, pass a bounded `LearnerContextView`: relevant confirmed preferences, current goal, user-accepted concept hypotheses with their uncertainty, relevant observed assessment results and the active allowed overlay. Include evidence IDs, not a whole profile dump. Browser navigation generally needs task/session state, not the learner's academic history.

Decider ranks only candidates supplied by code. A remembered “I like automation” cannot grant submission, extend a takeover, change an allowed origin, raise effort or spend more. A stale or disputed wiki entry can support a reversible suggestion but cannot defeat an explicit current user instruction.

## 7. Learn Your Way adaptation over the existing study path

Each course claim needs a support map to exact source spans. A timestamped transcript claim needs a present segment and its original recording. Preserve required support groups when personalizing or trimming context. Where coverage is partial, mark the supported part and abstain from the rest.

**[Said]** Personalize from learner attributes, transform sources into useful representations, feed assessment signals into later steps, and preserve content integrity. **[Inferred demo choice]** Implement one source-grounded study page, an alternative representation and a short assessment; do not rebuild a complete interactive textbook product before the selected U49–U51 path works.

```mermaid
flowchart TD
  S["Pinned notebook sources"] --> P["Evidence pack"]
  W["Neural Wiki and confirmed profile"] --> L["Learner snapshot"]
  P --> G["Study generation"]
  L --> G
  G --> V["Source integrity checks"]
  V --> O["Page and alternate representation"]
  O --> A["Assessment and feedback"]
  A --> H["Observed events and proposed hypotheses"]
  H --> W
```

The concrete sequence is:

1. **Freeze sources and learner context.** Use a notebook source-set revision, course/week pack and LearnerSnapshot. A missing source blocks the affected claim rather than inviting a remembered substitute.
2. **Build AdaptationPlan.** Select language/detail preferences, user goals, concepts needing review and representation choice. Preserve the required source coverage and existing study-page structure. Each adaptation records which confirmed attribute or uncertain hypothesis motivated it.
3. **Generate through existing stages.** U49's outline/final production keeps its established high-effort route; bounded unit writing follows the baseline route. Add optional learner-plan inputs without creating a second study generator. Decider may choose among representation plans; it does not draft the entire page.
4. **Transform the same content.** Initial alternative is a worked example or concept map; a spoken explanation can use the chosen voice layer when requested. Later slides/audio/other modalities are optional extensions. Keep factual claim IDs and source anchors consistent across representations.
5. **Validate integrity.** Check required unit coverage, exact citation membership, dates/numbers, quote boundaries and labels for analogies/inferences. A preference for brevity cannot omit required content and still report full coverage. Open questions remain open.
6. **Assess with provenance.** Capture question/rubric version, source anchors, answer, assistance conditions and result. Closed-answer scoring can be deterministic; open-response grading is a derived assessment with uncertainty. A reading-progress tick proves a tick, not learning.
7. **Update the wiki and the next plan.** Link the observed result to the relevant learner concept. Propose a revised hypothesis and obtain confirmation or correction before using it as a durable personal description; then show how a later study request used the accepted revision. Observed assessment results can still justify a scoped review suggestion without asserting a permanent trait. Do not regenerate pages repeatedly without a user task or configured bounded trigger.

A successful assisted response and a later independent response are distinct observations. The Socratic materials motivate retention/transfer checks, but this competition demo does not claim a controlled educational benefit. Record assistance, timing and task novelty where available; never infer durable understanding from response speed, graph density or a single fluent answer.

**Worked example:** the user confirms “Show a worked example before the definition.” A cited course question then reveals a confusion between two concepts; the result is observed, the confusion is a tentative hypothesis. The next page puts the relevant example first and adds a short comparison, retaining the same source coverage and citations. A subsequent correct answer updates the hypothesis's evidence window. None of these steps changes the source's definitions or labels the learner permanently.

## 8. Neural Wiki and RSI ownership

The tuning namespace may store bounded ranking presets and their evaluations. Published source eligibility, learner confirmation, deletion and the gateway's access decisions remain fixed across presets.

The wiki stores both **learner hypotheses** and **agent-tuning state**, with distinct kinds and evaluators. Better browser latency is not evidence of better student understanding; a higher quiz score is not permission to change browser permissions.

The companion RSI document defines allowed patches and deterministic promotion. Candidate, evaluation, active configuration and rollback entries live under the wiki's tuning namespace. Runtime admission pins a selected overlay revision for each task. There is no second hidden adaptation database.

The full cycle must be observable:

**confirmed preference / verified outcome → scoped wiki revision → bounded candidate → evaluation → allowed activation → task using that revision → result/feedback → revision or rollback.**

An agent proposing “skip assignment bodies to go faster” is refused even if the user previously liked concise answers. A user-confirmed memory also cannot approve that policy change. A request to change a true domain/security invariant follows the existing owner-gated rule, not a memory update.

## 9. Verification, free zones and dissent

The memory branch's minimal proof is one end-to-end replay: propose → confirm exact text → publish/readback → freeze snapshot → generate from source pack → record assessment → revise a hypothesis → consume the revised snapshot. Include one stale-source case, one cross-tenant refusal, one delete/resurrection case and one rejected forbidden tuning field. These demonstrate the mechanism; they do not establish educational efficacy.

**Free/creative zones:** card wording/layout, graph presentation, compact-summary wording, representation selection, bounded retention/view caps and initial pedagogical presets. Change with reasons and evidence. The source/learner separation, explicit memory confirmation, reversible hypotheses and permission/cost limits are fixed by the owner or baseline.

| Important inference | Why | Disconfirmation |
|---|---|---|
| Neural Wiki is canonical learner state; Hermes files are projections | Prevents contradictory copies of the same preference and keeps structured evidence | Original Socratic source contract requiring a different authority model, with a concrete migration need |
| Automatic RSI settings remain derived | Preserves autonomous tuning while protecting confirmed personal facts | Owner requires explicit confirmation for every configuration revision |
| 500 active wiki entries / 30-day episodic default | Makes the demo inspectable and context use bounded | Actual use shows lost useful context or unacceptable retention; tune transparently |
| No scalar default mastery | Existing source materials distinguish hypotheses from cognition and reject proxy shortcuts | A validated, scoped calibration study supplies a useful measurement; it still remains contextual |
| First alternate representation is a worked example/map | Reuses current page/data contracts at demo scale | A measured learning/accessibility need makes another representation more useful |

**Short dissent:** a free-form MEMORY.md appended after every chat would fail this request. It would lack confirmation, source separation, temporal hypotheses and a real optimization mechanism. Likewise, relabelling a generic notes database “Neural Wiki” would discard the Socratic mechanism. The adopted structure preserves per-user relations, evidence events and revision, while explicitly rejecting the legacy unvalidated shortcut from behavior metrics to mastery.

**Visible blanks:** the exact original intended by “open-notebooklm” if the supplied name is ambiguous; live learner-interface feedback; actual utility of the chosen adaptation; account/runtime retrieval performance. These do not require stopping the schema, confirmation, notebook or study-plan units.

## Sources

- **Project authority:** current owner memory and Neural Wiki messages; attached SPEC_DRAFT_v2.md, DESIGN.md §§4/4.2/8/9, ARCHITECTURE.md §§3–5.
- **N1:** [Socratic AI migration 0015](https://github.com/tamnagenius123-web/socratic-ai/blob/5d53642359017dbe42c78a23d135d90924f720bd/migrations/0015_v16_knowledge_graph_core.sql) and [0030](https://github.com/tamnagenius123-web/socratic-ai/blob/5d53642359017dbe42c78a23d135d90924f720bd/migrations/0030_neural_wiki_node_expansion.sql), owner-private source.
- **N2:** [Socratic AI migration 0043](https://github.com/tamnagenius123-web/socratic-ai/blob/5d53642359017dbe42c78a23d135d90924f720bd/migrations/0043_neural_wiki_taiji_wiring.sql), learner/global graph separation and update events.
- **N3:** [Synapse updater](https://github.com/tamnagenius123-web/socratic-ai/blob/5d53642359017dbe42c78a23d135d90924f720bd/src/services/knowledge-graph/synapse-updater.ts) and [knowledge-graph routes](https://github.com/tamnagenius123-web/socratic-ai/blob/5d53642359017dbe42c78a23d135d90924f720bd/src/routes/knowledge-graph.ts), inspected implementation, not an efficacy claim.
- **N4:** [Socratic_AI_Interim_Evidence_Atlas_2026-08-30.docx](https://chatgpt.com/library?file_id=libfile_fde3_f-7b6146d24df081918d7366c172ebf639_a85a11fa2be8819197f700f2c030956e&account_id=personal), §B2–B4, pages 8–9 read directly.
- **N5:** [SOCRATIC-AI-ASSET-MAP.md](https://chatgpt.com/library?file_id=libfile_fde3_f-a1c1641473b081919c5ae95dd3cbaa88_a85a11fa2be8819197f700f2c030956e&account_id=personal), Neural Wiki entry and conflict/reuse boundaries; used as navigation and later assessment, not as replacement for N1–N4.
- **N6:** [Learner-revision service](https://github.com/tamnagenius123-web/socratic-ai/blob/5d53642359017dbe42c78a23d135d90924f720bd/src/services/training/learner-revision.ts), exact revision, source-membership, idempotency and consumption checks, with an explicitly unverified learner hypothesis.
- **M1:** [Cloudflare SQLite-backed Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), FTS5 support, cursor behavior and recovery retention, checked 2026-11-29.
- **P1:** [Existing artifact contracts](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/packages/contracts/src/artifacts.ts), directly read for reference/provenance reuse.
- **H1:** [Hermes persistent memory](https://github.com/NousResearch/hermes-agent/blob/7bdd2f4eee0684dad9393980e09c8de910ff8ef1/website/docs/user-guide/features/memory.md), limits, snapshots and approval boundary.
- **H2:** [Hermes file responsibilities](https://github.com/NousResearch/hermes-agent/blob/7bdd2f4eee0684dad9393980e09c8de910ff8ef1/website/docs/user-guide/which-file-does-what.md), identity/profile/curated/project distinction.
- **H3:** [Hermes sessions](https://hermes-agent.nousresearch.com/docs/user-guide/sessions) and [session search implementation](https://github.com/NousResearch/hermes-agent/blob/7bdd2f4eee0684dad9393980e09c8de910ff8ef1/tools/session_search_tool.py), episodic history/FTS.
- **H4:** [Hermes skills](https://github.com/NousResearch/hermes-agent/blob/7bdd2f4eee0684dad9393980e09c8de910ff8ef1/website/docs/user-guide/features/skills.md), progressive loading; broader wiki disclosure is our adaptation.
- **L1:** [Towards an AI-Augmented Textbook](https://arxiv.org/html/2509.13348v4), LearnLM Team, 2025-09-30, §§1–4 and §6.
- **L2:** [Google Research's Learn Your Way introduction](https://research.google/blog/learn-your-way-reimagining-textbooks-with-generative-ai/).
- **O1:** [gabrielchua/open-notebooklm](https://github.com/gabrielchua/open-notebooklm/tree/704569b96dedafb51ea8d6164962616b283ef5ff), PDF-to-podcast reference candidate only.
- **O2:** [mkshaonexe/open-notebooklm](https://github.com/mkshaonexe/open-notebooklm/tree/159d6b4612ebf8a5b0e915d5318ecaff14cd11ab), NotebookLM-account bridge reference candidate only.

