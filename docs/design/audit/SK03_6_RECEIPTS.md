# SK03.6 (memo H2): evidence for the SK03.5 minimal-report deck

The four evidence classes from memo §3.1 are kept apart. Each one has its own entry and result, and none stands in for another. Results use DESIGN.md's delivery vocabulary. Base: main at `9dbc76ab` when generated. The course material is synthetic; there is no student data.

| Class | Result | What was checked | Where |
|---|---|---|---|
| synthetic-regression | PASSED (separate run; the receipt script records NOT_RUN because it does not execute tests) | DeckSpec construction, slot and citation rendering, refusals | `node --import tsx --test tests/slide-deck.test.ts tests/deck-receipt.test.ts` |
| source-profile-lint | PASSED | Every `var(--slide-*)` the rendered deck reads is defined by `compileDesign(DESIGN.md, SK03_PROFILE)` (`lintDeckHtml`) | `sk03-6/receipts.json` → `record` |
| target-readback | PASSED | The rendered DOM, read back in Chromium, matches the DeckSpec: every slot text, every bullet, every citation key, and every closing source list (5 slides) | `sk03-6/receipts.json` → `record` |
| live-demonstration | **UNREVIEWED** | Chromium at 1280×720, deviceScaleFactor 1. Faces loaded: **Inter, Pretendard**, both required by the slots, so the deck is not in a fallback face. 0 clipped or escaped slots. One screenshot per slide with its SHA-256. It is not PASSED until a named person reviews it (DESIGN.md: deep layers do not auto-pass). | `sk03-6/*.png`, `sk03-6/receipts.json` → `visual` |

Fonts are vendored OFL-1.1 packages pinned in the lockfile (`@fontsource-variable/pretendard@5.2.2`, `inter@5.3.2`, `jetbrains-mono@5.3.1`). They are served from local files under the DESIGN.md family names, with the OFL notice kept. During the run the browser requested nothing outside the local deck origin (`network: ["https://deck.invalid"]`). JetBrains Mono is declared but not required, because no slot in this deck uses the numeric face.

Negative control: `SK03_RECEIPT_NO_FONTS=1` renders the same deck without the faces. The receipt is refused as **FAILED**: "no web font loaded: the deck rendered in a fallback face; Inter was not loaded; Pretendard was not loaded".

Screenshot hashes depend on the machine's rasterizer. They identify these committed PNGs; they are not a cross-machine regression oracle.

Regenerate: `node --import tsx tests/slide-deck-receipts.mjs docs/design/audit/sk03-6`.
