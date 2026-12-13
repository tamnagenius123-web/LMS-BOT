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

`POST /api/student/connect` verifies submitted material before preparing durable identity or storing credentials. Without a cookie, the request generates `app:<128 random bits>` as both tenant and user; an unsuccessful verification does not persist that owner. The submitted school login never selects another application's storage. An existing app connection accepts reauthentication only for its stored school login. The cookie contains that opaque shard hint plus 256 random bits; only its SHA-256 digest is stored. Altering the hint changes the complete digest and cannot select an existing session.

Identity and Secret object names hash the internal tenant, and both objects independently check their actual namespace identity and persist the exact tenant/user binding. They extend the Workers `DurableObject` class and are exported as `UserIdentityDO` and `UserSecretDO`. The `be01-identity-secret-v1` migration adds only these SQLite classes. No resource is created by this change.

- Identity owns app sessions, immutable session grants, revocation tombstones and connection epochs.
- Secret reuses the existing encrypted credential vault and connection/provider stores. Its public RPC surface returns state and validation results, never passwords, session jars or decryption material. Opaque student authorities receive only the wrapping key, not deployment provider keys; existing explicitly provisioned private provider connections remain readable.
- Runtime retains its existing logical tenant/user partitioning, task records, audit and admission transaction. For opaque app sessions, it holds only a derived immutable admission grant; public app-session reads go to Identity. A revoked digest cannot be granted again.
- Knowledge and R2 ownership remain unchanged. No existing school-derived data is copied into a new opaque application owner.

`GET /api/student/connection` reads the owner's durable connection state. Unavailable, rejected or interactive school verification returns its outcome in the immediate response without storing the submitted credential or issuing a session; an unauthenticated status reload is unconnected. A failed retry preserves the previously verified connection and session. A successful verifier grants the same `(tenantId, userId, read-source)` contract already consumed by overview, browser and memory routes; memory additionally requires the existing per-session verification receipt. The source-driven live verifier remains unbound.

## Revocation and concurrency

After successful verification, each connection attempt atomically rechecks the source session and gets its own Identity epoch. Legacy Runtime-backed connections use the same source-session and generation guard without moving their data. Secret records the epoch before accepting credentials, and rejects late writes from earlier attempts. Identity rejects final session publication from an earlier epoch. Two overlapping verified attempts cannot reuse an already rotated source session. A collection result records the generation it actually read; a delayed response cannot mark a replacement connection committed.

If persistence fails after preparation, cleanup uses that attempt's captured epoch to revoke its sessions and credential independently. It cannot revoke a newer connection. A session write whose response fails is also cancelled before any cookie is returned. Preparation failures never invoke unscoped cleanup. The verified handoff is fail-closed, not a cross-object transaction that restores the old connection after every storage failure; complete authority unavailability can also prevent immediate cleanup. `student-connection-lifecycle.test.ts` exercises these boundaries with synthetic outcomes and injected storage faults, including reconstruction and concurrent retries.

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

After a submission with unavailable verification or a required school action, the connection panel shows the next manual retry without claiming the submitted credential was saved. It clears the password and preserves the school's additional-authentication instructions. Only successful verification stores credentials, issues a session and enables collection. A still-authenticated owner who reads a previously pending connection can disconnect it. An unauthenticated retry cannot recover an earlier owner from a typed school ID.

The client recognizes only the exact HTTP/error pairs `401/sign_in_required`, `403/verification_required` and `409/identity_mapping_required`, and offers the corresponding sign-in, verification or existing-account recovery action. Unknown errors remain unavailable. Passwords are cleared on submission, cancel and disconnect; no recovery action replays credentials. Requests reject redirects.

Passive status reads preserve cookies even when a previous session is invalid: a delayed response must not delete a newer connection made in another tab. An explicit connect with an invalid cookie still returns `401/sign_in_required` and clears that cookie; the recovery panel then asks the student to enter credentials again. This extra explicit entry is intentional: passwords are not replayed automatically. Authority storage failure, a missing session reader or an unavailable authority namespace returns 503 without deleting an existing valid-format cookie, so an outage cannot silently detach the student from their owner. Verification refusals still return 403 and uncertain legacy mapping still returns 409.

`student-connection-recovery.test.ts` uses reconstructed SQLite authorities for explicit invalid-cookie recovery, delayed status reads across reconnection, transient read failures and same-owner verification. `web-student-connect.test.ts` covers the displayed recovery actions and password clearing. The explicit browser scenario uses the actual built HTML and gateway with synthetic credentials, a synthetic verifier and local SQLite authorities; all browser requests are intercepted at a synthetic origin:

```sh
node apps/web/build.mjs
NODE_PATH=$(npm root -g) node --import tsx tests/student-connection-chromium.mjs
```

The browser runner uses an existing Playwright installation and optionally `LMS_CHROMIUM_BIN` for a system Chromium. Its verification success demonstrates the integration contract, not a live school adapter.

On 2026-11-30, unauthenticated public GET readback returned 200 for `/health`, `/` and `/api/student/connection` at the official gateway URL. The HTML revision was `355567c7bc2997678c941e00985cc9a224a82e2b0bf0ab8fb1107427537877ea`, matching the recorded #565 deployment in [DEPLOY_PREP §9.9](../deploy/DEPLOY_PREP.md). These observations do not establish that the newer connection, notebook or search code is deployed. No credentials were submitted in this readback.

## First collection and stored outcomes

The normal collect button sends no course IDs, school dates or source locations. The gateway builds the private `/internal/student-collection` envelope from the verified session's exact owner, original session digest and connection generation. The collector's named `STUDENT_COLLECTION_AUTHORITY.current` RPC exposes only a validity result; it receives no Identity/Secret namespace access. The built gateway exports that entrypoint, and the collector configuration declares its service binding for a future release.

Before reading a timetable, the collector acquires an owner-scoped CAS execution lease and admits `student-collection.prepare` through the existing action gateway. A trusted authenticated school source must return the current term's timetable capture and observed mappings. The real `TimetableStore.sync` publishes both heads; collection pins the exact timetable and binding revisions. Missing source/configuration, empty enrollment or unresolved mappings leaves an explicit waiting reason. Browser-provided course data is never used to fill these gaps.

The real `lms-watch.fanout` action uses an R2-backed `PersistentCollectionStore` and persistent `ObjectAudit`. Each owner's raw items, snapshots, seen ledger, request budget and checkpoints have a separate namespace, including legacy users sharing a tenant. Raw publication first records a durable intent, reconciles the Vault head, and finalizes the seen ledger by CAS. After interruption, recovery reads actual stored refs; it never invents a completed scan or an observed original. A failed preparation retains the previous interrupted round so repeated outages cannot erase its recovery pointer.

Only a stored snapshot readback produces a successful receipt. The panel distinguishes complete, partial, awaiting school authentication, failed and unavailable attempts; course faults remain attached to the stored result. A later attempt failure retains and labels the previous stored result instead of presenting it as this attempt's success. Monotonic receipt sequences reject late results. Retry uses the same frozen targets and checkpoints; awaiting-auth courses resume only after a newer verified connection generation. Changed target sets are explicitly blocked rather than silently broadening an earlier round; a separately specified enrollment-change workflow is still required.

Authority and lease checks fence source reads, storage operations, publication retries, observation and final receipt. R2 writes and Identity revocation are not a cross-service transaction: an interrupted call can leave immutable historical bytes or an intent, and no atomic cancellation claim is made. A newer preparation cannot be overwritten by an old generation's publication retry, and a same-generation second request cannot start another capture while the first owns its lease.

`student-collection-integration.test.ts`, `student-collection-fencing.test.ts` and `student-collection-sync-fencing.test.ts` exercise the real HTTP, SQLite and persistent object-store path with synthetic school responses: initially empty storage, first sync, partial retry, reauthentication, restart, concurrent requests, interrupted recovery and audit/publication failures. `collection-store.test.ts`, `object-audit.test.ts`, `student-collection-authority.test.ts` and `student-collection-result.test.ts` cover their storage and RPC boundaries.

The explicit mobile acceptance uses a fresh Chromium context, the built student HTML, actual gateway/collector routes and initially empty persistent stores. Only verification, capture and school upstream responses are synthetic. It follows login → first collection → timetable → the selected course's notice title/body → course-note save → storage/auth reconstruction → reload and exact note readback:

```sh
node workers/gateway/build.mjs
node --import tsx tests/first-collection-student-journey.mjs
```

Use the same existing Playwright/`LMS_CHROMIUM_BIN` setup described above. The fixture's second course has a distinct notice so a cross-course lookup cannot satisfy the assertion accidentally.

The repository and recorded deployment still leave these operational dependencies open:

- The gateway calls `LMS_VERIFY ?? blockedLmsVerification`; no production school-verification adapter is composed.
- The new student endpoint composes R2 audit/collection storage from the existing `VAULT` binding, but its trusted `STUDENT_COLLECTION_SOURCE` (including current-term capture) is not backed by an observed production school adapter. BA11's school verification/timetable observation remains external.
- `COLLECTION_REQUEST_LIMIT` must be explicitly configured from an authorized school-read budget. No quota is guessed in `wrangler.toml`. The current academic term and exact mappings must be supplied by the trusted school source.
- The new gateway entrypoint and collector binding require a separate approved release and deployed readback. The deployment owner subsequently recorded the `6e1bd0c` gateway release in #779 after #764's `7ab7540` candidate. This collection work neither changes those releases nor calls the live service.

Updating the web bundle alone therefore cannot establish school authentication or populate real timetable/notice originals. Deployment and the designated account tester's real authentication/collection readback remain separate work. This synthetic product evidence does not complete BE01's deployed readback, BA11's school observation or BA12.1's original acceptance conditions, and adds no completed item to the original 223-item count.

## School-session refusal readback

Collection refusals may carry a validated `CollectionFault` independently of the previous stored receipt. An observed school-session expiry or an awaiting-auth resume refusal records `reauth_required`; application authority, lease, binding or audit failures do not imply school expiry. The gateway persists this attempt's fault through the existing generation-fenced connection port and conditions unreceipted failures on the receipt sequence seen at request start. A delayed failure therefore cannot replace a later successful round. The nullable fault column migrates existing records without discarding their receipt, and a verified reconnect or newer successful collection clears the old fault.

The student needs item and session chip consume that explicit signal and reopen the existing login form. Stored timetable courses remain visible: overview's legacy `reauth_required` union is reserved and is not produced from collection faults. No between-round school-session probe or new handoff capability is implied. Synthetic regression covers expiry before/during preparation, resume refusal, durable reconstruction and concurrent response ordering; real-school acceptance for #820 still depends on #814/#816 and the designated deployment/account owner.

## Collector service binding contract

The gateway's `COLLECTOR` binding selects `CollectorServiceEntrypoint`, exported by the collector's configured `src/worker-entry.ts`. The default HTTP entrypoint provides liveness only. The named service keeps the existing action and collection interfaces and requires the shared `StudentCollectionAuthority` contract for overview reads. No new credential store or resource is introduced.

The gateway derives overview authority from the request's verified session and current connection generation. The collector checks its existing validity port before and after storage access; the gateway checks the original authority again after reading the response. Missing dependencies remain unavailable, and withdrawn authority returns forbidden without returning student data. Overview, course notices, course notes and memory original reads use this request-bound adapter.

`collector-service-boundary.test.ts`, `collector-request-authority.test.ts` and `collector-overview-endpoint.test.ts` cover dispatch, owner isolation and withdrawal with synthetic authorities. The existing mobile first-collection and notice/notes acceptance scenarios cover normal students. Activating this contract requires a coordinated collector and gateway release with both named service bindings configured; this change performs no deployment or live account verification.

## Recent collected notices and assignments

`POST /api/student/inbox` reads the exact snapshot in the student's stored collection receipt. It returns at most sixteen candidate revisions per page, with a separate cursor tied to that round and the current course bindings. The comparison uses the receipt's `baselineRoundId` and the existing round diff; a retry does not turn a carried course's earlier items into new arrivals. Receipts without comparison metadata require a new collection rather than implying a first collection. The read performs no school request, publication, observation or collection-ledger recovery.

The existing course-original reader supplies personally observed current publications for the enrolled course. Notice and assignment headers are returned without body-based classification; the existing `course-notices` `read` action opens their exact bodies. Missing course results remain unknown. The v3 inbox and board tray share this read, label the first collection, and offer explicit continuation up to eight pages while preserving an unknown total when more pages or unresolved courses remain. Account changes discard the previous list and any open original.

`student-inbox.test.ts`, `student-inbox-snapshot.test.ts`, `student-inbox-final-fencing.test.ts` and `web-student-inbox.test.ts` cover the stored read and its consumers. The explicit offline acceptance is `node apps/web/build.mjs` followed by `node --import tsx tests/student-inbox-chromium.mjs`, using the existing Playwright setup. BE08 records this independent synthetic read-model scope. Issue #821's real-student readback still requires #814/#816 and a separate approved release; no original 223-item completion is claimed by adding this unit.
