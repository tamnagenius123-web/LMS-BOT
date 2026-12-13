# SK03.12 (memo C5): card-grid template

card-grid follows the SK03.8 pattern: one module (`packages/core/src/slide-templates/card-grid.ts`), one registry line, and the shared renderer and lint. It builds on SK03.9 (#1154), whose `SlotCard` it reuses.

## Contract additions (agreed with the SK03.8 lane; land once, here)

- **`SlotCard.border?: string`** (a role). It is an optional 1px outline, the no-shadow way to separate cards on a light surface. `lintTemplate` checks that the role exists.
- **Card bullets.** When the content `bullets` slot carries `card`, the renderer lays each cited point out as its own card:
  - three across for 1–3, 5 or 6 points (span-4 cards, 368px), and 2×2 for four (span-6, 564px);
  - each card uses the `card` fill, radius and border roles, with no shadow.
  - The slot stays the `bullets` kind in `reportSlots`, with an optional `card`. The Slides plan (SK03.7) refuses card bullets by name (`the Slides plan has no mapping for card bullets`), next to its stats and chart refusals.
  - Rows are half the slot height but can grow, so an overlong card overflows the bullets slot and the visual receipt measures it. Negative control: a 360-character point overflowed the slot by 617px, against 0 for the fixture deck.
  - The lint requires card text to sit `on` the card fill, allows card bullets only on full-width slots under the column grid, and allows cards only on `stats` and `bullets` slots.
  - The card CSS is emitted only for templates that use card bullets. minimal-report, bold-title and data-focus render byte-identically to the #1154 base (`cmp` on the fixture decks).
- **`SlideTemplate.mode` and `ReportDeckSpec.mode`: `"paper" | "ink"`.** A deck's mode must equal its template's mode, and `validateReportDeck` refuses a mismatch. This is for SK03.13 dark-keynote; card-grid is `paper`.

## Migration per memo §6.2

- **Roles only.**
  - The teal/blue accent pair goes; there is no chromatic decorative fill. The draft's `accentSoft` backgrounds become `canvas-alt`.
  - Kickers and the section index use `ink-muted` (deviation: draft accent → ink). Primary stays on source citations only, and a test pins that.
  - Cards are `surface-1` with a `hairline` border and the `radius-group` role.
  - No shadow, no opacity.
- **Grid.** Every edge sits on the 74px column lattice; `lintTemplate` is clean.
- **Per-script type.** The shared renderer handles it.
- **Media and charts.** The draft's image, data and two-column layouts are recorded as not migrated, because card-grid defines no data slide. Scoped admission (SK03.9) therefore refuses data slides in a card-grid deck.
- **Export claims.** Slides and PPTX claims are conditional and `NOT_RUN`. The card radius approximation the draft expected in PPTX stays a loss to record.
- **Deviations.** Every deviation from the TEMPLATES.md draft is listed in the module's `deviations` with its reason. For example: the 472px bullets height, the team card removed because the DeckSpec has no team field, and no slot coordinates invented.

## Evidence (four classes, kept apart)

Base: branch `claude/sk03-12-card-grid-v2` off SK03.9's `claude/sk03-9-data-focus` at `51adbbad`. The course material is synthetic; there is no student data.

| Class | Result | What was checked | Where |
|---|---|---|---|
| synthetic-regression | PASSED (separate run; the receipt script records NOT_RUN) | card-grid lint clean, with planted failures refused: cards off stats/bullets, off-width card bullets, text on the wrong surface, a low-contrast card pair, a non-canonical border role. No `primary` among card-grid roles. A 6-card 3×2 render and a four-point 2×2 render with the border, with no shadow and no draft hex values. Card CSS absent from bold-title. Mode mismatch refused. Red first: the three new tests failed with the source changes stashed. | `node --import tsx --test tests/slide-templates.test.ts tests/slide-deck.test.ts tests/deck-receipt.test.ts tests/slides-export-plan.test.ts` |
| source-profile-lint | PASSED | `lintDeckHtml` (every `var(--slide-*)` defined) plus `lintTemplate(card-grid@c5.1)` clean | `sk03-12/receipts.json` → `record` |
| target-readback | PASSED | Rendered DOM in Chromium vs DeckSpec: every bullet, citation key and closing source list (5 slides) | `sk03-12/receipts.json` → `record` |
| live-demonstration | **UNREVIEWED** | Chromium 1280×720, deviceScaleFactor 1, Inter and Pretendard loaded (both required). 0 clipped or escaped slots on 5 slides. One screenshot per slide with its SHA-256. Not PASSED until a named person reviews it. | `sk03-12/*.png`, `sk03-12/receipts.json` → `visual` |

What the PNGs show:

- `03-content-1` holds six cited points as a 3×2 grid of 368×224 bordered cards.
- `04-content-2` holds the one remaining point as a single span-4 card.
- Cover, section and closing sit on `canvas-alt`.

Screenshot hashes depend on the machine's rasterizer.

Regenerate: `node --import tsx tests/slide-deck-receipts.mjs docs/design/audit/sk03-12 card-grid`.
