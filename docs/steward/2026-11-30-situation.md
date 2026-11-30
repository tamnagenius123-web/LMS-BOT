# Steward pass on 2026-11-30

Tree read for this report: `9e8fc5800f21be8ca65e74626a5fb4eb281f3cd0` (merge of PR 812). Counts below were taken on that commit unless a run id is named.

The decision log for this pass is [decisions.tsv](decisions.tsv).

## Open pull requests

Eleven pull requests were open. None were closed. Every author login is `tamnagenius123-web`. Ages are from `createdAt` to 2026-11-30 15:20 UTC.

| PR | State | ci | policy | Note |
|---|---|---|---|---|
| [#802](https://github.com/tamnagenius123-web/LMS-BOT/pull/802) | draft, mergeable, opened 14:32 UTC | fail [46448038515](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46448038515) | fail [46448038433](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46448038433) | Active DP03.2 lane. Policy finding: one recorded decision row missing at head, and no new decision row. `ci` failed on a stale event base SHA. See the CI section. |
| [#798](https://github.com/tamnagenius123-web/LMS-BOT/pull/798) | mergeable, opened 13:57 UTC | fail [46447997584](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46447997584) | pass | Active SK03 claim. Same stale-base `ci` failure. `scan-feature-push` is a leftover red from the scanner that PR 812 removed from the gate. |
| [#696](https://github.com/tamnagenius123-web/LMS-BOT/pull/696) | draft, mergeable, updated 15:14 UTC | was in progress, an earlier run was cancelled | was in progress | Active MY07.2 implementation. Do not treat the claim PR #589 as the live slice. |
| [#589](https://github.com/tamnagenius123-web/LMS-BOT/pull/589) | conflicting, ci and policy green on an old head | pass | pass | MY07.2 is already claimed on board revision 225 by dots-direct. This reservation cannot merge as it stands. |
| [#555](https://github.com/tamnagenius123-web/LMS-BOT/pull/555) | clean, ci and policy green | pass | pass | VX02.2 implementation. Left for that lane. |
| [#517](https://github.com/tamnagenius123-web/LMS-BOT/pull/517) | conflicting, ci and policy green on an old head | pass | pass | MR06 is still unclaimed on revision 225. The claim never landed. |
| [#499](https://github.com/tamnagenius123-web/LMS-BOT/pull/499) | mergeable, ci red | fail [46334978717](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46334978717) | pass | TX01 slice. The check annotation is only "Process completed with exit code 1". |
| [#475](https://github.com/tamnagenius123-web/LMS-BOT/pull/475) | clean, ci and policy green | pass | pass | SK03 design docs. Left for that lane while #798 is reserving the parent. |
| [#474](https://github.com/tamnagenius123-web/LMS-BOT/pull/474) | conflicting, ci and policy green on an old head | pass | pass | OKF D2/D8. Main has moved through later OKF edits. |
| [#407](https://github.com/tamnagenius123-web/LMS-BOT/pull/407) | conflicting | pass | pass | Would mark MR02 merged. On revision 225 MR02 is still claimed by lms-bot-opus-high. |
| [#188](https://github.com/tamnagenius123-web/LMS-BOT/pull/188) | conflicting | pass | pass | BA04.1 is still claimed by dots / Codex W1. This is the open implementation for that claim. |

PRs that edit `docs/design/demo-snippets/roadmap/units.json`: #798, #589, #517, #407, #188. This pass does not edit that file.

## Issues, board, branches

Nine issues are open. #65 and #146 are merged pull requests, not open blockers. #65 merged 2026-11-30 00:24 UTC (UI v3 options). #146 merged 2026-11-30 03:35 UTC (RAG-01 reservation).

Board `docs/design/demo-snippets/roadmap/units.json` revision 225, 226 units.

| State | Count |
|---|---|
| merged | 129 |
| unclaimed | 71 |
| claimed | 16 |
| blocked_source | 9 |
| blocked_authorization | 1 |

Claimed units: BA04.1, MY04, MY07.2, VX02, VX02.2, RAG-04, RAG-05.1, FM04.1, FM04.2, GW06, GW06.2, MR02, BE03, TX01, AR01, DP03.2.

The pstack review freeze list at revision 60 was BA04.1, MY03.1, FB01, FM02, FM03.1, FM03.2, FM04.1, FM04.2. On revision 225, MY03.1, FB01, FM02, FM03.1, and FM03.2 are merged. BA04.1, FM04.1, and FM04.2 are still claimed.

`blocked_source` (external evidence still blank): BA07.1, BA07.2, BA11, BA12.1, BA15, BK07.1, BK07.2, FC01, VX08. `blocked_authorization`: BE01. Those blocks are owner or source gates. This pass does not clear them.

`git ls-remote --heads origin` returned 244 heads. Merged pull requests in the last hour still have remote branches (for example `ci/privacy-advisory-conversion` after #812). They were not deleted. Deleting another lane's branch is not reversible from their point of view.

Recent `main` is a run of product merges: privacy advisory #812, connection finish #806, decision ratification #807, collector authority #805, media diagnostics #804, workflow permissions #801, runtime image #803.

## Phase A and Phase B

[PSTACK_REVIEW.md](../design/audit/PSTACK_REVIEW.md) (PR #186, tree `cfc5c9d`) listed ten units. Later pulls landed some of them. This pass did not move the board and did not delete `docs/design/demo-snippets/packages`.

| Review item | On `9e8fc58` |
|---|---|
| 1. Claim row inside the implementation PR, drop the telemetry follow-up PR | Open. Sixteen claims are live, and five open PRs edit `units.json`. Landing the collapse now collides with those lanes. |
| 2. One file per decision | Landed. `decisions/rows/` is the source. `decisions.tsv` is a generated index. Names are content-addressed (PR #799). |
| 3. Selector must not treat a comment as a dynamic import | Landed. `ci/affected/selector.mjs` skips comment spans. `selector.test.mjs` covers prose in a comment. |
| 4. Root test for the live board | Landed. `tests/roadmap-board.test.ts` loads `units.json`. The file is still under `docs/design/demo-snippets/roadmap/`. |
| 5. Swallowed `putArtifact` catch copied across workers | The copied comment and `isOwnRef` are gone under `workers/`. Not re-audited call by call in this pass. |
| 6 and 7. Lean and ffmpeg only when the diff needs them. Docs and the board select smoke | Landed in `ci/affected/scope.mjs` (`needsLean`, `needsFfmpeg`) and the selector tests. A stale event base made `changedFiles` return null, and null means "run everything". PR #836 fixes that input. |
| 8. One `sameTenantRef` | Present on the media transcribe path. The eight local copies were not re-counted. |
| 9. Confirmed learner hash as a type | Not done here. FM04.1 and FM04.2 are still claimed. |
| 10. Stop the snippet `packages/` tree looking like the product | Open. The tree is still there, with its own `package.json`. Root `tsconfig.json` does not include it. Deleting it while the live board sits in the same parent, and while claimed units are open, is the cleanup the review deferred. |

Moving `units.json` out of `demo-snippets` is the same collision as item 1. It waits until the open board PRs merge or the lanes drop them, and until BA04.1, FM04.1, and FM04.2 are merged or released.

## CI audit

Workflows on this tree: `ci.yml`, `policy.yml`, `decisions-index.yml`, `roadmap-telemetry.yml`, `okf-graph.yml`, `privacy-advisory.yml`.

Actions are pinned to commit SHAs. Permissions on `ci` and `policy` are `contents: read`. The regenerate jobs raise `contents: write` and `pull-requests: write` on that job only. `privacy-advisory.yml` also has `pull-requests: write` and `issues: write` because it comments. Timeouts are set (ci 10 minutes, policy 5, advisory 5, OKF 10 or 15, regenerate jobs 30). Pull request concurrency cancels the previous `ci` and `policy` run. Three of the last 40 `ci` runs were `cancelled`, which matches that setting.

`gh api` branch protection returned 403. Rulesets returned an empty list. AGENTS.md still says the merge gate is `ci` and `policy`. This token cannot prove the GitHub setting matches that sentence.

### Measured

`gh run list --workflow=ci.yml --limit 40` during this pass. 39 completed. 33 success, 3 failure, 3 cancelled. Success wall time from `startedAt` to `updatedAt`: n=33, min 21s, median 98s, max 191s. The spread is the job mix (a docs pull is short, a product pull installs and tests). Two of the three failures are the stale-base assertion, runs 46448038515 and 46447997584. The third, run 46441993272, is the BE07 pull that later went green. That is a real red, then a fix, not a flake in this sample.

### Fixed in this pass

PR #836. The pull request test base is the first parent of the merge commit checkout fetched. The second parent must be the pull request head. Replay on merge `10e3a65` (the checkout from run 46448038515) returned parent `9e8fc58` and 153 paths, the same count GitHub reports for PR 802. `node --test ci/affected/scope.test.mjs ci/affected/selector.test.mjs` was 13 pass, 0 fail, on Node v22.23.4 after `pnpm install`. CI on the pull request is the remaining proof.

### Not changed

These stay recommendations. Each one either changes a gate the owner just set, or needs a pin whose major this pass did not read.

- `ci.yml` still runs on `pull_request` type `edited`. A title or body edit reruns install, typecheck, and tests. `policy.yml` must keep `edited`, because the blast-radius section is in the pull request body. Dropping `edited` from `ci` only is a small follow-up.
- Checkout `11bd71901bbe5b1630ceea73d27597364c9af683` and setup-node `49933ea5288caeca8642d1e84afbd3f7d6820020` warn that they target Node.js 20 and are forced onto Node.js 24 (annotation on run 46448038515). Latest releases seen via the GitHub API: checkout v7.0.1 is `3d3c42e5aac5ba805825da76410c181273ba90b1` (published 2026-07-20), setup-node v7.1.0 is `949feb2413d6458794dcd2491c4babbbce0c15c1` (published 2026-10-08). upload-artifact in `ci.yml` is already v7.0.2. Bumping majors needs a read of those action manifests. OKF still uses an older upload-artifact SHA, `ea165f8d65b6e75b540449e92b4886f43607fa02`.
- `privacy-advisory.yml` sets `continue-on-error` on install and on the comment step. The job can be green when the scanner did not run. The owner moved this scanner off the blocking gate on 2026-12-01 (decision row `20261201-0008-260d0f04`). Making a failed install visible is a separate decision from putting it back on the merge gate.
- `roadmap-telemetry.yml` and `decisions-index.yml` watch checks for up to 1200s, three attempts, inside a 30 minute job timeout. One full watch fits. Three do not. `cancel-in-progress` is false, so a burst of board or row merges queues. Recent telemetry runs in this sample completed in about two to three minutes, so the timeout has not been the failure mode today. The review's fix is still to generate the burn-up in the board PR and delete the follow-up merge loop. That is item 1 above, and it is blocked.
- `ci` has no Actions cache. Every success pays `pnpm install --frozen-lockfile`. Median 98s says the suite is not the slow part yet. A cache is optional, not a red.
- There is no path filter on `ci`. Unknown code stays on the full suite. That is the fail-closed rule from the review. Do not add a filter that skips unmapped code.
- `policy.yml` checks out the base and fetches the pull request head as Git data. It does not execute the pull request. Keep that shape.
- The regenerate workflows read `secrets.TELEMETRY_TOKEN` when it exists, otherwise `GITHUB_TOKEN`. This pass does not add a secret and does not print one.

## What is left

1. Merge PR #836 after `ci` and `policy` are green, then rerun #802 and #798. Until that merge, those two pulls keep failing the stale-base assertion.
2. Claim collapse, the board move, and deletion of `docs/design/demo-snippets/packages` wait on the open `units.json` pulls and on BA04.1, FM04.1, and FM04.2.
3. The action SHA bump, the `ci` `edited` trigger, and the advisory `continue-on-error` visibility are the next small CI pulls. They were not mixed into #836.
4. #589, #517, #407, #188, and #474 conflict with main. They stay open. The lanes have to rebase them.
