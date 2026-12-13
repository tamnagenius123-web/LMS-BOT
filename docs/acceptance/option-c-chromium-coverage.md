# Option C Chromium checks: results and ci coverage (DP04.30)

Measured on main `292e1b12`, with `apps/web` rebuilt from that commit before the run (dist sha256 prefix `2990830e97a6`).
The run was serial, one check at a time, in a 4-vCPU cloud container, using the preinstalled Chromium.
Command per check: `node --import tsx tests/<name>` (exit code and wall seconds), then `node apps/web/scripts/check.mjs c preview,live`,
then the onboarding mode split into its 16 groups (`--groups <g>`).

## Finding

`ci` gates none of these checks. `.github/workflows/ci.yml` runs typecheck and `ci/affected/run.mjs`, whose selector
enumerates only `tests/*.test.ts`. No `tests/*-chromium.mjs` file and no `check.mjs` mode runs in `ci`. A regression in
option C's built app therefore lands green, and is found only when someone runs the check by hand. Two of the 25 test files
were red on main this way:

- `c-rating`: red since #1280. Fixed by #1422.
- `c-run-history`: red from #1308 until TF01.2 fixed it.

Gating cost, from the times below:

| Set | Wall time, serial |
|---|---|
| 25 `tests/c-*-chromium.mjs` | 2454 s (41 min) |
| `check.mjs c preview,live` | 557 s (9 min) |
| `check.mjs c onboarding`, 16 groups | 876 s (15 min) |
| All | 3887 s (65 min) |

The `ci` job's `timeout-minutes` is 10. `c-contrast` alone takes 1193 s (20 min). Without it, the other 24 test files
take 1261 s (21 min). Even split across jobs, any gate that includes `c-contrast` waits at least 20 min. This lane does
not change ci workflows; the choice of what to gate, and how to shard it, belongs to the ci owner.

## Results

| Check | Result at 292e1b12 | Seconds | Run by ci | Note |
|---|---|---|---|---|
| `tests/c-ai-key-chromium.mjs` | pass | 1 | no |  |
| `tests/c-alignment-review-chromium.mjs` | pass | 3 | no |  |
| `tests/c-back-forward-chromium.mjs` | pass | 57 | no |  |
| `tests/c-calendar-confirm-chromium.mjs` | pass | 1 | no |  |
| `tests/c-calendar-views-chromium.mjs` | pass | 8 | no |  |
| `tests/c-contrast-chromium.mjs` | pass | 1193 | no |  |
| `tests/c-expiry-actions-chromium.mjs` | pass | 135 | no |  |
| `tests/c-failure-modes-chromium.mjs` | pass | 411 | no |  |
| `tests/c-handoff-failure-modes-chromium.mjs` | pass | 54 | no |  |
| `tests/c-heavy-data-chromium.mjs` | pass | 47 | no |  |
| `tests/c-ime-composition-chromium.mjs` | pass | 6 | no |  |
| `tests/c-keyboard-journey-chromium.mjs` | pass | 258 | no |  |
| `tests/c-kst-zones-chromium.mjs` | pass | 41 | no |  |
| `tests/c-live-surfaces-chromium.mjs` | pass | 4 | no |  |
| `tests/c-palette-search-chromium.mjs` | pass | 20 | no |  |
| `tests/c-rating-chromium.mjs` | FAIL | 9 | no | red since #1280 (892d7c09); fixed by #1422 |
| `tests/c-reflow-chromium.mjs` | pass | 58 | no |  |
| `tests/c-run-history-chromium.mjs` | FAIL | 9 | no | red from #1308 (42d07bc8) until TF01.2 (9f61e178) updated its fixture; green on 5f407789 |
| `tests/c-session-lifecycle-chromium.mjs` | pass | 100 | no |  |
| `tests/c-shell-focus-chromium.mjs` | pass | 4 | no |  |
| `tests/c-study-confirm-chromium.mjs` | pass | 3 | no |  |
| `tests/c-study-slides-chromium.mjs` | pass | 4 | no |  |
| `tests/c-usage-held-chromium.mjs` | pass | 4 | no |  |
| `tests/c-workspace-failures-chromium.mjs` | pass | 20 | no |  |
| `tests/c-workspace-pane-chromium.mjs` | pass | 4 | no |  |
| `check.mjs c preview,live` | pass | 557 | no |  |
| `check.mjs c onboarding --groups main` | pass | 68 | no |  |
| `check.mjs c onboarding --groups dark` | pass | 26 | no |  |
| `check.mjs c onboarding --groups reduced` | pass | 15 | no |  |
| `check.mjs c onboarding --groups exits` | pass | 95 | no |  |
| `check.mjs c onboarding --groups drop` | pass | 10 | no |  |
| `check.mjs c onboarding --groups gate` | pass | 36 | no |  |
| `check.mjs c onboarding --groups gate2` | pass | 41 | no |  |
| `check.mjs c onboarding --groups needs` | pass | 12 | no |  |
| `check.mjs c onboarding --groups keys` | pass | 27 | no |  |
| `check.mjs c onboarding --groups connected` | pass | 6 | no |  |
| `check.mjs c onboarding --groups gate3` | pass | 22 | no |  |
| `check.mjs c onboarding --groups r3c` | pass | 51 | no |  |
| `check.mjs c onboarding --groups gate4` | pass | 120 | no |  |
| `check.mjs c onboarding --groups r5` | pass | 79 | no |  |
| `check.mjs c onboarding --groups r7` | pass | 111 | no |  |
| `check.mjs c onboarding --groups r8` | pass | 157 | no |  |
