---
type: Research memo
title: "Lean, INORI grades and sparse memory research memo"
description: "Research memo ranking the Lean theorem program with proof/implementation boundaries and CI integration, applying the INORI grading structure, and designing sparse-attention retrieval over learner memory."
tags: [research, lean, inori]
x-lms-profile: "1"
x-lms-id: lms.design.lean-inori-sparse-memory
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.byok-decider-memo}
  - {kind: cites, target: lms.design.prime-foundry-feedback}
---
# LMS-BOT — Lean, INORI grades and sparse memory research memo

**Date:** 2026-11-29, Asia/Seoul. **Status:** proposed implementation delta; no Lean project, proof, benchmark or new runtime has been executed in this review.

This memo answers follow-up 6. It composes with the separate BYOK/Decider and Prime/Foundry/feedback memos. It does not rewrite the five landed addenda. The inspected LMS-BOT baseline is [`82f3f4b9654cfd234b879eaee24c18b7a11af416`](https://github.com/tamnagenius123-web/LMS-BOT/tree/82f3f4b9654cfd234b879eaee24c18b7a11af416); later owner corrections in this conversation govern where the documents disagree.

## 0. Constitution, premises and dispositions

**Said:** bundle architecture/spec requirements into a few useful Lean theorems; integrate the owner's INORI grading structure without inventing its absent definitions; retrieve sparsely across the learner's retained memory, including distant contexts and rough instructions. The Decider is pinned to `perplexity/pplx-decider-v1.3`; credentials are user supplied; MAI transcription remains closed.

**Verified source basis:** [SPEC_DRAFT_v2](https://github.com/tamnagenius123-web/LMS-BOT/blob/82f3f4b9654cfd234b879eaee24c18b7a11af416/docs/spec/SPEC_DRAFT_v2.md) §§4–6/8, [AGENTS.md](https://github.com/tamnagenius123-web/LMS-BOT/blob/82f3f4b9654cfd234b879eaee24c18b7a11af416/AGENTS.md), DESIGN and the five landed addenda were read. Source facts, learner hypotheses, observed outcomes and authorized tuning have separate authority. The landed memory document's Socratic-source reconciliation remains the definition of Neural Wiki being extended; this memo does not claim to have revalidated the private original research. The exact INORI grade catalog remains unavailable.

**Implied:** the new branch must preserve the single action gateway, evidence vault, five Workers, per-user isolation, source integrity and bounded RSI. Proving the acceptance machinery is useful; proving that a student learned from a generated page is a different empirical question. Runtime grade policy is unrelated to PR merge policy.

**Inferred decisions:**

| Element | Disposition | Reason |
|---|---|---|
| Small Lean invariant program | **ADAPT** | Makes concurrent accounting, revision promotion and deletion rules precise enough to optimize safely. |
| Whole-product “formally verified” claim | **REJECT** | An abstract model cannot establish cloud/provider behavior, source truth or educational effectiveness. |
| INORI evidence-grade integration | **ADAPT**, canonical semantics pending | Build the binding/evidence seam now; keep the owner's taxonomy visibly unfilled. |
| Sparse-attention memory | **ADAPT as retrieval architecture** | Anchors plus distant blocks can reduce context and improve recall; arranging a prompt does not implement a transformer's attention mechanism. |

**Free zones:** theorem names, module factoring, compact memory presentation, initial retrieval allocations and finite routing presets. **Not free:** INORI definitions, tenant/confirmation rules, model/provider selection, permission or spend ceilings, retention expansion, source truth, or claims that tests/proofs ran.

## 1. A small, high-leverage theorem program

### 1.1 Common operational model

Define a pure transition system `step : State × Event → Accepted State | Refused Reason`. A trace is accepted only by folding that function from an explicit initial state. Include tenant/task/attempt IDs, operation digest, credential/route/model revisions, permission/control epochs, source/artifact revisions, memory deletion generation, candidate/evaluation hashes and budget reservations. Model time as explicit ordered input, not an unexplained perfect clock.

Use integer **NanoUSD** internally, with versioned native-credit conversions and conservative rounding. The existing TypeScript counter uses USD numbers: a fixed-point normalization/refactor is an implementation delta, not something the proof may pretend already exists. Native credits and subscription protection-equivalents keep their meanings from the BYOK memo.

Requirements become operational predicates before proof: “read the body” means a matching body-revision read receipt exists before classification; “user confirmed” means an authenticated confirmation for the exact content/base hash; “coverage complete” means every required course/source slot has a terminal result and a declared completeness policy passes. These predicates establish recorded process compliance. They do not prove that a model understood a body or that a browser observation was correct.

### 1.2 Ranked shortlist

| Value rank / theorem bundle | Precise property to formalize | Bundled requirements | Development leverage and limit |
|---|---|---|---|
| **1 — `canonical_memory_consumption_safe`** | Every emitted learner pack in every accepted trace contains only eligible tenant/scope/revision entries; source-owned values come from their pinned source projections; committed deletions cannot re-enter a later pack through replay, restore or cached context. | Neural Wiki lifecycle; Hermes projections; exact evidence packs; Foundry property ownership; deletion and source precedence. | Enables indexes, caches and graph projections to change without weakening eligibility. Does not prove a remembered claim true or that a page teaches well. |
| **2 — `promotion_preserves_boundary`** | Every provisional/active pointer binds the exact evaluated candidate and current admissible base; accepted promotion preserves protected authority/configuration and cannot convert a personal proposal into a confirmed fact. | Tool/skill RSI, protected fixtures, INORI applicability, exact-base confirmation, ontology proposals and rollback. | Enables refiner/package changes behind one auditable acceptance kernel. Does not prove the evaluator measures all useful behavior or that promoted code is universally correct. |
| **3 — `governed_execution_preserves_exposure`** | Every dispatch has a matching earlier audit/admission with current authority and bounded reservation; accepted prefixes preserve the exposure cap under explicit provider-bound assumptions. | AGENTS security/domain invariants; action gateway; BYOK; Decider as proposal only; idempotency; cap and revocation. | Helps develop concurrent reservations, retries and resumable fan-out. Does not establish external exactly-once effects, provider billing accuracy or OS isolation. |
| **4 — `indexed_retrieval_refines_reference`**, optional | An optimized deterministic retrieval implementation returns the same ordered result as the exact reference on the same eligible snapshot, if its candidate pruning is complete or justified by admissible score bounds. | Sparse planner correctness under optimization. | Valuable for an actual exact index optimization. Ceremonial if reduced to “list length ≤ K”; false for an arbitrary learned/ANN shortlist. Defer until an exact algorithm needs it. |

The first three are conjunctions of small lemmas, not one enormous proof. Value ranking differs from dependency order: shared trace/identity definitions come first; gateway and memory lemmas can proceed in parallel; promotion uses both.

### 1.3 Memory, ontology and deletion statement

Let `Eligible(s,u,scope,r,kind)` require the right tenant/scope, current lifecycle, permitted assertion kind, exact required confirmation, valid source references and absence of expiry/supersession/tombstones. Then for every reachable state and emitted pack:

`∀ r ∈ pack.entries, Eligible(state, pack.user, pack.scope, r, r.kind)`.

Additionally, a source-owned field in the operational graph must equal its designated source revision's value; learner/application-owned fields survive source reindexing; derived fields carry their dependencies and cannot masquerade as source-owned. A saved note can say what the learner believes, but cannot overwrite an LMS deadline or original transcript. Formalize authority selection, not semantic truth of arbitrary prose.

For every deletion event at trace position `k`, every later pack/dispatch excludes that identity/revision and derived copies that still depend on it. Restore/replay must reconcile the monotone deletion registry before making an old projection readable. A later explicit new user statement is a new identity/provenance event, not resurrection of the old revision. Observed assessment events and authorized tuning records follow their own typed lifecycle; they are not falsely labelled user-confirmed personal claims.

**Necessary implementation change:** invalidating FTS alone is insufficient. A provider conversation, cached prompt prefix, running session snapshot or pending RSI job may already contain deleted text. At the next dispatch/resume, check the deletion generation and rebuild/reset the affected context, or pause it if clean reconstruction is impossible. Result publication also rechecks that generation so an old in-flight response cannot repopulate deleted memory. Recompute dependent summaries from surviving authorized inputs. The proof covers later application use, not erasure from past outputs, provider retention or physical backups. Deleting a learner interpretation does not silently delete its independent original course source.

**Decisive traces:** edit after confirmation; delete between snapshot and dispatch; restore an older index; delete an episode used by an active tuning candidate; source reindex with an existing learner annotation; cross-course homonym; cross-tenant artifact reference. Positive witnesses must show that valid confirmed memories and source updates remain usable.

### 1.4 Promotion statement

Represent a candidate by `(tenant, contentHash, baseRevision, manifestHash, imageABI, registryRevision, evaluatorRevision, fixtureRevision, relevantRoutePins)`. An external evaluation receipt must match that tuple; unknown/skipped evidence is not passing evidence. User-confirmation requirements are checked separately for memory or automation effects.

For every accepted promotion `s → s′`:

`Active(s′).hash = Evaluated.hash ∧ BaseStillAdmissible ∧ EvidenceCurrent`

and

`Protected(s′) = Protected(s)`.

`Protected` includes credential authority, origins, action grants, provider/Decider pins, effort/call ceilings, daily cap, required source coverage, evaluator/fixtures, shared principles and source-integrity rules. A candidate's requested capabilities must be a subset of existing authority. Refinable Python stays in its isolated container; promotion cannot install it into a trusted Worker, Node browser command or credential service. Project a tool's evaluation into the wiki without moving raw source/code into learner facts.

Rollback switches the future-use pointer to an eligible prior bundle and invalidates incompatible pending admissions. It does not undo external effects. A dangerous regression uses existing revoke/cancel epochs, then reconciles already-dispatched work. Proof assumes the trusted receipt verifier authenticates its producer; a candidate's stdout is not a receipt.

**Leverage:** optimize candidate storage, protected test selection and rollout scheduling while retaining a small formal promotion rule. Empirical improvement still needs matched cases, holdout evidence and the landed provisional-use phase. The missing INORI rubric remains a parameter, not an axiom that “higher grade means safe.”

### 1.5 Action and spending statement

For each dispatch at position `j`, there must be an earlier audit/admission `i < j` for the **same** tenant, task, attempt and operation digest, current control/credential/route versions, permitted operation and required confirmation. Reject the agent-submission action class; an approved attendance action remains scoped to its existing opt-in and verified status path. Decider output can select only a supplied candidate; it cannot issue a grant, mint source IDs or change the provider/model pin.

For each budget day/policy epoch starting within its cap, assuming settled charges do not exceed their admitted verified bounds:

`settledNanoUSD[day] + heldNanoUSD[day] + carriedUnresolvedNanoUSD[day] ≤ capNanoUSD[day]`.

Unknown outcomes retain exposure; duplicate receipts cannot settle/refund twice; a retry that may create a new charge needs a new reservation. Reconcile route/native units into the shared cap without resetting on key changes. **Rollover rule [Inferred]:** each attempt remains on its Asia/Seoul admission-day ledger. New-day admission also counts every unresolved earlier-day bound as carried exposure, without charging it twice. A late receipt settles the original ledger once and releases its carried bound. This is an admission-day protection rule, not a claim that the provider's invoice-day attribution matches. A cap lowered below already committed exposure enters a frozen state; prove no additional admission there instead of asserting that past exposure magically shrinks below the new cap.

The proof **cannot supply a missing provider maximum**. A voice session without a verified maximum billable exposure remains inadmissible under the existing design, even on BYOK. A provider charge above its bound is an assumption violation: record the overrun/freeze visibly, not a fabricated theorem-preserving charge. The limit covers LMS-BOT calls, not the user's other applications. Revocation prevents future dispatch at its serialized boundary; already-sent work may complete later.

This is useful algorithm work: reservation linearization, deduplication and stale-grant rejection are tractable transition properties. Include an authorized nonempty trace so “deny everything” cannot be mistaken for a useful implementation.

### 1.6 What must stay empirical or policy-governed

| Requirement | Honest formal scope |
|---|---|
| Credentials never leaked | Prove no secret-typed value is included in modeled messages/logs; actual OS/network isolation and accidental string copies need implementation tests. This is not a complete information-flow proof. |
| Announcements based on bodies; attendance based on the attendance indicator | Prove required observations precede decisions and refs match; extraction/OCR/semantic correctness remains tested. |
| Faithful study pages and 1:1 transcript/material mapping | Prove valid citation/coverage structure and allowed publication flow; evaluate factual entailment and mapping quality separately. |
| Better intent reading or learner understanding | Measure task outcomes/clarifications; no probability or graph density theorem proves cognitive accuracy. |
| BAZE embedding permission, ChatGPT program eligibility, lawful data use | External policy/entitlement facts, not theorem conclusions. |
| “24/7” operation | Model restart/retry behavior; infrastructure availability is an operational observation, not continuous-execution proof. |

## 2. Repository artifacts and CI treatment

**Initial pin [Inferred]:** `leanprover/lean4:v4.36.0`, an official published release inspected during this review. Pin dependencies and commit the manifest; Core/Std should suffice initially. No Mathlib dependency is justified merely by the word “theorem.” [Release](https://github.com/leanprover/lean4/releases/tag/v4.36.0)

| Path | Contract |
|---|---|
| `formal/lean-toolchain`, `lakefile.toml`, `lake-manifest.json` | Reproducible toolchain and dependency graph. |
| `formal/LmsBot/Types.lean`, `Trace.lean` | Domain/identity/revision/fixed-point types and executable transition semantics. |
| `formal/LmsBot/ActionTrace.lean`, `Budget.lean`, `Memory.lean`, `Promotion.lean` | Lemmas and the three primary exported theorem bundles. |
| `formal/LmsBot/Retrieval.lean` | Optional exact-index refinement and bounded-pack safety. |
| `formal/LmsBot/All.lean`, `Audit.lean`, `formal/claims.json` | Aggregate imports, theorem/axiom audit roots and claim/source/implementation crosswalk. |
| `packages/contracts/src/formal-trace.ts`, `tests/formal-conformance/` | Versioned synthetic trace serialization and independent TS/model replay. |
| `scripts/ci/formal.mjs` | Deterministic runner and honest proof/conformance scope report. |

`claims.json` records the statement/root, source hashes, implementation paths, toolchain, checked SHA, transitive axiom report and environmental assumptions. Keep distinct statuses for **proposed**, **model proof checked**, and **implementation conformance observed**. Today all new proof/conformance claims are **not run**.

Inside the existing `ci` aggregate, build the declared roots with `lake build --wfail`, audit transitive axioms and replay conformance traces. Reject `sorryAx`, custom axioms that assume the result, native-evaluation axioms and proof-skipping mechanisms. Allow standard foundational axioms only by an explicit list. Check the intended statement separately from its proof, using a pinned challenge/statement and comparator/kernel recheck for agent-generated proof submissions. A green build alone can conceal an axiom in a dependency; Lean's own validation documentation distinguishes these checks. [Validation](https://lean-lang.org/doc/reference/latest/ValidatingProofs/) · [Lake](https://lean-lang.org/doc/reference/latest/Build-Tools-and-Distribution/Lake/)

The **TypeScript boundary is explicit**: a pure Lean model plus finite trace tests does not prove all executions of handwritten TypeScript. Define an abstraction from serialized TS state/events to Lean state and compare independent evaluators. Do not generate expected outputs from the code under test. Mutation controls must catch missing reservations, stale confirmations, resurrected memory and swapped candidate hashes. A universal TS refinement claim would require a verified translation/extraction or a full refinement proof, outside this branch.

`test:affected` adds semantic edges from credentials/admission/gateway, counter, memory/deletion, candidate registry/evaluator, retrieval and trace schemas to the relevant proofs/conformance tests. Deleted/unmapped files widen selection. **ALL** runs every declared root and suite; **SELECTED** lists exact roots/suites; **SMOKE** claims no unrun proof. `policy` remains blast-radius/decision-row structure. Merge remains **ci green + policy green + clean merge**; no grade, extra approval or proof-review verdict becomes a separate merge condition.

## 3. INORI: bind the owner's taxonomy without fabricating it

### 3.1 Visible canonical-source blanks

| Required canonical field | Current value | Behavior until supplied |
|---|---|---|
| Source artifact and revision | `____` | Catalog is marked pending, not canonical. |
| Grade IDs/names, axes and ordering | `____` | Use opaque IDs; do not invent G0–G5 or assume a total order. |
| Promotion/demotion evidence thresholds | `____` | Collect evidence; do not award an official grade. |
| Relation between grades, autonomy and reuse | `____` | Proposed enforcement seam only; no claim that INORI itself licenses autonomy. |

**Estimated intent reading:** “enters at a low grade” means generated skills begin with minimal operational eligibility. Until the named taxonomy is available, display **Ungraded — INORI definition pending**, with `gradeId: null`. Isolated probes and explicitly supervised uses can proceed under existing grants; new unattended activation waits for the applicable catalog policy. Existing released tools are unaffected.

### 3.2 Three separate records

**Lifecycle** answers whether a revision is proposed, probing, provisional, active, suspended, superseded or retired. **Grade assessment** answers what a pinned INORI rubric concludes from evidence for that revision and context. **Execution grant** answers which effects this task may perform now. None substitutes for another.

Effective capability is:

`task grant ∩ platform/tenant policy ∩ declared capabilities ∩ applicable grade restrictions`.

A grade can restrict an existing grant; it cannot create one. Higher evidence never unlocks credentials, origins, provider changes, cap increases, shared principles or new user submissions. RSI may revise permitted per-user tool artifacts; it cannot edit the grader, its protected fixtures or the grade catalog.

### 3.3 Evidence, promotion and reuse

A generated bundle enters immutable quarantine. Trusted probes check parsing/types, input/output contracts, behavior on protected fixtures, actual postconditions, source coverage, tenant isolation, denied effects, cancellation, duplicate delivery and resource bounds. Relevant real-run outcomes and user corrections supplement synthetic evidence. A model's self-rating does not award a grade.

An assessment pins tenant, bundle/code/manifest/doc hash, image/ABI, registry, evaluator, fixtures, applicable grade-catalog revision and behavior-relevant model/route pins. Any code or manifest change invalidates old eligibility; a changed instructional bundle is a new revision and needs proportionate reassessment. Historical grades remain historical. Unknown dependency impact requires reassessment. A pure helper demonstrably independent of the Decider need not be invalidated merely because an unrelated model changes.

Dispatch rechecks the admitted hash/assessment and current revocation epoch. Routine promotion does not silently replace an in-flight bundle. A verified dangerous regression suspends it and restores an eligible prior pointer. Cross-course/context reuse requires evidence covering that context; one user's successful bundle does not become a global certified skill. Sharing it requires an ordinary separate repository release and applicable user authorization for any personal content.

Proposed paths: `config/inori/grade-catalog.json`, `packages/contracts/src/skill-grade.ts`, `packages/core/src/skill-grade-evaluator.ts` and `skill-eligibility.ts`. Reuse existing artifact/evidence refs. The wiki stores readable pointers to assessments, feedback and active settings; raw bundles and probe receipts stay in the vault. My memory/skills shows grade or pending label, exact revision, evidence, why it is eligible, and suspend/reset controls.

**Disconfirmation:** if canonical INORI is multidimensional, preserve its relations rather than inventing a scalar rank. If it does not govern autonomy, keep grades informational and leave autonomy wholly in the established grant policy. The source gap blocks only that semantic mapping, not registry/probe/eligibility construction.

## 4. Sparse memory: small anchors, distant blocks, exact leaves

### 4.1 Borrow the architecture idea, not an unearned model claim

Longformer uses local/task-global attention; BigBird combines local, global and random connections. These are model architectures. LMS-BOT can adapt the retrieval pattern but cannot claim their complexity or accuracy guarantees for a black-box API model. RAPTOR's coarse-to-fine summary retrieval is a closer application precedent; its derived summaries still need source leaves. [Longformer](https://arxiv.org/abs/2004.05150v2) · [BigBird](https://research.google/blog/constructing-transformers-for-longer-sequences-with-sparse-attention-methods/) · [RAPTOR](https://arxiv.org/html/2401.18059v1)

**Estimated reading of “the memory store keeps everything”:** all authorized, retained material stays available outside active context. This does not repeal the landed episode retention, wiki caps or deletion. An expired raw episode is unavailable unless some separately authorized source/memory artifact remains. Retrieval does not silently capture new facts.

### 4.2 Concrete selection algorithm [Inferred]

1. **Purpose and anchors.** Resolve current explicit task/notebook/course scope. Maintain at most eight anchor refs: confirmed language/accessibility preferences, active goals and user-pinned memories. The current task is explicit context, not a learned preference. SOUL and permission rules remain separate release-owned inputs. Anchors are considered on every pass, but only purpose-relevant content is sent.
2. **Anchor maintenance.** Users pin/unpin/edit in My memory. A router may reorder eligible existing refs; new claims or changed anchor content use exact-content confirmation. Current instruction overrides remembered preference. Superseded, expired, contradicted or deleted entries lose automatic anchoring pending resolution.
3. **Block index.** Group committed episodes by session/task plus course/topic links. Store block ID, interval, concept/entity IDs, terse derived synopsis, leaf refs/revisions, lifecycle/deletion generation and token estimate. Store the body once, with multiple index links. Derived synopses are retrieval hints, never confirmed learner facts or source truth.
4. **Candidate union.** Search the whole eligible retained index using exact IDs, FTS, task neighbors and confirmed wiki concept/goal relations. Filter tenant/scope/lifecycle before ranking. Deduplicate roughly 12–24 descriptors; reserve an independent lexical/distant candidate so an inaccurate synopsis does not suppress all older evidence.
5. **Bounded learned routing.** Start with released finite presets: lexical-first, concept-linked and balanced. Consented outcomes can promote a preset through RSI/experiment rules. The Perplexity Decider may choose among code-built candidate bundles plus `ask_user`/`no_match`; it cannot mint artifact IDs. Without OpenRouter, deterministic ranking/user selection remains functional. No embedding service or weight-training job is required by this demo design.
6. **Sparse to dense fetch.** Select at most four blocks and follow at most two justified distant links within authorized scope; expand exact relevant leaves. Course facts enter `EvidencePack`, learner context enters `LearnerSnapshot`. Mandatory coverage can require widening within the budget; otherwise report missing coverage. A relevance score never authorizes cross-notebook access.
7. **Receipt and consumption.** Pin query/original wording, intent estimate, anchor/block/leaf revisions, exclusions, routing preset, model route, snapshot/index and deletion generation. The actual consumer records these refs and measured/estimated token use. Cache on this tuple; revalidate at resume/dispatch.

This composes with the established Neural Wiki: confirmed attributes guide format and scaffolding; dated assessment outcomes suggest prerequisites or difficulty adjustments; source evidence determines instructional content. An assessment signal can propose a revised learner hypothesis. It cannot silently turn low dwell or fast answers into a mastery fact.

### 4.3 Token allocation and failure behavior

**Illustrative 4,000-token memory allowance**, not a measured result:

| Component | Tokens | Remaining material |
|---|---:|---|
| Relevant anchor content | 600 | Other anchors remain refs. |
| Recent task context | 600 | Full episodes remain in retained storage. |
| Block descriptors and pointers | 400 | Unselected block bodies are not fetched into context. |
| Up to four expanded excerpts | 2,400 | Exact leaf refs retain their source/citation paths. |
| **Total** | **4,000** | Source pack, user request, system/tool text and output reserve are budgeted separately. |

Use actual provider-compatible tokenization or a validated conservative bound before admission. The 1,375/2,200-character file caps are not token budgets; do not append whole USER.md and MEMORY.md again after selecting their content. Daily chat/browser choices can use smaller released allowances. Drop whole optional blocks before clipping an assertion or its citation. Model-assisted indexing, synthesis or routing costs are charged; deterministic indexing consumes zero model tokens. The planner must fit both context and the shared BYOK cap.

For “do the same thing for this week's lecture,” preserve the exact words and create an `IntentEstimate` from current notebook plus confirmed prior workflow. Surface the material reading: “I read this as the same cited study-page format for Course X, week 8.” If courses/effects remain ambiguous, ask the narrow choice. A Decider probability is not proof of intent or authorization. A reversible read can proceed under existing authority; a new automation still needs exact registration confirmation.

| Failure | Required mitigation and regression case |
|---|---|
| False anchor dominates | Current explicit request/source wins; stale-preference conflict fixture. |
| Distant paraphrase missed | Whole-index entity/FTS plus wiki bridge; relevant old episode fixture. |
| Cross-course homonym | Scoped concept identity and user choice; identical term in two courses fixture. |
| Summary loses negation/date | Resolve original leaf; “not Friday” source against misleading synopsis. |
| Feedback loop amplifies a mistake | Independent candidates, negative outcomes and held-out queries. |
| Deleted content returns | Tombstone/dependency cascade, provider-context invalidation, restore/replay fixture. |
| Sparse pack hides missing course coverage | Completion contract refuses a complete label or widens within budget. |

Compare with the current FTS/recent-context baseline on the same frozen corpus/model: useful-leaf recall, citation correctness, wrong-course retrieval, distant-link misses, clarification rate, actual input/output tokens, cost and latency. Require no scope/deletion/authority violation. Do not report a percentage saving or learning benefit before those trials. The exact-index theorem is optional; heuristic learned relevance is judged by measured recall, not a fabricated equivalence proof.

## 5. Exact document deltas and roadmap branch

| Landed target | Change |
|---|---|
| `LEARNER_MEMORY_ADDENDUM.md` §§2.1/3/3.1/6/8/9 | Anchor/block/receipt schemas, sparse planner, grade/tool pointers, ownership projection and deletion-driven context invalidation; retain §4 lifecycle. |
| `PER_USER_RSI_ADDENDUM.md` §§3–7 | Pinned grade/evidence applicability, bounded retrieval presets, bundle evaluation hashes and formalized promotion boundary. |
| `RUNTIME_24X7_ADDENDUM.md` §§3/7; browser §§6/9 | Recheck connection/grant/registration/deletion epochs at dispatch; keep source/learner context separate. |
| `DESIGN.md` §§2.4/4/7/9; `ARCHITECTURE.md` §§2–5 | Operational trace, fixed-point exposure, canonical/projection ownership and consumer snapshot pins. |
| `CI_PLAN.md` §§2–7.1 | Add formal runner, claim registry, honest green labels and semantic affected edges; proof scope is part of `ci`, not `policy`. |
| Roadmap §§3/4/4B/5; `PRODUCTION_PLAN.md` §5.2 | Add units below and dependencies; preserve completed demo history and honest CI state. |
| `SNIPPETS.md` / `BUILD_DRAFT.md` contract specimens | Add trace/grade/retrieval records after contracts settle; remove stale Terra-Decider assumptions using memo 1. |

Proposed IDs below are each approximately **≤400 changed lines**, including relevant fixtures/docs; split again if necessary. “Readback” means actual implementation/proof output when built, not this design text. Every unit carries architect signatures, meaningful red→green, independent readback, blast radius and `decisions.tsv` evidence.

| Unit / dependencies | Deliverable and decisive readback |
|---|---|
| **FM01.1**, current contracts | Pinned Lean project and claim/source schema; an intentionally unfinished proof cannot report checked. |
| **FM01.2**, FM01.1/BK04 | Trace/abstraction schema and exact arithmetic; unknown events/invalid conversion rejected; independent replay sample. |
| **FM02**, FM01.2/BA03.2 | Action/audit/current-authority lemmas and TS traces; stale grant, forged Decider output and prohibited submit fail. |
| **FM03.1**, FM01.2/BK04 | Fixed-point counter normalization plus budget reference model; floating-boundary, duplicate-settle, rollover and cap-reduction-with-carried-exposure cases read back. |
| **FM03.2**, FM02/03.1 | Exposure lemmas and conformance; concurrent/unknown/reserved voice cases and nonempty allowed trace. |
| **FM04.1**, FM01.2/MY03–06/FO01 | Memory/ownership eligibility lemmas; source reindex cannot overwrite learner state or elevate hypotheses. |
| **FM04.2**, FM04.1/SR04/MY09 | Deletion non-resurrection traces/lemmas; old projection, provider prefix and queued job cannot reuse deleted material. |
| **FM05**, FM02/04.1/TR02/IG03 | Promotion/nonexpansion lemmas; mutated bundle, stale fixture, self-awarded grade and widened capability refused. |
| **FM06**, SR03/04/FM04.1 | Optional exact-index refinement if justified; otherwise bounded/eligible-pack lemmas and explicit recall benchmark only. |
| **IG01**, PK01/MY01 | Catalog/assessment contracts with visible canonical blanks; unknown grade IDs cannot be activated as canonical. |
| **IG02**, IG01/TR02 | Trusted evidence evaluator and invalidation; synthetic/live evidence remain distinguishable. Canonical grade mapping waits only on the source. |
| **IG03**, IG02/RI04/PK03 | Runtime grade-policy intersection; changed code/hash/revocation cannot reuse old eligibility. TR03 consumes this seam. |
| **IG04**, IG03/MY04 | My memory/skills grade/evidence/reset readback, including the pending-definition state. |
| **SR01**, MY01 | Anchor/block/retrieval-receipt contracts; source refs cannot become personal confirmation. |
| **SR02**, SR01/MY06 | Incremental tenant-scoped block/FTS index; distant relevant episode discoverable without loading all bodies. |
| **SR03**, SR02/MY05.2/optional BA07 | Deterministic presets and optional native-Decider bundle choice; no-OpenRouter path works and false IDs fail. |
| **SR04**, SR03/MY09 | Token/coverage admission, snapshot and deletion invalidation; actual request excludes deleted/stale content. |
| **SR05**, SR04/MY10 | Paired retrieval regressions and consumer readback; report measured scope/counts instead of assumed benefit. |

**Order:** build trace/catalog/retrieval contracts in parallel after their existing foundations; action and budget models follow BYOK accounting; memory eligibility follows canonical memory storage; promotion follows the isolated evaluator and grade seam; exact retrieval optimization is last and optional. Existing MY05.2/MY06/MY10, RI02–RI04, BA03/BA07 and the counter gain the stated scope. The Prime branch's TR03 depends on IG03; IG03 depends on TR02, so there is no activation/evaluator cycle.

**Remaining source handoff:** the canonical INORI material and revision are needed to fill its rubric, not to begin this branch. **Disconfirmation:** reduce formalization if a theorem has no real consumer or refactor payoff; simplify sparse selection if matched recall/cost tests do not improve; keep grades informational if that is what the canonical taxonomy actually defines. These failures do not relax authority, retention, source integrity or spending rules.
