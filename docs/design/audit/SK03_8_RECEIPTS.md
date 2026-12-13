# SK03.8 (memo C1): bold-title template, the reference migration

bold-title is the first template migrated onto the SK03 template contract. It is meant to be copied by the other migrations (SK03.9–SK03.13).

## The pattern

- **One module per template:** `packages/core/src/slide-templates/<id>.ts` exports a `SlideTemplate`, which is plain data. It holds the slot geometry for each slide type, bound to canonical DESIGN.md roles only.
- **One registry line:** `packages/core/src/slide-templates/index.ts`. Parallel migrations collide only on that line.
- **One shared renderer:** `renderReportDeck` in `slide-deck.ts` renders any registered template. A migration never edits it. A deck pins `template` and `templateRevision`, and `validateReportDeck` refuses an unknown template, a different revision, or more bullets or closing sources than the template allows.
- **Source/profile lint:** `lintTemplate` (in `slide-template.ts`) checks that every role exists in the compiled profile, and that every slot is inside the 1280×720 canvas. When `grid: "columns"`, it also checks that every left and right edge sits on the corrected 74px column lattice: x = 64 + 98i, and a span of k columns is 98k − 24 wide. It checks that the required slots exist and that each text slot sits on a surface that is actually painted. Finally, every text pair must meet WCAG contrast: 3:1 for display, title, heading and subheading, and 4.5:1 for everything else.
- **Memo §6.2:**
  - Roles only. No literal colors, font families or shadows reach a slot, and there is no opacity.
  - Type is per script: the renderer picks the `-ko` or `-latin` role from the slot's text.
  - There is no media or chart slot in this template, so admission is not exercised here (SK03.9 data-focus is where it starts).
  - Export claims are conditional `NOT_RUN` claims until SK03.7's readback runs for that target.
- **Deviations from the TEMPLATES.md draft** are recorded in the module's `deviations` list, each with its reason. The main ones:
  - The vermilion accent becomes the ink hierarchy, not `primary`: index numerals use `ink` and `ink-muted`. Memo §1.2 reserves `primary` for actions, focus, source links and chart-data marks; using it for content emphasis is an owner decision not yet taken. bold-title uses `primary` only for citation marks, and a test enforces this.
  - Opaque `on-inverse` replaces opacity.
  - The cover kicker uses `on-inverse` because `primary` on `inverse` is 3.01:1, below the 4.5:1 that kicker-size text needs. The lint refuses that pair, and a unit test plants it.

**Known follow-up (not changed here):** minimal-report (SK03.5 geometry, `minimal-report@h1.2`) still paints its kicker and cover/content rule in `primary`. Moving them to ink roles is a revision bump of that template (h1.3) with fresh receipts, so it is left as a separate change. Here minimal-report stays byte-identical so the SK03.5/6 evidence stays valid.

## Evidence (four classes, kept apart)

Base: branch `claude/sk03-8-bold-title` off main `874cb372`. The course material is synthetic; there is no student data.

| Class | Result | What was checked | Where |
|---|---|---|---|
| synthetic-regression | PASSED (separate run; the receipt script records NOT_RUN) | Registry, `lintTemplate` (clean on both templates; planted non-canonical role, off-grid box, off-canvas box, low-contrast pair and unpainted surface are each refused), bold-title rendering, revision pinning, max 5 bullets. minimal-report output is byte-identical to its pre-refactor render. | `node --import tsx --test tests/slide-templates.test.ts tests/slide-deck.test.ts tests/deck-receipt.test.ts` |
| source-profile-lint | PASSED | `lintDeckHtml` (every `var(--slide-*)` defined) plus `lintTemplate(bold-title@c1.1)` clean | `sk03-8/receipts.json` → `record` |
| target-readback | PASSED | Rendered DOM in Chromium vs DeckSpec for the slots this template shows: every bullet, citation key and closing source list (5 slides) | `sk03-8/receipts.json` → `record` |
| live-demonstration | **UNREVIEWED** | Chromium 1280×720, deviceScaleFactor 1, faces loaded: Inter, Pretendard (both required). 0 clipped or escaped slots. One screenshot per slide with its SHA-256. Not PASSED until a named person reviews it. | `sk03-8/*.png`, `sk03-8/receipts.json` → `visual` |

During the run, the browser requested nothing outside the local deck origin. Screenshot hashes depend on the machine's rasterizer: they identify these PNGs and are not a cross-machine oracle.

Regenerate: `node --import tsx tests/slide-deck-receipts.mjs docs/design/audit/sk03-8 bold-title` (the default template is minimal-report).
