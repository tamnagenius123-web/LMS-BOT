---
type: Architecture
title: "BE01 application identity and durable authority integration"
description: "Implementation and acceptance evidence for opaque application identities, secret storage, and revocation fences."
tags: [gateway, identity, implementation]
x-lms-profile: "1"
x-lms-id: lms.design.be01-authority-integration
x-lms-status: draft
x-lms-relations:
  - {kind: implements, target: lms.design.architecture}
---

# BE01 application identity and durable authorities

This implements the remaining code path described in [ARCHITECTURE §2.3](ARCHITECTURE.md), [DESIGN application identity](DESIGN.md), and [Round 4 §5.1–5.2 and §7.2](astra-round4-original/ROUND4_DELTA.md). BE01.1 (#429), BE01.2 (#438), BA16 (#232), and BA17 (#254) remain valid earlier evidence. Their generic shells alone did not establish a student's application identity or provide Worker-runnable Identity/Secret authorities.

## Student path and ownership

`POST /api/student/connect` establishes an opaque application owner before sealing school credentials. Without a cookie, the server generates `app:<128 random bits>` as both tenant and user. The submitted school login never selects another application's storage. The cookie contains that opaque shard hint plus 256 random bits; only its SHA-256 digest is stored. Altering the hint changes the complete digest and cannot select an existing session.

Identity and Secret object names hash the internal tenant, and both objects independently check their actual namespace identity and persist the exact tenant/user binding. They extend the Workers `DurableObject` class and are exported as `UserIdentityDO` and `UserSecretDO`. The `be01-identity-secret-v1` migration adds only these SQLite classes. No resource is created by this change.

- Identity owns app sessions, immutable session grants, revocation tombstones and connection epochs.
- Secret reuses the existing encrypted credential vault and connection/provider stores. Its public RPC surface returns state and validation results, never passwords, session jars or decryption material. Opaque student authorities receive only the wrapping key, not deployment provider keys; existing explicitly provisioned private provider connections remain readable.
- Runtime retains its existing logical tenant/user partitioning, task records, audit and admission transaction. For opaque app sessions, it holds only a derived immutable admission grant; public app-session reads go to Identity. A revoked digest cannot be granted again.
- Knowledge and R2 ownership remain unchanged. No existing school-derived data is copied into a new opaque application owner.

`GET /api/student/connection` reads the owner's durable connection state. Unavailable or interactive school verification produces a progress-only session with no `read-source` capability. A successful verifier grants the same `(tenantId, userId, read-source)` contract already consumed by overview, browser and memory routes; memory additionally requires the existing per-session verification receipt. The source-driven live verifier remains unbound.

## Revocation and concurrency

Each connection attempt atomically rechecks the source session and gets its own Identity epoch. Legacy Runtime-backed connections use the same source-session and generation guard without moving their data. Secret records the epoch before accepting credentials, and rejects late writes or verification outcomes from earlier attempts. Identity rejects final session publication from an earlier epoch. Two overlapping attempts cannot capture the same current epoch or reuse an already rotated source session. A collection result records the generation it actually read; a delayed response cannot mark a replacement connection committed.

Disconnect first invalidates the Runtime admission grants and then closes Identity sessions and Secret credentials. Pending revocation is persisted so a failed Runtime RPC leaves app-session reads closed until a successful retry. Runtime rechecks the grant, exact task and committed audit inside the same SQLite transaction that inserts the pending job. Thus revocation between the HTTP session read and queue insertion cannot authorize a new job. Existing pending jobs and durable audit history remain evidence; disconnect does not claim to cancel an already executing browser operation.

The four BrowserAuthEnv ports are resolved individually; an explicitly injected denial is never replaced by a namespace fallback. Non-ping provider actions require a same-origin authenticated session, matching envelope owner, and the action's capability grant.

## Existing data

Previously verified legacy sessions retain their exact tenant/user tuple and existing Runtime-backed data. They are not silently migrated or duplicated. An old school-scoped session without verification is refused everywhere; reconnect clears that cookie with `sign_in_required`. A verified legacy school owner whose form names a different school identity receives `identity_mapping_required`. A fresh cookie does not recover old data merely by typing the same school ID. Account recovery or cross-device ownership linking requires separately established evidence.

## Acceptance evidence and limits

`gateway-authorities.test.ts` covers same-school-ID isolation, reconstruction, the request→audit→queue path, disconnect during admission, per-port overrides, and overlapping reconnects. `student-connection.test.ts` covers the complete connect/status/collect/disconnect flow, scoped timetable readback, legacy preservation and uncertain-mapping refusal. `user-identity.test.ts`, `user-secret.test.ts`, `session-fences.test.ts`, and `authority-runtime.test.ts` cover actual SQLite persistence, shard rejection, ciphertext, epoch/tombstone failures and Worker wrapper delegation. `gateway-provider-actions.test.ts` checks unauthenticated, cross-origin, forged-owner and capability-denied requests before provider invocation.

These are synthetic in-process storage/RPC tests and a real production bundle build, not Cloudflare deployment evidence. Round 4 §6's deployed four-class readback, real school-account source proof, live verification and paid-provider evidence are **not run** under this task's explicit exclusions. BE01's original item identity remains unchanged; implementation evidence must not erase those external acceptance gaps or replace BE01 with a new child card.

| Authority and BrowserAuthEnv port | Synthetic evidence | Remaining deployed evidence |
| --- | --- | --- |
| UserIdentityDO; APP_SESSIONS | `user-identity.test.ts`, `gateway-authorities.test.ts`: owner/shard checks, session reconstruction, revoked-session refusal | Persist and reconstruct the bound owner/session; reject another tenant and a revoked digest |
| UserSecretDO | `user-secret.test.ts`: encrypted storage reconstruction, shard/owner checks, generation and revocation fences | Persist encrypted credentials; read back only state; reject another tenant and stale writes |
| UserRuntimeDO; BROWSER_TASKS, BROWSER_ADMISSION, BROWSER_AUDIT | `user-runtime.test.ts`, `authority-runtime.test.ts`, `session-fences.test.ts`, `gateway-authorities.test.ts`: task/audit persistence and transactional admission | Read back a scoped task and committed audit; prove audit-before-queue and rejection after session revocation |
| UserKnowledgeDO | Existing `student-knowledge-runtime.test.ts` and #715's `student-notebooks.test.ts`, `student-notebook-search.test.ts`: selected originals, reconstruction and owner separation | Reconstruct each owner's selected originals and reject another owner's notebook with the same ID |

The integrated HTTP regressions distinguish initial unverified legacy sessions (401) from authority withdrawn during an already verified request (403). Both knowledge-backed search and the existing COURSE_RETRIEVAL path recheck the session after their last remote publication read. Live school/provider verification is a separate external gap from BE01's deployed synthetic readback.

## Student connection recovery and current deployment

The connection panel now offers verification retry, status refresh and disconnect while school verification is unavailable; collection is offered only after verification. Retrying keeps the existing application owner and rotates its session after verification. It does not recover another owner's data from a typed school ID. The panel explains the pending state without exposing internal adapter names. School rejection and additional-authentication reasons remain visible.

The client recognizes only the exact HTTP/error pairs `401/sign_in_required`, `403/verification_required` and `409/identity_mapping_required`, and offers the corresponding sign-in, verification or existing-account recovery action. Unknown errors remain unavailable. Passwords are cleared on submission, cancel and disconnect; no recovery action replays credentials. Requests reject redirects.

Passive status reads preserve cookies even when a previous session is invalid: a delayed response must not delete a newer connection made in another tab. An explicit connect with an invalid cookie still returns `401/sign_in_required` and clears that cookie; the recovery panel then asks the student to enter credentials again. This extra explicit entry is intentional: passwords are not replayed automatically. Authority storage failure, a missing session reader or an unavailable authority namespace returns 503 without deleting an existing valid-format cookie, so an outage cannot silently detach the student from their owner. Verification refusals still return 403 and uncertain legacy mapping still returns 409.

`student-connection-recovery.test.ts` uses reconstructed SQLite authorities for explicit invalid-cookie recovery, delayed status reads across reconnection, transient read failures and same-owner verification. `web-student-connect.test.ts` covers the displayed recovery actions and password clearing. The explicit browser scenario uses the actual built HTML and gateway with synthetic credentials, a synthetic verifier and local SQLite authorities; all browser requests are intercepted at a synthetic origin:

```sh
node apps/web/build.mjs
NODE_PATH=$(npm root -g) node --import tsx tests/student-connection-chromium.mjs
```

The browser runner uses an existing Playwright installation and optionally `LMS_CHROMIUM_BIN` for a system Chromium. Its verification success demonstrates the integration contract, not a live school adapter.

On 2026-11-30, unauthenticated public GET readback returned 200 for `/health`, `/` and `/api/student/connection` at the official gateway URL. The HTML revision was `355567c7bc2997678c941e00985cc9a224a82e2b0bf0ab8fb1107427537877ea`, matching the recorded #565 deployment in [DEPLOY_PREP §9.9](../deploy/DEPLOY_PREP.md). These observations do not establish that the newer connection, notebook or search code is deployed. No credentials were submitted in this readback.

The repository and recorded deployment still leave these operational dependencies open:

- The gateway calls `LMS_VERIFY ?? blockedLmsVerification`; no production school-verification adapter is composed.
- The collector service and R2 bindings are recorded, but its entrypoint maps only `VAULT` to `OBJECTS`. Action dispatch also requires `AUDIT` or `SQL`.
- Collection fan-out additionally requires `COLLECTION_SOURCE` (or `STUDENT_COLLECTION_SOURCE` with `OBJECTS`) and `COLLECTION_STORE`; these production ports are not composed by the current entrypoint/configuration.
- The current `collectorCollectPort` sends only `tenantId`/`userId` as fan-out input, while `isFanoutInput` requires a collection round including `roundId`, `day` and `targetCourses`. A separate collection integration must resolve the verified student's real bound course set and valid round before dispatch; it must not invent courses or treat this owner-only envelope as a completed collection.

Updating the web bundle alone therefore cannot establish school authentication or populate real timetable/notice originals. Deployment and the designated account tester's real authentication/collection readback remain separate work; this recovery change performs neither.
