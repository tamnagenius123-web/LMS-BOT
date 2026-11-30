---
type: Requirements
title: "FM07 — proof-to-build requirements"
description: "Requirement and integration-point registration for FM07: traceability between formal claims, their checked models, implementation conformance evidence and build verification."
tags: [formal, requirements]
x-lms-profile: "1"
x-lms-id: lms.design.fm07-proof-to-build
x-lms-status: draft
---
# FM07 — Proof-to-build requirements

**Unit:** FM07 — requirement and integration-point registration only
**Baseline:** `c62bb350ace59b11604e89eba9a6013966250cab`
**Scope:** Requirements and traceability only; no executable verification in this unit.

## 1. Purpose

Establish traceability between formal claims, their checked models, implementation conformance evidence, and build verification. A successful model check must not be represented as proof of product implementation.

The Round 5 design defines the requirements in [ROUND5_DELTA.md](astra-round5-original/ROUND5_DELTA.md) §§2.2, 2.3, 2.4, 2.6, 2.7 and 2.8, with the corresponding audit in [AUDIT.md](astra-round5-original/AUDIT.md) §3.

FM07 registers these requirements and their integration points. The mechanism belongs to the registered child units.

## 2. Existing integration points

| Surface | Repository location |
|---|---|
| Formal claim registry | [`formal/claims.json`](../../formal/claims.json) |
| Formal CI invocation | [`scripts/ci/formal.mjs`](../../scripts/ci/formal.mjs) |
| Budget conformance harness | [`tests/formal-conformance/budget.ts`](../../tests/formal-conformance/budget.ts) |
| Budget fixture inventory | [`tests/formal-conformance/budget-traces.json`](../../tests/formal-conformance/budget-traces.json) |

These are existing integration points, not new interfaces or merge conditions.

## 3. Evidence at the baseline

The baseline distinguishes mathematical model evidence from observed implementation conformance.

| Claim family | Model evidence | Implementation evidence |
|---|---|---|
| `governed_execution_preserves_exposure` | Model-checked | `observed-budget-subset-with-gaps` |
| `canonical_memory_consumption_safe`, `promotion_preserves_boundary` | Model-checked | TypeScript conformance NOT_RUN |
| `indexed_retrieval_refines_reference` | Deferred, optional | No implementation-proof claim |

The exposure example includes **11 expected fixture calls** and **two documented discrepancies**:

1. After settlement, a repeated caller attempt starts a new SQLite reservation because `PaidMeter.run` has no caller-provided attempt ID.
2. At a day boundary, the SQLite meter opens a new daily bucket while the Lean model retains the unresolved prior-day bound.

The current runner requires both agreements and listed differences to be present. The result covers synthetic sequential calls only, and does not check authorization, concurrent calls, redelivery, or arbitrary native-currency conversion. The existence of expected discrepancies does not establish that the implementation satisfies the stronger mathematical claim.

This section records the supplied baseline registry inspection. It does not report a new theorem execution, fixture replay, or CI run.

## 4. Child-unit requirements

The child decomposition was registered through [PR #382](https://github.com/tamnagenius123-web/LMS-BOT/pull/382).

| Unit | Responsibility | Required distinction |
|---|---|---|
| FM07.1 | Proof-to-build certificates | Bind exact claim, model, implementation and evidence revisions. |
| FM07.2 | CI drift and conformance | Detect stale or inconsistent evidence and retain documented discrepancies. |
| FM07.3 | Proof lag | Represent implementation changes whose corresponding formal evidence has not yet been refreshed. |

None of these child mechanisms is implemented or accepted by FM07.

Existing theorem execution assigned through [issue #59](https://github.com/tamnagenius123-web/LMS-BOT/issues/59) remains the responsibility of `dhkim0066`; this unit does not duplicate or replace that work.

## 5. Authority and completion boundary

- Evidence registration does not itself promote a claim.
- No owner promotion policy is defined or modified here.
- Promotion remains subject to the owner's C13 §8/B09 ruling.
- No additional merge gate, CI enforcement, or security policy is introduced.
- FM07 completion means the requirements and integration points are documented and traceable. It does not imply that FM07.1–FM07.3 are complete.

## 6. Acceptance and verification

Parent acceptance checks that the repository references resolve, the registry statuses and fixture counts match the pinned baseline, and the descendants remain separate. This is static source readback; a new Lean proof, replay, certificate, or executable verification was **not run**.
