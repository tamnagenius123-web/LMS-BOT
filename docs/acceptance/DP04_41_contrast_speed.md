# DP04.41 · option C contrast audit: same measurement, about 16× faster

`tests/c-contrast-chromium.mjs` (DP04.15) measures text contrast over the matrix of 2 themes × 2 widths × 7 live states × 8 views (224 pages). The measurement itself is unchanged:
- `measureText()`;
- the WCAG 2.1 1.4.3 thresholds (4.5:1, or 3:1 for large text);
- the composited-background rule;
- UNMEASURED never counting as a pass;
- the `--out` / `--fixture` JSON shapes.

Only the way pages are visited changed.

## What changed (test-only)

| Before | After |
|---|---|
| Pages one after another; one browser context per (theme, width, state), shared by its 8 views | Every page in its own context, `--jobs` at a time (default: CPU count, at most 6), one Chromium for the whole run |
| A fixed `settle` after `goto` (300–1500 ms) | Read once the page is ready: the view is mounted, no loading sentence is left, and no animation is running (polled; capped at `settle`·4). `booting` and `loading`, where the network hangs, keep their fixed waits. |
| `calendar-month` clicked 월 with Playwright's default 30 s action timeout | Waits for the calendar to mount (≤ 5 s), then clicks with a 3 s timeout. At 390 the tab is never shown, and the old run spent 30 s on each of those pages for nothing. |
| No output until the end | One line per finished page (state, view, theme, width, texts, ms), then the summary with jobs and wall time |
| — | `--shard i/n`: the pages whose matrix index is i−1 mod n. Pairs are aggregated in matrix order, so a shard or a jobs count never reorders the report. |

## Equivalence

Base `eafeeff5`, one `node apps/web/build.mjs`, the same `apps/web/dist/index.html` for every run. Machine: 4 vCPU (Intel Xeon @ 2.30 GHz). Command: `node --import tsx tests/c-contrast-chromium.mjs --out <file>`. The old script was the file at `eafeeff5`, run from `tests/`.

| Run | Wall time | Pages | Distinct pairs | PASS / FAIL / UNMEASURED |
|---|---|---|---|---|
| old (`eafeeff5`) | 1197 s (1198 s on an earlier run at `f68f9432`) | 224 | 88 | 88 / 0 / 0 |
| new, 5 runs, 4 jobs | 74, 74, 75, 76, 76 s | 224 | 88 | 88 / 0 / 0 |
| new, `--shard 1/3`, `2/3`, `3/3` (each 4 jobs, run one after another) | 29, 27, 27 s | 75 + 75 + 74 | 87, 87, 88 (union 88) | all pass |

A comparison keyed by (theme, fg, bg, min) checks the pair set, the ratio to two decimals and the verdict. Against the old report it finds:

```
{"pages":[224,224],"pairs":[88,88],"onlyInFirst":[],"onlyInSecond":[],"ratioDiffers":[],"verdictDiffers":[]}
```

That holds for every new full run and for the union of the three shards.

The JSON reports also keep, per pair, the first 6 places it was seen. Those samples are identical except for one page: `calendar-month` in `booting` at 1440. On that page the 월 tab is in the DOM but can't be clicked before boot, so the old script waited out the 30 s click timeout. By then the hung reads had turned into 볼 수 없음, so it read a page that was no longer booting. The new script reads it at the booting moment, and its samples list `span.tag.cs-tag «확인 중»` from there instead of from `calendar/loading`. The colours are the same (same pair, same ratio, same verdict). Only the sample's location differs.

`--fixture` regenerates `tests/fixtures/dp04-15/text-pairs.json` byte for byte (`cmp`: identical), and `tests/c-contrast-tokens.test.ts` passes 8/8.

Two other differences appeared during development and were fixed, so the new run matches the old one:
- A readiness wait after an overlay opens let a `booting` page boot. Fixed-wait states now skip that wait.
- A 3 s click budget could end before the calendar mounted. The script now waits for the mount first.

## For CI (DP04.40)

The full matrix runs in ~75 s on 4 vCPU. Each third (`--shard i/3`) runs in ~28 s. The suite passes as a whole and can join the manifest. The per-PR subset no longer needs to drop themes, widths or states for time.
