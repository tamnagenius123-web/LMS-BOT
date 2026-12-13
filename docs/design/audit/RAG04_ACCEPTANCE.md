# RAG-04 fixed-vector lifecycle acceptance

Authority: [original memo §3.2, §3.4–3.6, §5.4 and §8](../RAG_EMBEDDINGS_RESEARCH_MEMO.md) and [RAG_SUPPLEMENT §3–4](../RAG_SUPPLEMENT.md). Claim #781 reserves generation 1 for dhkim0066. This is the original fixed-mock-vector acceptance boundary, not evidence of a live Vectorize deployment or retrieval-quality benchmark.

## Measured implementation

Product commit `250edb6b7ce2567b68f65c4df50e07878b7965af`, based on `a0d18186443b2eb06e81c6f06871b292049b499b`, was verified with Node 24.22.3 on Windows:

- Explicit selection of the three new suites plus existing notebook catalog, student search, semantic runtime, course broker, retrieval authority, authority shells and learner storage: **76 passed, 0 failed, 0 skipped** across ten files.
- `pnpm typecheck` and `node workers/gateway/build.mjs`: passed.
- `python -B -m unittest discover -s ci/policy -p 'test_*.py' -v`: **9 passed**, with `PYTHONUTF8=1`.
- Decision 392 and the regenerated `decisions.tsv` pass `scripts/decisions-index.py --check`; whitespace check passed.

The final integration with main `864b8e3ed78cbc57338420ce2189c4495f75f40e` also includes the protected notebook-search regression from #792: **79 passed, 0 failed, 0 skipped** across eleven selected files, with typecheck and gateway build passing again. The exact integrated head and hosted checks are recorded in the product PR.

Earlier, on the same product changes over base `39020c3`, `pnpm test:affected --base 39020c3` selected **ALL 223 test files**: 1,433 passed, 3 failed, 8 skipped (1,444 tests). The three failures were unchanged Windows runtime symlink/command fixtures and the vendored kernel's LF-versus-CRLF byte hash. The eight media skips lacked ffmpeg/ffprobe. These are disclosed local limitations, not a passing whole-suite claim. The final product PR requires successful hosted Linux `ci` and exact-head `policy` before merge; their runs are recorded in the PR.

## Original conditions and direct evidence

| Condition | Executable evidence |
| --- | --- |
| Two tenants and trusted scope | `vectorize-lifecycle.test.ts` uses distinct tenant namespaces and IDs; the student route rejects foreign sessions, same-tenant peers, unselected course hits and forged remote IDs. Namespace derives from tenant/user; IDs and durable registries additionally bind the notebook scope. Index metadata never authorizes text. |
| Accepted is not queryable | Upsert/delete mutation receipts are journaled independently of current source/lexical head and coverage. Exact `getByIds` plus namespace-filtered query readback is required; a physical row without query visibility remains pending. The actual student API keeps lexical evidence and purchases no query embedding during incomplete coverage. |
| Complete eligible manifest | Sealed SQLite vectors are mapped back to current observed originals. Every selected source passage must have contiguous complete chunk coverage. Missing restored source/chunk rows cannot redefine a shadow's expected manifest. |
| Shadow migration and switch | Cached compatible vectors dual-write new eligible changes to active and shadow generations without another embedding purchase. Missing or invisible shadow rows prevent activation. A trusted quality receipt and expected-active CAS bind the switch; old in-flight student results are rejected at final disclosure. Rollback retention is explicitly 15 minutes. |
| Delete during backfill | Durable writer intents precede dispatch. Current authority is rechecked before each bounded mutation and before release. Late accepted writes remain suppressed and must be observed and purged before application cleanup completes. Never-dispatched cancelled intents can safely resume when the same source is authorized again. |
| Deletion/restore reconciliation | The test uses the actual `LearnerMemoryStore` R2 deletion record and sweep/replay APIs. Active and shadow copies keep deletion pending until remote absence is verified. A fresh SQLite projection cannot erase the durable record or restore the old active pointer. Student tests separately restore old paid vector rows while the R2 original remains withdrawn; search stays blocked. |
| Free path and reuse | No optional binding preserves the existing SQLite and free lexical path. Deselecting a notebook source changes membership, not source-deletion authority; reselecting it reuses its paid vectors. Bounded overfetch deduplicates chunks and falls back when the authorized candidate pool is insufficient. |

The suites are `tests/vectorize-lifecycle.test.ts` (14 cases), `tests/student-notebook-vectorize.test.ts` (7 cases), and `tests/notebook-vectorize-bindings.test.ts` (2 cases). The transport exposes asynchronous acceptance, physical application and query visibility independently; all vectors and account data are synthetic. Tests use real vault, SQLite, source grants, notebook selection, provider metering and the existing student HTTP handler.

Observed RED regressions preceded their fixes: pending writes incorrectly reported ready; partial shadow activation succeeded; reselection could not resume; duplicate/starved candidates and a final activation race escaped; unsubmitted intents blocked cleanup; oversized mutation batches and cancelled-intent recovery failed. Independent review reproduced the partial-shadow defect and closed it after full-passage validation. The initial integration fixture's unauthorized-session failure was corrected before feature RED evidence and is not counted as a product regression.

## Optional production composition and boundaries

`UserKnowledgeDORuntime` may receive server-owned `VECTORIZE_COURSE` / `VECTORIZE_COURSE_PROFILE` and optional `VECTORIZE_SHADOW` / `VECTORIZE_SHADOW_PROFILE` pairs. Profile values are complete serialized compatible `EmbeddingProfile` records. The trusted locator never accepts a browser-selected index. No binding is added to Wrangler and no index is created by this change. The existing student request/response contracts and RAG-03 SQLite route remain intact.

Before a separately authorized live deployment, the operator must provide compatible indexes and a string metadata index on `record` for the exact visibility probe. The implementation follows the official [Worker API](https://developers.cloudflare.com/vectorize/reference/client-api/) and [limits](https://developers.cloudflare.com/vectorize/platform/limits/): at most 1,000 vectors per Worker upsert, Float32 readback, and bounded ID-only query results. These interfaces were checked on 2026-11-30; no live consistency behavior was tested.

The mounted optional path covers course originals. Generic learner deletion is demonstrated through the real store's direct sweep; this change does not add wiki ingestion or a MemoryBroker projection hook. It creates no competing deletion ledger. An ambiguously dispatched write remains pending until its effect can be reconciled, rather than being declared erased. Production resources, metadata setup, real student authentication, deployment and live quality measurement remain with their existing owners.
