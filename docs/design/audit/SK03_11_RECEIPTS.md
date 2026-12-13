# SK03.11 (memo C4): academic template and the figure slide

academic follows the SK03.8 pattern (one module, one registry line, the shared renderer). It reuses the SK03.10 image contract for its figures.

## What it adds to the shared contract

- **A `figure` slide type.** Like SK03.9's `data`, a template admits it only by declaring `slides.figure`. Admission is checked before anything the slide carries. A figure slide holds a title, one image (required, through the SK03.10 rule) and cited bullets.
- **A derived `caption` slot.** It always reads `그림 n · <source title> <locator>`, taken from the image's own deck source, so a figure is never captioned with free text.
- **Never cropped.** `lintTemplate` requires the figure image slot to be `fit: "contain"`.
- **Byte identity.** No new CSS is added. minimal-report, bold-title, data-focus and photo-cover HTML were compared with `cmp` before and after this change (against SK03.10's head `e173e42c`), and all four are identical.

## academic (`academic@c4.1`)

- **Sans, not serif.** Type is the canonical per-script sans. The draft's serif titles remain a named, unapproved extension (`SK03_PROFILE.font.serif`). A slot has no font field, so serif cannot be expressed at all.
- **No navy accent.** The draft's `#274156` is a new accent outside the canonical pair, so it moves to the ink roles. The lint refuses it as a non-canonical role, and a test plants it. `primary` appears only in citation marks, and there is no shadow.
- **Footnotes are the citation footer.** It appears on every content and figure slide; an empty footnote never renders.
- **References.** The closing slide lists every cited source with the existing hanging indent, at most 8 per slide.
- **Titles in two lines at most.** Title boxes hold exactly two lines at DESIGN.md's Korean line height. A longer title clips, and the visual receipt then fails. The limit is measured, not assumed.
- **Deviations.** Ten are listed in the module, each with its reason. They include textFaint moving to ink-subtle/ink-muted (2.455:1 in the draft) and left alignment (the contract has no alignment field). Two-column and data slides are not migrated, because no table or second bullet column is admitted.

## Evidence (four classes, kept apart)

The base is branch `claude/sk03-11-academic`, on SK03.10 (`e173e42c`). The course material and figure are synthetic: the figure comes from `tests/fixtures/sk03/academic/` and was drawn from source p. 3. There is no student data.

| Class | Result | What was checked | Where |
|---|---|---|---|
| synthetic-regression | PASSED (separate run; the receipt script records NOT_RUN) | Registry; lint clean; navy accent and cropped figure refused; contain-fit figure with derived caption; no serif, navy or primary in slide bodies; every source listed; figure admission scoped; image required; bullets cited | `node --import tsx --test tests/slide-academic.test.ts` plus the other SK03 suites |
| source-profile-lint | PASSED | `lintDeckHtml` and `lintTemplate(academic@c4.1)` both clean | `sk03-11/receipts.json` → `record` |
| target-readback | PASSED | The rendered DOM against the DeckSpec across 5 slides: bullets and citations (content and figure), references, and the figure image (loaded at 672×420 from bytes matching its sha256, `object-fit: contain`) | `sk03-11/receipts.json` → `record` |
| live-demonstration | **UNREVIEWED** | Chromium 1280×720 at deviceScaleFactor 1, with Inter and Pretendard loaded. No clipped or escaped slots. Screenshots with their sha256. It is not PASSED until a named person reviews it. | `sk03-11/*.png`, `sk03-11/receipts.json` → `visual` |

**Negative control:** with `SK03_RECEIPT_NO_FONTS=1`, live-demonstration FAILED while lint and readback PASSED.

Regenerate: `node --import tsx tests/slide-deck-receipts.mjs docs/design/audit/sk03-11 academic`.
