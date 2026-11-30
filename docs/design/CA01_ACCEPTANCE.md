---
type: Evidence
title: "CA01 semester cache acceptance map"
description: "Original CA01 acceptance mapped to merged behavior, the study-outline increment, and remaining integration evidence."
tags: [acceptance, cache, study]
x-lms-profile: "1"
x-lms-id: lms.design.ca01-acceptance
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.rag-supplement}
  - {kind: cites, target: lms.design.architecture}
---
# CA01 semester cache acceptance map

## Scope and counting

Audit baseline: main `ed6084cc86563b9271c90a0dd53f0868ded0b7b9` (2026-11-30). The original board at `112a2f8` has revision 202 and 223 units. The baseline board has revision 205 and 224 units; PK02.3 is the extra unit. CA01 is the same original item, remains **claimed** by `dhkim0066 (CA01 semester cache)`, and has no whole-unit completion claim. This document neither changes ownership nor substitutes new children for original acceptance.

Authority: [Round 4 original §4.4](astra-round4-original/ROUND4_DELTA.md#44-semester-aware-caching-and-precomputation), its CA01 row in §7.2, the semester-caching acceptance row in §8, and [RAG_SUPPLEMENT §8](RAG_SUPPLEMENT.md#8-캐시-무효화와-학기-사전계산-round-4-보충-2026-11-30). The Round 4 preserved original is excluded from OKF concept parsing; its Markdown link is intentional, not a fabricated graph ID. The supplement requires tenant/source/task/skill/profile/policy revision binding and preserves source-evidence guarantees.

## Original targets and current evidence

Paths below are repository-relative. Test names identify reproducible synthetic cases, not a claim that live accounts or providers were exercised.

| Original target and invalidation | Current implementation and merged evidence | Remaining evidence |
|---|---|---|
| Course inventory/source manifest; binding or term changes | `workers/collector/src/timetable.ts`: tenant/user/term-scoped immutable timetable and bindings. [#682](https://github.com/tamnagenius123-web/LMS-BOT/pull/682), merge `e7fac5d`, binds readback to the exact timetable revision. `tests/timetable.test.ts`: unchanged sync, A→B→A, removed/re-added course, interrupted sync, and tenant isolation. | No duplicate inventory cache is needed. Live course captures are separate collection evidence. |
| Notice body, classification and date candidates; source revision | `packages/core/src/collection.ts` retains body-based source revisions. [#677](https://github.com/tamnagenius123-web/LMS-BOT/pull/677), merge `26d8f77`, adds revision/profile-bound date extraction reuse in `workers/digest/src/notice-digest.ts`. `tests/notice-digest.test.ts` covers warm extraction without reparsing, historical readback, changed source/profile and delayed publication; `tests/calendar.test.ts` rejects applying stale source results. | Classification is not implemented by this date extractor: `packages/contracts/src/digest.ts` and `notice-digest.ts` explicitly defer model classification/summary. The U43/F4 integration obligation remains; date-cache evidence must not be described as classification evidence. |
| Transcript chunk index/timestamp map; recording or transcript revision | [#689](https://github.com/tamnagenius123-web/LMS-BOT/pull/689), merge `8099819`, in `workers/media/src/stitch.ts`: a complete index is reused for the exact bundle, current audio/result revisions, occurrence, stitch profile and policy. `tests/media-stitch.test.ts` covers warm reuse without chunk-body reads, revisions, withdrawals, publication races and explicit partial gaps. | Existing implementation is reusable; no second transcript index is needed. |
| Versioned course embeddings; source/profile/deletion revision | `packages/providers/src/document-indexing.ts` (commit `a4293b5`) already skips indexed canonical batches and checks current authority before publication. `packages/contracts/src/retrieval.ts` binds receipts to source-set/profile/deletion state. `tests/embedding-broker.test.ts` covers resume without repeat purchase; `tests/retrieval-authority.test.ts` covers exact authority and profile pins. | Durable dense target/index lifecycle is RAG-03/RAG-04 integration work, not a reason to duplicate their cache. A real Vectorize resource requires the separate deployment boundary in RAG_SUPPLEMENT §3; synthetic lifecycle evidence and external deployment evidence remain distinct. |
| Study outlines and unit mapping; course material changes | [#662](https://github.com/tamnagenius123-web/LMS-BOT/pull/662), commit `2f01cf2`, already caches complete drafts using the validated evidence pack and build recipe. This change saves the earlier validated outline independently, as described below. | The containing PR records reusable-outline verification and merge evidence; complete-draft reuse alone does not prove recovery after interruption before draft publication. |
| Immutable house-format template; explicit template revision | #662 adds the frozen `HOUSE_FORMAT` revision in `workers/study/src/build-page.ts`. `tests/study-page.test.ts` covers old-template rebuild, profile/source-order changes and declared versus undeclared model profiles. | Keep the existing F5 house format. Rendering verification remains the separately reported F5/UI evidence. |
| Validated assignment skill bundles; skill version | Existing PK04.1 [#137](https://github.com/tamnagenius123-web/LMS-BOT/pull/137), `packages/vault/src/tool-registry.ts`, stores immutable tenant/id/version bundles and checks exact tool/digest/ABI pins. `tests/tool-registry.test.ts` covers replay, altered bytes, immutable versions and tenant refusal. | Actual vendored assignment workflows are SK15/SK16 obligations. Registry reuse is available; it does not prove those workflows have been integrated. |
| Confirmed preference projection; user revision/deletion | [#683](https://github.com/tamnagenius123-web/LMS-BOT/pull/683), commit `7b320ee`, in `packages/vault/src/learner-memory/projections.ts` and `dependent-copies.ts`: exact confirmed-entry keys, final authority checks, reusable FTS bodies, and dependent receipt deletion. `tests/memory-broker.test.ts` covers unchanged reuse, legacy refresh, edit/deletion and validity/source changes. | No replacement projection cache is needed. |
| Research source hash/retrieval metadata; availability or revision | Generic foundations already exist: `NotebookSourceSetRepository` (`packages/vault/src/learner-memory/notebooks.ts`) keeps immutable scoped source sets and reports stale/unavailable exact members; `CourseLexicalIndex` (`packages/vault/src/retrieval/lexical-index.ts`) stores source hashes, revision manifests and withdrawals; retrieval receipts recheck publication visibility. | `packages/providers/src/paper-search.ts` returns Exa-backed cards but does not connect them to those source publications, source-set revisions or availability checks. The missing behavior is research ingestion/metadata integration and its reuse proof, not absence of generic revision storage or a need for a parallel cache. |

## Study outline increment: resume a validated outline

This implementation adds a `StudyPageOutline` artifact in `workers/study/src/build-page.ts`, published after outline validation and before bounded unit generation. Its cache key includes tenant, user, course/week, ordered content revisions, task, skill, release, declared model profile (or same-run fallback), effort, template and integrity policy. The stored model and original unit assignments/expected counts survive a later writer/final-stage budget pause. A professor-list-only change can reuse the outline because that list is not an outline input; unit writers still receive the changed list and the full draft integrity gate still runs.

`tests/study-page.test.ts` adds synthetic acceptance for store recreation after `budget_wait`, original counts surviving a failed draft, changed content/profile/release/user/tenant/policy boundaries, same-run fallback, and withdrawn evidence. Cached mappings are parsed again; malformed mappings are regenerated. Per-build generation accounting lists only calls actually made in that build. The containing PR and subsequent board evidence record verification commands, the exact tested head, CI and merge reference. **This increment is not evidence that all CA01 targets are complete.**

## Boundaries preserved

- F5 consumes a selected revision-pinned evidence pack (`.specify/specs/005-study-pages/plan.md`). Historical committed source references are not automatically invalid merely because a newer source revision exists; changed requested revisions must miss their prior cache, and withdrawn/unreadable evidence cannot be reused.
- `MODEL_PROFILE_REVISION` is an explicit trusted composition port. Without it, reuse is limited to the same run. Runtime configuration evidence belongs with the consuming composition; no guessed provider/profile identity is introduced here.
- Do not use caching to skip fresh notice-body judgment during collection, cross tenant boundaries, weaken exact evidence checks, or bypass the shared paid counter and publication confirmation.
- CA01 remains claimed while the outstanding classifier/research integration and dependent bundle/dense evidence are reconciled. Deployments, real student accounts and paid calls are not established by these synthetic tests; external evidence remains explicitly open where required.
