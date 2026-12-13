---
type: Plan
title: "SPECKIT_PLAN — LMS-BOT specification foundation"
description: "Specification foundation for adopting Spec Kit without replacing the work manual: the constitution derived from AGENTS.md and the Said/Implied/Inferred labelling discipline."
tags: [speckit, plan]
x-lms-profile: "1"
x-lms-id: lms.design.speckit-plan
x-lms-status: draft
---
# SPECKIT_PLAN.md — LMS-BOT specification foundation

> **Revision:** revised 2026-11-29 (Muse audit revision; original preserved in docs/design/original/).

**Status:** design for adoption; installation and implementation have not been performed. **Date:** 2026-11-29, Asia/Seoul. This document specifies how the existing repository adopts Spec Kit without replacing its work manual.

**Labels:** **Said** means an explicit owner decision; **Implied** means a necessary consequence of supplied context; **Inferred** means a design choice that can be revised when its stated evidence fails. The current production request overrides older reference drafts. `AGENTS.md` remains the work manual; this constitution is its derived application, not an alternative authority.

## 0. Working constitution and premises

The owner's eight-instruction addendum governs this document's method. The following principles apply before any setup detail:

1. **Preserve source meaning and named concepts.** Keep owner wording beside its interpretation because a generated specification must not acquire authority by paraphrasing. An intent reading beyond the supplied words is explicitly an **estimate**.
2. **Generate artifacts a builder can execute.** Every stage states inputs, entry conditions, outputs and completion evidence because a well-written paragraph alone does not identify the next operation.
3. **Preserve visible uncertainty.** A missing original receives a literal `________` value and an availability status because filling the gap would manufacture behavioral evidence.
4. **Use design freedom without transferring decisions back to the owner.** Reversible choices proceed with reasons and disconfirmation conditions. Only a change to owner scope, spending authority or security posture becomes an owner question.
5. **Keep the manual's amendment boundary.** Generated context and feature instructions stay outside AGENTS.md because a generator must not bypass the existing RSI loop. The derived constitutional text appears in §4.

**Premises:** this turn produces the four requested documents; the dated repository observation is in §1; the original workflow files identified in §5 remain unavailable to this review; Spec Kit v1.4.5 is the inspected tool version. None of these premises establishes that installation or feature acceptance has happened.

| Owner's exact term | Intent reading — estimate | Consequence here |
|---|---|---|
| “SpecKit setup” and “reply with these four documents, in full” | Supply a reproducible adoption procedure and file contracts within this document task | Give exact commands and readiness criteria; do not claim an installation |
| “constitution derived from AGENTS.md principles” | Make existing principles usable by generation without creating another source of authority | Preserve AGENTS.md; map the constitution to it |
| “verifiable work units” | A builder can demonstrate one observable outcome and its evidence independently | Every generated task carries dependencies, paths, test/readback contracts and completion conditions |

**Free/creative zones:** template presentation, source-list format, feature-internal task decomposition, agent prompt packaging, and fixture organization are open to the builder within the contracts below. This plan chooses a plain source list, five feature directories and separate worktrees because they provide explicit provenance, a direct F1–F5 mapping, and isolated active-feature state. Builders may improve these reversible choices with a reasoned ledger entry. Owner scope, provider boundaries, the two-check merge rule and domain/security invariants are fixed premises, not free zones.

## 1. Baseline and adoption boundary

**Observed:** the inspected `tamnagenius123-web/LMS-BOT` main revision `0ef7d98e9d246bbee69594107572d397f778efc2` contains `AGENTS.md`, `decisions.tsv`, and `docs/REQUEST_TO_ASTRA.md`. No Spec Kit installation, application source, or CI workflows existed in that inspected tree. Re-read the current branch before implementation; this inventory is a dated snapshot. [R1]

**Said:** Muse organizes requirements; Astra owns design. The behavioral authority is the owner's measured workflow, reached through `CONTEXT_MAP.md`, rather than a summary of that workflow. Spec Kit must preserve this division. Its generated prose cannot supersede an owner correction, turn an inference into a requirement, or silently amend `AGENTS.md`.

Adoption proceeds in an isolated worktree. Record the initial commit; preserve the manual and decision ledger unchanged. Seed the supplied documents at the following exact paths, and list each source with its role and locator in `docs/spec/sources.md`, a plain project-convention list. Record unavailable originals as `missing`; record private originals as private references with sanitized public fixtures. Do not upload credentials, real session state, or unnecessary student data to this public repository.

| Source | Adoption path | Why |
|---|---|---|
| `SPEC_DRAFT_v2.md`, `CONTEXT_MAP.md` | `docs/spec/SPEC_DRAFT_v2.md`, `docs/spec/CONTEXT_MAP.md` | Keep compiled requirements next to the original-source locator map |
| Owner's working-instruction addendum | `docs/spec/OWNER_WORKING_INSTRUCTIONS.md` | Preserve its exact wording as the authority for estimates, free zones and reasoned decisions |
| `WORKROOM_CI_PROCEDURE.md` | `docs/reference/WORKROOM_CI_PROCEDURE.md` | Preserve the transplant summary as reference, alongside provenance for the separately inspected originals |
| `plugin-and-routing.md`, `subscription-auth.md` | `docs/reference/plugin-and-routing.md`, `docs/reference/subscription-auth.md` | Mark reference drafts/research explicitly so they cannot acquire design authority by location |
| Supplied repository `AGENTS.md` | Existing root `AGENTS.md`; do not create a second manual | Preserve the single RSI-governed work manual |
| These four deliverables | `docs/design/DESIGN.md`, `docs/design/SPECKIT_PLAN.md`, `docs/design/PRODUCTION_PLAN.md`, `docs/design/CI_PLAN.md` | Give builders stable document names for all cross-references |

> **Redirect (2026-11-29):** three destinations in this table were never created at the listed paths — do not look for them there. The owner's working-instruction addendum has no `docs/spec/OWNER_WORKING_INSTRUCTIONS.md` file; `plugin-and-routing.md` lives at `docs/design/plugin-and-routing.md`; the `subscription-auth.md` research is not a repo file (see `docs/REQUEST_TO_ASTRA.md` and DESIGN.md source S5). `docs/reference/` holds only `WORKROOM_CI_PROCEDURE.md`. The remaining rows of the table were realized as listed.

The two CI bootstrap PRs in `CI_PLAN.md` establish checks before ordinary implementation. Spec Kit initialization does not authorize deployment, paid model calls, or production credential handling.

## 2. Pinned setup

**Inferred decision SK-01:** use Spec Kit `v1.4.5`, whose annotated release tag resolves to commit `6ba8beefff8d6408cadd62038e92d459093e33a8`. It was the current published release retrieved for this design. Pin both the CLI and generated template assets; a floating installer is unsuitable for reproducible team setup. [R2]

Commands below are the prescribed future setup, not a record of executed commands:

```sh
uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@6ba8beefff8d6408cadd62038e92d459093e33a8
specify version
specify init --here --force --non-interactive --integration codex --script sh --ignore-agent-tools
specify check
```

Run initialization only after a clean baseline is committed. `--force` permits initialization into a nonempty directory and can replace conflicting managed files; inspect the generated diff before committing. `--ignore-agent-tools` is appropriate when the coding agent runs outside the setup environment. Record the version output and the resolved package version in the adoption PR's `## Verification` section; `specify version` alone does not prove the resolved package version. [R3]

Current Codex integration installs `.agents/skills/speckit-<command>/SKILL.md` and uses `$speckit-specify`, `$speckit-plan`, and `$speckit-tasks` in agent chat. These are agent invocations, not shell commands. Do not substitute the older `--ai` flag or legacy prompt-directory layout. [R4]

Initialization is accepted when generated files match the pinned release, the existing manual and ledger remain intact, paths and commands resolve, and the adoption diff passes the available bootstrap checks. Installation success does not mean feature specifications are complete.

**Protect the RSI boundary:** v1.4.5 core does not install or invoke the optional `agent-context` extension. Do not install it for this project; if inherited, run `specify extension disable agent-context`. Its default Codex target is AGENTS.md, so leaving its configuration empty is unsafe for this manual. If context automation is later desired, explicitly redirect its `context_file` to `docs/generated/agent-context.md` and keep `context_files: []` before enabling any hook. Do not modify AGENTS to accommodate a generator. [R7]

## 3. Repository layout

| Path | Owner and purpose |
|---|---|
| `.specify/memory/constitution.md` | Design authority: principles derived below, with source revision and amendment history |
| `.specify/templates/` | Pinned upstream templates; changes occur through recorded upgrades |
| `.specify/templates/overrides/spec-template.md` | Requirement provenance, Said/Implied/Inferred, acceptance scenarios and disconfirmation |
| `.specify/templates/overrides/plan-template.md` | Contracts, module placement, failure states, dependencies and validation plan |
| `.specify/templates/overrides/tasks-template.md` | Verifiable units, dependencies, evidence fields and estimated change size |
| `.specify/scripts/bash/` | Pinned upstream scripts |
| `.specify/init-options.json` | Generated installation choices |
| `.specify/feature.json` | Active feature pointer inside one worktree; never a shared scheduling mechanism |
| `.agents/skills/speckit-*/SKILL.md` | Generated Codex integration skills |
| `docs/spec/sources.md` | Plain source list: each source's role and locator, with availability status |
| `.specify/specs/001-account-access/` through `.specify/specs/005-study-pages/` | The five feature specifications |
| `packages/contracts/` | Single definitions of shared contract types; feature documents reference them and no package redefines them |
| PR body and `decisions.tsv` | Unit evidence — commands, outcomes, readback locations and explicit limitations — recorded in the PR's `## Verification` section and the decision ledger; there are no per-unit manifest files |
| `decisions.tsv` | Existing append-only decision ledger; preserve all five Korean column headers |

Layout is aligned to the repository README: feature specifications live under `.specify/specs/`, shared contracts under `packages/contracts/`, the design deliverables under `docs/design/`, and the requirements/spec source under `docs/spec/`. Where an earlier draft of this plan named repo-root `specs/`, `src/contracts/`, root-level deliverables, or `docs/requirements/`, the README layout governs.

Project-local overrides use the upstream override directory rather than editing generated core templates. [R5] No additional framework is needed to install Spec Kit extensions or community catalogs for the initial product.

### 3.1 Contracts for generated templates

The source list in `docs/spec/sources.md` records each source's role and locator, preserving the source roles from CONTEXT_MAP, and marks unavailable originals as missing. Render a missing source's content as `________` in the feature source register. A missing entry is not evidence of a verified file.

| Output | Required content |
|---|---|
| `spec.md` | Requirement ID; exact wording/locator; Said/Implied/Inferred label; any intent reading marked estimate; observable result; negative case; source gaps; explicit free zones |
| `plan.md` | Contract references; paths; entry/output states; failure and recovery behavior; decision/reason/disconfirmation; dependency and readback plan |
| `tasks.md` | Unit ID; input artifacts; exact paths; expected output; architect/red/green/readback evidence; blast-radius and ledger references; estimated changed lines; completion predicate |

Do not use placeholder success text such as “tests pass” where the command and expected observable result are still unspecified. Record `command: ________` and `status: not-yet-defined` until the builder defines it from the plan. A source gap blocks only the task that needs that fact. Template generation and unrelated contract work can continue.

## 4. Constitution to derive from AGENTS.md

The following is the complete proposed constitutional content. Source links and the source revision accompany it in `.specify/memory/constitution.md`; detailed numerical limits and tool configuration remain in the plans.

### I. Preserve authority and evidence

Owner requirements and their later corrections define intended behavior. The work manual defines repository conduct. Designs and feature artifacts identify their sources and distinguish decisions from assumptions. A summary locates evidence; it does not replace the original, because a paraphrase cannot establish the exact measured behavior. Record conflicts without rewriting their source. Resolve reversible design ambiguities as labeled estimates with reasons and continue; surface only an unresolved scope, spend or security/domain-invariant conflict that actually requires owner authority. A source gap leaves its dependent acceptance open while unrelated work proceeds.

### II. Make contracts explicit before implementation

Each unit names its observable outcome, types, signatures, and module placement before code. Contract types have one definition, because concurrent builders must agree on what crosses a boundary. Validate at trust and module boundaries; exported signatures do not use `any`. Add abstractions when actual consumers require them, and remove obsolete code with the change that replaces it, so unused generality does not obscure the actual behavior.

### III. Produce verifiable, repeatable work

Work consists of small, independently verifiable commits that preserve type correctness. A defect or new behavior receives an observable failing case before its fix, then recorded green evidence, because the same observation must distinguish the defect from its repair. Completion requires commands against the actual artifact and readback. A nonapplicable step requires a stated reason; invented execution evidence is forbidden. Measurements identify what was measured and at which revision so another builder can reproduce the claim.

### IV. Make operations safe to repeat

Collection, publication, migration, and dispatch have explicit idempotency behavior, because network recovery and parallel jobs repeat delivery. Shared mutable files and migration identifiers have a single current writer to prevent overwrites and conflicting schema order. Failures remain visible and are corrected at their cause; a swallowed error cannot become success.

### V. Separate deterministic authority from model judgment

Code enforces authorization, isolation, cost limits, state transitions, source identity, and audit behavior. Models propose summaries, alignments, highlights, and study content within those boundaries, because a probabilistic judgment cannot supply those guarantees. Model output cannot grant permissions or redefine evidence. The merge gate is the deterministic `ci` and `policy` checks; no Tier declaration, reviewer approval, or inter-agent PASS is required, preserving the owner's decision to remove mutual-verification delay.

### VI. Protect secrets and preserve student control

Credentials, cookies, and API keys pass through the credential vault and never enter source, prompts, logs, or commits, because those channels would spread reusable account authority. Process only user data needed for the task. Assignment and exam work stops at drafts; the student performs submission, as the owner explicitly requires. Attendance execution remains governed by the user's specific opt-in scope and verified source behavior so an enabled action remains attributable and revocable.

### VII. Preserve domain evidence

Read the item body before new-item or cancellation judgment. Determine attendance from the displayed attendance state, not viewing percentage. These are the manual's measured domain corrections; substituting proxy signals would reintroduce the errors they corrected. Results retain traceable links to announcement bodies, transcript spans, and material locations so a student can verify the interpretation. Unobserved or incomplete evidence is represented explicitly rather than filled with a confident guess.

### VIII. Improve principles through the existing RSI loop

Principle changes require a recurring observation, a proposed general rule, evidence and scope, the manual's first-principles test, deterministic CI, a ledger entry, and subsequent observation, because enduring rules must be supported by recurring evidence rather than a one-off preference. The first-principles test asks three questions: (1) does the candidate apply across the whole repository, rather than to one feature or file; (2) would it survive a change of tool, model, or specific numbers; (3) can its reason be stated in one sentence. A candidate failing any one question is not a principle. Corrections append history rather than deleting it. Tool-specific practices stay near their implementation so the manual remains durable and readable. Security and domain invariants retain the manual's owner-confirmation boundary; constitution updates cannot weaken them indirectly.

### IX. Keep branch and pull-request discipline

Force-push is forbidden, and main receives changes only through pull requests, because rewriting shared history or bypassing the PR path would let a change escape the deterministic gate and invalidate the revisions that other builders and the ledger refer to. When `ci` and `policy` are green, the author — like any builder — may merge, and the branch is then deleted, because green is the whole gate and a merged branch left standing reads as work still in progress. Every PR body carries a `## Blast radius` section naming the callers and consumers the change touches and the tests that cover them, because impact must be visible where the gate and reviewers look, not only in task evidence. A PR that changes code under `apps/`, `workers/`, or `packages/` — the code-bearing trees of this layout, where the manual's `src/` rule applies by effect — appends a row to `decisions.tsv`, because a code change without a recorded decision cannot be reconstructed later. A `## Verification` section is recommended in the PR body for the commands run and their results; it records evidence, and it is not a mutual PASS line.

### X. Guard the builder's context and words

Before starting a unit, the builder restates its goal in their own words alongside the types and signatures, because a restatement exposes a misunderstanding before code does. Logs are summarized rather than carried whole, and large outputs are written to files, because context spent replaying raw output is context not spent on the work — and the file remains available as evidence.

These articles derive from `AGENTS.md` sections on work units, pstack, security, domain invariants, merge rules, PR body rules, and RSI. Adopting them requires no manual rewrite. A future substantive difference must follow the existing RSI process; a duplicated constitution is not a second amendment route.

## 5. F1–F5 source and acceptance map

Feature directories live under `.specify/specs/`. Each directory contains `spec.md`, `plan.md`, and `tasks.md`. Planning may additionally produce `research.md`, `data-model.md`, `contracts/`, `quickstart.md`, and `checklists/requirements.md`. [R6]

| Feature directory | Existing seeds | Original evidence required | Representative acceptance |
|---|---|---|---|
| `001-account-access` | SPEC F1, §§5–6-1; repo AGENTS security rules; subscription research; DESIGN auth/provider sections | Original `~/AGENTS.md` login path, student-ID rule, smartID interruption behavior | Expired session visibly requests reconnection; takeover resumes the correct user/job; another user's session is inaccessible |
| `002-timetable-collection` | SPEC F2; CONTEXT_MAP; DESIGN collection and scheduler contracts | `~/memory/topics/school.md`; original LMS instructions and Canvas observations | Timetable identifies watched courses; bounded parallel collection reads bodies; repeat sync emits no duplicate revision |
| `003-lecture-review` | SPEC F3 and latest attendance decision; DESIGN media/session contracts | Original `lms_video_pipeline.sh`, LearningX/CDN rules, school.md attendance correction | Original video, audio, transcript, timestamps and screenshots remain linked; attendance reads the displayed state; opt-in execution has readback |
| `004-calendar-alignment` | SPEC F4; DESIGN evidence/calendar/alignment schemas | Source announcements, recordings, materials and original school context | Cancellation evidence changes the intended class instance; video-only notice qualification respects collection completeness; each aligned transcript span retains a material locator or explicit unresolved status |
| `005-study-pages` | SPEC F5; DESIGN page/graph contracts | Original `study-page-builder/SKILL.md` and its referenced assets | Review page follows the actual source specification, preserves provenance and progress, and passes its integrity checks |

The attached repository `AGENTS.md` is not the original home-directory `~/AGENTS.md` mentioned in CONTEXT_MAP. The referenced pipeline, school notes, and page-builder skill were not supplied as originals in the six attachments or observed repository tree. Their exact selectors, media patterns, and page conventions remain source-dependent. Interfaces and fixture scaffolding may proceed; a reference draft may not be substituted for an original, but for the demo, acceptance may rest on sanitized fixtures while the blank stays visible.

### 5.1 Visible source blanks

| Missing material | Value | Status |
|---|---|---|
| Original login route/selectors and smartID completion signals | `________` | Unverified |
| Measured download/audio/STT chunk-and-stitch parameters | `________` | Unverified |
| Full study-page structure, dale-ui/progress/integrity requirements | `________` | Unverified |
| Observed timetable/course-ID bindings and full attendance correction context | `________` | Unverified |
| Exact earlier conversation passages absent from the packet | `________` | Unverified |

The blanks stay visible; recovering the originals is ordinary follow-up work, not a tracked per-blank recovery operation. The builder may implement a source-independent interface while a value remains blank; it may not promote an inferred selector or page convention to measured truth. For the demo, fixture-based acceptance counts.

## 6. Per-feature flow and team discipline

1. **Specify:** Muse supplies the relevant original sources and compiled requirements. Create one feature per invocation. Give every requirement a stable ID, source ID/section, provenance label, observable outcome and negative case. Keep architecture choices in the plan.
2. **Plan:** Astra supplies DESIGN constraints. Identify `packages/contracts/` types, core modules, Worker responsibilities, plugin artifacts, failure states and test boundaries. Record alternatives and disconfirming evidence for important inferences. Shared infrastructure is referenced across features, not redefined five times.
3. **Tasks:** derive units from PRODUCTION_PLAN in dependency order. Every task names paths, consumers, evidence, and a size estimate. Split a task whose code, test, and documentation change cannot fit approximately 400 changed lines. Record generated/vendor changes separately and honestly. While deriving tasks, check requirement-to-task coverage, contract consistency, missing originals and deployment dependencies; these checks belong to task generation itself, not to a separate analysis stage or gate.
4. **Implement later:** execute only authorized units; record architect, red/green, readback, blast radius and decision evidence. A generated checklist is not proof that any command ran.

Set `SPECIFY_FEATURE_DIRECTORY=.specify/specs/<feature>` explicitly for each worktree's agent session. Current Spec Kit otherwise reads `.specify/feature.json`; directory names do not depend on branches. [R6] One agent owns shared templates, the source list, contract exports and migration numbering at a time. Other agents work in their assigned directories and raise contract change requests through normal PRs.

**Entry/readback contract for adoption:** input is the inspected or freshly reconciled baseline plus the six supplied files; entry requires an isolated worktree, with the manual and ledger unchanged; output is the pinned scaffold, derived constitution, five feature skeletons and source register. Completion requires readback of those files, valid cross-references, unchanged AGENTS.md, preserved ledger history, and the relevant CI results. No feature is marked implemented merely because its scaffold exists.

**Replacement of weak structures:** replace a single compiled spec treated as implementation authority with source-linked feature artifacts; replace silent template guesses with labeled decisions and visible blanks; replace automatic manual rewriting with separate generated context. These changes make source correction local, preserve the RSI boundary and let agents proceed independently without inventing facts. They do not change the owner's product requirements.

## 7. Completion and revisable choices

Out of demo scope: a custom spec linter (`pnpm lint:specs`). Bespoke tooling to police specification ceremony would duplicate the `policy` structural checks as a second verification layer, and no linter can determine whether a specification faithfully captures an unavailable original. `policy` checks structure only; see CI_PLAN for exact semantics.

| Inferred choice | Reason | Disconfirming evidence and response |
|---|---|---|
| SK-01: pin v1.4.5 | A fixed CLI/template pair makes adoption reproducible across agents | Generated files or integration behavior differ from verified sources; inspect the pinned output and revise before adoption |
| Five feature directories are sufficient | Direct correspondence with F1–F5 makes source and acceptance coverage inspectable | A feature becomes independently releasable and unmanageably large; split its work units first, then amend the feature map if necessary |
| Separate worktrees prevent active-feature contention | Each lane owns its active feature pointer and generated changes | Tooling writes shared global context; disable that behavior or isolate the tool environment |
| Sanitized fixtures preserve measured behavior | The public repository needs repeatable cases without private student material | Sanitization changes parsing or authentication behavior; replace the fixture and retain the private original's provenance |
| Keep `agent-context` disabled | Its Codex default targets the RSI-governed manual | A demonstrated need for generated context arises; redirect to a separate file and verify AGENTS remains unchanged |

**References:** [R1] [LMS-BOT inspected tree](https://github.com/tamnagenius123-web/LMS-BOT/tree/0ef7d98e9d246bbee69594107572d397f778efc2). [R2] [Spec Kit release](https://github.com/github/spec-kit/releases/tag/v1.4.5). [R3] [Installation](https://github.github.io/spec-kit/installation.html) and [existing projects](https://github.github.io/spec-kit/how-to/existing-projects.html). [R4] [Codex integration](https://github.github.io/spec-kit/integrations/codex.html). [R5] [Template overrides](https://github.github.io/spec-kit/how-to/customization.html). [R6] [Pinned specify workflow](https://github.com/github/spec-kit/blob/v1.4.5/templates/commands/specify.md), [plan workflow](https://github.com/github/spec-kit/blob/v1.4.5/templates/commands/plan.md), and [task workflow](https://github.com/github/spec-kit/blob/v1.4.5/templates/commands/tasks.md). [R7] [Optional agent-context extension](https://github.com/github/spec-kit/blob/v1.4.5/extensions/agent-context/README.md) and [configuration](https://github.com/github/spec-kit/blob/v1.4.5/extensions/agent-context/agent-context-config.yml).
