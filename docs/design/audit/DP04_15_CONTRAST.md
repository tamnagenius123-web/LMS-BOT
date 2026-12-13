# DP04.15: option C text contrast audit (unit 1 of 2: WCAG 1.4.3)

**Scope of this unit.** Text contrast in every option C view in every live state the DP04.8 helper produces, in the light and dark themes, at 1440 and 390:
- **Views:** 오늘, 과목, 캘린더 week, 캘린더 month, 보드, 노트, 설정, and the command palette overlay.
- **States:** connected, booting, loading, empty, refused (403), server error (503) and offline.

Unit 2 covers the rest of the lane:
- non-text UI parts and focus indicators at 3:1 (1.4.11);
- no state carried by colour alone (1.4.1);
- forced-colors.

## Method

`tests/c-contrast-chromium.mjs` reads the built app in Chromium. For every visible element that paints its own text:
- **Text colour:** taken from computed style, with inherited opacity composited in.
- **Background:** each ancestor's computed background colour, composited from the page up.
- **Threshold:** 4.5:1, or 3:1 for large text (at least 24px, or at least 18.66px at weight 700 or more).
- **Images and gradients:** a background painted by an image or gradient is reported as UNMEASURED, never as passing. There are none in option C today.
- **Disabled controls:** recorded but exempt, as WCAG 1.4.3 allows for inactive components.

## Results

Both runs are on main plus this branch, measured at commit a37a8833 and its parent. The data is synthetic.

| Run | Pages | Distinct colour pairs | Failing |
|---|---:|---:|---:|
| Before (red) | 192 | 104 | 19 pairs, plus the theme missing on 24 loading pages |
| After (green) | 224 (adds the booting state) | 86 | **0**; 0 unmeasured |

The 24 loading pages had the theme missing because the old run read them inside the 800 ms boot wait. The `booting` row described below now measures that window separately.

## Root causes and fixes, all in option C's own CSS

- **The palette's soft text steps were below 4.5:1** (`css/app.css`):
  - light `--muted` #6f7482 measured 3.88:1 on the canvas, and light `--faint` #9aa0ad 2.18–2.62:1;
  - dark `--faint` #5d6372 measured 2.51–3.21:1.
  - They are retuned at the same hue: light `--muted` #595d69 and `--faint` #646870; dark `--muted` #959ba9 and `--faint` #8a8e99. Each clears 4.5:1 on every surface (canvas, pane, field, field-2, side), and the ink > ink-soft > muted > faint order is kept.
- **A pressed board tool's key hint was hard-coded** to #8b92a6. That is 2.75:1 on the dark theme's light `--ink` slab. A new per-theme `--on-ink-soft` token gives 6.3:1 in light and 5.8:1 in dark.
- **The notes cover's course-initials watermark** (132px at 10% ink) is decoration, so it is now `aria-hidden`.

## Routed to another lane

**Pre-boot theme gap.** `live/boot.ts` waits up to 800 ms for the first connection read before `boot()` sets `data-theme`, so a dark-theme student briefly sees the light default.
- That code is shared live core, so I reported it to the DP04.8 lane. DP04.17 fixes it in #1239 (`applyStoredTheme`).
- The harness reports it as `PENDING DP04.8` under its `booting` state (28 rows) until that fix lands.

## Regression guard (CI)

`tests/c-contrast-tokens.test.ts` runs in CI. It checks every text token on every surface in both themes, and `--on-ink-soft` on `--ink`. It also recomputes all 62 measured pairs whose colours are palette tokens from `tests/fixtures/dp04-15/text-pairs.json`, against the current palette; where two tokens share a value, every candidate combination is checked.
- **Red:** with the old palette values, 3 of 8 tests fail.
- **Green:** with the new values, 8 of 8 pass.

The 14 composited or literal pairs are re-checked only by the Chromium run.

Regenerate: `node apps/web/build.mjs && node --import tsx tests/c-contrast-chromium.mjs --fixture tests/fixtures/dp04-15/text-pairs.json`.

# Unit 2: non-text contrast, focus and colour-only state (WCAG 1.4.11, 2.4.7, 1.4.1), plus forced-colors

## Method

`tests/c-nontext-chromium.mjs` reads the built app in Chromium: in the light and dark themes, at 1440 and 390, with forced colors off and active. It covers the same views and the palette, plus the calendar filter with one course switched off. It checks four things:
- **Focus:** at every Tab stop (until focus wraps), the indicator's best ring must reach 3:1 against the surface just outside or inside the control. A wrapper's `:focus-within` ring counts. Under forced colors box-shadow is dropped, so only an outline counts there.
- **Boundary:** every text field, select and textarea must be identifiable at 3:1, by its strongest drawn edge on any side, its fill, or its wrapper's edge.
- **State:** every element drawn in a state colour (ok, fail, need, run, warn, and so on) must also carry the state in text or an accessible name.
- **Toggle:** under forced colors, a pressed `aria-pressed` toggle must look different from an unpressed one by more than colour and opacity.

## Results

Both runs cover 64 pages, 1,740 focus stops, 48 fields, 204 state marks and 12 toggle groups.

| Run | Failing |
|---|---:|
| Old CSS (`--html` of the main build before this unit) | 22 |
| New CSS | **0** |

Before the fixes, the 22 failures were:
- **Palette search input:** edge 1.25 / 1.37:1, and no focus indicator under forced colors.
- **Courses and settings selects:** edge 1.25 / 1.37:1.
- **Board tools and calendar filter chips:** pressed and unpressed looked identical under forced colors.

Already passing before any change: every focus ring at normal colours, and every state mark (each carries text).

Text sweep after this unit:
- **Result:** 224 pages, 88 pairs, 0 failing, 0 unmeasured.
- **Pre-boot window:** the `booting` state is now measured like any other, since DP04.17 (#1239) applies the theme before the first read.
- **Fixture:** regenerated, now including the restyled chips.

## Root fixes, all in option C's own CSS

- **Field edge token.** `--field-edge` (light #81848a, dark #6e727b) reaches 3:1 on every surface. It replaces the divider `--line` on every form field's edge:
  - `.sess-row select`, `.set-pane select` and `.lms-field` (style.css);
  - the quiz and saved-material selects (live.css) and `.c-rate-field` (rating.css);
  - `.aib .ask input` (notes.css);
  - `.ai-row input`, `.cmdk-in` and `.composer` (overlays.css).
- **Forced-colors focus.** The palette input, the composer and the notes ask input drew focus only as box-shadow rings. They keep those rings and add `outline: 2px solid transparent`, which forced colors paint.
- **Calendar filter chips.**
  - An unpressed chip was `opacity: .55`, so its text fell to about 2.7:1, and under forced colors it looked identical to a pressed chip.
  - Now an unpressed chip uses `--muted` text and a hollow swatch.
  - A pressed chip keeps its ring and gains a check mark and a transparent outline.
- **Board tools.** A pressed tool keeps its `--ink` slab and gains a transparent outline for forced colors.

## Regression guard (CI)

`tests/c-nontext-css.test.ts` checks four things:
- `--field-edge` on every surface, in both themes;
- that no form field's edge uses `--line`;
- that no `aria-pressed="false"` rule uses `opacity`;
- that the pressed toggles and box-shadow focus rings keep a numeric outline.

It fails 5 of 5 tests on the old CSS and passes 5 of 5 on this branch. It also found two field edges the Chromium states never reached: `.aib .ask input` and `.ai-row input`.

Regenerate: `node apps/web/build.mjs && node --import tsx tests/c-nontext-chromium.mjs`.
