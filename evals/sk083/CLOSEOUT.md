# SK08.3 offline comparison: four synthetic Korean forms

The evaluation is pinned to LMS-BOT `d4ea6379660a938b75a6e62e9585a13ecbcb438f`; the existing adapter sources used for the local product readback are byte-identical at this revision. The first evidence slice was merged in [#448](https://github.com/tamnagenius123-web/LMS-BOT/pull/448). No real school records or original external forms were ingested.

| Input | Independent shape | Local result |
|---|---|---|
| Paired HWPX | horizontal header span; 8 anchors | three engines 8/8 physical anchors and strings |
| Complex HWPX | horizontal, vertical and 2×2 spans plus a blank real origin; 11 anchors | all 11/11 geometry and strings |
| Complex HWP 5.x export | same layout as Complex HWPX, exported by rhwp | all 11/11; not independent legacy-form evidence |
| Nested HWPX | 3×3 outer form with 7 anchors and child 2×2 with 4 anchors at [2,1] | geometry 11/11 and correct parent in stored kordoc Markdown, rhwp HTML, and OpenDocKit HTML; not in kordoc raw cell text |
| Dual-table HWPX | separate same-heading 2×2 tables separated by body text; 6 ordered blocks | three engines 6/6 order and 8/8 cell positions/strings, caption-role classification not measured |
| Image-only control PDF | zero text-layer characters, one image | kordoc and OpenDocKit report OCR needed; rhwp not run; OCR not performed |

Exact hashes for additional inputs:
- nested HWPX: `d84ed7ffca220dbc643ec2fe1ec0681ec037121086367cdaf746c596942544f0`.
- dual-table HWPX: `81a9661ce3b905ad9268ac80a75f178ce8f39e31b1b545b8a2733cbd6bebfcde`.

## Evidence and interpretation

Both new sources were generated twice with byte-identical output. The HWPX internal section XML was read back to check positions, spans and text against manually enumerated ground truth. Comparing the nested geometry recursively requires the parent cell to match. On the recorded serialized HTML paths, exact strings including layout whitespace did not all match; do not infer loss of Korean text from that metric alone. The stored Markdown path uses the repository's real primary parser and VaultStore over an in-memory object store, not an actual Worker: matching source/revision/head readback and idempotent `already-stored` verified. The raw kordoc cell-text view must not be used as a proxy for that serialized output. A flat string and a relocated child deliberately fail the geometry harness; identical malformed geometry also fails.

Local validation: scoped strict TypeScript checks; nested evaluator 9/9; reading-order scorer 5/5. The first comparative slice remains reproducible by the commands in the checked-in `evals/sk083/README.md`. The new fixtures and replay are in this follow-up, not in #448. Do not count legacy conversion as a fifth independently designed form.

## Local timing only

Seven warm-process samples after two warm-ups for each engine/input. Medians and inclusive observed range, milliseconds. Each lane starts after import/init; file-read placement and requested output differ, so these are not fair engine rankings or Worker limits.

| Mode | Nested median [min, max] | Dual-table median [min, max] |
|---|---:|---:|
| kordoc 4.25.32 Node raw parse | 4.69 [4.02, 12.94] | 3.08 [3.02, 3.44] |
| rhwp 0.8.6 initialized Node WASM, load and table HTML export | 3.33 [2.92, 3.56] | 2.62 [2.47, 2.81] |
| OpenDocKit 0.3.16 Python, file-to-Markdown | 3.33 [3.00, 3.80] | 2.90 [2.72, 3.24] |

**Decision:** Keep the existing kordoc consumer path. Nothing tested shows a recovery that warrants a backup dependency. Independent native legacy HWP coverage, real documents, formula and note fidelity, actual OCR, real Worker resource/compatibility and hosted E2E are NOT_RUN. No production adoption or provider calls.

## Replay the two additional fixtures

From an installed checkout with Node 24; use the same isolated rhwp and OpenDocKit setup as [README.md](README.md). Copy nothing into the actual Worker and do not edit dependency manifests.

```sh
node evals/sk083/capture-extra.mjs kordoc > /tmp/sk083-kordoc.json
SK083_ENGINE_PATH=/absolute/path/to/rhwp.js node evals/sk083/capture-extra.mjs rhwp > /tmp/sk083-rhwp.json
python evals/sk083/capture-extra-opendockit.py > /tmp/sk083-odk.json
python -B evals/sk083/verify-extra.py /tmp/sk083-kordoc.json /tmp/sk083-rhwp.json /tmp/sk083-odk.json
```

This captures the primary engine's serialized table output, not the separate Vault readback experiment. The HTML replay compares positions, spans and declared parent relation, not all formatted text. The dual-table replay compares exact block strings and cell matrix positions after interpreting the output format's syntax.
