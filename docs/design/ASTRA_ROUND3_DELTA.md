---
type: Design delta
title: "Astra Round 3 design delta"
description: "Round 3 design delta integrating INORI, voice, RAG, BAZE, Google Workspace, humanization, live verification and recursive self-improvement as an extension of the existing five-Worker architecture."
tags: [astra, round-3]
x-lms-profile: "1"
x-lms-id: lms.design.round3-delta
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.architecture}
  - {kind: cites, target: lms.design.round2-response}
  - {kind: cites, target: lms.design.expansion-directions}
---
LMS-BOT — Astra Round 3 Design Delta

Design commission accepted 29 November 2026

Design authority: Astra Pro
Repository: tamnagenius123-web/LMS-BOT
Scope: Round 3, integrating INORI, voice, RAG, BAZE, Google Workspace, humanization, live verification and recursive self-improvement.

The central design decision is to make Round 3 an extension of the existing five-Worker architecture, not a second architecture.

Three principles govern the delta:

Preserve authority boundaries. User confirmation, source provenance, execution grants and spending limits remain deterministic controls.

Turn new capabilities into independently claimable work. Every new feature receives contracts, predecessors, observable outputs and failure states.

Make improvement measurable. A candidate skill, prompt, retrieval policy or tuning overlay must demonstrate improvement against the same underlying task distribution before promotion.

I have also checked the repository's current design inventory rather than treating the earlier round-2 snapshot as the latest state. The current docs/design/ includes the consolidated round-2 response, BAZE evidence, browser-agent addenda and expansion directions. These are important inputs to the integration decisions below.

제목 없음
LMS-BOT — Astra Round 3 Design Delta

Revision: R3.1
Date: 2026-11-29 (KST)
Design authority: Astra Pro
Repository: tamnagenius123-web/LMS-BOT
Status: Design decision and implementation handoff; no implementation or deployment is claimed.

0. Executive decisions

Round 3 adopts the following decisions.

Area	Disposition	Decision
INORI	ADOPT + ADAPT	Use the actual S/A/B/C/D/F taxonomy, R1–R7, five core-skill categories and evidence-driven grade computation.
Paid GPT-Live	REJECT for current admission	No paid session creation without a pre-creation maximum exposure bound.
Voice and recording	ADAPT	Build around server-side recording, the existing MAI transcription route and rolling transcript updates.
Qwen RAG	ADOPT, pending conformance	Run the exact synthetic 1,024-dimensional probe defined in §3.
BAZE	ADOPT	Build a versioned, account-specific USD-to-credit pricing profile.
Google Workspace	ADOPT	Add a separately authorized connector family for Drive, Gmail and Google Calendar.
Humanizer	ADOPT	Separate content transformation from the ordinary study/digest generation path.
Speech-style analysis	ADOPT	Derive a private, user-controlled linguistic style profile from the user's own material.
Live verification	ADOPT	Instrument the real owner and contributor accounts against their actual manual workflows.
SIM / CRSI	ADAPT	Add problem-grouped improvement memory to the existing Neural Wiki RSI lifecycle.
Dream-RSI	ADAPT	Construct a bounded, off-policy replay environment from recorded task histories.
Self-improving harness defenses	ADOPT	Add explicit prompt-bloat, benchmark-gaming and evaluator-tampering defenses.

Architecture decision: preserve the existing five Worker deployments and their logical ownership boundaries. No sixth Worker, external memory database, separate RSI store, or second scheduler is introduced.

The following remain immutable:

Per-user isolation.

Neural Wiki as canonical learner/adaptation authority.

Original course evidence as the authority for course facts.

The US$5/user/day shared paid-operation ceiling.

Per-user RSI limits: at most two evaluations per day, eight paid requests and US$0.25 per evaluation, all inside the shared ceiling.

Perplexity pplx-decider-v1.3 through OpenRouter Decisions API as the pinned Decider.

Drafts-only for assignments and professor emails.

User confirmation and exact-revision publication boundaries.

The existing CI merge rule: ci + policy green + clean merge.

1. Source reconciliation
1.1 INORI source

The original INORI implementation was directly inspected in the private hallaon-ocg repository:

.claude/plugins/kimi-implementer/kimi_impl/skill_grade_map.py

.claude/plugins/kimi-implementer/kimi_impl/core_skill_grade.py

The inspected file blobs were:

skill_grade_map.py: 1808c47809009de9420db5e2a2628256e171c65a

core_skill_grade.py: 308bfa7de89b14f9749b01c9e9ac0f259416590c

These are the source implementation, not an interpretation inferred from the round-2 memo.

Repository discrepancy: the current LMS-BOT main tree does not contain docs/design/INORI_GRADE_SOURCE.md, although roadmap revision 16 refers to it as filed. The upstream source code is available and has been inspected. The source-content blocker is therefore resolved; the missing LMS-BOT source snapshot must be landed through IG00 before downstream units rely on that path.

1.2 Live-verification source

The authoritative comparison documents are:

docs/design/LIVE_VERIFICATION_PROTOCOL.md

docs/design/LIVE_VERIFICATION_CHECKLIST.md

They explicitly require the owner's and contributor's real accounts, identical input, original timings, intervention counts, costs and outputs. Synthetic fixtures cannot replace this evidence.

1.3 Expansion source

docs/design/EXPANSION_DIRECTIONS_2026-11-29.md, derived from PR #85, is treated as the source for all four expansion requirements:

Google Workspace MCP integration.

Separate humanizer line.

User speech-style analysis.

Server-side recording and in-site live transcription.

These are requirements, not optional suggestions.

1.4 Roadmap reconciliation

The supplied dispatch snapshot identifies revision 14 of units.json. The current repository readback is revision 16, still containing 118 units.

The current ROADMAP_VERSIONS.md is generated from revision 11 and is therefore stale as a state snapshot. The canonical state and dependency source remains:

docs/design/demo-snippets/roadmap/units.json

The v0.1.0–v1.0.0 ladder remains the sequencing frame. The four v0.5.0 MVP-gate items remain work items, not newly invented roadmap units.

2. INORI — evidence-driven grade assessment
2.1 Canonical grade ladder

The grade order is best-first:

S → A → B → C → D → F

Grade	Definition	Authority
S	A multidimensional prism showing several scenes	Chair-defined
A	A puzzle showing one scene	Chair-defined
B	Bound but not closed, or closed but sceneless	Seat interpolation; provisional
C	A recognisable fragment of the object	Chair-defined
D	More than one piece, not yet recognisable	Seat interpolation; provisional
F	One puzzle piece	Chair-defined

The chair fixed the six-rung ladder on 2026-07-27. This ratified B and D as rungs, not as fully settled definitions.

Important: the source's actual compute_grade() function can return S, A, B, C or F. It does not currently derive D. LMS-BOT must not invent a numerical D threshold. D remains visible as a provisional interpolation and is not automatically awarded until its operational definition is resolved.

B can be computed using the source's provisional binding/closure rule, but its displayed assessment must retain the provisional-definition flag.

2.2 Kind is separate from grade

The canonical kinds are:

core

active

passive

hook

Do not conflate kind="core" with the chair's separate concept of a core skill.

The source explicitly identifies a terminology collision:

R2's core means a foundation with no dependencies.

The chair's core-skill designation means a skill encompassing the five core-skill categories.

An ordinary skill may therefore achieve S without being a core skill. LMS-BOT must store the core-skill designation separately from both kind and grade.

2.3 Five core-skill categories

The canonical categories are:

Category	Required evidence
mcp_or_cli	MCP or CLI capability
harness	Actual harness integration
plugins	Plugin integration
hook	Hook integration
tool_and_deterministic_tool	Agentic tool plus deterministic-tool capability

The first category is disjunctive: MCP or CLI is sufficient. The evaluator should retain both arms in its report, even when one is empty.

Core-skill status requires all five categories to be satisfied. This requirement does not independently raise the grade.

2.4 R1–R7
Rule	Canonical requirement	LMS-BOT enforcement
R1	S composes deliberation (council), search/selection (ga_elite or experiment) and evaluation (benchmark).	Validate the transitive dependency graph.
R2	Core foundation pieces (ocg_usage, benchmark, lab) have no requires.	Reject dependency declarations on those foundations.
R3	S requires at least one A piece; A requires at least one B piece or two core pieces; B uses primitives; C/D have no composition requirement; F is atomic.	Validate dependency composition and preserve B/D provisional labels.
R4	Active pieces must transitively depend on benchmark; otherwise their structural ceiling is C.	Enforce the ceiling and report shortfall separately from violation.
R5	Passive hooks instrument active pieces; hooks never promote a grade and may demote S to effective A when the required hook is absent.	Compute effective grade after hook verification.
R6	Self-referential skills require a frozen-interface declaration before composition; otherwise capped at B.	Require a versioned interface declaration and enforce the B ceiling.
R7	A declared grade may never outrank its evidence-computed grade.	Fail closed on declaration/computation mismatch.

R4 requires careful reporting. An active skill declared C without benchmark may be compliant with the ceiling but structurally incomplete. That is a structural_cap shortfall, not necessarily a violation. An active skill declared above C without benchmark is a violation.

R5 and R6 were not fully mechanically enforced by the original compose_check() implementation; they were informational flags because the registry did not contain all required hook/interface data. LMS-BOT must introduce those typed records rather than pretending the existing checker already enforces them.

2.5 LMS-BOT assessment procedure

The evaluator is deterministic and operates on a frozen skill revision.

Input record

SkillAssessmentInput:

Tenant and skill ID.

Skill kind and dependency references.

Exact SKILL/document hash.

Executable bundle hash, if applicable.

Input/output artifact contracts.

Registered task fixtures.

Evidence anchors.

Relevant evaluation-oracle references.

Candidate grade, if a registry entry exists.

A candidate cannot supply its own successful assessment.

Measurement 1 — category evidence

For every required category, store:

Repository or artifact path.

Literal evidence anchor.

Evidence revision/hash.

Whether the file exists.

Whether the anchor still exists.

Independent verification result.

A path without a surviving anchor does not count. A deleted, renamed or unreadable file becomes unresolved evidence, not a pass.

Measurement 2 — binding

Reuse the reviewed attachment-root ledger.

A module is bound only if:

It appears as a reviewed attachment root.

Its removal-sensitive attachment test resolves.

The ledger itself has no integrity problems.

built=true, a directory name, or a self-declared import is not sufficient.

Measurement 3 — closure

Exercise the real artifact/state store.

The evaluator must write a representative output through the normal path, read it back and verify that all required fields and layers survive. Source inspection alone is not closure.

Measurement 4 — evaluation oracles

Import each domain-specific oracle and verify that the expected callable is reachable.

A missing or non-callable oracle makes its associated scene unverified. A generic SKILL.md structure checker cannot stand in for a study-page correctness oracle or a recording-transcription oracle.

Measurement 5 — scenes

A scene is a complete pass from:

distinct input modality → output artifact → distinct consumer

A scene counts only if:

At least one module is bound by a reviewed attachment root.

At least one verified oracle covers that scene's domain.

Identifying multiple stages of the same input/output/consumer flow does not manufacture multiple scenes.

2.6 Grade computation

For the LMS-BOT generalized evaluator, adopt the source's measured structural mapping:

if binding_ok AND closure_ok AND counted_scenes >= 2:
    computed_grade = S

elif binding_ok AND counted_scenes >= 1:
    computed_grade = A

elif binding_ok OR closure_ok:
    computed_grade = B

elif any_validated_category_evidence:
    computed_grade = C

else:
    computed_grade = F

This is an explicit adaptation of core_skill_grade.compute_grade() to LMS-BOT's generated-skill evaluation. It must be labelled as such: the upstream function was originally written for a core skill and its four measurement receptors.

For core skills, the five category measurements additionally determine is_core_skill; they do not alter the computed grade.

Apply composition restrictions after measurement:

effective_grade = min(computed_grade, structural_cap, hook_cap, frozen_interface_cap)

Any R1/R3 composition violation prevents the candidate from claiming compliance at its declared grade. R7 then compares the declaration against the computed result and fails if the declaration is higher.

No proficiency accumulation may buy off R7. Any future proficiency-based ascent must remain subordinate to the structural ceiling and the measured grade.

2.7 Three independent axes

The system stores three distinct records.

Axis	Example states	Meaning
Lifecycle	proposed, probing, provisional, active, suspended, retired	Whether the artifact is currently eligible for use
Grade assessment	S/A/B/C/D/F or ungraded	What the measured evidence supports
Execution grant	permitted capability set, scope, expiry, revocation	What the runtime may actually execute

A high grade does not create authority. A provisional lifecycle does not imply a low grade. A missing execution grant blocks the operation regardless of grade.

An ungraded skill displays:

Ungraded — INORI definition pending

until its canonical assessment record exists.

2.8 New and amended INORI units

IG00 — source reconciliation and canonical grade document, v0.13.0, predecessor MY01. Land INORI_GRADE_SOURCE.md from the inspected source files, with source hashes, R1–R7, the grade/kind distinction, B/D provisional labels and the known chair/seat disagreements.

IG01 — grade contracts, v0.13.0, add IG00 as predecessor.

IG02 — evidence evaluator, v0.13.0, implement the five measurement categories, binding, closure, scenes and oracle verification.

IG03 — grade-policy intersection, v0.13.0, enforce R1–R7, hook and frozen-interface ceilings, and grant intersection.

IG04 — user-visible grade readback, v0.13.0, display grade, provisional definitions, evidence and reset status.

Existing FM05 and TR03 remain downstream of IG03. Their completion cannot be claimed until the actual grade-policy implementation exists.

3. Voice — close paid GPT-Live admission, preserve the useful product
3.1 Decision

REJECT paid GPT-Live-1.1 session admission under the current billing design.

The primary OpenAI documentation confirms:

Active session price: US$0.05/minute.

Standby price: US$0.02/minute.

Per-second session billing.

Separate backend model and tool charges.

Sources:

GPT-Live-1.1 model documentation

OpenAI API pricing

Per-second billing is not a pre-creation exposure guarantee. The reviewed packet found no mechanism that fixes the maximum total billable exposure before session creation, especially with disconnect uncertainty and separate backend charges.

Therefore:

No paid GPT-Live session is created.

No maximum exposure is fabricated from a UI timer.

A client disconnect is not evidence that billing has stopped.

A close request is not treated as provider termination until independently reconciled.

The US$5 daily ceiling is not a substitute for a missing session-level maximum.

3.2 What VX becomes

VX becomes a recording and transcription system, not a paid conversational voice agent.

Existing unit	Revised scope
VX01	Recording/transcription session contracts, tenant binding, consent and terminal receipts
VX02	In-site microphone controls, recording status, live transcript display and stop/pause UX
VX03	Per-chunk MAI accounting through the existing paid counter; remove the GPT-Live session exposure slot
VX04	Rolling MAI transcription through the already-landed openrouter-speech.ts adapter; no GPT-Live session creation
VX05	Transcript-to-draft/dictation handoff; speech content cannot dispatch arbitrary tools or create grants
VX06	Recording reconnect, chunk reconciliation, pause, stop and drain lifecycle
VX07	Integration proof for recording, transcription, interruption and accounting on the two real accounts
VX08	Close as a separate GPT-Live transcription line; the new rolling-transcription requirement supersedes its purpose

The existing MAI route remains the lecture transcription route. The live recording feature uses the same approved speech-provider boundary and shared daily counter.

3.3 Recording and rolling transcription

Inferred implementation default:

The user explicitly starts recording in the LMS-BOT site.

The browser captures microphone audio.

Audio chunks are uploaded to the user's private server-side storage.

Each committed chunk receives an immutable recording revision and hash.

The media coordinator submits bounded chunks through MAI.

Returned transcript fragments are displayed incrementally.

Final stitching reconciles overlap, timestamps and any incomplete chunks.

The complete recording, raw transcript and corrected transcript remain separately addressable.

Initial rolling window: 30 seconds with 2 seconds of overlap.

This is a testable starting configuration, not an established MAI streaming capability. It produces incremental transcript updates after each completed chunk, not token-by-token streaming. Actual update latency and Korean transcription fidelity must be measured in the live slice.

The final transcript must retain the same source-lineage and timestamp guarantees as U38/U39.

3.4 Consent and authority

Recording begins only after explicit user action.

Recording state remains visibly active.

Stop terminates capture and prevents new chunks.

Uploaded audio belongs to the recording user's tenant.

The transcript is a derived artifact; the original recording remains authoritative.

User deletion invalidates derived transcripts and dependent retrieval indexes.

Voice transcription never becomes an implicit tool authorization.

Voice commands, if introduced later, must use the pinned Decider and existing action gateway.

3.5 Client-delegated voice

Adopt client-side dictation as an optional input convenience where the device/browser supplies it.

It is not a server GPT-Live fallback, not an invisible paid session and not an independent source of truth. The resulting text is treated as user input and is visibly distinguishable from the server's MAI transcript.

The product does not promise full-duplex AI conversation in this version.

4. RAG-03 — approved synthetic conformance probe
4.1 Objective

Establish whether the selected OpenRouter Qwen3-Embedding-8B route actually returns 1,024-dimensional vectors, supports the intended query/document preprocessing and reports a settled usage cost.

The probe is synthetic. It must not contain LMS credentials, real student material, professor correspondence or private recordings.

4.2 Fixed request

Model:

qwen/qwen3-embedding-8b

Endpoint:

POST https://openrouter.ai/api/v1/embeddings

Requested dimension:

1024

Encoding:

float

Use one query and five documents in one request.

Query

Instruct: Given a Korean university course query, retrieve the course-material passage that most directly answers the question. Respect course, semester, week, and topic distinctions.
Query: 경제학개론 2026년 2학기 7주차 강의에서 한계효용 체감의 법칙을 설명한 대목은?

Document D1 — expected match

과목: 경제학개론
학기: 2026-2
주차: 7
자료: 강의노트 7-2
본문: 한계효용 체감의 법칙은 다른 조건이 일정할 때 동일한 재화를 추가로 소비할수록 추가 한 단위가 주는 만족의 증가분이 감소하는 현상이다. 총효용이 증가하더라도 한계효용은 감소할 수 있다.

Document D2 — same course, wrong week

과목: 경제학개론
학기: 2026-2
주차: 6
자료: 강의노트 6-1
본문: 예산제약선은 소비자가 주어진 소득과 가격 아래에서 구매할 수 있는 재화 조합을 나타낸다.

Document D3 — different course, same week

과목: 영어영문학
학기: 2026-2
주차: 7
자료: 강의노트 7-1
본문: The concept of utility appears in literary criticism when discussing the practical value or function of a text.

Document D4 — same course and week, related but different concept

과목: 경제학개론
학기: 2026-2
주차: 7
자료: 강의노트 7-3
본문: 한계비용은 생산량을 한 단위 추가할 때 발생하는 총비용의 증가분이다. 한계효용과는 분석 대상이 다르다.

Document D5 — unrelated

과목: 자료구조
학기: 2026-2
주차: 3
자료: 강의노트 3-2
본문: 이진 탐색 트리는 왼쪽 자식 노드의 키가 부모보다 작고 오른쪽 자식 노드의 키가 부모보다 큰 순서 구조를 가진다.
4.3 Request parameters
{
  "model": "qwen/qwen3-embedding-8b",
  "dimensions": 1024,
  "encoding_format": "float",
  "input": [
    "Instruct: Given a Korean university course query, retrieve the course-material passage that most directly answers the question. Respect course, semester, week, and topic distinctions.\nQuery: 경제학개론 2026년 2학기 7주차 강의에서 한계효용 체감의 법칙을 설명한 대목은?",
    "과목: 경제학개론\n학기: 2026-2\n주차: 7\n자료: 강의노트 7-2\n본문: 한계효용 체감의 법칙은 다른 조건이 일정할 때 동일한 재화를 추가로 소비할수록 추가 한 단위가 주는 만족의 증가분이 감소하는 현상이다. 총효용이 증가하더라도 한계효용은 감소할 수 있다.",
    "과목: 경제학개론\n학기: 2026-2\n주차: 6\n자료: 강의노트 6-1\n본문: 예산제약선은 소비자가 주어진 소득과 가격 아래에서 구매할 수 있는 재화 조합을 나타낸다.",
    "과목: 영어영문학\n학기: 2026-2\n주차: 7\n자료: 강의노트 7-1\n본문: The concept of utility appears in literary criticism when discussing the practical value or function of a text.",
    "과목: 경제학개론\n학기: 2026-2\n주차: 7\n자료: 강의노트 7-3\n본문: 한계비용은 생산량을 한 단위 추가할 때 발생하는 총비용의 증가분이다. 한계효용과는 분석 대상이 다르다.",
    "과목: 자료구조\n학기: 2026-2\n주차: 3\n자료: 강의노트 3-2\n본문: 이진 탐색 트리는 왼쪽 자식 노드의 키가 부모보다 작고 오른쪽 자식 노드의 키가 부모보다 큰 순서 구조를 가진다."
  ]
}

The Qwen model card recommends an instruction on the query side and no added instruction on document passages. The selected English instruction is deliberate: the model card recommends English instructions in multilingual contexts.

Sources: Qwen3-Embedding-8B model card, OpenRouter embedding API.

4.4 Provider and spend limits

Exactly one API request.

Maximum six input strings.

Maximum 1,000 input tokens, including the query instruction and metadata.

No automatic retry within this probe.

Pre-debit: US$0.01.

Maximum settled exposure: US$0.01.

The request must fit inside the existing US$5/day counter.

No shared-owner-key subsidy.

Pin an endpoint whose catalogued price is at or below the selected $0.01/M profile. Do not silently fail over to a more expensive endpoint.

If an eligible provider cannot be pinned or the preflight price is unknown, do not dispatch.

The probe is one small conformance operation, not a RAG quality benchmark. Its cost ceiling is intentionally much smaller than the RSI evaluation limit.

4.5 Acceptance

All conditions are mandatory:

HTTP success and a valid OpenRouter request ID.

Actual returned model and provider recorded.

Exactly six embedding vectors returned.

Every vector has exactly 1,024 dimensions.

Every vector contains finite, non-null values.

No vector is all zero.

Cosine similarities can be calculated without numerical failure.

D1 ranks first for the synthetic query.

Token usage and settled cost are present and reconciled.

The single reservation is settled idempotently.

The actual response and its digest are stored privately.

If dimensions are correct but D1 does not rank first, dimensional conformance and semantic conformance are reported separately. RAG-03 does not become fully conformant.

4.6 Required receipt

EmbeddingConformanceReceipt:

probeId

tenantPseudonym

runId

profileId

profileHash

modelRequested

modelReturned

providerRequested

providerActual

dimensionsRequested

vectorCount

vectorDimensions

allFinite

vectorNorms

cosineScores

expectedTopDocument

actualTopDocument

requestHash

inputHashes

estimatedInputTokens

reportedInputTokens

priceSnapshotId

reservationId

settlementId

requestId

startedAt

completedAt

settledUsd

status

failureReason

Raw embeddings remain private and are referenced by an immutable artifact hash.

4.7 RAG-03 scope correction

The current RAG-03 blocker also mentions the university gateway's embedding capability. That is not a prerequisite for the selected Qwen/OpenRouter primary route.

Proposed supersession: RAG-03's first conformance target is Qwen3-Embedding-8B via OpenRouter only. BAZE embedding is an optional future profile and remains separately unverified.

The exact remaining BAZE embedding source is:

____ — a measured embedding model identity, request contract, vector response, payer and settled-cost receipt from the university gateway.

The Qwen probe can unblock its own profile without pretending that BAZE embeddings work.

5. BAZE — versioned account pricing profile
5.1 Adopt the measured rule

The 2026-11-29 BAZE_GATEWAY_EVIDENCE.md is the governing source.

It establishes:

Model pricing is obtained from GET /v1/gateway/models/.

The base price is the provider's USD list price.

USD cost is converted using a daily-updated exchange rate.

Billing records carry cost_usd, exchange_rate, credit_conversion_rate, payment_fee_rate and deducted_credit.

The deduction is recorded to four decimal places.

There is no minimum per-call charge.

Free models deduct zero.

Rate limit: 120 requests per 60 seconds per member.

Credits are deducted from the account that created the API key.

No product-use prohibition was found in the inspected console/documentation.

The workshop formula of five base credits plus USD × 1,000 per million tokens is rejected.

5.2 BK05 profile schema

BAZEAccountPricingProfile:

Field	Meaning
profileId	Immutable profile ID
profileVersion	Monotonic version
accountPseudonym	Account that owns the key, not a public account identifier
modelCatalogRevision	Exact /models/ response revision/hash
modelId	Exact model ID
inputPriceUsdPerMillion	Model-card input price
outputPriceUsdPerMillion	Model-card output price
fxRate	Daily USD→KRW rate
fxObservedAt	Observation date/time
creditConversionRate	Gateway-provided conversion field
paymentFeeRate	Gateway-provided fee field
deductionPrecision	4 decimal places
minimumCharge	0
rateLimit	120 requests / 60 seconds / member
settlementField	deducted_credit
sourceRevision	Pricing-document revision/hash
observedAt	Measurement time

The billing block's deducted_credit is authoritative for settlement. The adapter must not substitute a locally invented exchange formula for the gateway's reported value.

Visible arithmetic blank: the exact unit/rounding order for applying credit_conversion_rate and payment_fee_rate is not fully stated in the inspected evidence.

____ — exact arithmetic semantics from the gateway's current pricing specification or a paired billing example.

Until resolved, the adapter can normalize and record the billing fields but cannot claim independent local settlement equivalence.

5.3 BK05/BK06 consequences

BK05.1 samples and versions model-card pricing.

BK05.2 records daily FX, conversion and fee snapshots and validates them against actual billing receipts.

BK06 is no longer blocked by the former product-use/pricing-mechanism blank. It can proceed to account-scoped adapter construction and controlled testing.

BK06 gains BK05.2 as a predecessor.

No shared organization key may be represented as a student's personal BYOK key.

A user must connect their own eligible gateway account/key.

Unlimited models and Super Agent are excluded.

Jev is not the Decider and is not a fallback.

The absence of a prohibition in the inspected product documentation is not a universal legal guarantee. The adapter remains tied to the measured account, model catalog, key owner and documented product surface.

6. Expansion design

All four owner directions are adopted as implementation requirements.

6.1 Google Workspace connector family

Placement: provider connections under BK, agent surfaces under BA, with domain-specific Drive/Gmail/Calendar modules behind the existing gateway.

No new Worker is required.

GW01 — Workspace connection

User-initiated Google OAuth connection.

Per-user connection record.

Scope-specific consent.

Token ciphertext remains in UserSecretDO.

Revocation invalidates future calls.

No client-supplied tenant identity.

No provider key or OAuth token in prompts or logs.

GW02 — Drive recording export/import

The primary direction is service recording → user-selected Google Drive destination.

User chooses the recording.

User chooses the destination folder.

The connector uploads the exact immutable recording revision.

Store the resulting Drive file ID and hash association.

No automatic sharing or public-link creation.

A Drive-origin recording may also be imported as an explicit source artifact.

Drive upload is a user-authorized external write, not an implicit side effect of starting a recording.

GW03 — Gmail professor context

Read only user-selected professor threads or explicitly configured course-related messages.

Extract source-linked announcement/date candidates.

Do not scan or ingest the entire inbox as a default.

Preserve original message IDs, timestamps and source hashes.

A Gmail message is evidence of what the sender wrote, not proof that its content is a confirmed LMS announcement.

GW04 — Professor email drafts

Create Gmail drafts.

Bind each draft to its exact body hash and recipient.

Permit edit, discard and regenerate.

No messages.send operation is exposed to the agent.

User reviews and sends independently.

The minimum practical Gmail draft scope may be broader than draft creation alone at the OAuth-token level. The action gateway therefore exposes draft operations only and never supplies a send capability. This residual OAuth-scope distinction must remain explicit.

GW05 — Google Calendar registration

Map validated CalendarCandidate records to Google Calendar events.

Stable event key and idempotency key prevent duplicates.

User enables Calendar sync.

First synchronization shows the exact proposed event mapping.

Subsequent unambiguous updates may follow the enabled sync setting.

Conflicting dates or uncertain cancellations remain proposals.

Cancellation updates the corresponding event state; no broad calendar deletion.

Verify the event on the user's phone through Google Calendar synchronization.

GW06 — Workspace integration proof

Demonstrate:

Recording upload to Drive.

Selected Gmail thread readback.

Professor email draft creation.

Google Calendar event creation.

Phone-side event visibility.

Revocation and cross-tenant rejection.

6.2 Humanizer — independent line

The humanizer must remain a separate processing stage.

It does not replace study-page-builder, notice-digest or the assignment-draft generator.

Input: an existing user-visible draft and an optional approved speech-style profile.

Output: a new immutable HumanizedDraft revision with:

Original draft hash.

New draft hash.

Transformation version.

Applied style-profile revision.

Meaning-preservation report.

Unresolved claims.

User acceptance/rejection.

The humanizer may improve natural phrasing, transitions, clarity, sentence rhythm and consistency of register.

It may not:

Invent personal experiences.

Add unsupported factual claims.

Remove required citations or qualifications.

Change deadlines or course facts.

Present an AI-generated draft as independently human-authored.

Circumvent academic integrity requirements or detection systems.

The user's final authorship and submission responsibility remains unchanged.

6.3 User speech-style analysis

The analysis component is the input side of the humanizer, but is independently versioned.

Analysis inputs:

User-authored text explicitly selected for analysis.

User-owned speech transcripts where the user has opted in.

User corrections to generated drafts.

Extracted characteristics:

Formality and honorific level.

Sentence-length distribution.

Preferred sentence endings.

Common connectors and transitions.

Typical hedging and emphasis.

Lexical preferences.

Paragraph organization.

Differences between conversational and formal writing.

The component must not infer personality, mental health, emotion, identity or biometric voice characteristics.

The output is a proposed SpeechStyleProfile, with examples supporting each feature.

Consent lifecycle:

User opts in.

Analysis produces a candidate profile.

User previews, edits or rejects it.

An approved profile revision is published to the Neural Wiki.

Humanizer may use that exact profile revision.

User can revoke, reset or delete it.

The profile is a derived preference artifact, not a permanent psychological claim.

6.4 Recording and live transcript product

The site supports laptop and phone recording.

The capture workflow is:

consent → microphone acquisition → recording session → chunk upload → server storage → MAI transcription → rolling transcript → final stitch → study workflow

Required artifacts:

RecordingSession

RecordingChunk

TranscriptFragment

Transcript

RecordingCompletionReceipt

The server stores the original recording and chunk manifest. Transcript fragments remain derived artifacts.

The user can correct the transcript, but corrections never overwrite the raw STT result.

6.5 Expansion units
Unit	Version	Predecessors	Output
GW01	v0.12.0	BK01, BA01	Google OAuth connection and scoped token lifecycle
GW02	v0.12.0	GW01, U40	Drive recording export/import
GW03	v0.12.0	GW01, U43	Selected Gmail professor-context reader
GW04	v0.12.0	GW01, GW03	Gmail draft creation and exact-draft readback
GW05	v0.12.0	GW01, U44	Google Calendar event synchronization
GW06	v0.12.0	GW02–GW05	Workspace integration proof
HZ01	v0.13.0	U49, MY01	Humanizer contract and semantic-preservation tests
HZ02	v0.13.0	HZ01, VS02	Independent humanizer engine
HZ03	v0.13.0	HZ02, GW04, U49	Study-page and professor-email integration
VS01	v0.13.0	VX04, MY01	Speech-style evidence extraction
VS02	v0.13.0	VS01	User-reviewable versioned style profile
VX01–VX07	v0.13.0	Existing dependencies retained and rescoped	Server recording and rolling MAI transcript
IG00–IG04	v0.13.0	As specified in §2.8	INORI source and assessment

The four v0.5.0 MVP-gate work items are not converted into roadmap units. Their instrumentation requirements are specified in §7.

7. Live-verification instrumentation
7.1 Comparison contract

The baseline is the actual manual workflow, not a synthetic approximation.

Run A: owner account.
Run B: contributor account.

Each comparison must lock the same:

Course and week.

Notice, including title and posted time.

Recording file and duration.

Relevant source revision/hash.

If the inputs differ, the comparison is invalid and must be labelled accordingly.

7.2 Product receipts

The product must emit four connected receipt families.

A. StageReceipt

runId

tenantPseudonym

stageId

startedAt

completedAt

elapsedMs

activeMs

waitingMs

inputRevisionRefs

outputRevisionRefs

releaseId

pluginVersion

outcome

B. InterventionReceipt

Intervention type.

Timestamp.

Reason.

User action required.

Whether the action succeeded.

Whether it was repeated.

Associated takeover/approval/re-auth record.

Intervention types include:

Login takeover.

Reauthentication.

Manual upload.

Transcript correction.

Draft revision.

Approval.

Retry.

Recovery from an uncertain result.

C. CostReceipt

Provider and model.

Request ID.

Input/output usage where applicable.

Audio duration where applicable.

Reserved amount.

Settled amount.

Pricing profile revision.

Counter settlement reference.

Unknown/unsettled state.

D. OutcomeReceipt

Input hashes.

Output hashes.

Completeness.

Missing items.

Source attribution.

Integrity checks.

Server progress readback.

Calendar event readback.

User feedback.

7.3 Baseline metrics preserved

The existing protocol records:

Stage	Existing baseline evidence
Login	One mandatory user click to complete smartID takeover
Media acquisition	Repeated manual Commons content-ID checks or Drive sharing
Transcription	$1.21 historical Drive batch; MAI $0.10/hour; measured 600-second settlement of $0.016694
Study page	Multi-session study-page-builder process; 23-unit Utopia example
Calendar	Five manually registered final-exam events
RSI	No existing automatic propose/evaluate/promote loop

These are historical observations, not new measurements. Every comparison records its own real timings and settled cost.

7.4 RSI verification hooks

Each live task must record:

Whether a Wiki/memory proposal occurred.

Its original proposed content.

Whether the user chose Keep, Edit-and-keep, Not now or Don't remember.

Evidence count and distinct run count.

Whether explicit feedback exists.

Candidate and active revision.

Provisional-use outcomes.

Promotion or rollback reason.

A proposal that never occurs is recorded as no_proposal, not left blank.

A promotion without three verified examples, at least two runs and one relevant explicit feedback item is a failure.

7.5 Convenience and improvement

Capture:

End-to-end elapsed time.

Active user time.

Number of user interventions.

Number of repeated actions.

Number of missing or incorrect outputs.

Settled costs.

Failure visibility.

User-noted friction or surprise.

The product must not claim improvement solely because a model response arrived faster. Missing content, additional manual corrections and failed actions count against the result.

7.6 MVP-gate placement

These hooks belong to the v0.5.0 owner live-slice work item and the existing U61 replacement/integration work.

They are not additional roadmap units. The site integration and deployment step 2 remain separate gate work items.

8. RSI — SIM, CRSI, Dream-RSI and self-improving harnesses
8.1 Baseline retained

PER_USER_RSI_ADDENDUM.md remains authoritative for:

Three verified examples from at least two runs.

One explicit feedback item.

Matched-input baseline/candidate evaluation.

Provisional activation.

Three successful ordinary uses before promotion.

Immediate suspension/rollback on a verified regression.

One shared Neural Wiki authority.

The $5/day ceiling and the existing RSI evaluation limits.

The existing round-2 correction also remains in force: per-user Python tool artifacts and their associated skill documents are refinable within the approved surface. Shared trusted code, browser computer authority, protected fixtures, credentials, permissions, model/provider pins, caps and AGENTS.md remain excluded.

8.2 SIM / CRSI

Disposition: ADOPT.

The paper Self-Improvement Memory Enables Continual Recursive Self-Improvement (arXiv 2611.18856) introduces SIM for the harness optimizer, not the task-solving policy.

Its central design contribution is to group edits by recurring harness problem and retain:

Rationale.

Predicted outcome.

Observed outcome.

Evaluation context.

Subsequent attempts and revisions.

The paper reports improvement over harness-only continuation in its experiments, including a mean +2.36-point difference across ten paired coding continuations. That result is not an LMS-BOT performance prediction.

LMS-BOT should adopt the data structure, not copy the numerical claim.

SIM record

SelfImprovementMemoryEntry:

problemGroupId

problemDescription

editId

candidateBundleHash

baseBundleHash

changedComponent

rationale

predictedOutcome

observedOutcome

evaluationContext

fixtureRevision

policyModelId

policyModelRevision

retrievalProfileRevision

tenantScope

sampleCount

paidRequestCount

accountedCost

decision

rejectionReason

supersedes

Problem groups should represent recurring operational failures, such as:

Missing evidence coverage.

Excessive context.

Repeated unnecessary browser interaction.

Poor transcript alignment.

Incorrect style adaptation.

Failed recovery.

The history belongs in the existing Neural Wiki tuning namespace, not a second RSI database.

8.3 Dream-RSI

Disposition: ADAPT.

Dream-RSI constructs a replay simulator from accumulated discovery history and evaluates candidate exploration policies off-policy before online redeployment, leaving the underlying agent weights unchanged.

LMS-BOT has a suitable analogue:

The task-receipt replay environment.

Inputs include:

Previous source snapshots.

Collection results.

Recording/transcript artifacts.

Task transitions.

User interventions.

Failure and recovery receipts.

Candidate and baseline tuning overlays.

The simulator replays the same task state transitions using recorded observations and deterministic broker fixtures.

Candidate overlays are evaluated against that fixed history without:

Reauthenticating LMS accounts.

Repeating attendance actions.

Sending emails.

Writing Calendar events.

Repeating Drive uploads.

Performing live school mutations.

For candidate Python tools, the replay environment uses recorded broker responses and simulated external effects.

Important limitation: replay covers observed state transitions, not the entire real university environment. An unobserved browser state, new LMS response or external-world effect cannot be declared successfully simulated. Mark such cases out_of_support or unknown.

Dream-RSI's exploration-policy idea is useful for tuning task selection, retrieval choices and bounded tool strategies. It is not a license to explore live student accounts in the background.

8.4 Cross-model and cross-benchmark continuation

CRSI identifies the problem of carrying useful improvement history across policy-model and benchmark changes.

LMS-BOT should preserve evaluation context so a historical improvement is not assumed to transfer automatically.

If the generation model, Decider pin, retrieval profile or protected fixture revision changes:

Preserve the old SIM record.

Reclassify its compatibility.

Use the rationale to propose a candidate.

Re-run matched evaluation under the new context.

Do not reuse the old promotion receipt as proof of current performance.

8.5 Self-improving harness defenses

Disposition: ADOPT all three defenses.

The paper Harnesses That Improve Themselves: A Unifying Framework for Self-Improving Agent Harnesses (arXiv 2611.22299) identifies four editable runtime components and a diagnose → propose → validate → deploy loop.

Its three safety defenses map directly onto LMS-BOT's current promotion risks.

Risk	Existing weakness to address	New control
Prompt bloat	Repeated lessons and style rules can accumulate without improving performance.	Component-level token budgets, deduplication, bounded lesson retrieval and regression tests for context size.
Benchmark gaming	Candidate tuning may overfit the visible replay examples.	Protected held-out fixtures, hidden evaluation labels, negative cases and external live-use readback.
Evaluator tampering	A refinable tool or skill could alter its own grading logic or fixtures.	Evaluator code, rubric, fixtures and scoring registry remain release-pinned and outside the candidate bundle.

Additional controls:

Modular edits rather than full-harness replacement.

Candidate/base bundle hashes.

Exact model and environment revision pins.

Independent evaluator receipts.

Immutable rejected-candidate history.

No automatic shared-manual changes.

No authority expansion.

The existing evaluator and promotion rules remain trusted code. The candidate may not redefine what counts as success.

8.6 RSI budget and promotion

No numerical ceiling changes.

Limit	Maximum
Evaluations per user/day	2
Paid requests per evaluation	8
Cost per evaluation	US$0.25
Shared daily ceiling	US$5/user/day

The limits are cumulative and shared with ordinary generation, Decider, embeddings, STT and voice transcription.

The promotion path remains:

evidence accumulation → candidate → matched evaluation → eligible → provisional → 3 ordinary successful uses → promoted

A failed, unknown or out-of-support replay does not count as a successful example.

The SIM record improves continuity and diagnosis. It does not weaken the original promotion threshold.

9. New unit ledger and sequencing
v0.5.0 — MVP live gate

No new roadmap units. Instrument the four existing gate work items:

Site integration.

Deployment step 2.

Owner/contributor live slice.

U61 replacement/integration work.

v0.7.0 — BAZE profile

BK05.1: model-card sampling.

BK05.2: versioned account pricing profile.

BK06: re-scope product adapter and admission; add BK05.2 predecessor.

v0.10.0 — RAG

RAG-03: execute the exact Qwen synthetic conformance probe.

Keep BAZE embedding capability outside the primary Qwen blocker.

v0.12.0 — Google Workspace

GW01–GW06 as specified in §6.5.

v0.13.0 — Voice, humanizer and INORI

IG00–IG04.

VX01–VX07, rescoped to recording and MAI transcription.

VX08 closed as a duplicate/conditional GPT-Live caption path.

HZ01–HZ03.

VS01–VS02.

v1.0.0 — Formal verification

Update the existing FM obligations to cover:

Grade computation versus declaration.

Grade-policy intersection.

Recording consent and chunk lifecycle.

Gmail draft-only authority.

Calendar/Drive action idempotency.

RSI evaluator immutability.

Candidate replay non-expansion.

SIM record provenance and promotion binding.

No new proof is claimed by this design.

10. Explicit blanks and remaining source requirements
Item	Status	Exact remaining evidence
INORI taxonomy	Content inspected; LMS-BOT snapshot missing	IG00 must land the source-bound INORI_GRADE_SOURCE.md
D-grade computation	Provisional in upstream source	____ — chair-approved operational threshold for D
B-grade semantics	Provisional interpolation	Preserve the source's computed B result and provisional label; any stronger interpretation requires source authority
Generic non-core skill scoring	LMS-BOT adaptation proposed	Validate the generalized scene/binding/closure mapping against actual generated skills
RAG Qwen 1,024 dimensions	Not measured	Execute the approved synthetic probe and retain settled receipt
BAZE arithmetic semantics	Pricing mechanism established	____ — exact multiplier/rounding order for conversion and fee fields
BAZE model catalog	Profile not yet built	Exact model-card samples and catalog revision
BAZE embedding support	Not established	____ — embedding capability, model, usage and payer contract
GPT-Live maximum exposure	No safe pre-creation bound found	Paid path remains closed; reopening requires a new primary-source billing guarantee
MAI rolling update latency	Not measured	Actual per-chunk completion and display latency
Google OAuth scopes and app registration	Not yet verified in product	Actual registered consent configuration and per-user connection readback
Gmail draft-only enforcement	Design specified	Broker action registry and OAuth-token residual capability readback
Humanizer semantic fidelity	Not measured	Matched original/rewrite fixtures and user review
Speech-style profile utility	Not measured	User-confirmed examples and correction feedback
RSI replay coverage	Design specified	First measured comparison of replay predictions against subsequent ordinary task outcomes
11. Acceptance conditions for Round 3

Round 3 design is ready for implementation when the following are reflected in the repository and roadmap:

INORI source content is preserved with provenance, and grades cannot outrun measured evidence.

B/D provisional status is visible; no D threshold is invented.

GPT-Live paid session creation remains disabled.

VX uses the existing MAI route and shared accounting.

The RAG synthetic probe is executable without further design decisions.

BK05 uses the measured daily-FX credit model, not the workshop formula.

Google Workspace actions have explicit user and tenant boundaries.

Professor email remains draft-only.

Humanizer is a separate stage.

Speech-style analysis is consent-based and user-controlled.

Site recording is stored server-side and produces rolling transcript updates.

Live verification emits comparable receipts for both real accounts.

SIM history is problem-grouped and evaluation-context-bound.

Replay cannot perform live external effects.

Prompt bloat, benchmark gaming and evaluator tampering are covered by trusted controls.

The US$5 daily ceiling and RSI evaluation limits remain unchanged.

Final design judgment: Round 3 should not turn LMS-BOT into a continuously speaking agent or an unrestricted self-modifying system. It should turn the existing LMS workflow into a measurable, personally adaptive workspace: one that records, retrieves, drafts, synchronizes, learns from verified outcomes and improves its own bounded methods without acquiring new authority from that improvement.

12. Additional RSI disposition — S8(a)

One further distinction is important for the research program.

From AGI to ASI — ADAPT as a strategic taxonomy, not an implementation mandate.

The report identifies three relevant recursive-improvement pathways:

Pathway	LMS-BOT interpretation	Disposition
Genotypic	Changing foundation-model weights	REJECT for current scope
Memetic	Improving reusable methods, skills, memory and harness policies	ADOPT
Sociogenic	Improving how multiple agents coordinate and accumulate collective capability	ADAPT, limited to coordination and evidence sharing within existing authorization boundaries

The current LMS-BOT RSI is primarily memetic RSI: it improves how a fixed model uses its tools, context, skills and evidence.

The multi-agent workflow offers a limited sociogenic dimension, but one user's private optimization must not become another user's training data.

The distinction matters because an improvement in harness quality is not equivalent to an improvement in model weights or general intelligence. The product should report the actual layer that improved.

Source: Google DeepMind, From AGI to ASI, arXiv 2606.12683.

13. Research references

The three RSI papers support different parts of the design rather than one interchangeable RSI mechanism:

- SIM/CRSI: structured improvement history and continuity across model/benchmark changes.
- Dream-RSI: off-policy evaluation using accumulated discovery history as a replay simulator.
- Self-improving harness framework: modular evolution, validation and protection against prompt bloat, benchmark gaming and evaluator tampering.

The technical conformance references are the Qwen3-Embedding-8B model card, OpenRouter embedding API, and OpenAI GPT-Live-1.1 pricing and model documentation.

Implementation boundary: this commission produces the design delta. IG00, the RAG-03 probe, BK05 pricing-profile construction, the revised VX contracts and the expansion units still require implementation, tests and readback. No roadmap state has been changed by this response.
