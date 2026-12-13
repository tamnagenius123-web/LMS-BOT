# SK03.10 (memo C3): photo-cover template and the image contract

photo-cover is the first template with media. It follows the SK03.8 pattern (one module, one registry line, the shared renderer) and adds the image contract that academic (SK03.11) reuses.

## The image contract

- **Template:** `ImageSlot { slot: "image"; box; fit: "cover" | "contain" }` in `slide-template.ts`. `cover` crops at the image's recorded focal point; `contain` never crops.
- **DeckSpec:** `images: DeckImage[]` in `slide-deck.ts`, where a `DeckImage` is `{ key, src, width, height, sha256, focal, source, alt }`. A slide names its image with `image: <key>`.
- **Admission** (`validateReportDeck`). A deck is refused when:
  - an image cites a source key the deck does not have (no stock or decorative image);
  - its sha256 is not 64-hex;
  - a `cover` slot's image has no focal point in [0,1];
  - the src or alt text is blank;
  - the raster is smaller than its slot (no upscaling: `cover` needs both sides at least the slot's, `contain` at least one);
  - a slide's composition has a photo slot but the slide names no image (no decorative fallback);
  - a slide names an image where the template has no image slot;
  - the image key is unknown.
- **Sources:** an image's source counts as cited, so the closing slides must list it.
- **Text over a photo** (`lintTemplate`). A text slot that overlaps an image must sit on an opaque fill that is painted after the image and holds the whole text box. A scrim is not part of the contract: a translucent overlay is not a contrast guarantee (memo C3). The lint refuses a missing band, and also a band painted under the photo.
- **Grid:** the canvas edges count as lattice edges. A full-height photo may bleed from x = 0 to a column end; the section photo spans 0..530, the end of column 5.
- **Targets:** the Slides plan refuses image slots by name. They are never dropped.
- **Byte identity:** images render with inline styles only, so decks without images render exactly as before. minimal-report, bold-title and data-focus HTML were byte-compared before and after this change with `cmp`, and all three are identical.

## photo-cover

- **Module:** `packages/core/src/slide-templates/photo-cover.ts` (`photo-cover@c3.1`).
- **Roles:** `photo-band` and `photo-ink` on the cover band; the ink roles on canvas. `primary` appears only in citation marks. No shadow.
- **Deviations:** the draft's accent becomes the ink roles, and its scrim becomes the opaque band. Its full-scrim closing becomes a canvas closing that lists every source. Widths are snapped to column spans, and heights are set for DESIGN.md's Korean line heights. Each deviation is listed with its reason in the module.
- **Not migrated:** two-column, image-only and data slides need a second image slot or an image beside a chart, which the contract does not admit yet. A deck cannot ask for them.

## Fixture images

`tests/fixtures/sk03/generate-rasters.mjs` draws deterministic PNGs in plain Node (no browser, no download, no stock) from the same synthetic course source the deck cites (`uploads/ds-week8@r3`): the week-8 graph, its BFS layers and its DFS path. `manifest.json` records each image's source page, focal point, pixel size and sha256. `photoDeck()` (in `tests/slide-deck-fixture.ts`) binds each image to the deck source for that page. `undersized-cover.png` (320×180) is there for the refusal case.

## Evidence (four classes, kept apart)

The base is branch `claude/sk03-10-photo-cover`, on SK03.9 (`51adbbad`), which is on main after #1130. The course material is synthetic; there is no student data.

| Class | Result | What was checked | Where |
|---|---|---|---|
| synthetic-regression | PASSED (separate run; the receipt script records NOT_RUN) | Every admission refusal above, the band rule, rendering (focal crop, image sources listed, no scrim, shadow or primary in slide bodies), and the Slides refusal | `node --import tsx --test tests/slide-photo-cover.test.ts tests/slide-templates.test.ts tests/slides-export-plan.test.ts tests/slide-deck.test.ts tests/deck-receipt.test.ts` |
| source-profile-lint | PASSED | `lintDeckHtml` (every role variable defined) and `lintTemplate(photo-cover@c3.1)` both clean | `sk03-10/receipts.json` → `record` |
| target-readback | PASSED | The rendered DOM in Chromium against the DeckSpec, across 5 slides. Checked: every bullet, citation and closing source; each image loaded at its declared pixel size with its template fit; and the served bytes hash to the image's pinned sha256 | `sk03-10/receipts.json` → `record` |
| live-demonstration | **UNREVIEWED** | Chromium 1280×720, deviceScaleFactor 1, with Inter and Pretendard loaded. No clipped or escaped slots. One screenshot per slide, with its sha256. It is not PASSED until a named person reviews it. | `sk03-10/*.png`, `sk03-10/receipts.json` → `visual` |

**Negative controls** (each run was refused by the script, as intended):
- `SK03_RECEIPT_NO_FONTS=1`: live-demonstration FAILED ("no web font loaded", "Inter was not loaded"); lint and readback still PASSED.
- One byte of `dfs-path.png` changed: target-readback FAILED ("content-2 image content-2 reads back differently"); lint PASSED and live-demonstration UNREVIEWED.

So one class does not stand in for another.

During the run, the browser requested nothing outside the local deck origin. Screenshot hashes depend on the machine's rasterizer: they identify these PNGs and are not a cross-machine oracle.

Regenerate: `node tests/fixtures/sk03/generate-rasters.mjs`, then `node --import tsx tests/slide-deck-receipts.mjs docs/design/audit/sk03-10 photo-cover`.
