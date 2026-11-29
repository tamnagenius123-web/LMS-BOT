# Pstack review — LMS-BOT `main`

Reviewed tree: `cfc5c9d41173621e846a9c7fec828f7924638089` (merge of PR #180, commit time 2026-11-30 01:54:44 +0900). This is a review of that tree. It does not rewrite code, claim a roadmap unit, or edit `units.json`.

Method, in the order Ryan took from the pstack posts:

1. Inverse pyramid: most weight on shape and deterministic checks, less on prose, least on line-by-line reading.
2. Empirical and formal verification over another review pass.
3. A repeated mistake becomes a lint, a test, or a structural change. Docs are the last encoding.
4. A quick fix that compiles will be copied, so bandaids are findings.
5. A comment that explains a rule is a candidate for a name, a type, or a test.
6. Extra agents and extra CI jobs are cost. The slope that matters is roadmap units merged per hour. The merge gate stays `ci` + `policy`.

Counts below were taken on that SHA. Commands are in [Measurement](#measurement).

## Top 10

Ranked by how much they slow merges or let a wrong change go green. Each proposed fix is one PR-sized unit. None of them is started here.

### 1. A claim is its own PR, and the board edit opens a second PR

**Impact.** Two main-moving pulls that contain no product behavior, per reservation. Every one of them invalidates in-flight branches and retriggers the gate.

**Evidence.**

- A claim commit touches only the board. `9ccf015bc9859276f9182f96890303bf7d730725` (`chore(roadmap): claim SK08.1`) changes `docs/design/demo-snippets/roadmap/units.json` by 6 insertions and 4 deletions.
- History on this SHA: 34 commits whose subject contains `claim`, 27 whose subject contains `re-apply`, 13 whose subject starts with `merge fresh`. In the latest 400 commits, 14 are telemetry regenerations and 32 have `claim` in the subject (a commit is counted in only one bucket).
- `units.json` is in 147 commits; `decisions.tsv` is in 277. Those two files are the hottest paths in the latest 400 commits (81 and 54 touches in that window).
- Pushing `units.json` starts `.github/workflows/roadmap-telemetry.yml`, which opens a PR and tries to merge it. The workflow comment records the two races that stranded generations (checks not up yet; base moved) and cites [run 46279863809](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46279863809) and PR #164. The repair is `c3cdc7de76aa099573e097129963fb86d569e486`, which merges the regeneration inside the same run and, on a bounce, closes the PR and opens another one (up to three attempts, `gh pr checks --watch` bounded at 1200s).
- A claim-only `ci` run still pays the full job. [Run 46286671991](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46286671991) (`SK08.2: claim on the board`, job [141420782722](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46286671991/job/141420782722)) succeeded in 60s. ffmpeg install was 15s, Lean download plus proof check was 13s, product tests were 16s. A product PR measured the same shape: [run 46284707725](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46284707725) (BA03.2) succeeded in 58s, with product tests at 14s.
- Of the 20 newest completed `ci` runs at review time, 5 were `cancelled` and 15 succeeded. Success wall time was 52–87s (median 62s). The gate is not slow. It is run too often, and each success moves `main`.

**Principle.** `sequence-verifiable-units` (a claim is not an observable product result), `separate-before-serializing-shared-state`, laziness (the smallest change that keeps the lock).

**Proposed unit.** Put the reservation in the first commit of the implementation PR. Generate the burn-up files in that same PR (`scripts/roadmap-progress.py` as a local check: fail if the generated block is stale). Delete the follow-up telemetry PR. Keep `ci` and `policy` as the only required checks. Do not land this while the eight claimed units listed under [Ryan's decision](#needs-ryans-decision) are open.

### 2. `decisions.tsv` can only grow by appending to the current base

**Impact.** Two code PRs that are otherwise disjoint cannot both merge. The loser re-merges `main` and re-appends the row. That cycle is now the normal landing ritual, so agents copy it.

**Evidence.**

- `ci/policy/bootstrap.py` lines 62–66: if any changed path is code, the candidate `decisions.tsv` must keep the header and be a strict line-prefix extension of the base file. A row inserted in the middle, or a base that gained a row, fails.
- `code_path` (lines 12–13, 52–56) is true for `apps/`, `workers/`, `packages/`, `plugins/`, `migrations/`, and for `package.json` / `pnpm-lock.yaml` / `tsconfig.json`. A docs-only PR does not trip it. Confirmed by calling `check` on this file: no ledger error. Calling it without a Blast radius section returns `missing nonempty ## Blast radius`.
- Subjects that record the workaround: `a8921773d4daae535c3e0a30a9823d9e259e893a` (`merge fresh main; re-apply SK08.1 ledger row and merged state on the fresh tail`), `ee54f7e00158013622b7e4e9344fda37cca14a68` (same recipe for a PK04.1 claim), `812e6d8ba7f262421cdfc70c1804953c99fc58b5` (`merge: union with main (decisions.tsv tail append)`), `0090d39c73e3da1ed26d09d952be355b66fd6181` (`fix(routing): restore PK04.1 decisions row dropped by stale base (union)`).
- COLLABORATION.md already says the ledger is one shared book and appends must be serialized. The repo still gives every lane the same file. The instruction did not hold; the file layout is what agents follow.

**Principle.** `separate-before-serializing-shared-state`, `encode-lessons-in-structure` (the instruction is the symptom).

**Proposed unit.** One file per decision, `decisions/<stamp>-<unit>.tsv`, matching the five columns. `decisions.tsv` becomes a generated concatenation, still what policy reads, produced by a deterministic script in the same PR. Parallel units stop colliding. Policy's "history is preserved and a row was added" check stays, pointed at the generated file plus the new fragment. No new required check name.

### 3. The affected-suite selector treats a comment as a dynamic import, and the fix reworded the comment

**Impact.** A false red on a real PR, repaired by editing prose. The scanner still false-positives. The next header that says `import (` will fail `ci` the same way, and the copied repair will be another reword.

**Evidence.**

- [Run 46279218845](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46279218845) (GW02, job [141397348085](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46279218845/job/141397348085)) failed in `ci/affected/selector.test.mjs` with `unresolved dynamic dependency in packages/providers/src/workspace-drive.ts`. The log line is the selector test at `selector.test.mjs:32`, stack in `selector.mjs:53`.
- `ci/affected/selector.mjs` lines 30–36: `unresolvedImport` matches `\b(?:import|require)\s*(\(|\/[*/])` anywhere in the file text. A comment is not skipped.
- `feaf894e3d0141068b000fdf300ecd64dab728c8` changes one comment in `packages/providers/src/workspace-drive.ts` from `export/import (unit GW02)` to `export and import`. The message says "Reworded; no code change." The current comment is lines 12–15 of that file.
- The regression test (`selector.test.mjs` lines 42–46) checks `import('./a.js')`, string concatenation, and `require /* fixture */ (target)`. It does not include the sentence that failed CI.
- Reproduced on this tree with Node v22.23.4 (the predicate is plain JavaScript; CI's Node 24 runs the same function). `unresolvedImport` of the old sentence is `true`. The reworded sentence is `false`.

**Principle.** `fix-root-causes` (the fault is the scanner, not the comment), `encode-lessons-in-structure`.

**Proposed unit.** Scan only code tokens: strip comments and string literals, then look for dynamic `import` / `require`. Add one test whose input is the exact pre-`feaf894` comment, and expect `false`. Keep the existing tests that a real `import('./' + suffix)` and a comment *inside* a `require (` call stay `true`. The error string should name the file and say "dynamic import", so a future hit is not mistaken for a prose problem.

### 4. The allocation board is outside the typecheck and the test gate, under a snippet tree

**Impact.** The file every agent must get right is the one `ci` does not validate. Stale design prose still says the board does not exist, which is the wrong easy path.

**Evidence.**

- Canonical board, stated by `docs/design/ROUND2_SUPPLEMENT.md` lines 10–11: `docs/design/demo-snippets/roadmap/units.json`. On this SHA, `revision` is 60, 152 units: 55 `merged`, 80 `unclaimed`, 9 `blocked_source`, 8 `claimed`.
- Root `package.json` line 15 runs `tests/*.test.ts` only. Root `tsconfig.json` lines 18–23 include `packages`, `workers`, `apps`, and `tests`. They do not include `docs/design/demo-snippets`.
- `validateRoadmap` lives in `docs/design/demo-snippets/packages/core/src/roadmap.ts` line 119. The tests that call it are `docs/design/demo-snippets/tests/roadmap.test.mjs` and `schema.test.mjs`. No root test, workflow, or `ci/affected` rule runs them. `roadmap-telemetry.yml` regenerates charts after the board has already merged.
- No file under `apps/`, `workers/`, `packages/`, or `tests/` contains the path `docs/design/demo-snippets/roadmap/units.json`, so the selector has no edge to it. With a stub graph that likewise has no edge, `choose` labels a `units.json` edit `ALL` (same for this audit's markdown path). `README.md`, which is in the five-file prose set at `selector.mjs` line 5, labels `SMOKE`.
- `docs/design/BROWSER_AGENT_ROADMAP_ADDENDUM.md` lines 7 and 159 still say the inspected tree has no root `roadmap/units.json` and no allocation board. The pin in that file is `5ce66f422ba796a0016691347302f66457ba97d5`. `docs/design/ASTRA_ROUND2_CONSOLIDATED_RESPONSE.md` repeats the "root units.json was absent" readback. ROUND2_SUPPLEMENT corrects the path. An agent that opens the addendum first follows the uncorrected sentence.

**Principle.** Inverse pyramid (the easy path must be the right path). `encode-lessons-in-structure`.

**Proposed unit.** A root test, `tests/roadmap-board.test.ts`, that loads the live `units.json`, checks it against `units.schema.json`, and calls the same predecessor/cycle rules `validateRoadmap` already implements. Wire that one file into `tests/*.test.ts` so `ci` runs it. In the same PR, add a three-line pointer at the top of the browser-agent addendum and the round-2 response: the board path and the SHA where this review counted 152 units. Do not move `units.json` in this unit (see Ryan's decision). Do not add a workflow.

### 5. Six publishers swallow every `putArtifact` error, with the same comment

**Impact.** A byte collision on an immutable revision is discarded, then the publisher may advance the head. The comment describes a case the function does not throw. Agents have already copied both.

**Evidence.**

- `packages/vault/src/vault-store.ts` lines 59–71: identical bytes are a successful no-op and return the same ref. Different bytes under an existing key throw `RevisionStoredError`. A missing object after a failed create throws the same error.
- The identical empty `catch`, with the comment "the revision is already stored (an earlier attempt stopped after the write); commitHead decides", is at:
  - `workers/digest/src/calendar.ts:228`
  - `workers/digest/src/notice-digest.ts:490`
  - `workers/media/src/stitch.ts:198`
  - `workers/media/src/transcribe.ts:193`
  - `workers/study/src/build-page.ts:261`
  - `workers/study/src/publish.ts:235`
- The "already stored, same bytes" path does not throw. The `catch` only runs for the throw paths, including a real collision, and then the loop calls `commitHead`.

**Principle.** `fix-root-causes` (a swallowed error hides the fault). Comments-last: the comment is the spec that got copied, and it is wrong.

**Proposed unit.** Delete those six `catch` blocks. `putArtifact` already returns the ref on a same-byte retry, which is what `tests/learner-memory-storage.test.ts` ("an attempt stored but not committed is finished by the retry") and `tests/vault-store.test.ts` ("retry of the same write and commit creates no duplicate") cover. Add one test that a different body under an existing revision key surfaces `RevisionStoredError` and does not move the head. If a caller truly must ignore only that error, catch the class, not `{}`.

### 6. The Lean job is green while it does not replay two of its proofs, and it runs on every PR

**Impact.** `ci` spends a proof check on a board claim, and the two memory/promotion proofs can stay green after the TypeScript they name has drifted. The budget proof already disagrees with SQLite on named cases and still passes.

**Evidence.**

- `formal/claims.json`: `canonical_memory_consumption_safe` and `promotion_preserves_boundary` are `model-checked` with `conformance: not-run`. `governed_execution_preserves_exposure` is `observed-budget-subset-with-gaps`. `indexed_retrieval_refines_reference` is `deferred-optional` with an empty implementation list.
- `scripts/ci/formal.mjs` lines 35–40 and 66–67 require that split: memory and promotion must say `not-run`; only the budget claim runs `tests/formal-conformance/budget.ts` and `budget-boundaries.ts`.
- The GW02 failure log (same run as finding 3, before the selector failed) printed: `Budget replay: 9 matching calls, 2 documented differences`, including "next-day request with an unresolved prior-day charge" (SQLite starts a new daily bucket; Lean keeps the prior bound) and `FM03.1 rollover` (SQLite admits a new-day call; Lean freezes). The step still completed. The next line of that log is the formal summary with `TS conformance: not-run` for memory and promotion.
- `.github/workflows/ci.yml` lines 43–52 install Lean 4.19.0 and run `node scripts/ci/formal.mjs` on every pull request and every main push. There is no path filter. Claim run 46286671991 spent 13s on that pair of steps.

**Principle.** `prove-it-works` (a proof that does not read the code is not a proof of the code). Do not add a second proof system.

**Proposed unit.** No new Lean claim. Two changes inside the formal files that already exist:

- Path-filter the Lean steps in `ci.yml` to `formal/**`, `scripts/ci/formal.mjs`, and the `implementation` paths listed in `claims.json`. A units.json claim stops downloading Lean. A PR that touches `paid-counter.ts` or `vault-store.ts` still runs the proofs.
- Point the memory and promotion conformance runners at the existing publication tests (`tests/vault-store.test.ts`, `tests/learner-memory-storage.test.ts`) only if FM04.1 / FM04.2 do not already own that work. Those units are claimed (finding 1's freeze list). Do not open a parallel formal PR.

Tightening the budget job so an *unlisted* SQLite/Lean difference fails the build changes what green means. That part is a decision, below.

### 7. One `ci` job always installs ffmpeg and always typechecks the world

**Impact.** Smaller than findings 1–2, because the suite is short. Real, because a claim pays the media toolchain. It becomes expensive the day the suite grows, and the selector will not save claim or docs PRs.

**Evidence.**

- `ci.yml` lines 27–38 install ffmpeg on every run ("media tests run the real tools instead of skipping"), with three attempts and a 70s bound each. On run 46286671991 that step was 15s of a 60s claim-only job. Product tests on that run were 16s, so ffmpeg cost as much as the suite.
- Selector behavior, reproduced with `choose` and a graph that has no edge for the path (the real compiler graph also has no edge: no project source contains the board path):
  - `docs/design/demo-snippets/roadmap/units.json` → `ALL`
  - `docs/design/audit/PSTACK_REVIEW.md` → `ALL`
  - `README.md` → `SMOKE`
- `selector.mjs` lines 74–91: a changed path with no affected suite returns `ALL` unless it is one of the five prose files. Fail-closed for unknown *code* is the right rule (`CI_PLAN` and `PLAYBOOK`). Applying it to every markdown file and to the board is why claim PRs run the media suite.

**Principle.** Don't add CI. Narrow the job that already exists. Keep fail-closed for unmapped code.

**Proposed unit.** In `ci.yml`, install ffmpeg only when the diff touches `workers/media/**` or the media tests. In `selector.mjs`, treat `docs/**/*.md` and `docs/design/demo-snippets/roadmap/units.json` like the prose set (SMOKE when nothing else changed). Keep `ALL` for an unmapped path under `apps/`, `workers/`, `packages/`, or `tests/`, and for deletes, renames, workflows, and the lockfile. Extend `selector.test.mjs` with those three paths. This is a reduction of work, not a new check.

### 8. "Another tenant is a shape failure" is copied as a comment, and the guard is a local function

**Impact.** The rule is real and tested in several suites. The form agents copy is a comment plus a private parser, so the next worker re-implements `hasShape` again.

**Evidence.** The same two-line comment sits above a locally defined `isOwnRef` (or equivalent) at:

- `workers/digest/src/calendar.ts:248`
- `workers/digest/src/notice-digest.ts:510`
- `workers/media/src/download.ts:250`
- `workers/media/src/extract-audio.ts:272`
- `workers/media/src/resolve-video.ts:213`
- `workers/media/src/stitch.ts:218`
- `workers/media/src/transcribe.ts:213` (the function is lines 214–217)
- `workers/study/src/publish.ts:255`

`packages/contracts/src/artifacts.ts` already defines `ArtifactRef`. The tenant check is not part of that type. Cross-tenant tests exist (`tests/vault-store.test.ts`, `tests/learner-memory-storage.test.ts`, `tests/credentials.test.ts`), so this is not an untested hole. It is a comment standing in for a shared function, which is how finding 5 spread.

**Principle.** Comments are a last resort. `subtract-before-you-add` no longer applies: the second caller was passed several times.

**Proposed unit.** Export one `sameTenantRef` (name it for the refusal) from `packages/contracts/src/artifacts.ts`. Replace the eight local copies and delete the comments. Existing cross-tenant tests stay the proof. No new test framework.

### 9. The confirmation hash exception is specified in a comment, and the memory proof does not read it

**Impact.** Sequential publication is tested. The special case is easy to "simplify" away, because the comment says it is a deviation from `publishRevision`, and the Lean memory claim will not notice.

**Evidence.**

- `packages/vault/src/learner-memory/store.ts` lines 17–30: for a confirmed entry, `contentHash` is not `hashValue(data)`, because the confirmation binds the artifact's own revision id and hash. The store checks the MY01 contract before writing. Every other lifecycle must still match `hashValue(data)`.
- Tests that lock the behavior: `tests/learner-memory-storage.test.ts` ("confirmation commits the candidate revision", "a confirmation bound to another revision is stale") and `tests/learner-memory.test.ts` ("confirmed lifecycle requires confirmation bound to the exact revision and hash").
- `formal/claims.json` maps `canonical_memory_consumption_safe` to `packages/vault/src/vault-store.ts` and `workers/study/src/publish.ts`, not to `learner-memory/store.ts`, and sets conformance to `not-run`.

**Principle.** Comments-last, where a type can carry the exception. `prove-it-works` for the formal side, without a new proof stack (finding 6).

**Proposed unit.** Make the deviation a type: a `ConfirmedLearnerEntry` whose hash field is a distinct branded type from `hashValue(data)`, constructed only by the function that hashes the candidate. The comment in `store.ts` lines 20–30 can then go. Do not add a Lean file. FM04.1 and FM04.2 are already claimed and are the right place if a trace of confirm-versus-delete is still missing.

### 10. `docs/design/demo-snippets/packages` is a second, untyped copy of the product tree

**Impact.** Low today, because root imports do not load it. High as a copy source. It has its own `package.json`, `terra.ts`, and `action-gateway.ts`, and root `tsc` never sees it. An agent that lands an edit there has not changed the product, and an agent that copies from there copies yesterday's code.

**Evidence.**

- Root `tsconfig.json` `include` does not cover `docs/design/demo-snippets`.
- `docs/design/demo-snippets/package.json` defines its own `typecheck` and `test` scripts. `ci.yml` never runs them.
- `docs/design/demo-snippets/packages/providers/src/terra.ts` and `docs/design/demo-snippets/packages/core/src/action-gateway.ts` repeat product patterns (including empty `catch` blocks) beside the live files under `packages/`.
- The live board was placed inside this tree (finding 4), so the snippet directory is not an archive. It is on the write path.

**Principle.** Inverse pyramid. Delete the second way, or make the wrong import fail. `subtract-before-you-add`.

**Proposed unit.** Leave the historical snippet files, but stop them looking like the workspace: add a root test that fails if `docs/design/demo-snippets/packages/**` gains a file newer than the board, *or* (smaller) a one-line `README` in that `packages/` directory whose first sentence is "not compiled by root `ci`; edit `packages/` at the repo root." Prefer the test. Do not delete the tree in the same PR as a board move.

## What the pyramid already gets right

Recorded so the cuts above are not read as "add process."

- Types are the strong layer. `tsconfig.json` is `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`. A search of `*.ts` for `: any`, `as any`, `@ts-ignore`, and `@ts-expect-error` found none. Shared contracts live in `packages/contracts/src/` once.
- The merge gate is two workflows, `ci` and `policy`. Policy (`ci/policy/bootstrap.py`) checks a non-empty `## Blast radius` and, for code, an appended ledger row. It does not score the prose. That is the right size for `policy`.
- These subsystems already have behavior tests. They do not need another review pass or a new required check:

| Subsystem | What already locks it | Gap worth a model or a skill |
|---|---|---|
| Credential envelopes | `tests/credentials.test.ts` (round-trip, tamper, transplant, lease), `tests/provider-credentials.test.ts` (rotation, kind binding) | None for the demo. Do not add a live-login skill. Live SSU login is still out of tree and is owner-gated (secrets). |
| Provider connection and route switching | `tests/connection-service.test.ts` (switch, paused connection, disconnect clears routes), `tests/provider-connection.test.ts`, `tests/web-connections.test.ts`, `tests/model-routing.test.ts` | Adequate empirically. A TLA model would duplicate these tests. |
| Learner-memory commit / head | `tests/vault-store.test.ts` (orphan invisible, two writers, one commit), `tests/learner-memory-storage.test.ts`, `tests/learner-memory-graph.test.ts`, `tests/learner-memory-notebooks.test.ts` | Finding 9's hash exception. Concurrent confirm-versus-delete belongs to the claimed FM04 units, not a new model. |
| BYOK metering | `tests/byok-isolation-bk08.test.ts`, `tests/providers-paid-counter.test.ts`, `tests/providers-paid-counter-bk04.test.ts`, budget Lean claim with the gap named in `claims.json` | Close the named gap inside the claimed FM03 units. Do not add a metering workflow. |
| Roadmap board | Schema and `validateRoadmap` exist under demo-snippets and are not on `ci` | Finding 4's root test. That is a test, not a skill and not a bot. |

## Proposed verification skills / formal models

Do not generate a new skill for a property the table already tests.

- **Roadmap board.** A root test (finding 4), not `/create-verification-skill`. The board is a JSON file. A test is the highest encoding that fits.
- **Offline student app.** `ci.yml` lines 53–54 run `workers/gateway/build.mjs`, which runs `apps/web/build.mjs` and then uploads `apps/web/dist/index.html` (lines 67–72). Nothing in that job clicks the page. The click harness already exists: `apps/web/scripts/check.mjs` lines 1–16 serve the built file on `127.0.0.1` and check console errors, 390px overflow, type size, CSS actually applying, and reduced motion. Its own header says it is not in CI because it needs Playwright and Chromium. A verification skill should call that script for a web PR. Do not add Playwright to the required `ci` job. The feature map is the bundled demo readback (routes, gaps, no secret in the view model — `tests/web-connections.test.ts` already states the last one). No network, no vault, no paid call.
- **Formal.** Do not run `/create-formal-verification-skill` yet. `formal/claims.json` is already that system, and two claims do not replay TypeScript. Filling those runners, inside the claimed FM units, comes before any new model. `/statechart` is appropriate for the learner lifecycle (`LEARNER_LIFECYCLE_TRANSITIONS` in `packages/contracts/src/learner-memory.ts`) only as a picture of an FM04 model that already exists, not as a second artifact.
- **Not recommended.** A skill that logs into SSU, a skill that calls OpenRouter, an agent-versus-agent review step, a per-unit `docs/evidence/<unit>/manifest.json`. AUDIT_CI.md (T6) and AUDIT_PRODUCTION.md already marked the manifest as extra bookkeeping. It was not added. Keep it that way.

## Process overhead to cut

The gate names stay `ci` and `policy`. The cuts remove pulls and steps.

| Cut | Keeps | Measured cost it removes |
|---|---|---|
| Claim row lives in the implementation PR (finding 1) | The board is still the write lock | One full `ci` run per claim (~60s on run 46286671991) and one `main` move |
| Burn-up regenerated in that same PR; delete the telemetry merge loop (finding 1) | Generated charts still match `units.json` | The follow-up PR, its `ci`+`policy`, and the 1200s watch / 3-attempt bounce loop in `roadmap-telemetry.yml` lines 78–146 |
| Decision fragments instead of a single append-only file (finding 2) | Policy still requires a real row with a timezone stamp | The `merge fresh main; re-apply ledger row` cycle (27 `re-apply` subjects on this SHA) |
| Selector ignores comments; regression test uses the GW02 sentence (finding 3) | Real dynamic imports still fail closed | The class of red `ci` that run 46279218845 hit |
| Root test for the live board (finding 4) | Fail-closed on a broken reservation | The current hole: a bad `units.json` is green until someone happens to run the snippet package |
| ffmpeg and Lean only on the diffs that use them (findings 6 and 7) | Media tests still run ffmpeg; proved files still run Lean | ~15s + ~13s on a claim-only run |
| Docs and `units.json` alone select SMOKE (finding 7) | Unmapped code, deletes, workflows, and the lockfile still select ALL | A second copy of the suite on prose PRs. Today that suite is ~15s, so this is the smallest cut. Do it in the same selector PR so the rule is honest before the suite grows. |

Do not add a third required check, a review-approval gate, an evidence-manifest job, or another agent lane to police these.

## Needs Ryan's decision

1. **When the claim/telemetry collapse lands.** At revision 60 the claimed units are BA04.1, MY03.1, FB01, FM02, FM03.1, FM03.2, FM04.1, and FM04.2. Moving `units.json`, or changing how a claim is written, collides with those branches. This review does not do either. The lean design is in finding 1. It should wait until those eight are merged or explicitly released, unless you want a short freeze.

2. **Whether a disclosed Lean/SQLite disagreement may stay green.** The budget replay prints two differences and exits 0, on purpose (`conformance: observed-budget-subset-with-gaps`). Path-filtering the job (finding 6) does not change that. Failing the build when a difference is not listed in `claims.json` does change what `ci` certifies. That tightening is worth doing, and it is yours to confirm because it changes the meaning of green, not because it adds a check name.

No other finding here needs an owner decision. Security and domain invariants are untouched. Nothing in this review deploys, spends, or reads a secret.

## Measurement

Tree `cfc5c9d41173621e846a9c7fec828f7924638089`.

- Commit counts: `git log --oneline --grep=claim`, `--grep=re-apply`, `--grep='^merge fresh'`; `git log --oneline -- decisions.tsv | wc -l` → 277; `git log --oneline -- docs/design/demo-snippets/roadmap/units.json | wc -l` → 147. Latest-400 subject buckets were classified with a single-bucket script (telemetry, then claim, then re-apply, then merge, then fix).
- Board: `python3` reading `revision` and `state` on `docs/design/demo-snippets/roadmap/units.json` → revision 60, states `{merged: 55, unclaimed: 80, blocked_source: 9, claimed: 8}`.
- Selector reproduction (Node v22.23.4, local; CI is Node 24, same module):

```text
old comment unresolvedImport true
new comment unresolvedImport false
units.json {"label":"ALL","files":[...],"total":2}
audit md {"label":"ALL",...}
README {"label":"SMOKE","files":["tests/contracts.test.ts"],"total":2}
```

  The stub graph had no edges. That matches production for the board path: no `*.ts` / `*.mjs` / `*.js` file contains `docs/design/demo-snippets/roadmap/units.json`. It does not describe a real product source file, which the compiler graph does connect to its tests.
- Policy: `ci/policy/bootstrap.py` `check` on `docs/design/audit/PSTACK_REVIEW.md` with a non-empty Blast radius section returns `[]`. `code_path` of that file is false, so no `decisions.tsv` row is required. `code_path` of a `packages/**/*.ts` file is true.
- CI durations: GitHub Actions `ci.yml` runs, `run_started_at` to `updated_at`, sampled 2026-11-29. Twenty newest completed runs: 15 success, 5 cancelled, success 52–87s, median 62s. Step splits cited from the job payloads of runs 46286671991 and 46284707725. Failure history for `ci.yml` at sample time was 7 runs, one of which is 46279218845 (the comment false positive).
