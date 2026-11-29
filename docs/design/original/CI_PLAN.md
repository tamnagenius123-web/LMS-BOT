# CI_PLAN.md — LMS-BOT deterministic verification and merge procedure

**Status:** implementation design, not installed workflows or reported test results. **Date:** 2026-11-29, Asia/Seoul.

**Said:** the only required merge checks are `ci` and `policy`. There is no Tier system, approval-review requirement, or inter-agent PASS. PRs run affected tests; main runs the full deterministic suite. All units provide pstack evidence. **Implied:** one public repository must cover Workers, the Node execution container, plugins, specifications and migrations. **Inferred:** the algorithms and configuration below implement those requirements; deviations from the reference are identified explicitly.

## 0. Working constitution and premises

The owner's eight-instruction addendum controls how this procedure is specified:

1. **A check establishes only what it actually checked.** Attach revisions, scope and result provenance because a green icon without its tested universe is ambiguous.
2. **The candidate cannot choose its own structural judge.** Run ordinary policy from the trusted base because executing its replacement from a PR would let the candidate redefine that check.
3. **Unknown coverage widens or fails visibly.** A missing dependency edge cannot justify SMOKE because the absence may be a defect in the map.
4. **Preserve the owner's simple gate.** Keep `ci` and `policy` as the only required merge checks because additional human or agent verdicts would restore the bottleneck the owner removed.
5. **Every proposed restriction has a reason and a recovery path.** Bootstrap, stale results and failed-main repair have explicit states because a rule that cannot be installed or repaired does not provide an executable procedure.

**Premises:** the inspected repository had no workflows; all executable names below are proposed contracts; the Workroom mechanics were read from the pinned originals; no LMS-BOT test, main baseline or branch-protection configuration has been verified as installed. Current-source claims remain dated observations. This document specifies future execution rather than reporting it.

| Owner's exact term | Intent reading — estimate | Concrete interpretation |
|---|---|---|
| “deterministic CI only (`ci` + `policy` green)” | Automated, reproducible evidence should replace required mutual judgments | No review verdict or extra named merge check; deterministic subchecks aggregate under `ci` |
| “policy = structural checks only” | Check the promised PR/ledger structure without pretending to judge design quality | Validate blast-radius presence and appended decision rows; do not score their wisdom |
| “test:affected” and “ALL / SELECTED / SMOKE” | Save unnecessary work while describing exactly what did run | Conservative dependency selection and scope-specific claims |

**Free/creative zones:** test-runner choice within the defined suite contract, graph implementation, report presentation, fixture factoring, cache design and job sharding are reversible engineering choices. This plan selects an import graph plus semantic edges because the runtime depends on non-code assets. A builder may replace that implementation if the same selection/negative cases pass. Credentials in CI, third-party data egress, merge authorization and owner product scope are not free zones.

## 1. What is transplanted

The original Workroom files were inspected at `7a7b39bf2bdda2243cc12e6891dccd2967144ec7`, including `docs/verification-policy.md`, `docs/specs/ci-affected.md`, `docs/pstack-build-policy.md`, both workflow files and `scripts/ci/policy.mjs`. [W1–W4]

Retain always-reporting aggregate checks, trusted-base policy execution, honest test scope, deletion/unmapped-path expansion, per-SHA main concurrency, and main-run provenance. Remove every Tier classifier/declaration and review verdict. Workroom's historical timings are not LMS-BOT performance claims. Its original affected-test specification explicitly acknowledges that a pre-merge main-green check alone does not prevent a concurrent merge race. This design preserves that distinction.

The inspected LMS-BOT baseline contains no workflows. Section 8 gives the first-install procedure; ordinary trusted-base enforcement cannot be claimed before it exists.

## 2. Files and command contracts

| File or command | Responsibility |
|---|---|
| `.github/workflows/ci.yml` | Run deterministic verification and report the single required `ci` aggregate |
| `.github/workflows/policy.yml` | Run trusted structural checks and report `policy` |
| `scripts/ci/select-tests.mjs` | Read exact diff, build dependency closure and emit selection manifest |
| `scripts/ci/build-test-graph.mjs` | Resolve TS imports and combine explicit semantic dependencies |
| `tests/test-deps.json` | Reviewed semantic edges and explicit nonruntime paths; never blanket ignores |
| `scripts/ci/policy.mjs` | Parse PR data and ledger blobs; check blast-radius section and appended row |
| `scripts/ci/main-green.mjs` | Verify latest main push result at a full SHA, including run provenance |
| `scripts/ci/aggregate.mjs` | Reject missing, failed, cancelled or unexpectedly skipped required jobs |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Check TS boundaries, application conventions and reproducible Worker/web/container builds |
| `pnpm test:affected --base <SHA>` | Execute the selector's suites and publish exact scope/result manifest |
| `pnpm test:all` | Execute the independently enumerated deterministic test universe |
| `pnpm lint:specs`, `pnpm lint:decisions` | Check Spec Kit/source structure and the existing TSV format |

Use frozen `pnpm-lock.yaml`, pinned Node/pnpm and container versions, and immutable action revisions recorded during implementation, because a rerun should resolve the same toolchain. A missing action pin is unfinished setup, not a tested default. `cloudflare.config.ts` is this project's proposed deployment configuration; its named-image/binding support must be proven as DESIGN §2 specifies. If that toolchain fails the proof, replace the single configuration and its affected-test mapping together; do not assume a legacy file was observed or maintain two authoritative configurations.

### 2.1 Builder contracts and visible blanks

| Component | Inputs and entry condition | Output and completion predicate |
|---|---|---|
| Selector | Verified base/tested SHAs, NUL-delimited diff, independently enumerated tests, graph/map at the tested revision | `.ci/selection.json` with mode, reasons, exact suite paths, universe count, SHAs and map hash; every changed path accounted for or execution widens/fails |
| Test executor | Final selection matching the current checkout and baseline disposition | `.ci/test-result.json` with selection hash, executed suite IDs, separate suite/case counts, exit statuses and report references; no missing or unexpectedly skipped selected suite |
| Structural policy | Event/PR number, current body, immutable base/head blobs, trusted checker SHA | `.ci/policy.json` with evaluated SHAs/body hash, checker revision, structural findings and success/failure; no candidate code executed |
| Main verifier | Event identity, exact SHA and, when applicable, authenticated main-run metadata plus the latest attempt's ALL artifact | `.ci/baseline.json`: `MAIN_GREEN`, `RECOVERY_ALL_REQUIRED`, `BLOCKED`, `NOT_APPLICABLE_MAIN`, or `BOOTSTRAP_NOT_ESTABLISHED`; the last two are valid only for their documented event/bootstrap conditions |
| Aggregator | Required job outcomes and manifests bound to the same tested revision | Check `ci` succeeds only when required outputs match and the declared completion predicates hold |

All reports include a schema version. Commands exit nonzero for malformed inputs or rejected outcomes; `RECOVERY_ALL_REQUIRED` succeeds only because it obliges the downstream tests to run ALL. `NOT_APPLICABLE_MAIN` is a successful baseline result exclusively on main-push CI; `BOOTSTRAP_NOT_ESTABLISHED` is allowed only for B1's exact first-install condition. A consumer checks those conditions and rejects an unsupported schema instead of guessing its meaning. Report files contain references and redacted outcomes, never secrets.

| Material not yet established | Value | Required next operation |
|---|---|---|
| Installed Node/pnpm/action/container revisions | `________` | Pin compatible versions in the bootstrap; record provenance and build readback |
| Actual deterministic suite inventory and N | `________` | Enumerate implemented test suites at the candidate SHA; never claim illustrative counts |
| First installed main workflow ID/run/attempt | `________` | Capture the first successful main ALL run after B1 |
| Enforced branch-protection settings | `________` | Read back repository configuration when installation is authorized |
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

Jobs are `prepare`, `static`, `docs`, `tests`, `baseline`, and `ci`:

1. **prepare:** establish revisions, enumerate tests, compute changes/selection and publish `.ci/selection.json`.
2. **static:** run typecheck, lint and builds. All seven Workers must compile against the common contracts; build the Vite React frontend and Node runtime/container artifact.
3. **docs:** run applicable Markdown, Spec Kit, source-reference, evidence-manifest and TSV checks. Main runs all of them. Allow only an explicit nonapplicable skip.
4. **tests:** depend on `prepare` and `baseline`; finalize selection before execution. `RECOVERY_ALL_REQUIRED` replaces any prepared subset with ALL and records the reason. Run fixed fixtures, deterministic clocks/IDs and mocked provider/SSU boundaries. Include local Worker/storage integration tests and bounded browser/media fixtures where selected. Never depend on live student credentials or paid model calls.
5. **baseline:** for PRs, validate the tested base's latest main push result under section 7. On main-push events, run this job and emit successful `NOT_APPLICABLE_MAIN`; do not skip the job, because downstream `needs: baseline` tests must still execute. B1 emits its explicit bootstrap disposition under section 8. Main has no recursive requirement to find an earlier main success for itself.
6. **ci:** `if: always()`; require successful preparation, static checks, selected tests and baseline outcome. Permit docs skips only if preparation explicitly marked them nonapplicable. Failure or cancellation of a dependency fails this aggregate; an absent selection artifact cannot produce green.

Upload selection, test reports, build digest and evidence summaries even on failure where possible. Runner summaries state exactly what ran. Secret-free CI verifies deterministic contracts and replay behavior; live SSU login, actual video retrieval and model quality require separately labeled release evidence.

The executable dependency order is `prepare -> baseline -> tests -> ci`; `static` and `docs` may run alongside `baseline` after preparation and must finish before `ci`. Thus failed-main recovery cannot be discovered after a smaller test selection has already been accepted. `pnpm test:affected --base <SHA>` is the local convenience interface; CI's executor consumes the immutable final selection manifest and verifies its hash before running.

**Bootstrap capability boundary:** before U04a supplies the application toolchain, B1/B2 run pinned Node's dependency-free script checks and `node --test` bootstrap fixtures (for example `tests/bootstrap/*.test.mjs`). `static` still runs and records application typecheck/build as `N/A: application scaffold not present`; it does not claim seven nonexistent Workers compiled. ALL then means every bootstrap suite actually registered at that SHA. From U04a onward, frozen install, typecheck and builds become mandatory for present modules, with the target inventory growing to all seven Workers/runtime/web before release. Removing a previously required module/check cannot reset the bootstrap condition. This staged rule exists because verification must be installable before the application it will verify.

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
- `decisions.tsv` has at least one valid appended decision row relative to the base. Preserve the exact existing header `시각`, `결정`, `이유`, `주체`, `근거`, separated by tabs. Previous rows remain unchanged; corrections append. Reject a header-only edit, removed history, malformed columns, or empty required values. Preserve historical timestamp text; new entries should include an explicit timezone.

**Inferred decision CI-01:** apply these structural requirements to every production unit, including infrastructure and specification changes. The manual's universal pstack checklist supports this interpretation; a root-only `src/` condition would miss plugin/configuration changes. No path computes a governance class. TSV syntax, source inventories and evidence schemas belong to `ci`, while `policy` checks the promised PR structure.

The policy report records PR number, evaluated head/base SHAs, body hash, checker revision, workflow ID/path, event, timezone-qualified creation time, run ID and attempt. `pull_request_target`'s event SHA is not the PR head; do not conflate them. Re-fetch current PR metadata before using the report for merge. A changed body/head/base invalidates an older report until the corresponding run succeeds. For identical inputs, the newest valid run and its latest attempt decide; a newer pending or failed attempt invalidates an earlier success. Validate the trusted workflow/event provenance, not merely a check named `policy`. This is freshness validation of `policy`, not a third required status.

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

The executor reconciles the selected suite IDs with the runner's completed suite IDs. Missing IDs, runtime-filtered suites, unexpected skips, a terminated run or a zero-suite result fail; a successful process exit alone is insufficient. Declared TODO/disabled cases are reported separately as not executed and cannot count as passing cases; they do not reduce `N` or excuse a skipped selected suite. Report their reasons beside the case counts. This reasoned accounting applies equally to ALL, SELECTED and SMOKE.

Selector acceptance tests cover a mapped change, mapped plus unmapped change, new test discovery, ignored-but-read prose, deleted ignored file, rename, unknown dynamic import, broken base, malformed graph, workflow edit and empty test enumeration. Each negative case must fail or widen exactly as specified. Tests that launch deferred work await the side effect before teardown, following the original pstack requirement. [W3]

## 6. What green means

Here `N` is the independently enumerated number of deterministic **test files/suites** in the candidate revision; `n` or `s` is the number executed. Case/assertion counts are reported separately. Typecheck/build/lint/doc results accompany every test label.

| Label | Honest claim | Excluded claim |
|---|---|---|
| `ALL N/N` | Every registered deterministic suite passed at the reported SHA | Live SSU still works, providers are currently available, or model output is semantically perfect |
| `SELECTED n/N` | The declared graph-selected suites passed | Full-suite PASS |
| `SMOKE s/N` | Baseline smoke and applicable static/document checks passed for an allowed nonruntime diff | Domain behavior of the change was comprehensively tested |

Example summary: `SELECTED 14/63; tested_sha=<full SHA>; base_sha=<full SHA>; graph_hash=<hash>; not a full-suite PASS`. The numbers are illustrative, not measured LMS-BOT results. Human or agent prose must reproduce the scope faithfully.

`docs/evidence/<unit>/manifest.json` records contract-before-code evidence, red/green commands and outputs where applicable, actual readback, blast-radius reference, decision-row reference and SHA. CI can validate schema and paths; it cannot prove chronology or semantic honesty from prose. A deterministic green result is necessary for merge and bounded by the registered checks.

## 7. Main protection, freshness and recovery

**Inferred decision CI-03:** configure main to require `ci` and `policy`, require branches to be up to date, prohibit direct/force pushes and deletion, and apply protections to administrators. Require zero approval reviews. These settings enforce the existing two checks rather than adding a reviewer gate. Public personal repositories support branch protection; native merge queues are currently documented for organization-owned repositories, so this repository must not assume that feature is available. [G2, G3]

`main-green.mjs` checks the exact base SHA using GitHub run data. Verify repository identity, workflow ID/path (`.github/workflows/ci.yml`), `event=push`, `head_branch=main`, full SHA, positive run ID, valid timezone timestamp and latest run/attempt. Only the latest completed successful run with an ALL manifest establishes main-green. An older successful run cannot hide a newer failed rerun. Missing, pending, cancelled, wrong-event or malformed records do not pass.

Ordinary PR `ci` incorporates this base check. When another PR lands, strict up-to-date protection invalidates a candidate based on the old main; merge current main into its branch and rerun without force-pushing. Use a single deterministic merger lane to reduce contention, but disclose that a cooperative lock cannot restrain an administrator who bypasses it. Verify the fresh policy report as well as check names.

**Inferred recovery rule CI-04; deliberate refinement of Workroom:** a genuine completed failure on main must not make repair impossible. For that exact failed base, `ci` switches the candidate to ALL and records `baseline_main=failed`, the failed run and `recovery=full-suite`. A fully green merged candidate plus green policy may repair main. Pending/missing/cancelled evidence is not this recovery case. This remains the same two-check gate; it creates no governance class. If the failure depends on an external service excluded from the deterministic universe, report the limitation and resolve that failure rather than claiming the candidate proves it repaired.

After merge, wait for the new main SHA's full run before starting the next ordinary merge. Deployment independently verifies the exact deployment SHA's ALL result and build digest. GitHub-to-Cloudflare release uses the same tested artifacts, then records Worker version/binding and service readback. It does not substitute a successful deployment for missing tests, or deploy an arbitrary later branch tip.

## 8. First-install bootstrap and acceptance

The normal trusted-base checker cannot validate its own first installation. The concrete bootstrap is two sequential PRs:

1. **Bootstrap B1:** add the minimal `ci` and `policy` machinery. Because base has no checker, run bootstrap policy through `pull_request` with read-only permissions and no secrets. Report `checkerSource=head/bootstrap` and the exact source SHA honestly. Include the future `pull_request_target` handler. Its base also has no main CI run: report `baseline=BOOTSTRAP_NOT_ESTABLISHED`, never main-green. This first-install exception applies only while the trusted base contains neither workflow; removing a workflow later cannot reopen it. Both named checks must be green on the bootstrap tests; merge through the PR, then obtain the first main ALL baseline.
2. **Bootstrap B2:** immediately remove the temporary PR policy handler. This PR is checked by the now-existing trusted-base `pull_request_target` handler. Its head no longer registers the temporary PR handler. Complete main ALL before ordinary feature PRs begin.

Do not open parallel production PRs between B1 and B2. Never allow a skipped duplicate job named `policy` to satisfy the real policy check. If a temporary handler remains, give its retired result a distinct name; ordinary PRs must have exactly one authoritative policy result. Bootstrap is weaker initial trust with explicit provenance, not a waived green gate or a claim that base-trusted validation existed beforehand.

Before marking CI installed, demonstrate: a valid PR passes; an empty blast section and missing ledger row each fail; head modifications cannot alter the trusted checker; rename/unmapped changes run ALL; diff failure fails; main pushes retain separate runs; an old success cannot hide a new failure; SELECTED/SMOKE summaries remain honest; and a repair candidate uses the documented full-suite recovery. These are implementation acceptance requirements, not results already obtained.

**Replacement of weak structures:** delete Workroom's Tier calculation rather than retaining dormant classifications; replace a manual-only dependency list with import plus semantic edges; replace “no selected test” as a universal smoke fallback with explicit known-nonruntime eligibility; replace a ceremonial main-green precheck with revision-bound evidence inside the existing CI gate and up-to-date protection. These replacements reduce omitted coverage and stale-result ambiguity while preserving the owner's two-check rule. No new owner approval is required to choose their reversible implementation; changing spending or security authority remains a separate owner matter.

## 9. Important inferences and disconfirmation

| Choice | Reason | Evidence that changes it |
|---|---|---|
| Uniform structural policy across units | Plugins/configuration/specifications also consume the universal pstack process; a root-src-only test misses them | An owner clarification explicitly narrows ledger requirements; revise the checker without inventing governance categories |
| Hybrid dependency map enables selective CI | Import edges alone omit prompts, manifests, SQL and bindings | Observed runtime dependencies escape the map; widen those surfaces to ALL and add fixtures before narrowing again |
| Strict protection plus base check is available | An old base's success must not authorize a candidate against changed main | Repository configuration or status association prevents enforcement; report the exact limitation and retain explicit merger freshness checks |
| ALL recovery closes a failed-main incident | An unconditional green-base requirement would block the corrective PR itself | The failed behavior is outside the deterministic suite; do not claim repair until that boundary has evidence |
| Two sequential bootstrap PRs | Trusted-base code cannot exist before its first installation | GitHub event behavior or check association fails in the bootstrap fixture; correct the event design before other work, never assert nonexistent provenance |

**Sources:** [W1] [Workroom verification policy](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/docs/verification-policy.md). [W2] [Original affected-test specification](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/docs/specs/ci-affected.md). [W3] [Original pstack policy](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/docs/pstack-build-policy.md). [W4] [Trusted policy workflow](https://github.com/tamnagenius123-web/agent-workroom/blob/7a7b39bf2bdda2243cc12e6891dccd2967144ec7/.github/workflows/policy.yml). [G1] [GitHub workflow events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) and [workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax). [G2] [Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches). [G3] [Merge queue eligibility and events](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue).
