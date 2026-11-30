# SK08.3 preliminary parser evaluation

This is a local synthetic evaluation slice, not a fallback selection or a Worker acceptance result. No actual student record, OCR, or external conversion API was used.

## Inputs and ground truth

| Input | SHA-256 | Independent denominator |
|---|---|---:|
| `paired-structure.hwpx` | `c093337eb0e4f4b5bcb2bb2a47510f2493d46a747faddda0c19ed4a626ed63db` | 8 anchor cells, one horizontal header merge |
| `assignment-complex.hwpx` | `846c8b81fbfd045d817c2b9353ceef992cb892defc9a8fb2922436784d90b129` | 11 anchor cells, horizontal/vertical/2×2 spans, one genuine blank origin |
| `assignment-complex.hwp` | `a1a833949461f951f7d2e28823487f854f9705dcdeed53427c5182aca406d9b3` | Same 11 anchors as the second form; **not** a third independent form |
| `paired-image-only.pdf` | `ebbf7c14af7d8f01c5b6ee8bcc186f32124e0f2d9e5639e7ffff77f1a15b0439` | No PDF text layer, one image; not scored as an editable table |

HWPX expected positions, spans, header flags and exact text were independently read back from the generated package XML. The legacy variant was exported with rhwp; its CFB magic, HWP FileHeader and BodyText/Section0 stream were checked. The source form is therefore a reasonable comparison target but this is not independent evidence about difficult native legacy HWP files. The RhwpHwpxOrigin marker is a single byte, not an attached HWPX archive.

## Local results

Structure matches require equal row, column, row span, column span and header flag. Exact text is scored separately at the corresponding origin. Empty placeholders are dropped only when covered by a structurally declared span; empty real origins remain.

| Engine | Base HWPX structure/text | Complex HWPX structure/text | Converted HWP structure/text | Image-only PDF |
|---|---:|---:|---:|---|
| kordoc 4.25.32 / Node | 8/8 · 8/8 | 11/11 · 11/11 | 11/11 · 11/11 | `NEEDS_OCR`, no parsed table; product adapter stores a partial artifact |
| rhwp 0.8.6 / Node WASM | 8/8 · 8/8 | 11/11 · 11/11 | 11/11 · 11/11 | Not run |
| OpenDocKit 0.3.16 / Python | 8/8 · 8/8 | 11/11 · 11/11 | 11/11 · 11/11 | One image, no recognized text, OCR warning |

The rhwp rows were scored from its actual table IR (coordinates, spans, header flag and cell text), with a small escaped HTML table renderer. The OpenDocKit rows were scored from its actual span-bearing HTML output on these fixtures, not by inferring merges from repeated Markdown text. The four normalization regressions passed. For the first fixture pair, the existing product Node adapter stored and reread both derived artifacts through VaultStore + MemoryObjectStore, verified original bytes, and returned `already-stored` on replay.

## Decision boundary

Keep the current kordoc path; none of these samples demonstrates recovery that justifies a backup dependency. The next decision-worthy samples are independently authored synthetic examples of a complex school form, nested/repeated headers and legacy input that the current path does not preserve. For candidate adoption, measure actual route-level runtime, resource usage and handling of partial outcomes without representing OCR-needed as successful extraction.

No worker startup/memory evidence, OCR benchmark, latency ordering, tenant production readback, or fallback decision. Package and runtime footprints are not comparable across Node WASM and Python without testing the actual deployment route.

## Reproduce without touching the app

From an installed checkout (Node 24, existing frozen kordoc dependency):

```sh
node --experimental-strip-types --test evals/sk083/normalize-grid.test.mts
node --experimental-strip-types evals/sk083/evaluate.mts kordoc
```

For the other two engines use disposable directories, not the repository package configuration. Install `@rhwp/core@0.8.6` with npm scripts disabled in a scratch directory, and point `SK083_ENGINE_PATH` at its `node_modules/@rhwp/core/rhwp.js` when invoking `node --experimental-strip-types evals/sk083/evaluate.mts rhwp`. Install `opendockit==0.3.16` (base, no extras) in an isolated Python 3.12 venv and run `python evals/sk083/evaluate_opendockit.py` within it. Dependency installation downloads public packages; conversion itself does not call a hosted service. The corpus manifest names the four checked-in synthetic fixtures and their SHA-256.
