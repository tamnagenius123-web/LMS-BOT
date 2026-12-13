# DP04.18: option C load and interaction performance on a mid-range phone

The harness is `tests/web-performance-chromium.mjs`. It is not in CI, because it needs Playwright and Chromium.

It runs the built app on the real gateway and collector over the synthetic school, so nothing leaves the machine. A student signs in and collects once; then each run is a cold live reload of 오늘.

| Profile | Viewport | CPU | Network |
|---|---|---|---|
| phone | 390×844 | CDP throttling 4× | slow 4G, **modelled** for the document (see below) |
| desktop | 1440×900 | unthrottled | — |

What is measured:
- document bytes;
- main-thread script and task time;
- time until 오늘 shows its first real content (`#c-hero` naming the timetable);
- long tasks over 50 ms before first content, and while switching every option C view and opening the palette;
- Event Timing (input to next paint) for those interactions.

Each value is the median of 3 runs.

**Environment.** Timing numbers are only comparable on one machine. The report records the environment name (`LMS_PERF_ENV`), CPU, Chromium version and commit. All numbers here come from `ccr-container`: 4 vCPU Intel Xeon @ 2.10 GHz, 16 GB, Chromium 158.0.8127.88, Node 24.22.3.

**Network.** The page is served through Playwright's `route.fulfill`, which CDP network emulation does not throttle. The slow-4G transfer is therefore modelled from the measured gzip bytes: 2 × 150 ms RTT plus gzip bytes ÷ 1.6 Mbps. It is reported apart from the measured CPU-side numbers.

**Pitfall.** Playwright's `page.clock.setFixedTime`, which the journey test uses, distorts these measurements. With it, phone first content read about 3.0 s and desktop about 2.0 s. The harness uses no fake clock.

## Baseline and result

| | main `560d0f06` | DP04.18 | change |
|---|---|---|---|
| document | 2,747,331 B | 2,484,828 B | −262 KB |
| document gzip | 749,473 B | 713,219 B | −36 KB |
| executable script parsed on load | 2,740,014 B | 1,318,479 B | −52% |
| options carried inert (parsed only on choice) | — | 1,158,454 B | |
| modelled slow-4G transfer | ≈ 4,047 ms | ≈ 3,866 ms | |
| phone: first 오늘 content (CPU side, after bytes) | 1,215 ms | 1,037 ms | −15% |
| phone: main-thread task time | 1,058 ms | 900 ms | |
| phone: longest load task | 400 ms | 279 ms | −30% |
| phone: long-task time before first content | 668 ms | 449 ms | |
| phone: longest interaction task / max input-to-paint | 0 / 72 ms | 50 / 80 ms | under caps |
| desktop: first content | 498 ms | 454 ms | |
| desktop: longest load task | 93 ms | 70 ms | |

Budgets are in `tests/web-performance-budgets.json`, run with `--check`.

- **Byte budgets** always apply, because the build is deterministic: gzip ≤ 748,880 B and executable script ≤ 1,384,400 B. That is the DP04.18 values plus 5%.
- **Timing budgets** apply only in the named environment: the DP04.18 values plus 15%, and interaction caps of 100 ms for a long task and 200 ms for input-to-paint.
- **Red/green.** On main `560d0f06`, `--check` exceeds 5 budgets: gzip, executable script, phone first content 1,368 > 1,190, phone longest task 474 > 320, and desktop first content 521 > 520. On DP04.18 it passes.

## Root fixes (apps/web)

1. **zod locales.**
   - `import { z } from "zod"` keeps the whole namespace, including `z.locales`, which is every locale (258 KB minified).
   - Nothing in apps/web or packages/contracts configures a locale.
   - The web build resolves zod's locale index to English alone (`apps/web/build.mjs`, `zodEnglishOnly`).
2. **Options the student is not using are inert.**
   - Option C, the default, stays in the executable script. A, B and D are built as their own IIFE bundles and carried as `<script type="text/x-lms-option" data-lms-option>` (the type DP04.24's serve-time CSP hashes; changed from `text/plain` in a follow-up).
   - `options/lazy.ts` evaluates one by inserting an inline `<script>` element the first time the switcher needs it. That is synchronous, so the switcher API is unchanged. It uses no `eval` or `new Function`, so a future CSP can allow it by hash.
   - Every module an option imports from outside its folder is taken from the main bundle's registry (`globalThis.__lmsShared`, registered before `main.ts` runs). Nothing is duplicated (the total document size is unchanged by the split) and shared module state stays single.

## Unchanged behaviour

- `tests/web-option-lazy-chromium.mjs` opens the document from disk:
  - A, B and D are inert on load and evaluated once each on switch;
  - each brings its stylesheet;
  - the pre-load chooser labels equal the options' names;
  - there are no page errors at 390 and 1440.
- `tests/switcher-phone-chromium.mjs` passes.
- **DP04.6 matrix** (`tests/web-option-c-e2e-chromium.mjs`, all runs): 170/186 ok, 8 pending, 8 failed, row-for-row identical with and without the lazy options.
  - The 8 failures are two assignment-draft musts, in each of four runs. They also fail on main `560d0f06` and are reported separately.
  - The zod change alone was also checked against main at 390: 39/43 on both.

## Proposed, not done here (owner decision)

**2b: load non-chosen options as separate same-origin assets.**
- On a phone, transfer is about 3.9 s of a roughly 4.9 s modelled load. Shipping A, B and D only on choice would remove about 1.16 MB raw, roughly a third of the gzip bytes.
- It changes the single document that "opens from disk or as a gateway static asset" and how `workers/gateway/src/web-serving.ts` serves it (strong ETag, deployment artifact shape). That is the owner's call.

## Follow-up note

`course-notices` loads as a waterfall: 4 sequential requests after `inbox`, about 200 ms on the phone profile before first content settles. Not fixed in this unit.
