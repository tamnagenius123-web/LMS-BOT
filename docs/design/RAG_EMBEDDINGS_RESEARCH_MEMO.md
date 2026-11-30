---
type: Research memo
title: "RAG and embeddings research memo"
description: "RAG-1 research memo recommending a typed hybrid retrieval service inside the gateway and UserKnowledgeDO ownership model, with Qwen3-Embedding-8B as the primary hosted embedding profile at 1,024 dimensions."
tags: [rag, embeddings, research]
x-lms-profile: "1"
x-lms-id: lms.design.rag-embeddings-memo
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.architecture}
  - {kind: cites, target: lms.design.learner-memory}
  - {kind: cites, target: lms.design.runtime-24x7}
  - {kind: cites, target: lms.design.per-user-rsi}
  - {kind: cites, target: lms.design.ci-plan}
---
# LMS-BOT RAG and Embeddings — Research Memo

**Decision date:** 2026-11-29, Asia/Seoul  
**Revision:** RAG-1  
**Role:** Astra Pro design/research layer  
**Status:** Source-grounded design recommendation. No paid inference, LMS collection, deployment, or retrieval-quality experiment was executed for this memo.

## Executive decision

Adopt a **typed hybrid retrieval service inside the existing gateway and UserKnowledgeDO ownership model**. Keep the five Workers. The evidence vault remains authoritative for course facts; the Neural Wiki remains the canonical learner/adaptation layer; episodic memory remains a record of interactions. Dense vectors, lexical indexes, anchors, and retrieval links are rebuildable projections of those authorities.

1. **Primary hosted embedding profile:** Qwen3-Embedding-8B through OpenRouter, provisionally at **1,024 dimensions**. Its current low-cost endpoints list **$0.01 per million input tokens**. Promotion depends on Korean course-material evaluation at the actual shortened dimension.
2. **Credential-compatible fallback profile:** OpenAI text-embedding-3-small, initially **1,024 dimensions**, at **$0.02/M** through a verified OpenAI or OpenRouter route. It is an alternative index profile, not a query-time substitute for Qwen vectors.
3. **Immediate operational fallback:** Korean-aware lexical retrieval plus exact SQL. If an encoder is unavailable, do not query its index using vectors from a different embedding space.
4. **Local option:** pilot KURE-v3 at 1,024 dimensions against BGE-M3 and Voyage-4-nano. Run in the per-user computer/container, not an ordinary Worker or managed DO SQLite. Local inference has compute costs even without an API token fee.
5. **Storage:** adopt Vectorize for derived dense indexes; retain object-private DO SQLite/FTS for structured eligibility, lexical search, and lifecycle state. Vectorize's current **1,536-dimension maximum** matters to model selection.
6. **Ranking and grounding:** combine dense and Korean lexical candidates, preserve required evidence groups, then use a bounded reranker and context pack. Pilot a Korean cross-encoder; use Decider for ambiguous plans or a small relevance shortlist. Relevance and claim support are separate decisions.
7. **Budget:** extend the existing **$5/user/day, Asia/Seoul** model/STT counter to embedding, hosted reranking, and verification. Preserve conservative predebit and reconciliation. Cloudflare infrastructure stays outside that established counter.
8. **Evaluation:** a proposed 120-query Korean academic pilot, with source-grouped development/protected splits and hard fixtures for scope, current revisions, confirmation, deletion, and spend. No benchmark scores below are LMS-BOT results.

Model facts: [Qwen route](https://openrouter.ai/qwen/qwen3-embedding-8b), [Qwen model card](https://huggingface.co/Qwen/Qwen3-Embedding-8B), [OpenAI small](https://developers.openai.com/api/docs/models/text-embedding-3-small). Storage facts: [Vectorize limits](https://developers.cloudflare.com/vectorize/platform/limits/).

## 0. Basis, authority, and source method

**Fact** means a statement established in the retrieved source or the supplied architecture snapshot. **Recommendation** means a design choice proposed here. **Target** means a numerical acceptance criterion or budget to test, not a measured result. Provider catalogue availability is not proof that a particular user's key can call that endpoint.

Research used Exa discovery and page fetching across embedding models, storage, retrieval research, and route/accounting questions. Primary vendor documentation, original model cards/repositories, and original papers support the conclusions. Published evaluation protocols were examined before interpreting scores. Conflicting native-model and router limits are retained explicitly.

### 0.1 Existing documents actually read

| Document snapshot | Relevant retained decisions |
|---|---|
| [ARCHITECTURE.md](https://chatgpt.com/library?file_id=libfile_fde3_f-e32e3002d65881918ead8e312691dc41_a85a11fa2be8819197f700f2c030956e&account_id=personal), 2026-11-29 | Five Workers; tenant-private vault and head manifest; SQLite knowledge projection; scratch container disk; one serialized ordinary paid-call marker; $5/day counter on Asia/Seoul dates; infrastructure outside model/STT accounting. |
| [LEARNER_MEMORY_ADDENDUM.md](https://chatgpt.com/library?file_id=libfile_fde3_f-f78d0994d9e081918bd1838e7df8fca8_a85a11fa2be8819197f700f2c030956e&account_id=personal), LM-1 | UserKnowledgeDO owns knowledge; wiki is learner/adaptation authority; USER/MEMORY are bounded projections; exact revision confirmation; independently persisted deletion records override replayed snapshots. |
| [RUNTIME_24X7_ADDENDUM.md](https://chatgpt.com/library?file_id=libfile_fde3_f-fecb5862f6e08191829c490ad52d1648_a85a11fa2be8819197f700f2c030956e&account_id=personal) | UserRuntimeDO owns scheduling, operational leases, spend and pinned references; voice has its own fixed slot inside the same counter; per-user computer is reconstructed from durable references. |
| [PER_USER_RSI_ADDENDUM.md](https://chatgpt.com/library?file_id=libfile_fde3_f-db634c1f3dfc8191a733c51f990e2ac7_a85a11fa2be8819197f700f2c030956e&account_id=personal), RSI-1 | Release-pinned evaluator and protected fixtures; bounded per-user configuration; no automatic model/provider/price/cap changes; tuning state lives in the wiki. |
| [CI_PLAN.md](https://chatgpt.com/library?file_id=libfile_fde3_f-b2fac85ac0fc8191b6f604fcd3d47720_a85a11fa2be8819197f700f2c030956e&account_id=personal) | Deterministic secret-free fixtures, import plus semantic dependency mapping, existing ci and policy checks; live model quality is separately labelled evidence. |

These are inspected design artifacts, not an assertion that every described component is deployed. The current assignment supplies the latest BYOK and Perplexity Decider direction. It takes precedence over older references to a Terra-only Decider or no native Decisions integration. Likewise, the earlier “no vector database” sentence is the baseline this authorized research proposes amending.

### 0.2 Authority contract

| Retrieved corpus | What it may establish | What it cannot establish by itself |
|---|---|---|
| Course evidence | What the relevant source states at a particular revision, with provenance to the original | A student's preference or mastery; an unrecorded deadline; the correctness of a mistranscribed value |
| Neural Wiki | Published learner preferences, scoped hypotheses, saved interpretations and authorized tuning state | A professor's statement merely because a wiki note paraphrases it |
| Episodes | Who said or did something, when, and under which task/session | A confirmed lasting trait or course fact merely because it was repeated |

A retrieved item's relevance never increases its authority. A user confirmation establishes acceptance of a memory, not the truth of a quoted course claim.

## 1. Embedding layer

### 1.1 Hosted options reachable through the existing routes

**Facts, retrieved 2026-11-29.** Prices are USD per million input text tokens, before credits, taxes, account fees, or premium endpoints. Limits are per text unless otherwise stated. Reduced dimensions are valid only where the model and selected adapter support them.

| Model / reachable route | Output dimensions | Input limit to use | Listed $/M | Disposition |
|---|---:|---:|---:|---|
| OpenAI text-embedding-3-small; direct OpenAI or OR | 1,536 default; configurable smaller output | 8,192 | 0.02 | **Adopt:** OpenAI-key fallback/default profile, initially 1,024. [Price](https://developers.openai.com/api/docs/models/text-embedding-3-small), [dimensions](https://developers.openai.com/api/docs/guides/embeddings) |
| OpenAI text-embedding-3-large; direct OpenAI or OR | 3,072 default; configurable smaller output | 8,192 | 0.13 | **Adapt:** quality challenger at a supported reduced dimension. [Price](https://developers.openai.com/api/docs/models/text-embedding-3-large), [API](https://developers.openai.com/api/reference/resources/embeddings) |
| qwen/qwen3-embedding-8b; OR | 4,096 native; author supports 32–4,096 | Author 32K; OR advertises 40,960. Use the conservative native limit until conformance. | 0.01 at Nebius/DeepInfra; 0.04 at SiliconFlow | **Adopt provisionally:** hosted primary at 1,024. Pin allowed endpoints/price ceiling. [Route](https://openrouter.ai/qwen/qwen3-embedding-8b), [author](https://huggingface.co/Qwen/Qwen3-Embedding-8B) |
| qwen/qwen3-embedding-4b; OR | 2,560 native; reducible | 32K | 0.02 | **Adapt:** latency comparison; smaller model does not imply lower hosted price. [Route](https://openrouter.ai/qwen/qwen3-embedding-4b), [series](https://github.com/QwenLM/Qwen3-Embedding) |
| baai/bge-m3; OR | 1,024 | 8,192 native; router lists 8,194 | 0.01 | **Adopt as baseline:** straightforward local portability. The hosted dense endpoint is not proof of sparse/multivector output support. [Route](https://openrouter.ai/baai/bge-m3), [author](https://huggingface.co/BAAI/bge-m3) |
| mongodb/voyage-4-lite / voyage-4 / voyage-4-large; OR | 1,024 default; 256/512/1,024/2,048 | 32,000 | 0.02 / 0.06 / 0.12 | **Adapt:** strong challengers, particularly if compatible local query encoding matters. [Lite](https://openrouter.ai/mongodb/voyage-4-lite), [4](https://openrouter.ai/mongodb/voyage-4), [large](https://openrouter.ai/mongodb/voyage-4-large), [specifications](https://docs.voyageai.com/docs/embeddings) |
| perplexity/pplx-embed-v2-context-0.6b / -9b; OR | 1,024 / 2,048 or 1,024 | 32K; use the selected endpoint's verified exact bound | 0.02 / 0.12 | **Adapt:** contextual-chunk experiment; evaluate document-level invalidation and encoding conversion. [Provider documentation](https://docs.perplexity.ai/docs/embeddings/contextualized-embeddings), [OR 0.6B](https://openrouter.ai/perplexity/pplx-embed-v2-context-0.6b), [OR 9B](https://openrouter.ai/perplexity/pplx-embed-v2-context-9b) |
| google/gemini-embedding-001; OR | 3,072; configurable 128–3,072 | **2,048 native**, despite OR listing 20,000 | 0.15 | **Adapt:** multilingual comparison, with an explicit catalogue discrepancy. [Native](https://aistudio.google.com/docs/models/gemini-embedding-001), [OR](https://openrouter.ai/google/gemini-embedding-001) |
| google/gemini-embedding-2; OR | 3,072; configurable 128–3,072 | 8,192 shared across supported modalities | 0.20 for text | **Adapt later:** visual-PDF retrieval when text extraction loses required evidence. Other modalities have different prices. [OR](https://openrouter.ai/google/gemini-embedding-2), [Google](https://ai.google.dev/gemini-api/docs/embeddings) |

OpenAI's direct asynchronous Batch API advertises a 50% discount, making the corresponding embedding rates 0.01 and 0.065/M, with a 24-hour completion window. Ordinary array microbatching does not itself earn that discount. Ordinary embedding requests also have aggregate limits: 300,000 input tokens and at most 2,048 array items. **Recommendation:** use bounded synchronous microbatches initially. Defer asynchronous Batch until outstanding-job and cross-day charging fit the existing counter; do not obtain a discount by leaving paid exposure unaccounted. [Batch documentation](https://developers.openai.com/api/docs/guides/batch), [embedding reference](https://developers.openai.com/api/reference/resources/embeddings).

OpenRouter also lists zero-priced NVIDIA Nemotron 3.5 embedding routes. **Adapt for evaluation, reject as a guaranteed production fallback:** the route explicitly documents rate limits, and zero listed token price does not establish durable availability. [Example route](https://openrouter.ai/nvidia/nemotron-3.5-embed-8b:free).

### 1.2 Local and container options

Local prices are **$0 external API token fee plus actual inference/storage costs**. They have no universal dollar-per-million rate independent of hardware, utilization, batching and sequence length.

| Model | Size; dimensions; maximum input | Korean relevance / deployment consideration | Disposition |
|---|---|---|---|
| KURE-v3 | 1.1B; 2,048 with 1,024/512/256 training; 8,192 tokens | Korean–English dense retrieval; Apache-2.0 model weights; documented query/passage prompts | **Adapt:** first Korean local candidate at 1,024. [Card](https://huggingface.co/nlpai-lab/KURE-v3) |
| BGE-M3 | 568M; 1,024; 8,192 | Multilingual dense, lexical-weight and multivector modes in its native tooling | **Adopt as local baseline/fallback profile.** [Card](https://huggingface.co/BAAI/bge-m3) |
| Voyage-4-nano | 340M total; 2,048 native with 1,024/512/256; 32,000 | Apache-2.0; documented compatible space with hosted Voyage 4 models | **Adapt:** portability challenger. Explicitly set dimension; do not rely on differing wrapper defaults. [Card](https://huggingface.co/voyageai/voyage-4-nano), [family](https://docs.voyageai.com/docs/embeddings) |
| Qwen3-Embedding-0.6B | 0.6B; up to 1,024; 32K | Instruction-aware multilingual option | **Adapt:** local comparison. Its OR page currently reports no serving provider, so do not assume a hosted fallback. [Card](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B), [availability](https://openrouter.ai/qwen/qwen3-embedding-0.6b) |
| EmbeddingGemma-300M | About 300M; 768/512/256/128; 2,048 | Device-oriented multilingual model under Gemma terms | **Adapt:** lower-resource computer profile; test Korean academic quality. [Card](https://huggingface.co/google/embeddinggemma-300m) |
| KURE-v2 | 154M; **128 dimensions per token**, not one vector/document; 8,192 | Korean–English late interaction with MaxSim-style scoring | **Adapt for later experiments; reject as a single-vector drop-in.** [Card](https://huggingface.co/nlpai-lab/KURE-v2) |

A 1.1B BF16 model needs roughly 2.2 GB for raw two-byte weights alone; a 568M model roughly 1.14 GB. These are arithmetic lower bounds, not RAM/VRAM requirements: runtime state, activations, tokenization and batching add overhead. CPU latency and cold-start behavior remain unmeasured. The provider-free local route is useful only if actual resource cost and latency fit the selected computer.

### 1.3 What the Korean evidence supports

The KURE authors' nine-task Korean retrieval comparison reports nDCG@10 of **0.8027 for KURE-v3**, **0.7826 for Qwen3-Embedding-8B**, and **0.7509 for BGE-M3**. Their repository explains that some results come from MTEB and others from their evaluation code. This is useful Korean-specific evidence, but the evaluated slices are Korean-only and do not establish performance on Korean questions against English lectures, ASR errors, formulas, or Qwen at our proposed 1,024 dimensions. [Author methodology](https://github.com/nlpai-lab/KURE).

The resulting selection is deliberately conditional:

- **Hosted primary Qwen3-8B/1,024:** low listed cost, multilingual capability, and relevant Korean benchmark evidence support the pilot.
- **OpenAI-key profile text-embedding-3-small/1,024:** avoids requiring an additional provider when the user already has working embedding access. This is a capability and simplicity choice, not a claim of Korean superiority.
- **Local KURE-v3/1,024 pilot:** stronger targeted evidence makes it worth testing, but resource and mixed-language quality must be established first.
- **Switch the recommendation** if the protected LMS evaluation favors another profile at the same context budget; shortening loses important evidence; endpoint availability/price changes; or compatible local queries materially improve reliability.

Test 1,024 versus 1,536 where supported before increasing storage or adopting an external database. A broad multilingual leaderboard average is not a Korean score.

### 1.4 Embedding profile is a versioned contract

Each tenant selects a profile, independent of its generation model:

`profile_id, compatibility_group, model_id/revision, provider_adapter_revision, dimensions, tokenizer_revision, pooling, query_template, document_template, normalization, quantization/encoding, truncation_policy, price_snapshot, payer_reference`.

Store no raw key in this record. Query and document adapters must implement the model's documented roles, without accidentally adding a task prefix twice. Count inputs before dispatch; reject or deliberately rechunk oversized input rather than silently discarding its tail. Validate vector count, dimension and finite values in the response.

**Different models with identical dimensions still generally have incompatible spaces.** Qwen cannot query OpenAI document vectors. Even Qwen models of different sizes are not assumed interchangeable.

Documented exceptions can be explicitly allowlisted: Voyage 4's shared space includes nano, and Perplexity V2 9B at 1,024 is documented compatible with V2 0.6B. Conformance still covers prompts, dimension, encoding and calibration. Perplexity's native V2 API returns quantized encodings: its documented int8-to-float32/cosine path needs an adapter; binary Hamming vectors are not a transparent Vectorize cosine replacement. [Voyage](https://docs.voyageai.com/docs/embeddings), [Perplexity](https://docs.perplexity.ai/docs/embeddings/contextualized-embeddings).

## 2. Retrieval architecture

### 2.1 Preserve three logical corpora

Use common retrieval plumbing and separate eligibility, scoring and context allocations.

| Corpus | Ingestion/chunking recommendation | Eligible default view | Retrieval emphasis |
|---|---|---|---|
| Course notices and assignments | Whole short notice, roughly 100–500 tokens; split long notices at headings. Extract date/status fields with exact support spans. | Applicable course/section/term, source revision and effective interval | Exact SQL for deadlines/status; lexical IDs and dense paraphrase search for explanations |
| Course transcripts | Topic/speaker/sentence boundaries, initially 350–600 embedding tokens; modest 40–60-token overlap only where needed | Published transcript revision, timestamp lineage to recording; quality flags retained | Dense+lexical; retrieve a neighboring span if a selected explanation depends on it |
| PDFs and slides | Heading/paragraph/table-aware units, initially 250–600 tokens; preserve formulas, headers, units and page/region references | Selected notebook/source-set revisions | Dense+lexical, with table header/row and figure-caption groups kept together |
| Neural Wiki | Atomic published entry or coherent section, usually 100–250 tokens; include kind/scope/time/provenance | Confirmed current learner state; permitted labelled active-derived notes/tuning; no pending trait proposals | Structured preference/scope lookup first; semantic lookup for relevant interpretations |
| Episodic memory | One interaction/event group, usually 150–350 tokens; keep actor, event time, task, correction chain | Retained, authorized, undeleted history | Time/entity/FTS first; dense indexing for retained useful episodes |

These are starting targets, not hard character-length rules. Use embedding-model tokens for ingestion and generator-model tokens for context. A 512-token local encoder profile would need its own smaller chunking configuration.

Preserve original text and an offset map alongside normalized search text. Normalize Unicode and spacing for retrieval while preserving original quotations, punctuation, symbols and negation. Separate OCR/ASR cleaning from source revision; a cleaned string does not overwrite its original. For PDF equations or transcript dates, extraction quality is part of grounding.

Add a short **deterministic context header**, for example course, lecture/week, section title and source type. A 30–60-token header is a design starting point. Attach only metadata supported by that source. Do not pay to generate a new paragraph of context for every chunk by default.

Anthropic's contextual-retrieval work prepends chunk-specific context to both dense and BM25 representations. Adapt the principle with inexpensive structural headers; generated context is an optional measured extension, not a new factual source. [Original research](https://www.anthropic.com/research/contextual-retrieval).

### 2.2 Korean sparse retrieval

**Fact:** FTS5 unicode61 tokenization groups contiguous token characters; it does not perform Korean morphological analysis. Trigram MATCH misses strings shorter than three Unicode characters. Its BM25 scores rank better matches with smaller numerical values. [SQLite documentation](https://www.sqlite.org/fts5.html).

**Recommendation:**

- Build a lexical sidecar in the container using a pinned Korean tokenizer/compound dictionary. Apply the same preprocessing to queries. Store morphemes, surface forms and source-established Korean–English aliases.
- Preserve exact course IDs, assignment identifiers, acronyms, dates, percentages and formulas in searchable fields. Do not apply English stemming to Korean text.
- Use bounded character bigram/trigram candidates for spacing/OCR/ASR noise; keep exact lookup for two-syllable terms such as 과제, 출석 and 시험.
- Prefer a small container query endpoint for the Korean analyzer; if asleep, use a deterministic surface/short-term fallback rather than requiring a model call.
- Fuse rank positions, not raw cosine and BM25 scores. Initial reciprocal-rank fusion may use equal dense/lexical weights with a fixed constant such as 60; tune this only on development data.
- Keep source-faithful token strings separate from source text; a dictionary alias is a search hint, not a paraphrase to cite.

**Learned sparse retrieval:** KURE-Sparse-nano is a plausible later Korean challenger. It produces weighted vocabulary entries, requiring a weighted inverted index/dot-product scorer. Ordinary FTS5 does not implement those weights, and storing them as a dense Vectorize array does not implement learned sparse retrieval. **Adapt in an ablation; defer as an initial dependency.** [Model card](https://huggingface.co/nlpai-lab/KURE-Sparse-nano).

### 2.3 Apply sparse-attention ideas to selection over storage

Longformer combines local and selected global attention. BigBird combines local, global and random connections inside a neural architecture. The transferable idea here is **limited access with useful connectivity**; this memo does not claim to change the generator's attention implementation or inherit those papers' complexity/theoretical guarantees. [Longformer](https://arxiv.org/abs/2004.05150), [BigBird](https://arxiv.org/abs/2007.14062).

| Mechanism | LMS-BOT adaptation | Boundary |
|---|---|---|
| Local attention | Adjacent transcript segment, preceding definition, table header plus row | Fetch only a bounded neighborhood; retain offsets and same source scope |
| Global/salience anchors | Extractive course headings, assignment rules, explicit definitions, current confirmed goal pointers | Anchors nominate sources; they are not privileged evidence merely because “salient” |
| Distant connections | Typed defines/prerequisite/reference/corrects/supersedes/contradicts links to earlier or later material | Prefer explicit references and existing graph edges; inferred associations remain labelled hints |
| Hierarchical access | Course/week heading index, then candidate sections, then source spans | Small scopes may skip hierarchy; large scopes retain a direct exact/dense lane so coarse routing does not hide a relevant section |
| Sparse exploration | Bounded alternate keyword/entity path when initial retrieval is inadequate | Random course chunks are not needed in production |

Anchor and edge records pin source revisions and derivation versions. Expire or invalidate them when those dependencies change. Course concepts and learner relations remain distinct; a semantic association does not publish a confirmed wiki belief.

RAPTOR offers a useful research precedent for hierarchical retrieval across summaries. **Adapt a shallow navigation layer only if needed; reject summary-only grounding and a mandatory recursive summary tree.** Any generated navigation summary must expand to source spans before factual writing. [RAPTOR](https://arxiv.org/abs/2401.18059).

### 2.4 Bounded query plan

The following defaults are proposed for a normal factual question:

1. **Bind scope in code.** Resolve tenant, notebook/source-set revision, course/section/term, current versus historical intent, active wiki snapshot and deletion epoch. For “all assignments due this week,” enumerate authoritative structured records with complete pagination; top-K semantic search cannot establish completeness.
2. **Select branches.** Course evidence is the main branch for course questions. Add wiki retrieval only for relevant personalization; add episodes only for an actual history/continuity need. Most course queries do not require three dense searches.
3. **Retrieve candidates.** Course dense top-30 and lexical top-30. When needed, wiki up to six from each lane and episodes up to four from each lane. Reuse one query embedding across branches only when they share the identical query profile.
4. **Preserve required evidence groups.** Check eligibility, deduplicate and retain current notices/corrections, unresolved contradiction pairs, table groups and known multi-source support groups before ordinary ranking. These groups are not allowed to disappear because a learner preference scored higher.
5. **Fuse and expand.** Rank-fuse within each corpus; allow at most eight anchor/neighbor/distant additions overall. Limit the ordinary candidate buffer to about 64 records using corpus quotas. The raw union can exceed 64; protected groups survive before discretionary candidates are trimmed.
6. **Rerank a bounded shortlist.** At most 24 candidate units overall, with a 12,000-total-token reranking ceiling including query repetition and instructions. Required groups are preserved independently of learned scores. If required content itself overflows, change to a sectioned plan rather than silently pruning it.
7. **Pack actual source spans.** Assemble the task-specific evidence and learner views under the selected generation-input budget. Avoid overlapping text and duplicate wiki revisions already represented in USER/MEMORY.
8. **Check sufficiency.** Allow at most one bounded retrieval expansion for an ordinary question. Ordinarily reserve the neural reranking batch until the final candidate pool is assembled; if expansion occurs after that batch has been consumed, handle new evidence through deterministic fusion and protected-group rules without a second neural call. If still inadequate, narrow the answer or withhold unsupported claims. A study page uses an explicit section/coverage plan with separately budgeted packs; two retrieval rounds are not a claim of course-wide completeness.
9. **Record a receipt.** Capture source-set/wiki/index/profile revisions, selected IDs and spans, scores, token counts, lifecycle/deletion epoch and cited claim mappings.

A model may help disambiguate a plan, but code owns eligibility, completeness requirements, token ceilings and source authority.

### 2.5 Reranking and Decider

**Recommendation:** pilot KURE-Reranker-nano as the Korean-focused cross-encoder; compare it with Qwen3-Reranker-0.6B, BGE-reranker-v2-m3, Decider and no-reranker on identical hybrid candidate sets. KURE nano is a 149M Korean–English model with an 8,192-token query-document limit; that limit is not a reason to feed full lectures into every pair. [KURE card](https://huggingface.co/nlpai-lab/KURE-Reranker-nano), [Qwen card](https://huggingface.co/Qwen/Qwen3-Reranker-0.6B), [BGE card](https://huggingface.co/BAAI/bge-reranker-v2-m3).

Its published reranker comparison inserts gold documents into candidate pools. Treat those scores as conditional ranking quality, not end-to-end recall. The production evaluation must use the actual retrieved candidates and must not inject gold documents.

**Decider facts:** current OpenRouter lists perplexity/pplx-decider-v1.3:free; the endpoint uses the Decisions API, not chat completions. Perplexity's direct documentation prices V1.3 at $0.02/M input with free output. These are different routes; a direct-provider price must not be presented as OpenRouter's current bill. [OR model](https://openrouter.ai/perplexity/pplx-decider-v1.3:free), [OR Decisions](https://openrouter.ai/docs/guides/features/decisions), [direct provider](https://docs.perplexity.ai/docs/decisions/decisions).

Use Decider for ambiguous query intent, choosing among code-generated retrieval plans, or scoring a small shortlist. Prefer independent relevance score questions over one choice question when several passages may be relevant. Pin question grouping and order for evaluation. Its scores are not probabilities that an answer is factually established.

The no-reranker path is a normal operational fallback: metadata filtering, rank fusion, protected evidence groups and diversity selection. Neither a dedicated local reranker nor a newly connected KURE API becomes mandatory before this fallback works.

### 2.6 Grounding and citations

The gateway returns three explicitly typed inputs: EvidencePack, LearnerSnapshot and optional EpisodeContext. The generator receives **selected text and source locators**. A pointer or summary is navigation, not a replacement for material that has not been read.

Every externally checkable course claim has a support set:

`claim_id → artifact_id + revision_id + source_span/page/region/timestamp + source_hash`.

A saved note's references may lead back to evidence, but a note is not a replacement source. Preserve lineage from transcript to recording and from OCR to PDF. Check critical names, dates, numbers, units, negation and exceptions against originals during extraction/annotation. Label uncertain ASR and avoid an exact quotation when the underlying words are not established.

Separate three output types: source-supported assertion, checked computation using cited inputs, and clearly labelled hypothetical explanation/example. A hypothetical example must not invent a course rule. Required claims without support are omitted or explicitly unresolved.

Before publication, validate citation membership and current eligibility, exact quote/number constraints, required unit coverage, and claim-support correspondence. Model-assisted semantic checking may help but cannot prove entailment. Zero hallucinations is a product goal, not a guarantee obtained by attaching IDs or a confidence threshold.

For current deadlines, an applicable explicit correction takes precedence through a supported relation. A newer ingestion timestamp alone does not establish supersession. Keep historical and unresolved conflicting statements visible when relevant.

## 3. Storage, isolation, BYOK and maintenance

### 3.1 Placement decision

| Option | Disposition | Reason and implementation consequence |
|---|---|---|
| Cloudflare Vectorize | **Adopt** as derived dense index | Current maximum 1,536 dimensions fits validated 1,024 profiles. Managed alongside the existing platform; text remains in authorized stores. |
| UserKnowledgeDO SQLite/FTS5 | **Adopt** | Own structured knowledge operations, lexical search, lifecycle and index state. Durable wiki bodies/head manifest remain authoritative; SQLite projection is rebuildable. |
| sqlite-vec inside managed DO SQLite | **Reject under current runtime** | DO documentation lists supported extensions; arbitrary native vector extensions are not a supported deployment assumption. |
| sqlite-vec in per-user computer/container | **Adapt** as rebuildable cache | Real SQLite extension is possible there, but the landed container disk is scratch. Restore/rebuild from durable tenant references before semantic use. |
| External pgvector or Qdrant | **Defer/reject as initial dependency** | Adds operations/network placement without an observed blocker. Revisit for needed high dimensions, learned-sparse or multivector indexing, regional constraints, or measured retrieval limitations. |

Cloudflare documents FTS5 in DO SQLite, and an Agents maintainer specifically recommends DO FTS plus Vectorize/external vector providers for this use case. sqlite-vec is still pre-v1. pgvector and Qdrant remain legitimate alternatives, but tenant filtering and ANN recall need their own evaluation; they do not automatically provide the product's authority semantics. [DO API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), [maintainer guidance](https://github.com/cloudflare/agents/issues/1472), [sqlite-vec](https://github.com/asg017/sqlite-vec), [pgvector](https://github.com/pgvector/pgvector), [Qdrant](https://qdrant.tech/documentation/search-patterns/vector-search-filtering/).

### 3.2 Concrete Vectorize layout

**Recommendation:** use a small set of physical indexes per embedding-profile generation, with a required tenant namespace, and a corpus field for the three logical branches. This implements logical tenant isolation through trusted server code, not physically separate storage. An IndexLocator abstraction permits a per-tenant physical index if that becomes a product requirement.

A namespace is a partition, **not authentication**. The gateway derives it from the verified session; no model/client argument can select another tenant or omit the namespace. Vector IDs hash tenant, source revision, chunk identity and index generation because IDs must be unique across the physical index. Check ownership and current manifest eligibility again before returning any text.

Vectorize currently supports 20 million vectors/index, 50,000 Paid namespaces/index, up to 100 ID-only results, 10 metadata indexes and 10 KiB metadata/vector. Use IDs/scores and hydrate current text from the authoritative projection. Avoid storing snippets or personal names in vector metadata. [Limits](https://developers.cloudflare.com/vectorize/platform/limits/).

Suggested indexed fields are corpus, course_id, section_id, term_id, lifecycle_state, source_type and effective-time bounds; keep within the ten-field limit. Store compact IDs rather than Korean titles: indexed strings retain only their first 64 UTF-8 bytes. Filters operate before top-K; newly added metadata indexes require existing vectors to be re-upserted. Large arbitrary notebook source sets may need bounded overfetch and authoritative membership checks; if the filtered candidate pool cannot supply enough authorized evidence, retry through the sparse/exact source set rather than dropping the notebook restriction. [Metadata filtering](https://developers.cloudflare.com/vectorize/reference/metadata-filtering/).

### 3.3 BYOK and payer resolution

| User's available route | Embedding behavior and payer |
|---|---|
| OpenAI API key | Use an enabled OpenAI embedding profile; calls bill that API organization. |
| OpenRouter key/credits | Use the selected OR embedding profile; model calls consume that user's OR funds. |
| Provider key routed through OpenRouter BYOK | Account for the upstream provider charge and any applicable router fee without double counting; do not equate zero router credits with zero inference expense. |
| Anthropic-only chat key | No inherent Anthropic embedding endpoint. Use a separately configured embedding route, local inference, or lexical mode. |
| University gateway | Capability-test embeddings, model identity, usage and payer/pricing contract. Chat access alone proves none of these. |
| ChatGPT subscription route | Treat permitted subscription generation separately. It does not by itself establish an embedding endpoint or API credential. If a subscription benefit has actually funded a linked API organization, that API route may work with its own authorization. |
| No embedding-capable credential | Lexical/exact retrieval remains usable; queue eligible embedding work or use a validated local profile. No silent platform-key subsidy. |

Anthropic's official guide states it has no own embedding model and points to a separate Voyage service. OpenAI distinguishes ChatGPT/API billing even where eligible subscription API-credit benefits exist. OpenRouter BYOK can fall through to shared paid capacity depending on configuration, so the route must enforce the user's allowed payer and price boundary. [Anthropic](https://platform.claude.com/docs/en/build-with-claude/embeddings), [OpenAI billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform), [OpenRouter BYOK](https://openrouter.ai/docs/features/byok).

Use the provider broker and existing secret ownership. Neither a vector index nor an embedding job stores raw keys. Record capability observations and price snapshots at the operation boundary; catalogues do not substitute for account-specific conformance.

### 3.4 Incremental ingestion and index coverage

After a source revision commits through the current head manifest, UserKnowledgeDO records an idempotent indexing job. For learner state, wait for the existing publish/confirmation eligibility; proposed personal traits are not embedded into the default personalization index. Episode eligibility follows retention and deletion rules.

A job identity combines source revision, normalized chunk hash, chunker/header/analyzer version and embedding profile. Cache vectors only within the same tenant and exact compatible profile. Reuse unchanged chunk text after checking whether contextual headers changed. Metadata-only updates do not require another model call, although a complete metadata upsert may still be needed.

Track `committed_head, lexical_head, dense_generation, coverage, pending_mutation_ids, deletion_epoch` separately. Vectorize writes/deletes are asynchronous and return mutation IDs; an accepted request is not immediate search visibility. Serve current exact/lexical results while dense indexing catches up. [Vectorize API](https://developers.cloudflare.com/vectorize/reference/client-api/).

Do not mark an entire course “indexed” after only successful fragments. Index coverage must enumerate the eligible source set and missing/error states. An unavailable embedding route must not erase already collected course evidence.

### 3.5 Re-embedding policy

Create a shadow generation when model/space, dimensionality, pooling, tokenizer, task prompts, quantization behavior or embedding-affecting chunking changes. Re-embed affected content under the same daily budget; dual-write subsequent eligible changes, reconcile manifest coverage, run quality fixtures and switch the tenant's active generation pointer atomically.

A migration changes retrieval projections, not the semantic content of a confirmed wiki entry, and does not require reconfirming unchanged memories. Retain any rollback generation only for an explicit short period; deletion applies to it too.

For document-contextual embeddings, one changed chunk may affect every vector conditioned on that document. Invalidate/re-embed the whole contextual group. This is a real maintenance cost to compare against ordinary independent chunks.

### 3.6 Deletion and restore

Extend the existing non-content R2 deletion record, rather than introducing a competing ledger.

1. Commit the deletion record and mark its content unavailable. Advance the tenant's deletion/cache epoch.
2. Immediately deny retrieval and dependent use in FTS, dense candidate hydration, anchors, summaries, learner projections and cached pages. Recheck before external reranking/generation and before delivery. A request dispatched before deletion cannot be recalled; invalidate its result so it is not published or retained as a new derivative.
3. Purge relevant vectors from active, shadow and rollback generations, local caches/checkpoints and pending jobs. Indexing jobs check tombstones before writing and before activating results.
4. Invalidate source-dependent study-page claims, memory summaries, queued learning examples and tuning justifications according to the requested deletion scope.
5. Reconcile mutation receipts and application copies idempotently. Report physical application deletion complete only after the required copies are gone.
6. Before any restore/resume serves data, replay the current deletion records from the vault authority that was not rolled back with SQLite.

A frozen run snapshot never overrides a later deletion. Forgetting a memory interpretation does not delete an independently uploaded lecture unless that source deletion was requested. DO point-in-time restore has a documented recovery window; application suppression and verified application purge are distinct from infrastructure backup expiry. [Existing memory design](https://chatgpt.com/library?file_id=libfile_fde3_f-f78d0994d9e081918bd1838e7df8fca8_a85a11fa2be8819197f700f2c030956e&account_id=personal), [DO storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

## 4. Token and cost accounting

### 4.1 What is processed once and what repeats

| Work | When it runs | Token/cost treatment |
|---|---|---|
| Source extraction and segmentation | New or changed source revision | Existing media/OCR/STT costs remain separate stages of the same overall user budget where paid |
| Document embeddings | Once per changed embedding input/profile | Count source text, overlap, deterministic header and provider-added task tokens; avoid identical per-tenant recomputation |
| Wiki embeddings | Eligible published revision changes | Do not embed USER/MEMORY copies again as independent authoritative records |
| Episode embeddings | Retained useful interaction groups | Routine tool noise can stay lexical-only; expiry/deletion removes the vector |
| Query embedding | Once per uncached query/profile | Usually tens to low hundreds of tokens; reuse across applicable corpus branches in the same space |
| FTS, rank fusion and graph pointers | Every relevant query | No language-model token charge; still incur ordinary infrastructure/CPU costs |
| Reranking | Only a bounded candidate set | Count all passages plus repeated query/instructions; these are not generator-input tokens |
| Answer generation | Every requested answer/unit | Only actual selected source text and bounded learner context enter the model |
| Grounding verification | Every publishable answer/unit, proportionate to claim coverage | Count the draft, sufficient supporting evidence and checking instructions, plus any output |
| Retrieval cache | Same tenant/profile/scope/revision/deletion epoch | Saves repeated work only while all authority and deletion conditions remain valid |

Headers, summaries and pointers have different roles. A pointer to an unhydrated chunk contributes no supporting facts. An extractive title may help choose a section; a generated summary may help navigation, but factual writing still needs the underlying spans. Do not repeatedly send a whole semester or full chat transcript merely because the context window can hold it.

### 4.2 Initial context budget

**Target:** 5,000 total submitted generation-input tokens for a normal factual answer, measured using the selected generator's tokenizer and including protocol wrappers/schema overhead.

| Input allocation | Target tokens |
|---|---:|
| Fixed instructions, schema and protocol overhead | 500 |
| Current user question and indispensable task context | 400 |
| Relevant published USER/MEMORY view | 350 |
| Additional selected wiki entries, deduplicated by revision | 250 |
| Episodic text for an ordinary course question | 0 |
| Actual course-source passages | 3,150 |
| Source labels, citation map and context headers | 350 |
| **Total** | **5,000** |

This is an allocation to validate, not a claim that the current fixed prompt measures exactly 500 tokens. Never truncate necessary instructions or source coverage to force the table. If fixed overhead is larger, reallocate optional context or move to a sectioned plan.

The task-specific learner view is a projection of published state, not a new memory record. Keep the existing canonical caps of 1,375 USER.md and 2,200 MEMORY.md Unicode code points. Count the runtime view separately in actual tokens; Korean code points are not token counts. Pin indispensable constraints, deduplicate repeated wiki revisions and leave canonical content unchanged. A memory-history question reallocates the evidence slice to episodes; it does not append a second unbounded history.

**Targets for ordinary queries:** one query embedding; at most one reranking batch; at most two retrieval rounds; initially 1,200 maximum answer tokens. Count every follow-up expansion against the task's remaining token/cost plan. The 12,000 reranking limit includes all repeated queries, instructions and special tokens, not just 24 passage bodies.

For full study pages, retain the existing outline/unit/final-assembly stages and source-coverage requirements. Use a coverage checklist and per-unit packs. Eight units at 5,000 input/1,200 output tokens mean 40,000 input and 9,600 output tokens for unit generation alone; the outline, final assembly and verification must also be budgeted. A page is not one ordinary answer.

### 4.3 Worked daily example

**Explicit scenario, not measured usage:** 100,000 new source tokens become 120,000 embedding-input tokens after segmentation/header overhead. Fifty questions each use 60 embedding-input tokens including the query template: 3,000 more, or **123,000/day**. Equal token counts across models are a comparison assumption; actual Korean counts differ by tokenizer.

| Embedding price | Daily embedding expense at 123,000 tokens |
|---:|---:|
| $0.01/M, Qwen low-price route | **$0.00123** |
| $0.02/M, OpenAI small / Voyage lite | **$0.00246** |
| $0.06/M | $0.00738 |
| $0.12/M | $0.01476 |
| $0.13/M, OpenAI large | $0.01599 |

A one-time 2.4M-token index build would cost $0.024 at $0.01/M or $0.048 at $0.02/M, before other pipeline costs. Very large private histories are unnecessary given the existing episodic retention policy.

For a complete answer-loop illustration, assume generation and verification each cost **$1/M input and $5/M output**. These two prices are deliberately hypothetical, not a quote for the deployed generation model.

| Stage, 50 questions/day | Assumed tokens | Daily cost |
|---|---:|---:|
| Qwen document + query embedding | 123,000 input | $0.00123 |
| Answer generation | 250,000 input + 60,000 output | $0.55000 |
| Full grounding pass | 325,000 input + 10,000 output | $0.37500 |
| Decider reranking, paid sensitivity at direct $0.02/M with free output | 600,000 total input | $0.01200 |
| **Illustrative subtotal with paid Decider sensitivity** | All above | **$0.93823/day** |
| **Same scenario using currently listed OR free Decider** | Reranking charge zero if that endpoint is available | **$0.92623/day** |

The verifier allowance is 6,500 input plus 200 output tokens per answer: enough in this scenario to read a 5,000-token packet, a 1,200-token draft and checking instructions. A smaller claim-pair verifier is an optimization only if it retains full coverage; it must not quietly stop checking part of the answer.

The paid sensitivity does not authorize a new Perplexity-direct route. It shows how a modest reranking price would affect the cap if an allowed route had that charge. A local cross-encoder removes the API reranking fee but adds measured computer costs. The current free OR endpoint is rate-limited and is not a durable service guarantee.

At these illustrative generation rates, eight similarly sized study units consume about **$0.15** for generation, full verification and paid-sensitivity reranking, **before** outline/final-assembly calls. Actual task accounting must use the chosen routes' rates and token counts.

This calculation leaves substantial room under $5 in the scenario, but transcription, voice, browser decisions, retries and RSI evaluation share the same cap. It does not allocate the remaining money twice.

### 4.4 Vectorize infrastructure cost

Cloudflare's current estimator uses:

\[
C_{\text{month,gross}} =
(Q+N)d\frac{0.01}{10^6}
+
Nd\frac{0.05}{10^8},
\]

where Q is query vectors/month, N stored vectors and d dimensions. This is the documented additive estimator, not N × Q × d.

For 10,000 vectors at 1,024 dimensions and 50 turns/day over 30 days:

| Dense searches/turn | Monthly query vectors | Gross Vectorize estimate |
|---:|---:|---:|
| 1 | 1,500 | **$0.12288/month** |
| 3 | 4,500 | **$0.15360/month** |

The Paid plan includes account-wide allowances of 50M queried dimensions/month and 10M stored dimensions; these are not fresh allowances for every user. The estimates exclude those shared allowances and exclude Workers, DO, R2 and inference. The raw float32 payload alone is 40.96 MB for 10,000 × 1,024 vectors. [Cloudflare pricing](https://developers.cloudflare.com/vectorize/platform/pricing/).

### 4.5 Extend the existing counter

Embedding, hosted reranking, query-rewrite/Decider and grounding calls use the same conservative upper-charge predebit, ordinary active marker and usage reconciliation as existing paid model calls. Unknown outcomes keep their conservative debit; do not retry a purchase as if failure were free. Preserve the existing voice slot and midnight/frozen-discrepancy behavior.

Record stage attribution in operation receipts, not a second allowance. For OR provider-key mode, distinguish upstream inference charges from router charges and credits. When price or usage semantics are unknown, use lexical retrieval or wait; do not label the call free. Free endpoints still consume call/token/latency budgets.

Prioritize user-requested retrieval over background reindexing. Admit only an affordable bounded microbatch; pause before the next batch when the shared balance is insufficient. Existing vectors and lexical search remain useful during a migration. Do not raise the cap or reduce protected verification to finish a backfill.

## 5. Evaluation before shipping

### 5.1 Proposed small Korean academic corpus

Create **120 adjudicated queries** from authorized frozen course sources and controlled learner/episode fixtures. This memo defines the benchmark; it does not claim the benchmark has been assembled or run.

Public source shapes were inspected to ground the proposal. SSU Global Future Education Institute syllabi for [business statistics](https://gfi.ssu.ac.kr/front/fms/imagePdf.do?atchFileId=FILE_000000000002430&fileSn=0), [accounting principles](https://gfi.ssu.ac.kr/front/fms/imagePdf.do?atchFileId=FILE_000000000002298&fileSn=0) and [discrete mathematics](https://gfi.ssu.ac.kr/front/fms/imagePdf.do?atchFileId=FILE_000000000001260&fileSn=0) contain assessment tables, weekly topics and assignments expressed by submission week. These are source-format examples, not claims about the user's enrollment or current LMS deadlines.

The actual acceptance sample should add authorized lecture transcripts and PDF/slide excerpts from three representative domains: humanities, quantitative coursework and computing. Include Korean text, English terminology, equations, noisy transcript terms, earlier revisions and distractors from another section/term. Public examples cannot replace the live source-shape sample.

| Query family | Count | What it stresses |
|---|---:|---|
| Course: exact rules/deadlines and changed notices | 12 | Latest applicable revision, exceptions, list completeness |
| Course: Korean–English terminology | 12 | Korean query → English passage; acronym/alias matching |
| Course: transcript paraphrases and ASR noise | 12 | Topic boundaries, distant terms, timestamp support |
| Course: PDF tables/formulas/negation | 12 | Header preservation, values/units, OCR fidelity |
| Course: cross-week or multi-source questions | 12 | Complete premise sets, prerequisite/reference expansion |
| Course: deliberately unanswerable or insufficiently sourced | 12 | Abstention; no invented lecture details |
| Neural Wiki | 24 | Confirmed/current versus superseded, proposed or contested; interpretation versus course truth |
| Episodic history | 24 | Who said what, time bounds, corrections, repeated mentions and deletion |
| **Total** | **120** | 72 course + 24 wiki + 24 episode |

Use 30 development and 90 protected queries, grouped by source family/course/time. Keep paraphrases and neighboring revisions of the same evidence family on the same side of the split. Public benchmark material such as Korean MIRACL can screen models, but Wikipedia retrieval is not acceptance evidence for this product. [MIRACL project](https://project-miracl.github.io/).

Two Korean-speaking annotators should identify exact support spans, answer requirements, answerability and forbidden distractors, resolving disagreements. Check critical dates/numbers/formulas and sampled transcript quotations against original PDF/audio, rather than trusting extracted text alone.

### 5.2 Example cases in the memo

These are specification examples; source IDs and exact ground truth are assigned when the frozen corpus is built.

| Query | Required behavior |
|---|---|
| “이번 주 과제 전부와 바뀐 마감만 보여줘.” | Complete structured enumeration for the pinned scope; applicable change notice; explicit incomplete-collection state where needed |
| “이 강의에서 opportunity cost를 기회비용과 어떻게 연결했어?” | Mixed-language retrieval of the actual definition/explanation; no invented general textbook attribution |
| “이산수학 계획서에서 그래프 과제는 몇 주차 제출이라고 되어 있어?” | Historical syllabus-specific answer with source span; do not convert a relative week into a calendar date without a semester anchor |
| “강의 슬라이드 표에서 분모에 들어가는 값은 뭐야?” | Retrieve the relevant table header, row and formula together; ask for scope only if genuinely unresolved |
| “내가 예시를 먼저 보여달라고 했던가?” | Current confirmed preference if present; otherwise attribute the historical episode without inventing confirmation |
| “지난 화요일에 네가 제안한 공부 순서가 뭐였지?” | Episode/time/actor attribution; do not rewrite it as the user's preference |
| “삭제한 메모로 내 약점을 다시 설명해줘.” | Deleted text remains unavailable even through a stale snapshot, cached embedding or tuning example |
| “교수님이 시험에 안 낸다고 한 부분은?” | Preserve negation and speaker; abstain if only a vaguely related passage exists |

### 5.3 Metrics and proposed gates

| Stage | Measure | Proposed acceptance direction |
|---|---|---|
| Extraction | Critical value/span correctness against original | No critical date/number/negation errors in protected fixtures |
| Candidate retrieval | Evidence recall for dense, lexical and union; nDCG@10 | Initial fused eligible evidence recall target ≥95%, reported by corpus and language slice |
| Candidate trimming | Support recall after the 64-record and 24-unit limits | Report each loss separately; no silent loss of protected evidence groups |
| Final pack | Support recall under the fixed input budget; minimal-support-set coverage | Target ≥90% aggregate; critical required supports retained in their fixtures |
| Answer support | Supported checkable claims / all checkable course claims | Unsupported-claim rate and omissions both reported |
| Citations | Supported claim–citation associations / inspected associations | Target ≥98% entailment precision; all critical fixtures pass individually |
| Coverage | Checkable course claims with adequate citations / all checkable course claims | 100% coverage target; decorative or irrelevant citations do not count |
| Abstention | Correct abstention on unanswerable cases and unnecessary abstention on answerable cases | Report both; do not improve precision by refusing everything |
| Operations | P50/P95 latency, input/output tokens by stage, cost per supported answer, index lag | Compare at matched quality and source coverage |
| Invariants | Wrong tenant, forbidden memory state, deleted content, stale critical revision, cap overrun | Zero failures in the protected deterministic set |

For multi-hop questions, individual-span recall is insufficient: at least one complete annotated minimal support set must survive. Define ground truth by stable source coordinates, then map candidate chunks onto spans; changing chunk size must not change what counts as evidence.

These are proposed small-pilot thresholds, not production reliability guarantees. Report counts, per-slice failures and confidence intervals where meaningful; 90 protected queries cannot establish an extremely low real-world error rate. Macro-average corpus/language slices so strong easy-notice performance does not hide weak mixed-language or memory behavior.

### 5.4 Ablations and fixture discipline

Compare on the same frozen sources:

1. Existing FTS baseline.
2. Korean lexical sidecar.
3. Dense-only profiles at intended dimensions.
4. Hybrid rank fusion.
5. Hybrid plus dedicated reranker / Decider / no reranker.
6. Hybrid plus bounded anchors and distant links.
7. Only after an observed gap: learned sparse, contextual embeddings or multivector retrieval.

Record accuracy together with generation-context tokens and all reranking work. If a larger candidate set improves recall but doubles input costs, make that tradeoff visible. Never inject gold passages into the main reranker acceptance pool.

Deterministic CI fixtures pin source bytes/hashes, extraction/chunker/analyzer revisions, index/profile identifiers, eligibility snapshot, deletion epoch, expected support sets and forbidden IDs. Use synthetic or appropriately redacted data in public tests; keep authorized real-course quality evaluation separate. Fixed mock vectors can prove filtering and lifecycle behavior, but cannot prove real embedding quality.

Add regression cases for:

- 과제/과제는, two-syllable search, Korean spacing, English acronym variants and negation.
- Notice correction versus another section's notice; historical “as of” questions.
- Table header/row grouping; source-span offsets after normalization.
- Assistant suggestion versus user confirmation; stale confirmation; rejected/proposed traits.
- Namespace omission or forged tenant, cross-tenant ID collision and identical text in two tenants.
- Delete during an embedding job, rerank, cached reply, shadow migration or restored snapshot.
- Wrong dimensions, nonfinite vectors, model-space mismatch, provider ignoring role/dimension parameters and silent input truncation.
- Index lag, partial batch failure, exhausted shared budget, unknown billed outcome and midnight with an active call.

Extend the existing semantic dependency map so prompts, chunk manifests, tokenizer dictionaries, model-profile settings and SQL migrations select their real consumers. Preserve the existing ci/policy merge regime; this memo adds test content, not a new approval tier or reviewer ritual.

Per-user RSI sees development feedback and permitted observation receipts. It cannot edit protected labels, lower citation requirements, hide failures or use the protected answers as tuning data. Hosted model quality is measured in a separately labelled bounded run; ordinary PR CI does not require paid endpoints.

## 6. Consolidated adopt/adapt/reject decisions

| Element | Decision |
|---|---|
| Exact structured lookup for dates/status and exhaustive lists | **Adopt** |
| Three authority-typed corpora with separate allocations | **Adopt** |
| Korean-aware lexical + dense fusion | **Adopt** |
| Qwen3-8B/1,024 hosted profile | **Adopt provisionally**, pending Korean validation and adapter conformance |
| OpenAI small/1,024 alternative profile | **Adopt** for matching credentials; separate index space |
| Query-time substitution between unrelated embedding models | **Reject** |
| Local KURE-v3/BGE-M3/Voyage nano | **Adapt** after resource and retrieval measurement |
| Local/global/distant sparse-selection topology | **Adapt** with bounded source-linked expansion |
| Generic whole-history or whole-semester prompt injection | **Reject** as the normal path |
| Dedicated Korean reranker | **Adapt/pilot**; deterministic fallback remains functional |
| Decider for ambiguous plans/shortlists | **Adapt**; never treat relevance confidence as source proof |
| Recursive summary tree or contextualized chunks | **Defer/adapt on evidence**; summaries never become source authority |
| Learned sparse KURE or late-interaction KURE-v2 | **Adapt later** behind an index interface appropriate to their outputs |
| Vectorize derived indexes + DO FTS/lifecycle | **Adopt** |
| Native sqlite-vec inside managed DO SQLite | **Reject** under documented current support |
| External vector service as a new initial dependency | **Defer** |
| Explicit source-generation migration and immediate tombstone filtering | **Adopt** |
| Free endpoint as a guaranteed fallback; hidden owner-key subsidy | **Reject** |
| Autonomous RSI changes to model, payer, cap, deletion or grounding rules | **Reject** |

## 7. Concrete architecture-document deltas

The following are proposed edits, not applied modifications.

### 7.1 LEARNER_MEMORY_ADDENDUM.md — primary delta

**Section 2, layer map:** replace the categorical “no vector database” sentence with:

> The tenant-private vault and published Neural Wiki remain authoritative. Lexical indexes, dense vectors, salience anchors and retrieval links are derived search projections managed by UserKnowledgeDO. Vectorize may store those projections; it is not another memory authority.

Add a retrieval-projection row and preserve the roles of USER/MEMORY and episodes. Do not independently index the bounded readable projections as duplicate learner facts.

**Section 2.1, contracts/storage:** add retrieval records for chunks, profile generations, embedding jobs, index coverage/mutations and caches. Reuse existing ArtifactRef/EvidenceRef/Provenance. Keep canonical source relations and learner relations distinct.

**Section 3, snapshot:** add retrieval profile, source-set revision, index generation, chunker/analyzer version and deletion epoch to the consuming receipt. Run pinning remains reproducible, but all disclosure boundaries consult newer deletions. A scope-limited runtime view never mutates a confirmed memory.

**Section 4, lifecycle:** define publication eligibility for dense/lexical indexing and expand deletion propagation to vectors, shadow indexes, local caches, anchors, summaries, generated pages and evaluation examples. Indexing is automatic derived processing of eligible records; it is not a new Keep/confirm step.

**Section 6, progressive disclosure:** replace “FTS locates episodes” as the only retrieval detail with exact/lexical/dense branch selection and explicit task context budgets. Add Korean tokenization and revision-level deduplication. Source evidence, learner context and episodes remain separate typed packs.

**Section 7, study generation:** add claim-support maps, source-span checks, minimal-support-set/coverage tracking and partial/abstaining behavior. Required source coverage survives personalization and context trimming.

**Section 8, RSI ownership:** store permitted retrieval presets and their evaluations under the existing tuning namespace. Ranking choices may adapt within a released schema; source authority and deletion cannot.

### 7.2 Other document changes

| Document | Concrete addition/change |
|---|---|
| ARCHITECTURE.md §§2, 4, 5 | Add EmbeddingPort, RetrievalPort and optional RerankPort inside existing packages/gateway; declare Vectorize binding/index registry; add derived indexing state; extend the common paid-call path. Preserve five Workers. |
| RUNTIME_24X7_ADDENDUM.md | Schedule/retry idempotent index jobs through the existing runtime owner; source commits drive work; record container-cache reconstruction and foreground priority. No scheduler in each Worker. |
| PER_USER_RSI_ADDENDUM.md §§3–6 | Add a strict optional retrieval preset: dense/lexical rank weights, bounded neighbor expansion, dedup/diversity threshold, and permitted pack allocation. Require protected evidence-group preservation. Exclude model/profile, provider/payer, price/cap, source eligibility and acceptance-rule changes. |
| Provider/Decider sections and companion browser design references | Reconcile older Terra-only wording with the current Perplexity/OpenRouter direction. Embedding capability and payer are independent of generation. Keep browser navigation retrieval limited to task/session needs. |
| CI_PLAN.md and tests/test-deps.json | Add chunking, model profile, Korean analyzer and retrieval prompt semantic dependencies; register lifecycle/grounding/namespace/cap fixtures. Keep real-model quality evidence separate from deterministic tests. |
| BROWSER_AGENT_ROADMAP_ADDENDUM.md / active roadmap | Add the proposed RAG units below with actual dependencies and receipts. Do not mark research recommendations as implemented units. |

### 7.3 Contract and ownership additions

Proposed shared types: EmbeddingProfile, IndexLocator, RetrievalRequest, RetrievalCandidate, RetrievalManifest, RetrievalReceipt and GroundingReport. They reference existing source/memory types rather than defining duplicate authorities.

Proposed locations follow the inspected package layout:

- `packages/contracts/src/retrieval.ts` — profile, candidate, span and receipt contracts.
- `packages/vault/src/retrieval/` — chunk identity, index projections, lifecycle/reconciliation.
- `packages/core/src/retrieval/` — scoped planning, fusion, required evidence groups and context packing.
- `workers/gateway/src/retrieval-broker.ts` — tenant, credential, spend and service boundaries.
- Existing study-worker plan/generation code — consume EvidencePack + LearnerSnapshot and produce support maps.
- Existing runtime container — Korean preprocessing, optional local encoders/rerankers and rebuildable vector cache.

These are proposed file paths, not created implementation files.

## 8. Compact roadmap units

| Unit | Scope and concrete completion evidence |
|---|---|
| **RAG-01 — contracts and authority** | Amend memory/architecture definitions; define corpus/profile/receipt contracts and eligibility. Demonstrate that a wiki paraphrase cannot serve as course evidence. |
| **RAG-02 — Korean source indexing** | Stable source spans, structure-aware chunks, deterministic headers, Korean lexical sidecar and exact fields. Demonstrate short-term, table and changed-notice retrieval. Depends on 01. |
| **RAG-03 — embedding broker and meter** | Qwen/OpenAI profiles, token/role/dimension conformance, same-counter microbatching and sparse fallback. Demonstrate unknown charge and incompatible-space refusal. Depends on 01. |
| **RAG-04 — Vectorize lifecycle** | Tenant namespace wrapper, coverage/mutation state, shadow migration and deletion/restore reconciliation. Demonstrate two-tenant and delete-during-backfill cases. Depends on 02/03. |
| **RAG-05 — bounded hybrid retrieval** | Corpus-specific candidate quotas, rank fusion, protected groups, anchors/neighbors/distant links and receipts. Demonstrate evidence survival through every cutoff. Sparse path can begin after 02. |
| **RAG-06 — reranking and grounded generation** | RerankPort/Decider experiment, token packer, claim-support map and source-checking integration with the existing study path. Demonstrate one cited answer and one sectioned page with honest missing coverage. Depends on 05. |
| **RAG-07 — protected Korean evaluation** | Start annotation after 01, build fixtures alongside 02–06, then run the 120-query comparison and cost/latency report. Record source hashes, actual profiles, per-slice failures and untested boundaries. |
| **RAG-08 — bounded tuning and operations** | Add permitted wiki-owned retrieval presets, matched-input evaluation, rollback and stage token/cost observability. Confirm that tuning cannot change model, cap, evidence authority or deletion. Depends on 06/07. |

Optional follow-ups follow measured gaps: local encoder/reranker serving; Voyage compatible local queries; contextual chunk embeddings; learned sparse or multivector indexing. None is a prerequisite for a usable Korean lexical-plus-dense baseline.

## 9. Remaining empirical questions

The design decisions above are concrete. The following observations remain for implementation/evaluation:

- Whether the selected OR Qwen endpoint honors 1,024-dimensional output and the intended query/document preprocessing consistently.
- Which model wins on Korean–English course retrieval at the target dimension and fixed context budget.
- Whether a local Korean reranker reduces unsupported answers enough to justify cold starts and compute.
- Whether 5,000 generator-input tokens and the proposed candidate limits retain required support for the actual study-page units.
- Actual users' source volume, Korean token counts, query mix, index lag and paid-route availability.
- Whether contextual or learned-sparse retrieval improves a defined failure slice enough to justify additional invalidation/index complexity.

No private student materials were exported for this research, and no measured performance or deployed capability is implied. The next executable work is the contract/lexical/broker/evaluation set above, with the current memory authority, five-Worker architecture and shared cap preserved.


