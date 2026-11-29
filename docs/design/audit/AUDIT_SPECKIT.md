# AUDIT — SPECKIT_PLAN.md (GPT-6 Pro)

Target: `design/astra-original/SPECKIT_PLAN.md` · Principles source: `repo-files/AGENTS.md` · Spec: `SPEC_DRAFT_v2.md` · Layout reference: `repo-files/README.md`
The target document was not edited.

## Verdict

The constitution (§4, Articles I–VIII) is substantially faithful to AGENTS.md: the ci+policy-only merge gate, the no-Tier rule, drafts-only submission, and both domain invariants are carried over intact.
The RSI loop is reflected exactly, with an explicit guard that the constitution is "not a second amendment route" — no alternative amendment path is invented.
The real gaps are branch/PR hygiene (force-push, direct-push, author-merge, PR-body spec), which never made it into the constitution.
The layout conflicts with the repo README in four places, most seriously feature directories at `specs/` instead of `.specify/specs/`.
Process weight exceeds demo posture in the provenance/evidence machinery: 1 CUT, 6 COMPRESS items.

## 1. Constitution fidelity — missing / distorted / added

### Present and faithful (for the record)

- Merge gate, no tiers — §4 "V. Separate deterministic authority from model judgment": the gate is the deterministic `ci` and `policy` checks; "no Tier declaration, reviewer approval, or inter-agent PASS is required."
- Types/signatures first — §4 "II. Make contracts explicit before implementation": each unit names "its observable outcome, types, signatures, and module placement before code"; contract types have one definition.
- Red→green — §4 "III. Produce verifiable, repeatable work": a defect "receives an observable failing case before its fix, then recorded green evidence."
- Prove-it-works readback — §4 "III. Produce verifiable, repeatable work": "Completion requires commands against the actual artifact and readback."
- Explain-the-number — §4 "III. Produce verifiable, repeatable work": "Measurements identify what was measured and at which revision."
- N/A with reason — §4 "III. Produce verifiable, repeatable work": "A nonapplicable step requires a stated reason; invented execution evidence is forbidden."
- Never-block-on-the-human (in substance) — §4 "I. Preserve authority and evidence": reversible ambiguities are resolved "as labeled estimates with reasons and continue"; only scope/spend/security conflicts surface. Also §0 principle 4, "Use design freedom without transferring decisions back to the owner."
- Fix root causes — §4 "IV. Make operations safe to repeat": "Failures remain visible and are corrected at their cause; a swallowed error cannot become success."
- No summary substituting originals — §4 "I. Preserve authority and evidence": "A summary locates evidence; it does not replace the original."
- Security invariant — §4 "VI. Protect secrets and preserve student control": credentials, cookies, and API keys "never enter source, prompts, logs, or commits"; minimal user-data scope is also carried ("Process only user data needed for the task").
- Domain invariant, body not title — §4 "VII. Preserve domain evidence": "Read the item body before new-item or cancellation judgment."
- Domain invariant, attendance mark — §4 "VII. Preserve domain evidence": "Determine attendance from the displayed attendance state, not viewing percentage."
- Drafts only — §4 "VI. Protect secrets and preserve student control": "Assignment and exam work stops at drafts; the student performs submission."
- Provenance traceability — §4 "VII. Preserve domain evidence": results "retain traceable links to announcement bodies, transcript spans, and material locations."
- pstack carry-overs — §4 "II" (boundary validation, no `any` in exported signatures, subtract-before-you-add in substance) and §4 "IV" (idempotency; single writer for shared mutable files and migration identifiers).
- ≤~400 changed lines — not in the constitution itself (§4 preamble defers "detailed numerical limits" to the plans) but present in §6 step 3, "Tasks": "Split a task whose code, test, and documentation change cannot fit approximately 400 changed lines."

### Missing (in AGENTS.md, absent from SPECKIT_PLAN.md)

1. **Force-push ban** — AGENTS.md "머지 규칙" prohibits force-push; no article in §4 and no section of the plan mentions it.
2. **No direct pushes to main (PR only)** — AGENTS.md "머지 규칙"; absent. §2 "Pinned setup" only says to run initialization "after a clean baseline is committed," which does not carry the PR-only rule.
3. **Author may merge + branch deletion** — AGENTS.md "머지 규칙" ("green이면 저자 포함 누구나 머지하고 브랜치를 지운다"). §4 "V" states the gate but drops who may merge and the branch cleanup.
4. **Blast radius as a mandatory PR-body section** — AGENTS.md "PR 본문 규격" requires a `## Blast radius` section in the PR body. In the plan it appears only as a task-evidence field: §3.1 "Contracts for generated templates" (tasks.md content includes "blast-radius and ledger references") and §6 step 5, "Implement later" ("record architect, red/green, readback, blast radius and decision evidence"). The PR-body requirement itself is not stated anywhere in the constitution or plan.
5. **decisions.tsv row when `src/` changes, as a PR rule** — AGENTS.md "PR 본문 규격". The plan mentions the ledger only as an artifact to preserve (§3 layout table: "`decisions.tsv` — Existing append-only decision ledger") and for principle changes (§4 "VIII"); the per-PR trigger rule is absent.
6. **`## Verification` PR section (recommended)** — AGENTS.md "PR 본문 규격" recommends it as the place for commands and results (explicitly "not a mutual PASS line"). The plan substitutes per-unit evidence manifests (see §4 of this audit) and never states the PR-section convention.
7. **guard-the-context-window** — AGENTS.md pstack checklist (summarize logs, send large output to files). No counterpart in §4 or elsewhere.
8. **in-your-own-words as a unit-start step** — AGENTS.md pstack checklist ("시작 전"). §0 principle 1, "Preserve source meaning and named concepts," governs requirement wording, not the builder re-stating the unit goal in their own words. Not carried.

### Distorted / partial

1. **TDD scope broadened** — §4 "III. Produce verifiable, repeatable work": "A defect **or new behavior** receives an observable failing case before its fix." AGENTS.md "작업 단위" requires red-first for bugs/findings (버그·발견 사항); extending the mandate to all new behavior is a broadening, not a transcription.
2. **Conflict escalation softened** — AGENTS.md "이 레포": on conflict between manual, spec, and design, do not pick arbitrarily — leave a decision row and raise it to the owner. §4 "I. Preserve authority and evidence" says only "Record conflicts without rewriting their source" and routes reversible ambiguities to labeled estimates; the ledger-row + owner-escalation rule for manual/spec/design conflicts is not reproduced.
3. **Secret-channel list shifted** — AGENTS.md "보안 불변식" names code, logs, PR bodies, and commit messages. §4 "VI" names "source, prompts, logs, or commits": PR bodies are not named (arguably inside "source"/"commits," but not explicit), and "prompts" is an addition (stricter, harmless, but not from AGENTS.md).

### Added (in the constitution/plan, not in AGENTS.md)

1. **Deterministic/probabilistic boundary as a constitutional article** — §4 "V. Separate deterministic authority from model judgment" ("Code enforces authorization, isolation, cost limits, state transitions, source identity, and audit behavior. Models propose summaries…"). This derives from SPEC_DRAFT_v2 §5, not from AGENTS.md. Legitimate content, wrong provenance for a document whose claim is "derived from AGENTS.md."
2. **Attendance opt-in clause** — §4 "VI. Protect secrets and preserve student control": "Attendance execution remains governed by the user's specific opt-in scope and verified source behavior so an enabled action remains attributable and revocable." This is the SPEC §6/F3 product decision, not an AGENTS.md rule.
3. **The §0 working principles** — §0 "Working constitution and premises," principles 1–5 (notably "Preserve visible uncertainty" with the literal `________` value). The plan discloses these come from the owner's eight-instruction addendum, not AGENTS.md — disclosed, but they sit above the constitution and read as constitutional method.

## 2. RSI loop findings

Faithful. §4 "VIII. Improve principles through the existing RSI loop" reproduces the loop: "a recurring observation, a proposed general rule, evidence and scope, the manual's first-principles test, deterministic CI, a ledger entry, and subsequent observation" — all six AGENTS.md steps (관찰 → 후보 → 자격 심사 → 게이트 → 기록 → 적용과 재관찰) in compressed form, including "Corrections append history rather than deleting it" and "Tool-specific practices stay near their implementation so the manual remains durable" (the small-rules boundary). The owner-confirmation boundary is preserved verbatim in effect: "Security and domain invariants retain the manual's owner-confirmation boundary; constitution updates cannot weaken them indirectly."

No second amendment path is invented — the plan actively closes them:
- §0 principle 5, "Keep the manual's amendment boundary": generated context and feature instructions stay outside AGENTS.md "because a generator must not bypass the existing RSI loop."
- §2 "Pinned setup" ("Protect the RSI boundary"): the `agent-context` extension must not be installed (its Codex default target is AGENTS.md), and "Assert the AGENTS hash is unchanged after generation."
- §4 closing note: "A future substantive difference must follow the existing RSI process; a duplicated constitution is not a second amendment route."

One compression note (not a defect): the qualification test's three sub-questions from AGENTS.md "원칙 추가·개정 — RSI 루프" (repo-wide applicability; survives tool/model/number changes; one-sentence reason) are invoked only as "the manual's first-principles test" without enumeration. The reference is unambiguous, but a builder reading only the constitution would not learn the test's content.

Also checked: §0 "Free/creative zones" and §7 "Completion and revisable choices" allow builders to improve *reversible design choices* "with a reasoned ledger entry." That is scoped to plan-level choices (templates, fixtures, worktrees), not to principles, so it does not constitute an amendment path around RSI.

## 3. Layout & feature findings

The `.specify/` layout itself is fully defined (§3 layout table): `.specify/memory/constitution.md`, `.specify/templates/` plus three named overrides, `.specify/scripts/bash/`, `.specify/init-options.json`, `.specify/feature.json`, and `.agents/skills/speckit-*/SKILL.md`. F1–F5 each get the spec/plan/tasks flow (§5 map + §3.1 template contracts + §6 "Per-feature flow and team discipline"), and the feature naming is internally consistent and maps 1:1 to the spec: `001-account-access` (F1), `002-timetable-collection` (F2), `003-lecture-review` (F3), `004-calendar-alignment` (F4), `005-study-pages` (F5). The ledger description in §3 ("preserve all five Korean column headers") matches AGENTS.md's five `decisions.tsv` columns.

Conflicts with the repo README's canonical structure:

1. **Feature directory location** — README places per-feature specs under `.specify/specs/` ("기능(F1–F5)별 spec.md / plan.md / tasks.md"). §3 layout table and §5 instead put them at repo-root `specs/001-account-access/` through `specs/005-study-pages/`, outside `.specify/` entirely. Direct conflict; builders following the README and builders following this plan will create different trees.
2. **Contracts location** — README defines `packages/contracts/` as the single definition point for shared types ("다른 패키지에서 재정의하지 않는다"), inside a structure with no `src/` at all. §3 layout table defines "`src/contracts/` — Single definitions of implementation contracts," and §6 step 2, "Plan," again references "`src/contracts/` types." The plan follows AGENTS.md's `src/` wording, but against the README structure this is a second, competing contracts home.
3. **Deliverable locations** — §1 adoption table seeds "These four deliverables" at repo root ("Root `DESIGN.md`, `SPECKIT_PLAN.md`, `PRODUCTION_PLAN.md`, `CI_PLAN.md`"). README places design deliverables in `docs/design/` ("설계 산출물 (DESIGN, SPECKIT_PLAN, PRODUCTION_PLAN, CI_PLAN)").
4. **Requirements location** — §1 adoption table introduces `docs/requirements/` for `SPEC_DRAFT_v2.md` and `CONTEXT_MAP.md`. README's docs tree has `docs/spec/` for the confirmed spec and context map; `docs/requirements/` does not exist in it.

Minor: §1's placement of `WORKROOM_CI_PROCEDURE.md` under `docs/reference/` does match the README's `docs/reference/`.

## 4. Thickness — CUT / COMPRESS (demo posture)

The product is a competition demo prototype (SPEC §6 decision 0: security/verification rigor only to the level where the demo path runs). The following process weight exceeds that posture:

- **CUT — `pnpm lint:specs` custom spec linter** (§7 "Completion and revisable choices"). A bespoke linter checking "required files, unique requirement/task IDs, valid source references, dependency cycles, and explicit status for missing evidence" is tooling built to police specification ceremony. CI_PLAN's `policy` structural checks already cover PR-level structure; a spec linter is a second verification layer the demo does not need.
- **COMPRESS — `sources.lock.json` provenance machinery** (§1 "Baseline and adoption boundary," §3 layout table, §3.1 "Contracts for generated templates"). Eight recorded fields per source (`sourceId`, `role`, `locator`, `revision`, `contentSha256`, `availability`, `redaction`, `consumerFeatureIds`), plus hash assertions on AGENTS.md and the ledger at adoption (§1) and after generation (§2). A plain source list with role + locator preserves the provenance value at a fraction of the ceremony.
- **COMPRESS — per-unit evidence manifests** (§2 "Pinned setup"; §3 layout table: "`docs/evidence/<unit>/manifest.json` — Unit/SHA, commands, outcomes, readback locations and explicit limitations"). This duplicates what AGENTS.md already gets from the PR body (`## Verification`) and decisions.tsv. One evidence home is enough for a demo.
- **COMPRESS — package provenance recording** (§2 "Pinned setup": "Record the version output and resolved package provenance in `docs/evidence/<unit>/manifest.json`; `specify version` alone does not prove package provenance"). Pinning Spec Kit v1.4.5 (SK-01) is cheap and worth keeping; the provenance-manifest ritual around it is not.
- **COMPRESS — template contract apparatus** (§3.1 "Contracts for generated templates"). Three generated artifacts each with required inputs, entry conditions, required content, and completion conditions, plus the rule that an undefined command must be recorded as `command: ________` / `status: not-yet-defined` and renders the task "not executable." The provenance labels (Said/Implied/Inferred) are owner-directed and stay; the entry-condition/completion-condition contract layer per template is ceremony beyond demo needs.
- **COMPRESS — source-blank recovery operations** (§5.1 "Visible source blanks"). Keeping the five visible blanks is honest and cheap. Attaching a named "source-recovery operation" to each, and holding feature acceptance open per missing original (§5: acceptance "cannot be marked complete by substituting the reference draft"), risks stalling all five features' acceptance on materials a demo can fixture. Keep the blanks; drop the per-blank recovery tracking and let fixture-based acceptance count for the demo.
- **COMPRESS — separate "Analyze" stage** (§6 step 4, "Analyze": "check requirement-to-task coverage, contract consistency, missing originals and deployment dependencies"). The plan itself says it is "advisory design analysis, not an additional merge gate" — as a named stage in a five-stage flow it still adds a pass every feature must visibly go through. Fold the checks into task generation.

Not flagged: the pinned CLI version, the RSI-boundary protections (§2), and the Said/Implied/Inferred labeling are either cheap or owner-directed, and the worktree-per-feature discipline (§6) is proportionate for parallel agents.
