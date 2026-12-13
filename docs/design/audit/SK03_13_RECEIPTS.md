# SK03.13 (memo C6): dark-keynote template

dark-keynote follows the SK03.8 pattern: one module (`packages/core/src/slide-templates/dark-keynote.ts`) and one registry line. It is the first `ink` template. It uses the `mode: "paper" | "ink"` contract from SK03.12 (#1165) and builds on that branch.

## Placement-check finding and contract addition

The memo asks for "canonical pair with placement checks" (C6). On the compiled ink mode, `roles-dark` does not override `primary`:

| Pair (ink mode) | Ratio |
|---|---|
| primary #4F46E5 on canvas #0B0D10 | 3.09:1 |
| primary on surface-1 #111418 | 2.94:1 |
| primary on surface-2 #16191E | 2.80:1 |
| ink-strong #D9DDE3 on canvas | 14.27:1 |

Citation marks are caption-size text and the renderer painted them in `primary`, so every citation in an ink deck would fail 4.5:1. `lintTemplate` could not see it, because citations were not a slot pair.

- **`SlideTemplate.citation?: string`** is a role, defaulting to `primary`. The renderer's `.cite` uses it.
- **Lint.** `lintTemplate` now checks the citation role against the `on` surface of every slot that renders citation marks (bullets, stats, chart) at 4.5:1, using the effective surface: the card fill when items sit on cards. A planted weak citation role on data-focus stat cards is refused. The check applies to every template, and the four paper templates pass unchanged.
- **dark-keynote** sets `citation: "ink-strong"`. This is recorded as a deviation.
- **Open design question (owner; carried by the orchestrator).** Should DESIGN.md `roles-dark` override `primary`, so ink decks keep primary source links? DESIGN.md is not edited here. The template-level citation role makes the deck pass without it: 3.09:1 (canvas) and 2.94:1 (surface-1) before, 14.27:1 after.
- **Paper templates render byte-identically** to the #1165 head (`cmp` on minimal-report, bold-title, data-focus and card-grid fixture decks).

## Migration per memo §6.2

- **Ink role remap.** The template is `mode: "ink"`, so the compiled `roles-dark` overlay supplies canvas, surfaces, ink and hairlines. A deck must pin `ink`, and a `paper` deck on this template is refused.
- **No new primary.** The draft's `#6E9BFF` family is removed (memo C6). Kickers and the index use `ink-muted`, emphasis uses `ink-strong`, and the section rule uses `hairline-strong`. No slot uses `primary`.
- **Static completeness, no 3D.** `hero3d`, `object3d` and `data3d`, and the scrim, are not rendered.
  - The first live deck needs no 3D, and no source poster is admitted. The cover is therefore the plain ink canvas, with text held in the draft's lower-left safe zone.
  - The two-column, image and data layouts are recorded as not migrated. dark-keynote defines no data slide, so scoped admission refuses one.
- **No shadow, no opacity.** Every edge sits on the 74px lattice.
- **Export claims.** Slides and PPTX claims are conditional and `NOT_RUN`. The draft's claim that dark surfaces export without loss is not assumed.

## Evidence (four classes, kept apart)

Base: branch `claude/sk03-13-dark-keynote` off `claude/sk03-12-card-grid-v2` (#1165, `90e424fc`). The course material is synthetic; there is no student data.

| Class | Result | What was checked | Where |
|---|---|---|---|
| synthetic-regression | PASSED (separate run; the receipt script records NOT_RUN) | dark-keynote is ink, lints clean and uses no `primary` slot. Planted failures are refused: primary citations on the ink canvas (3.09:1), and a weak citation role on card-grid's cards. Every registered template lints clean. Ink overlay in the rendered CSS, `ink-strong` citations, no 3D, image, poster or shadow markup. Paper deck refused on the ink template. card-grid keeps primary citations. Red first: the two new tests failed with the source changes stashed. | `node --import tsx --test tests/slide-templates.test.ts` |
| source-profile-lint | PASSED | `lintDeckHtml` plus `lintTemplate(dark-keynote@c6.1)` clean | `sk03-13/receipts.json` → `record` |
| target-readback | PASSED | Rendered DOM in Chromium vs DeckSpec: every bullet, citation key and closing source list (5 slides) | `sk03-13/receipts.json` → `record` |
| live-demonstration | **UNREVIEWED** | Chromium 1280×720, deviceScaleFactor 1, Inter and Pretendard loaded (both required). 0 clipped or escaped slots on 5 slides. One screenshot per slide with its SHA-256. Not PASSED until a named person reviews it. | `sk03-13/*.png`, `sk03-13/receipts.json` → `visual` |

What the PNGs show:

- The ink cover has its text in the lower-left safe zone.
- The section slide has a `hairline-strong` rule.
- The content slide has six bullets with legible `ink-strong` citation marks.

Screenshot hashes depend on the machine's rasterizer.

Regenerate: `node --import tsx tests/slide-deck-receipts.mjs docs/design/audit/sk03-13 dark-keynote`.
