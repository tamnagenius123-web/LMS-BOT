---
type: Plan
title: "CI_PLAN — deterministic verification and merge procedure"
description: "CI plan for deterministic verification: ci and policy as the only required merge checks, affected-test selection, and ALL/SELECTED/SMOKE evidence labels."
tags: [ci, plan]
x-lms-profile: "1"
x-lms-id: lms.design.ci-plan
x-lms-status: draft
---
# CI_PLAN.md — LMS-BOT deterministic verification and merge procedure

**Revised:** 2026-11-29 (Muse audit revision; original preserved in docs/design/original/). This revision restores the owner's merge rule where the original deviated from it (branch protection, main-green, decision-row scope), adds the roadmap auto-update supplement (spec §6-7), and compresses production-grade machinery beyond the demo scope.

**Status:** implementation design, not installed workflows or reported test results. **Date:** 2026-11-29, Asia/Seoul.

**Said:** the only required merge checks are `ci` and `policy`. There is no Tier system, approval-review requirement, or inter-agent PASS. PRs run affected tests; main runs the full deterministic suite. All units provide pstack evidence. **Implied:** one public repository must cover Workers, the Node execution container, plugins, specifications and migrations. **Inferred:** the algorithms and configuration below implement those requirements; deviations from the reference are identified explicitly.

## 0. Working constitution and premises

The owner's eight-instruction addendum controls how this procedure is specified:

1. **A check establishes only what it actually checked.** Attach revisions, scope and result provenance because a green icon without its tested universe is ambiguous.
2. **The candidate cannot choose its own structural judge.** Run ordinary policy from the trusted base because executing its replacement from a PR would let the candidate redefine that check.
3. **Unknown coverage widens or fails visibly.** A missing dependency edge cannot justify SMOKE because the absence may be a defect in the map.
4. **Preserve the owner's simple gate.** Keep `ci` and `policy` as the only required merge checks because additional human or agent verdicts would restore the bottleneck the owner removed.
5. **Every proposed restriction has a reason and a recovery path.** Bootstrap, stale results and failed-main repair have explicit procedures because a rule that cannot be installed or repaired does not provide an executable procedure.

**Premises:** the inspected repository had no workflows; all executable names below are proposed contracts; the Workroom mechanics were read from the pinned originals; no LMS-BOT test or main baseline has been verified as installed. Current-source claims remain dated observations. This document specifies future execution rather than reporting it.

| Owner's exact term | Intent reading — estimate | Concrete interpretation |
|---|---|---|
| “deterministic CI only (`ci` + `policy` green)” | Automated, reproducible evidence should replace required mutual judgments | No review verdict or extra named merge check; deterministic subchecks aggregate under `ci` |
| “policy = structural checks only” | Check the promised PR/ledger structure without pretending to judge design quality | Validate blast-radius presence and appended decision rows; do not score their wisdom |
| “test:affected” and “ALL / SELECTED / SMOKE” | Save unnecessary work while describing exactly what did run | Conservative dependency selection and scope-specific claims |

**Free/creative zones:** test-runner choice within the defined suite contract, graph implementation, report presentation, fixture factoring, cache design and job sharding are reversible engineering choices. This plan selects an import graph plus semantic edges because the runtime depends on non-code assets. A builder may replace that implementation if the same selection/negative cases pass. Credentials in CI, third-party data egress, merge authorization and owner product scope are not free zones.

## 1. What is transplanted

The original Workroom files were inspected at `7a7b39bf2bdda2243cc12e6891dccd2967144ec7`, including `docs/verification-policy.md`, `docs/specs/ci-affected.md`, `docs/pstack-build-policy.md`, both workflow files and `scripts/ci/policy.mjs`. [W1–W4]

Retain always-reporting aggregate checks, trusted-base policy execution, honest test scope, deletion/unmapped-path expansion, per-SHA main concurrency, and the merger's manual main-green check. Remove every Tier classifier/declaration and review verdict. Workroom's historical timings are not LMS-BOT performance claims. Its original affected-test specification explicitly acknowledges that a pre-merge main-green check alone does not prevent a concurrent merge race. This design preserves that distinction: the check detects, it is not a barrier.

The inspected LMS-BOT baseline contains no workflows. Section 8 gives the first-install procedure; ordinary trusted-base enforcement cannot be claimed before it exists.

## 2. Files and command contracts

| File or command | Responsibility |
|---|---|
| `.github/workflows/ci.yml` | Run deterministic verification and report the single required `ci` aggregate |
| `.github/workflows/policy.yml` | Run trusted structural checks and report `policy` |
| `.github/workflows/roadmap.yml` | Regenerate the roadmap graph after merges (non-gating; see §7.1) |
| `scripts/ci/select-tests.mjs` | Read exact diff, build dependency closure and emit selection manifest |
| `scripts/ci/build-test-graph.mjs` | Resolve TS imports and combine explicit semantic dependencies |
| `tests/test-deps.json` | Reviewed semantic edges and explicit nonruntime paths; never blanket ignores |
| `scripts/ci/policy.mjs` | Parse PR data and ledger blobs; check blast-radius section and appended row |
| `scripts/ci/main-green.mjs` | Helper for the merger's manual pre-merge check: print the base SHA and the latest main run's status |
| `scripts/ci/aggregate.mjs` | Reject missing, failed, cancelled or unexpectedly skipped required jobs |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Check TS boundaries, application conventions and reproducible Worker/web/container builds |
| `pnpm test:affected --base <SHA>` | Execute the selector's suites and publish exact scope/result manifest |
| `pnpm test:all` | Execute the independently enumerated deterministic test universe |
| `pnpm lint:specs`, `pnpm lint:decisions` | Check Spec Kit/source structure and the existing TSV format |

Use frozen `pnpm-lock.yaml`, pinned Node/pnpm and container versions, and immutable action revisions recorded during implementation, because a rerun should resolve the same toolchain. A missing action pin is unfinished setup, not a tested default. `cloudflare.config.ts` is this project's proposed deployment configuration; its named-image/binding support must be proven as DESIGN §2 specifies. If that toolchain fails the proof, replace the single configuration and its affected-test mapping together; do not assume a legacy file was observed or maintain two authoritative configurations.

### 2.1 Builder contracts and visible blanks

Each component keeps a plain input/output contract: the selector consumes verified base/tested SHAs and the enumerated test universe and emits `.ci/selection.json` (mode, reasons, exact suite paths, universe count, SHAs); the test executor consumes the final selection and emits `.ci/test-result.json` (executed suite IDs, counts, exit statuses); structural policy consumes the event/PR number and immutable base/head blobs and emits `.ci/policy.json` (structural findings, success/failure) without executing candidate code; the aggregator succeeds only when the required jobs' outcomes match the same tested revision. Per-unit pstack evidence is recorded once, in the PR body under §6 — there is no separate per-component manifest or schema-version requirement.

| Material not yet established | Value | Required next operation |
|---|---|---|
| Installed Node/pnpm/action/container revisions | `________` | Pin compatible versions in the bootstrap; record provenance and build readback |
| Actual deterministic suite inventory and N | `________` | Enumerate implemented test suites at the candidate SHA; never claim illustrative counts |
| First installed main workflow ID/run/attempt | `________` | Capture the first successful main ALL run after B1 |
| Branch-protection settings, if any are later configured | `________` | Informational only — branch protection is not a merge condition under the owner's rule (§7) |
| Live SSU/provider acceptance evidence | `________` | Obtain separately authorized, source-backed release readback; deterministic fixtures do not fill this blank |

## 3. The `ci` workflow

This is a **workflow skeleton** specifying event/concurrency semantics; setup steps and the named scripts still need implementation:

```yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
  actions: read
concurrency:
  group: ci-${{ github.event_name == 'pull_request' && github.ref || github.sha }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

No top-level path filter is permitted. PR runs may cancel stale runs for the same PR. Every main SHA has a different concurrency group, so a later push neither cancels nor replaces an earlier pending main run. GitHub concurrency is not the merge lock. [W1, G1]

For PRs, check out the synthetic merge commit, with sufficient history to resolve `HEAD^1`. Record `tested_sha`, `head_sha`, and `base_sha`; assert that the first parent is the base snapshot actually tested. Select against `HEAD^1`, not a moving `origin/main`. A conflict prevents ordinary PR execution and must be resolved without force-push. For main, check out the event SHA and run ALL. [W2, G1]

Jobs are `prepare`, `static`, `docs`, `tests`, and `ci`:

1. **prepare:** establish revisions, enumerate tests, compute changes/selection and publish `.ci/selection.json`.
2. **static:** run typecheck, lint and builds. All seven Workers must compile against the common contracts; build the Vite React frontend and Node runtime/container artifact.
3. **docs:** run applicable Markdown, Spec Kit, source-reference and TSV checks. Main runs all of them. Allow only an explicit nonapplicable skip.
4. **tests:** depend on `prepare`; finalize selection before execution. Run fixed fixtures, deterministic clocks/IDs and mocked provider/SSU boundaries. Include local Worker/storage integration tests and bounded browser/media fixtures where selected. Never depend on live student credentials or paid model calls. If the merger's manual main-green check (§7) found the base main failed, the candidate runs ALL instead of its prepared subset and records the reason.
5. **ci:** `if: always()`; require successful preparation, static checks and selected tests. Permit docs skips only if preparation explicitly marked them nonapplicable. Failure or cancellation of a dependency fails this aggregate; an absent selection artifact cannot produce green.

> **Addendum revision (2026-11-29):** In job 2 above, "all seven Workers" reads as the **five** physical Workers that exist (gateway/collector/media/digest/study); the knowledge service and container artifact are deferred design items with no package to compile. See ADDENDA_SUPPLEMENT.md §3.

Upload selection, test reports, build digest and evidence summaries even on failure where possible. Runner summaries state exactly what ran. Secret-free CI verifies deterministic contracts and replay behavior; live SSU login, actual video retrieval and model quality require separately labeled release evidence.

The executable dependency order is `prepare -> tests -> ci`; `static` and `docs` may run alongside `tests` after preparation and must finish before `ci`. `pnpm test:affected --base <SHA>` is the local convenience interface; CI's executor consumes the immutable final selection manifest and verifies its hash before running.

**Bootstrap capability boundary:** before the application scaffold supplies the toolchain, B1/B2 run pinned Node's dependency-free script checks and `node --test` bootstrap fixtures; `static` records application typecheck/build as `N/A: application scaffold not present` rather than claiming nonexistent Workers compiled, and ALL means every bootstrap suite actually registered at that SHA. Once the scaffold lands, frozen install, typecheck and builds become mandatory for the modules present. This staged rule exists because verification must be installable before the application it will verify.

## 4. The `policy` workflow

```yaml
name: policy
on:
  pull_request_target:
    types: [opened, synchronize, reopened, edited, ready_for_review]
permissions:
  contents: read
  pull-requests: read
concurrency:
  group: policy-${{ github.event.pull_request.number }}
  cancel-in-progress: true
```

This is also a skeleton. The executable checker comes from the trusted base revision under `gate/`. Read PR blobs with `git show <head>:<path>` or an inert separate checkout; never run PR scripts, dependency installation, or build tools in this job. Disable persisted checkout credentials, external diff drivers and text conversion. Use arguments as an array; read PR body from event JSON, never interpolate it into shell code. GitHub warns against executing untrusted PR code in this event. [W1, W4, G1]

Policy has two substantive checks:

- A nonempty `## Blast radius` section exists. The template asks for changed boundaries, downstream consumers, covering tests and residual uncertainty. Policy verifies presence and structure, not whether the prose is correct.
- When the PR changes code, `decisions.tsv` has at least one valid appended decision row relative to the base. Preserve the exact existing header `시각`, `결정`, `이유`, `주체`, `근거`, separated by tabs. Previous rows remain unchanged; corrections append. Reject a header-only edit, removed history, malformed columns, or empty required values. Preserve historical timestamp text; new entries should include an explicit timezone.

**Decision-row trigger (aligned with the repo manual):** the row is required when a PR changes code — the runtime and deliverable code under `apps/`, `workers/` and `packages/`, plus migrations and other code paths whose change alters behavior. This is an effect-based reading of the manual's `src/` trigger, aligned so plugin and Worker changes are not missed; it is the same structural check, not a new gate, and no path computes a governance class. TSV syntax, source inventories and evidence schemas belong to `ci`, while `policy` checks the promised PR structure.

The policy report records the PR number and the evaluated head/base SHAs. The latest run decides: re-fetch current PR metadata before using a report for merge, because a changed body, head or base supersedes an older report. This is freshness of `policy`, not a third required status.

**Entry and completion:** trusted-base policy may start when the base contains its executable checker; B2 is the first cutover validation, and ordinary production PRs begin after B2. It completes when the exact current PR input has been checked by that route and its two structural findings have no errors. A network or metadata failure yields an explicit incomplete/failed result, not a cached success. B1 uses the distinct provenance in §8; it is never described as an ordinary policy run.

## 5. `test:affected`: import graph plus semantic edges

**Inferred decision CI-02:** generate import edges using TypeScript resolution, then combine a reviewed semantic map. Import-only selection misses prompts, manifests, SQL, media fixtures and service bindings. A test runner's convenient related-test option alone is insufficient.

| Changed surface | Required dependency edges |
|---|---|
| `src/contracts/` | Every runtime, Worker and plugin consumer; contract fixtures and serialization tests |
| `src/core/{scheduler,checkpoints,plugins,router,budget,authz}/` | Core units plus runtime/replay tests exercising dispatch, recovery, authorization and accounting |
| `src/runtime/` | Node execution, broker model, checkpoint/interrupt and container integration tests |
| `src/workers/<name>/` | That Worker's unit/contract tests plus service-binding callers |
| `plugins/<id>/` | Manifest, input/output artifacts, prompt fixtures, plugin replay and dependent consumers |
| `harness/`, `config/` | Every consumer of changed instruction/routing/model/limit data |
| SQLite migrations | Schema consumers, migration/rebuild/idempotency fixtures and graph queries |
| Container/media scripts | Media pipeline, upload/download resume, ffmpeg and browser fixtures |
| `cloudflare.config.ts` | ALL, including binding/build contract checks |

Selection algorithm, in order:

1. Resolve the exact test base and enumerate the complete registered deterministic suite independently of the graph. A failed diff or failed enumeration is a failed run, never SMOKE.
2. Main always chooses ALL. Changes to workflows, selector/graph logic, dependency manifests, lockfile, TypeScript/build/test configuration or deployment bindings choose ALL.
3. Any deletion or rename chooses ALL **before** nonruntime exclusions; preserve both old and new names. This avoids losing dependencies absent from the head graph.
4. Select tests reachable through import and semantic edges. Include changed/new test files themselves. A prose file read by a test still selects that test.
5. Only explicitly listed nonruntime prose paths may have no domain-test edge. Do not blanket-ignore `.github/`, declaration files, schemas, prompts or generated artifacts.
6. Any remaining unmapped path, unresolved dynamic dependency, malformed/stale map or runtime file with no reachable test chooses ALL. A complete graph failure must still produce ALL through independent enumeration or fail if that is impossible.
7. Run a nonempty selection as SELECTED, or ALL when it equals the universe. An empty selection from an entirely eligible nonruntime diff runs the baseline smoke suite and reports SMOKE.

Recompute the graph at the tested revision. Cache only with keys including code, toolchain and semantic-map hashes. A generated registry must be checked against plugin manifests; editing it directly cannot hide a plugin dependency.

The executor reconciles the selected suite IDs with the runner's completed suite IDs: a missing or unexpectedly skipped selected suite fails the run — a successful process exit alone is insufficient. Declared TODO/disabled cases are reported as not executed and never count as passing.

Selector acceptance tests cover the core negative cases: a deleted file, an unmapped path, a failed diff and a workflow edit must each fail or widen to ALL exactly as specified. The remaining acceptance cases (new test discovery, ignored-but-read prose, renames, unknown dynamic imports, malformed graphs, empty enumeration) are post-demo work.

## 6. What green means

Here `N` is the independently enumerated number of deterministic **test files/suites** in the candidate revision; `n` or `s` is the number executed. Case/assertion counts are reported separately. Typecheck/build/lint/doc results accompany every test label.

| Label | Honest claim | Excluded claim |
|---|---|---|
| `ALL N/N` | Every registered deterministic suite passed at the reported SHA | Live SSU still works, providers are currently available, or model output is semantically perfect |
| `SELECTED n/N` | The declared graph-selected suites passed | Full-suite PASS |
| `SMOKE s/N` | Baseline smoke and applicable static/document checks passed for an allowed nonruntime diff | Domain behavior of the change was comprehensively tested |

Example summary: `SELECTED 14/63; tested_sha=<full SHA>; base_sha=<full SHA>; graph_hash=<hash>; not a full-suite PASS`. The numbers are illustrative, not measured LMS-BOT results. Human or agent prose must reproduce the scope faithfully.

Pstack evidence for a unit is recorded in the PR body: contract-before-code notes, red/green commands and outputs where applicable, actual readback, and references to the blast-radius section and the appended decision row. No separate evidence manifest file or schema validation is required — the PR body satisfies the spec's evidence requirement at demo scope. A deterministic green result is necessary for merge and bounded by the registered checks.

## 7. The merge rule and the manual main-green check

**Owner's merge rule (verbatim in effect):** the merge condition is `ci` green + `policy` green + a clean merge — nothing else. GitHub approval reviews are not a merge condition, and branch protection is not a merge condition. If branch-protection settings are configured on the repository at some point, they are informational configuration only; they do not add to, replace or enforce the merge condition, and no up-to-date-branch requirement, merge lane or administrator rule may be presented as a requirement for merging. Any author, agent or human, may merge a PR whose two checks are green and whose merge is clean, without force-push and without pushing directly to main.

**Main-green is a manual pre-merge check.** Before merging, the merger checks that the latest completed run of `ci` on main at the candidate's exact base SHA succeeded with an ALL result. `scripts/ci/main-green.mjs` supports this: it prints the base SHA and the latest main run's status. The check detects a broken main; it does not gate anything beyond `ci` + `policy`, and a stale or missing record means "not confirmed", never a hidden third check.

**Failed-main recovery:** if that manual check finds the latest main run genuinely failed, the repair candidate runs ALL (recorded in its PR body with the failed run identified), and a green `ci` + green `policy` on that candidate may merge to repair main. Pending, missing or cancelled evidence is not the recovery case. If the failure depends on an external service outside the deterministic universe, report the limitation instead of claiming the candidate proves the repair.

Out of demo scope (notes, not requirements): strict up-to-date branch enforcement and a single serialized merge lane are process machinery beyond this project's collaboration scale, and deployment-time SHA/digest verification belongs to the release procedure, not to this merge rule. None of them may be installed as merge conditions without an owner decision.

<!-- supplement: spec §6-7 roadmap, added in Muse audit revision 2026-11-29 -->

### 7.1 Roadmap graph regeneration (supplement)

The roadmap is a data file — work units as nodes, dependencies as edges — and the graph view is generated from it. A separate workflow, `.github/workflows/roadmap.yml`, keeps the view current:

- **Triggers:** `workflow_run` on `ci` completion, `pull_request: [closed]` where the PR was merged, and `push` to main.
- **Action:** read the roadmap data file; transition each unit's state from the PR's unit ID, its CI result and whether it merged (claimed → PR open → CI green/merged; a unit whose dependencies are all merged becomes "ready"); regenerate the graph view; commit the result back with `[skip ci]` in the commit message so regeneration cannot retrigger CI.
- **Non-gating:** this workflow is a post-merge derivative, not a check. Its failure never blocks a merge, never appears in the merge condition, and is reported as a stale roadmap, not as a failed gate.

## 8. First-install bootstrap and acceptance

The normal trusted-base checker cannot validate its own first installation. The concrete bootstrap is two sequential PRs:

1. **Bootstrap B1:** add the minimal `ci` and `policy` machinery. Because base has no checker, run bootstrap policy through `pull_request` with read-only permissions and no secrets. Report `checkerSource=head/bootstrap` and the exact source SHA honestly. Include the future `pull_request_target` handler. Its base also has no main CI run: report honestly that no main baseline exists yet, never main-green. This first-install exception applies only while the trusted base contains neither workflow; removing a workflow later cannot reopen it. Both named checks must be green on the bootstrap tests; merge through the PR, then obtain the first main ALL baseline.
2. **Bootstrap B2:** immediately remove the temporary PR policy handler. This PR is checked by the now-existing trusted-base `pull_request_target` handler. Its head no longer registers the temporary PR handler. Complete main ALL before ordinary feature PRs begin.

Do not open parallel production PRs between B1 and B2. Never allow a skipped duplicate job named `policy` to satisfy the real policy check. If a temporary handler remains, give its retired result a distinct name; ordinary PRs must have exactly one authoritative policy result. Bootstrap is weaker initial trust with explicit provenance, not a waived green gate or a claim that base-trusted validation existed beforehand.

Before marking CI installed, demonstrate the core four: a valid PR passes; an empty blast section fails; a missing ledger row fails; head modifications cannot alter the trusted checker. The fuller demonstration list (rename/unmapped widening, diff failure, per-SHA main runs, stale-success handling, honest SELECTED/SMOKE summaries, full-suite recovery) is post-demo acceptance work. These are implementation acceptance requirements, not results already obtained.

**Replacement of weak structures:** delete Workroom's Tier calculation rather than retaining dormant classifications; replace a manual-only dependency list with import plus semantic edges; replace “no selected test” as a universal smoke fallback with explicit known-nonruntime eligibility; replace a ceremonial main-green precheck with the merger's manual check under §7. These replacements reduce omitted coverage and stale-result ambiguity while preserving the owner's two-check rule. No new owner approval is required to choose their reversible implementation; changing spending or security authority remains a separate owner matter.

## 9. Important inferences and disconfirmation

| Choice | Reason | Evidence that changes it |
|---|---|---|
| Effect-based decision-row trigger | The repo manual's decision-row requirement follows the effect of a change; code in `apps/`, `workers/`, `packages/` and migrations changes behavior just as `src/` did in the reference layout | An owner clarification explicitly narrows ledger requirements; revise the checker without inventing governance categories |
| Hybrid dependency map enables selective CI | Import edges alone omit prompts, manifests, SQL and bindings | Observed runtime dependencies escape the map; widen those surfaces to ALL and add fixtures before narrowing again |
| Main-green stays a manual merger check | The owner's merge rule has exactly two checks; a manual freshness check detects a broken main without becoming a third gate or a protection requirement | The owner explicitly promotes the check into the gate; only then is it mechanized |
| ALL recovery closes a failed-main incident | An unconditional green-base requirement would block the corrective PR itself | The failed behavior is outside the deterministic suite; do not claim repair until that boundary has evidence |
| Two sequential bootstrap PRs | Trusted-base code cannot exist before its first installation | GitHub event behavior or check association fails in the bootstrap fixture; correct the event design before other work, never assert nonexistent provenance |

**Sources:** [W1] [Workroom verification policy](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/docs/verification-policy.md). [W2] [Original affected-test specification](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/docs/specs/ci-affected.md). [W3] [Original pstack policy](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/docs/pstack-build-policy.md). [W4] [Trusted policy workflow](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/.github/workflows/policy.yml). [G1] [GitHub workflow events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) and [workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax). [G2] [Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches). [G3] [Merge queue eligibility and events](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue).
