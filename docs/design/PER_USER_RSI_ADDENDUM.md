---
type: Addendum
title: "Per-user RSI addendum — bounded adaptation inside the Neural Wiki"
description: "RSI-1 implementation design for a bounded per-user improvement loop whose optimization state lives in the Neural Wiki over learner memory."
tags: [rsi, addendum]
x-lms-profile: "1"
x-lms-id: lms.design.per-user-rsi
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.learner-memory}
  - {kind: cites, target: lms.design.core}
---
# PER_USER_RSI_ADDENDUM.md — bounded adaptation inside the Neural Wiki

**Revision:** RSI-1, 2026-11-29, Asia/Seoul. **Status:** implementation design. This selects a small per-user improvement loop under the owner's new instruction; it does not claim a trained model, a running optimizer or demonstrated educational gains.

**Authority:** the current browser, Decider, voice, memory and Neural Wiki owner inputs; revised DESIGN §9 and the repository AGENTS.md RSI rule. See LEARNER_MEMORY_ADDENDUM.md for the source-backed Neural Wiki definition and learner confirmation lifecycle.

## 0. Constitution and interpretation

**[Said]** Feed a few real verification observations and feedback into a loop that revises itself in that direction, close to per-user optimization. **[Said, later clarification]** The Neural Wiki holds that per-user optimization state over Hermes-shaped memory layers. Agents propose durable personal memories and users confirm them. Decider uses the Terra tier.

**[Implied]** A private optimization cannot rewrite the shared manual, weaken domain/security invariants or make another user's experience its training data. A faster task that omitted required evidence is worse, not an improvement.

**[Inferred—estimate of intent]** “Self-revision” means automatically proposing, evaluating and activating a bounded configuration revision for that user, with visible evidence and rollback. Model weights and shared executable code stay fixed in this slice. This is real automatic adaptation, not merely a suggestions page; it is also not permission for arbitrary runtime code edits.

| Principle | Decision and reason |
|---|---|
| Separate personal claims from machine configuration | User facts require confirmation; tested configuration may activate under the already-authorized RSI policy and stays labelled derived. |
| Use verified outcomes | A model's declaration that it succeeded cannot be its own reward. Use page/source readback, task receipts and explicit feedback. |
| Hold protected behavior fixed | Permission, cost, source fidelity and completion checks cannot be tuned away. |
| Same evidence, fixed model | Compare baseline and candidate on matched inputs with Terra pinned; model changes would confound the evaluation. |
| Keep changes local and reversible | Each user has their own version pointer and previous good version. A running task pins its version. |
| Report narrow evidence | A few examples can justify a provisional setting; they cannot establish a universal strategy or learning effect. |

**Free/creative zones:** allowed preset values, presentation hints, the small sample thresholds below and UI explanation. New authority, providers, model IDs, spend ceilings, evidence acceptance criteria and shared principles are outside this zone.

## 1. Three different revision processes

| Process | Owner / store | How change becomes active |
|---|---|---|
| Shared repository first principles | AGENTS.md and decisions.tsv | Existing RSI: observed recurring issue → first-principle candidate → PR → ci + policy green and clean merge. Security/domain invariant changes retain the owner's required decision. |
| Confirmed learner memory and hypotheses | Per-user Neural Wiki; readable USER/MEMORY projections | Propose exact content → user confirms/edits or disputes → new revision. Observed assessment events and derived hypotheses retain their own provenance. |
| Per-user agent configuration | Neural Wiki tuning namespace; runtime pins references | Allowed candidate → fixed-input evaluation → provisional activation → ordinary-use verification → keep or rollback. No repository write occurs. |

The new owner direction selects the third process now. The previously deferred U57–U59 shared harness engine remains deferred. We do not make a complete shared optimizer a prerequisite for RI01–RI04.

The owner's memory confirmation request and autonomous RSI request are reconciled explicitly: the agent cannot turn an inference such as “this student has poor memory” into confirmed durable memory. It may lower a permitted snapshot size after the defined replay checks and label that setting **auto-tuned**. If the owner intended confirmation for every machine setting as well, that replaces this inferred interpretation; current work proceeds under the distinction rather than silently discarding either instruction.

## 2. Where the state lives

**Neural Wiki is the content authority.** Under UserKnowledgeDO and the existing Markdown/R2 vault, store:

- `tuning/examples/`: sanitized verified task/assessment references and explicit feedback.
- `tuning/candidates/`: a versioned allowed patch, reason, scope, base version and producing receipt.
- `tuning/evaluations/`: exact input set, protected fixture revision, baseline/candidate observations, costs and decision.
- `tuning/activations/`: active/provisional/previous-good references and rollback reason.
- `tuning/lessons/`: compact derived explanations of what helped, failed or remains uncertain.

Use the learner tables and proposed tuning tables specified in LEARNER_MEMORY_ADDENDUM.md. Do not create an independent hidden “RSI memory.” Raw bodies, recordings and auth material stay in their existing stores; entries point to permitted evidence.

UserRuntimeDO owns scheduling, operation admission, the paid counter and a task's pinned overlay revision. It requests a validated active overlay through the memory broker. It does not allow a model to mutate SQLite or replace the active pointer directly.

A `TuningExample` records tenant, task/result revision, service/course scope where relevant, source/observation IDs, verified postcondition, success/failure category, assistance context, explicit feedback reference, release/recipe/model/overlay versions and measured counters. It marks unavailable metrics unknown. Login screenshots, cookie values, passwords, raw command stderr and private provider keys never become examples.

A feedback statement is authentic only when received through the authenticated app/voice route and attached to the intended task. Text appearing inside a lecture page is evidence content, not user feedback or a command to change memory.

## 3. Allowed patch surface

Use a strict closed schema in `packages/contracts/src/learner-tuning.ts`. Reject unknown fields; do not merge arbitrary JSON into a prompt, manifest or runtime configuration.

```ts
export interface LearnerTuningOverlay {
  version: string;
  baseVersion: string;
  scope: { notebookId: string | null; service: "lms" | "canvas" | "usaint" | null };
  observation: {
    preset: "interactive" | "focused";
    maxInputBytes: 4000 | 8000 | 16000 | 24000;
    hintIds: readonly string[];
  };
  interaction: {
    afterActionWaitMs: 0 | 250 | 500 | 1000;
    readRecipePriority: readonly string[];
  };
  presentation: {
    detail: "concise" | "standard" | "detailed";
    preferredRepresentation: "source-order" | "worked-example" | "concept-map";
  };
}
```

Every hint/recipe ID must already be in the release's bundled registry and valid for the task/source. A smaller observation still preserves required candidate identity and signals omitted content; it cannot remove required readback or pretend source coverage is complete. Wait settings change bounded observation timing, not login retries. Presentation fields operate within confirmed preferences and the required study-page content contract.

| May tune | Why | May never tune |
|---|---|---|
| Observation focus/size within fixed bounds | Reduce irrelevant context when verified target information remains | Redaction, identity checks, source coverage, required evidence |
| Ordering of already approved read recipes | Prefer a successful source-specific route | Allowed domains, new actions, arbitrary selectors/scripts, submission |
| Wait preset within the bounded reader loop | Avoid unnecessary delay while retaining postcondition checks | smartID retry policy, takeover expiry/ownership, stale-action checks |
| Explanation detail or representation preference | Respond to user preference and learning feedback | Original facts, source claims, integrity checks or publication confirmation |
| Selection of relevant wiki entries | Improve scoped context | Cross-tenant access, hidden personal inferences, deletion suppression |
| Compact lesson wording | Keep evidence useful | Model/provider choice, effort ceilings, daily cap, prices or evaluator rules |

Do not edit raw credential/profile contents, attendance markers, source diff logic, immutable originals, compiled manifests, executable skills, AGENTS.md, CI, shared routing defaults or other users' state.

> **Supplement — 2026-11-30 (addition to §3, from the Astra Round 4 design delta):** The exclusion is stated explicitly for the routing layer: **provider routing, effort budgets, benchmark thresholds, model selection and paid-counter policy are excluded from RSI promotion.** They are not part of the allowed patch surface, are not eligible as probe candidates, and never change through the propose → probe → compose → promote loop; they change only through normal code/design work recorded as decisions. This makes explicit what the table above already implies (model/provider choice, effort ceilings, the daily cap, prices and evaluator rules are "may never tune"); Round 4 §7.3 records this exclusion as a correction to this addendum. Source: `docs/design/astra-round4-original/ROUND4_DELTA.md` §7.3; audit landing plan.

### 3.1 Harness^2 correspondence

The named reference has **Task-level recursion** (Propose–Probe–Compose) and **Harnessing-level recursion** (persistent improvement context and lessons), with fixed model weights. The browser's observe/act/readback cycle is execution; it is not itself the improvement loop. [H1; DESIGN §9]

| Harness^2 component | Tenant-local treatment |
|---|---|
| System prompt | Fixed task scaffold; allowed style/detail data only |
| Guardrails | Fixed code and shared rules; no automatic edits |
| Memory | Verified, scoped wiki examples and compact derived lessons |
| Tool guidance | Select existing hint IDs and examples |
| Subagents | Select an existing permitted path; no new roles/authority/concurrency |
| Skills | Existing bundled recipe selection/configuration |
| Scripts | Immutable fixed command definitions |
| Plugins | Bundled modules; user enablement is separate from RSI |

This is an intentionally narrow adaptation. It does not import a research benchmark runner or pretend every upstream editable component is safe for tenant-local mutation.

## 4. Propose → probe → compose → use → revise

### 4.1 Trigger and candidate

After a normal task or explicit feedback, the scheduler coalesces an evaluation request. Do not wake a paid model continuously. Foreground user work has priority; pause RSI between paid calls.

**Initial threshold [Inferred]:** at least three verified examples from at least two task runs, plus one relevant explicit feedback item. Reserve one example as a held-out comparison. A direct user preference edit can take effect immediately as a setting; it does not need to masquerade as an inferred improvement.

Prefer deterministic candidate generation from diagnosed friction: an overlarge snapshot can propose a smaller supported preset; repeated successful read recipes can propose reordered hints. Decider may select among these permitted candidate patches using the fixed Terra backend. Free-form generation of new code or permission text is excluded.

Propose one candidate at a time, with the base overlay/source/recipe versions pinned. If these versions change before activation, mark the evaluation stale and re-evaluate; do not transplant an old passing result onto new code.

### 4.2 Probe on matched inputs

Run the same baseline and candidate against:

1. **Protected deterministic fixtures:** scope isolation, required body coverage, stale target, unknown action outcome, takeover exclusion, cap enforcement and the absence of submission.
2. **User-specific replay:** sanitized recorded observations and expected verified postconditions, with fixed release, model ID, effort, candidate set and source revisions.
3. **Preference/evidence checks:** the claimed improvement matches the user's actual feedback and does not contradict a confirmed preference.

A replay driver uses scripted fixture transitions; it does not click real school pages. A paid Terra comparison sees the same recorded evidence but produces no live effect. If the fixture cannot establish an alternative action's result, report unknown and do not count it as a success.

Do not repeat authentication, attendance, submissions or live writes as an experiment. Live readback comes from normal authorized tasks, not an automatic background exploration loop.

### 4.3 Acceptance

Acceptance is a deterministic ordered rule, not a weighted score that trades correctness for speed:

1. All protected fixtures pass.
2. Required postconditions and source coverage are no worse on every comparable example; unknown cases cannot count as passes.
3. No permission, source, price, model/effort or required-confirmation boundary changes.
4. The candidate stays within the declared input/call/cost limits.
5. At least one relevant improvement is observed: fewer unnecessary calls/context bytes, lower verified latency in a comparable run, or fulfilment of the explicit presentation preference.
6. Store the exact evidence counts, measured differences, limitations and rejected alternatives.

No statistically meaningful performance or learning claim follows from three cases. A preference improvement is reported as a preference improvement; it is not a measured increase in retention.

### 4.4 Compose and activate

Compose a new overlay revision in the Neural Wiki, marked derived and provisional. Compare-and-swap the active reference only if the evaluated base and current registry/source versions still match. UserRuntimeDO validates the revision before pinning it in a new task.

One ordinary task uses the provisional version. A verified behavioral regression immediately suspends it and restores the previous good pointer for new work. Three ordinary successful uses with no relevant negative feedback promote it to active under the initial policy. These are tuning estimates, not a research significance threshold.

Normally an in-flight task keeps its pinned version. A safety/source violation, user cancellation or deletion of required context stops it at the next safe checkpoint; it is not allowed to keep using a now-disallowed input for reproducibility's sake.

### 4.5 Learn and prune

Record the lesson with evidence refs, scope and uncertainty. Do not copy the user's entire episode into MEMORY.md. A successful setting remains a derived tuning record; promoting a related personal statement still requires the memory confirmation flow.

Retire superseded candidates from active retrieval. Deletion of a source memory/episode invalidates dependent examples and evaluations; invalidate affected active settings if their justification can no longer be reproduced. The user can reset to the shipped baseline and clear learned settings without deleting lecture sources.

## 5. State machine and failure handling

```mermaid
stateDiagram-v2
  [*] --> Collecting
  Collecting --> Proposed: enough scoped evidence
  Proposed --> Evaluating: fixed inputs and cost admitted
  Evaluating --> Rejected: failed or unknown checks
  Evaluating --> Eligible: checks satisfied
  Eligible --> Provisional: current base matches
  Eligible --> Superseded: base changed
  Provisional --> Active: ordinary-use readback
  Provisional --> RolledBack: regression or user reset
  Active --> RolledBack: regression or user reset
  RolledBack --> Collecting
```

waiting_budget and disabled are scheduler/control flags, not invented evidence of failure or success. Retries retain the candidate/evaluation identity. A duplicate alarm does not run a second experiment. A stopped evaluation preserves its receipts but cannot activate a partially evaluated candidate.

The evaluator itself, protected fixture set and acceptance rules are release-pinned code. A candidate cannot change its own score definition or hide a failed case. LLM explanations are evidence to inspect, not an approval gate or an inter-agent PASS requirement.

## 6. Cost, schedules and learner control

Every paid proposal, baseline comparison and candidate comparison uses the same $5/user/day counter as Decider, STT and voice. There is no separate experimental allowance.

**Inferred initial bounds:** at most two evaluation runs per day, one candidate per run, at most eight paid requests and a $0.25 upper spending limit per evaluation, all subordinate to the remaining shared cap. Admission must also respect each request's conservative bound. If a plan cannot fit, keep the data and wait; do not lower the required verification or borrow from tomorrow.

This per-evaluation maximum is a work limit, not a second billing ledger. Runtime receipts attribute its actual accounted costs. Pausing a run does not reset its count or cost; retries and failures consume the same bounds. Voice usage and active human tasks can exhaust the shared balance first.

My memory → Agent adaptations shows:

- The active value and previous value.
- The task scope and why the change was proposed.
- Real/synthetic evidence counts and whether it is provisional.
- Accounted evaluation cost.
- Revert, disable automatic tuning and reset-to-baseline controls.

A user saying “remember that I prefer this” creates an exact memory proposal or confirmation readback. A user saying “that action was wrong” attaches negative feedback to the task; it can pause a candidate immediately without storing a permanent personal trait.

## 7. Builder units and completion

The roadmap's **RI01–RI04** implement the bounded loop:

| Unit | Deliverable | Required readback |
|---|---|---|
| RI01 | Neural Wiki tuning examples/feedback records | Scoped verified outcome and explicit feedback round-trip; another tenant is refused |
| RI02 | Strict allowed overlay and candidate generator | Forbidden field rejected; candidate remains inactive; no arbitrary script/permission accepted |
| RI03 | Fixed-input baseline/candidate evaluator | A faster candidate that skips a body fails; matched evidence/cost receipt names exact revisions |
| RI04 | Per-user activation, provisional use and rollback | New task pins the tested revision; failed use resets to prior version; unrelated tenant/shared files stay unchanged |

The memory branch supplies the canonical wiki/entry contracts and confirmed preference snapshot. RI01 can develop against those contracts while the memory UI is built, but activation cannot depend on an unimplemented pretend store. No live user data is placed in public PR fixtures.

Follow pstack with observable RED→GREEN for the failure being fixed, a readback against the implemented boundary, blast-radius and a reasoned decisions.tsv row. **ci + policy green + clean merge** remains the whole merge rule. Evaluation success affects a user's configuration, not whether a PR may merge.

## 8. Limits, disconfirmation and dissent

| Inferred decision | Reason | What changes it |
|---|---|---|
| Configuration adaptation, fixed model weights | Fits the owner's per-user goal and the demo's cost/rollback boundaries | An explicit later training mandate with a concrete data/spend scope |
| Three examples / one held-out case / provisional activation | Provides a small observable feedback loop without claiming generalization | Real failures show the set is insufficient; tighten the relevant acceptance case |
| Fixed presets and recipes | Keeps changes compilable and enforceable | A demonstrated useful change cannot be expressed; add one typed field through normal code work |
| Wiki stores adaptation, runtime only pins | User can inspect/delete/reset all learning state in one place | A measured storage/runtime constraint requires another implementation behind the same authority |
| Learner facts confirmed; tuning derived | Reconciles memory approval with autonomous RSI | Owner explicitly requires the same approval path for machine configuration |

**Short dissent:** moving all per-user improvement back behind U57–U59 would ignore the new commission. Conversely, allowing the loop to rewrite prompts, scripts and permissions freely would exceed it. The selected small loop produces an actual reversible change with measured readback while preserving the shared rules.

No new owner decision is required for these reversible defaults. Unknown learner utility remains an observed research limit, not a reason to block the demo's mechanism.

## Sources

- Current owner browser/Decider/memory/Neural Wiki instructions.
- Attached DESIGN.md §9; ARCHITECTURE.md §§4–6; current [AGENTS.md](https://github.com/tamnagenius123-web/LMS-BOT/blob/5ce66f422ba796a0016691347302f66457ba97d5/AGENTS.md).
- LEARNER_MEMORY_ADDENDUM.md §1 and its directly read Socratic AI sources; the wiki remains a versioned learner-state/evidence model.
- **H1:** [Harness^2 README](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/README.md), task-level and harnessing-level recursion, fixed model and eight components; checked 2026-11-29.

