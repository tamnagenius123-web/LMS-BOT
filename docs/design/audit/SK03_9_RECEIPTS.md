# SK03.9 (memo C2): data-focus template, with source-bound data admission

data-focus follows the SK03.8 pattern: one module (`packages/core/src/slide-templates/data-focus.ts`) and one registry line. It is the first template that needs content beyond text. The contract therefore grows once here, in a scoped way, and the later migrations reuse it.

## Contract additions (slide-template.ts, slide-deck.ts)

- **A `data` slide type** whose numbers are source-bound. A `DataPoint` is `{ label, value, unit, source }`. A data slide has 1–3 stats, a single-series bar chart of 2–6 bars sharing one unit and starting from zero, and a required one-line takeaway. `validateReportDeck` refuses all of these:
  - a non-finite value, an empty label or unit, or an unknown source;
  - a bar with another unit, or a negative bar;
  - a missing takeaway;
  - a closing that omits a data source.
- **Scoped admission.** Only a template that declares `slides.data` admits data slides; a bold-title deck with a data slide is refused. Table and media (image) slots are admitted by no template yet, so the draft's two-column and image slides are not migrated.
- **Slot extensions.** `label` is a second text pair, contrast-checked. `card` is a surface fill plus a radius role, with no shadow. `mark` is a data-mark fill that must be a `chart-N` role at 3:1 against its surface, and only a chart slot may carry one. `lintTemplate` checks every one of them.
- **One slot model.** `reportSlots` gains `stats` and `chart` kinds. The Google Slides plan (SK03.7) lists them as elements and refuses them by name, because it covers minimal-report only. HTML adds the data CSS only when a deck has a data slide, so minimal-report output stays byte-identical.

## Memo §6.2 for data-focus

- **Canonical roles.** Kicker, takeaway and section rule are ink-hierarchy roles. `primary` appears only as citation marks; the chart uses the scoped `chart-1` role.
- **Surface grouping without shadow.** Stat cards are `surface-1` with `radius-card`.
- **Non-color distinction.** The chart is a single series, and each bar prints its category and value. The bar color carries no meaning on its own.
- **Per-script type.** Numerals use the `stat` role with tabular digits.
- **Grid.** Every edge is on the 74px lattice: the stat cards are 4 columns each (368px), and the chart rows are 270 / 662 / 172.
- **Export claims** are conditional `NOT_RUN`. Every deviation from the draft is recorded in the module with its reason.

## Evidence (four classes, kept apart)

Base: branch `claude/sk03-9-data-focus` at the SK03.8 merge head `d9188e43`. The deck adds one data slide whose numbers cite a synthetic lab-result source (`uploads/ds-lab8@r1 p. 2`); there is no student data.

| Class | Result | What was checked | Where |
|---|---|---|---|
| synthetic-regression | PASSED (separate run; the receipt script records NOT_RUN) | Covers: data-focus lint; planted refusals for an unscoped mark, a weak mark, a weak label, an unknown radius and a mark outside a chart; data-slide rendering (points, card, zero-based bars, aria label, footer, no shadow or opacity); admission and source-binding refusals; minimal-report byte identity. | `node --import tsx --test tests/slide-templates.test.ts tests/slide-deck.test.ts tests/deck-receipt.test.ts tests/slides-export-plan.test.ts` |
| source-profile-lint | PASSED | `lintDeckHtml` plus `lintTemplate(data-focus@c2.1)` clean | `sk03-9/receipts.json` → `record` |
| target-readback | PASSED | Rendered DOM in Chromium vs DeckSpec (6 slides), including every data point's source, value, label and unit, in deck order | `sk03-9/receipts.json` → `record` |
| live-demonstration | **UNREVIEWED** | Chromium 1280×720, faces loaded: Inter and Pretendard. 0 clipped or escaped slots. One screenshot per slide with its SHA-256. Not PASSED until a named person reviews it. | `sk03-9/*.png`, `sk03-9/receipts.json` → `visual` |

Regenerate: `node --import tsx tests/slide-deck-receipts.mjs docs/design/audit/sk03-9 data-focus`.
