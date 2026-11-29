# Generated assets — prompts and provenance

## v2 — 「조간」 stipple illustrations (current)

v2 prints the UI as a newspaper (`docs/design/ui/ART_DIRECTION.md`). A newspaper illustrates with engravings, not marker doodles, so the v2 spot art uses the hedcut / stipple-engraving tradition: black ink only, no accent color. Live red is reserved for "needs you", and an illustration never needs you.

Generated 2026-11-29 with the OpenAI Images API (`gpt-image-2`, quality `medium`, background `opaque`), using the owner's test key from the session environment. The key is not written anywhere. The request log without the key is `generation-log-v2.json`. Output tokens: 1,372 + 1,756 + 1,756 = 4,884.

Post-processing:
- Downscaled with Lanczos to twice the display size: 960×640 and 400×400.
- Converted to grayscale, since the art is ink only.
- Every pixel above 236 set to pure white, so `mix-blend-mode: multiply` lays the ink straight onto the newsprint with no box.

The originals are kept outside the repository.

Style suffix appended to every subject:

> Newspaper stipple engraving illustration in the hedcut tradition: made only of fine black ink dots and short engraved hatch lines, no outlines filled with flat color, no gray wash, no gradients, no text, no letters, no numbers, no logos, no mastheads. Pure white paper background (#ffffff) with nothing else behind the subject. Black ink only. Generous empty space; the subject sits centered and occupies about half of the canvas. Quiet, precise, editorial, like a small spot illustration printed in a serious Korean daily newspaper.

| File | Size | Used in | Subject prompt |
|---|---|---|---|
| `press-founding.png` | 1536×1024 → 960×640 | 판권 (`settings.html`) first run, 창간 준비호 | A small letterpress printing press on a desk, a fresh sheet of blank newsprint coming out of it, a student's pencil and an index card beside it. The first edition is about to be printed. |
| `press-quiet.png` | 1024×1024 → 400×400 | 1면 (`home.html`) empty state | A neatly folded morning newspaper lying on a table next to a cup of tea with a thin wisp of steam. Nothing urgent; a calm morning. |
| `supplement-blank.png` | 1024×1024 → 400×400 | 별책부록 (`study.html`) empty state | A thin stack of blank supplement pages tied with a string, with a reading lamp's soft circle of light falling on it. Waiting to be written. |

## v1 (superseded)

The three v1 images below were made for the v1 slate UI. They are kept only while a page still references them. Their record follows unchanged.

All three images were generated on 2026-11-29 with the OpenAI Images API (`gpt-image-2`, quality `medium`, background `opaque`), using the owner's test key from the session environment. The key is not written anywhere in this repository. The raw request log without the key, including token usage, is in `generation-log.json`.

The first attempt asked for `background: "transparent"` and the API rejected it with HTTP 400 ("Transparent background is not supported for this model"). Nothing was generated or billed. The second attempt used a plain white background, and the CSS blends it away instead: `mix-blend-mode: multiply` on light surfaces, and an `invert + hue-rotate` filter in dark mode (`ui.css` `.empty img`).

Post-processing: each image was downscaled with Lanczos to twice its display size (960×640 for the first, 400×400 for the others). Then every near-white pixel (all channels above 236, low chroma) was set to pure white, so `multiply` leaves no box on white cards. Nothing else was edited.

Correction, also logged: the first set came from the same prompts and was palette-quantized to 24 colours. That step removed every violet pixel (counted, 0 left) and left a faint off-white box on white cards. The set was regenerated from the same prompts and is the one committed here. The current files keep 205, 293 and 390 violet pixels respectively. `generation-log.json` is the log of this regeneration. Both generations together used 9,768 image output tokens (4,884 each: 1,372 + 1,756 + 1,756).

## Shared style suffix (appended to every subject)

> Editorial spot illustration. Fine black ink line drawing, even 2px line weight, no shading, no gradients, no texture, no text, no letters, no numbers, no logos. Plain pure white background (#ffffff), nothing else behind the subject. Lots of empty space around the subject. Exactly one small area filled with flat muted violet (#5b3fd6); everything else black line only. Calm, precise, slightly warm, like a margin drawing in a well-made study notebook. Centered composition, subject occupies about half of the canvas.

Why this style: the product is ink-on-slate with violet used only for "where you are". The illustrations follow the same rule, with one violet mark that points at the subject's purpose: the clip holds the clippings, the bookmark marks today, the tab marks the next card. Line-only art also avoids what `docs/design/ui-research/instagram-ui.md` #13 lists as AI-design tells (purple gradients, glow, emoji).

| File | Size | Used in | Subject prompt |
|---|---|---|---|
| `onboard-connect.png` | 1536×1024 → 960×640 | `settings.html` first-run state (nothing connected yet) | A tidy student desk seen from slightly above: an open notebook, a closed laptop, a mug, and a small stack of paper clippings held by a paper clip. A thin line runs from the laptop to the clippings like a thread being carried. The paper clip is the violet area. |
| `empty-quiet-day.png` | 1024×1024 → 400×400 | `home.html` empty state ("오늘은 새로 바뀐 게 없어요") | A closed notebook lying flat with a ribbon bookmark, a pencil resting on it, and a small cup of tea beside it. Nothing urgent, a quiet morning. The ribbon bookmark is the violet area. |
| `empty-study.png` | 1024×1024 → 400×400 | `study.html` empty state ("아직 복습 페이지가 없어요") | A short stack of blank index cards, slightly fanned, with one card standing upright waiting to be written on, and a pencil. The upright card's corner tab is the violet area. |

## Where I chose CSS/SVG instead of generated images

| Need | Choice | Reason |
|---|---|---|
| Status glyphs (collected / awaiting-auth / failed / running / queued / retry / budget) | Hand-drawn 16px SVG masks in `ui.css` | Status must read at 14px and recolor with the theme. Generated bitmaps cannot do either. |
| Lecture key-segment screenshots in the mock | CSS/SVG "slides" | The real product shows actual lecture frames (`HighlightSet`). A generated slide would contain garbled Korean text, and a fake frame could pass for evidence. |
| Cancellation marking | `--cancel-hatch` CSS pattern | It has to tile inside a class block of any size. |
| Textures and backgrounds | None | The dale-ui prohibitions (no decorative color or texture) apply to study pages, and the app shell follows them for coherence. |
| Error, loading and awaiting-auth states | Text, glyphs and skeletons | A state that needs action should show the action, not a picture. Illustrations only appear where nothing is wrong. |
