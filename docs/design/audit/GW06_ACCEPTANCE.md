# GW06 consent and revocation integration evidence

Authority: [Round 3 original §6.1](../ASTRA_ROUND3_DELTA.md), including its GW06 demonstration list. Claim [#730](https://github.com/tamnagenius123-web/LMS-BOT/pull/730) reserves generation 1 for dhkim0066; the separately owned GW06.2 page is excluded. Decision 368 records this increment. Original completion conditions remain intact.

## Measured source and commands

Product commit `fcbd77013bd4f36ecb935cc73712955d933045c2`, based on `618eb6d010871464cadf8ef0c5295acc30cf590d`, was verified locally on Windows with Node **24.22.3**, the repository's minimum supported version:

- `pnpm typecheck`: passed.
- `pnpm test:affected --base 618eb6d010871464cadf8ef0c5295acc30cf590d`: **SELECTED 8/194** product suites, **65 passed, 0 failed, 0 skipped**.
- `node workers/gateway/build.mjs`: passed at `82c4c9440b4b71c9c55ff0ec137b04ddce4de830`; the later legacy-consent guard is package-only. This builds the existing application; it does not mount a Workspace flow.
- `python -B -m unittest discover -s ci/policy -p 'test_*.py' -v`: **8 passed**, with `PYTHONUTF8=1` on Windows. The initial non-UTF-8 run failed the exact-head bootstrap fixture; UTF-8 matches hosted Linux without changing CI.
- `python -B tools/okf/validate.py --root docs/design`: **0 errors, 0 warnings**, with the pinned PyYAML 6.0.3; 19 pre-existing unmigrated documents.
- `git diff --check`: passed.

Before the fixes, the two new Calendar boundary cases failed with missing rejection, and all nine initial authority race cases failed against the prior connection implementation. Independent review then reproduced an unfenced legacy-consent bypass; the tenth authority case failed before its fix. The same cases pass after the fixes. The two new four-service integration cases verify existing behavior together and are not described as new RED regressions. Initial race reproduction used Node 24.18.0; the final aggregate run above used 24.22.3.

## Original acceptance and observed boundaries

| Original condition | Observed evidence in this increment | Remaining boundary |
| --- | --- | --- |
| Scope-specific consent | Actual `WorkspaceConnectionService` and encrypted `ProviderCredentialVault`; Drive-only consent refuses Gmail read, drafts and Calendar before their external ports. | OAuth grants are synthetic; no registered Google app or student HTTP consent flow. |
| Recording upload | Actual `WorkspaceDriveService` preserves immutable revision, bytes, hash and selected folder association; reopens SQLite and replays without another upload. | External Drive is a synthetic port. |
| Selected Gmail thread | Actual `GmailProfessorContextReader` reads only selected IDs and retains message ID, timestamp, source hash and unconfirmed sender-statement status. | No actual mailbox read. |
| Professor draft | Actual `ProfessorDraftService` binds exact recipient, subject, body and thread, then checks the remote draft hash. | Synthetic draft creation; no message send. |
| Calendar registration | Actual `WorkspaceCalendarSyncService` requires first-sync approval, preserves the exact proposed mapping and reads back remote ID/content hash. | Synthetic remote response is not phone-side visibility. |
| Revocation | Local invalidation and envelope removal precede the remote revoke await. An owner-scoped durable epoch and credential-version checks reject stale consent and refresh success/failure. Reopened SQLite denies six fresh or remote operations. | Actual Google revocation is untested. Calls already holding a lease or dispatched to a provider are not cancelled by this increment. |
| Cross-tenant rejection | Peer user/tenant cannot consume the owner's consent or read stored links/drafts/settings. Calendar preview/sync reject an entire foreign source/digest batch before refresh, provider probing or approval-state changes. | Principal comes from trusted service construction; HTTP-session composition is not tested here. |

The integration suite is `tests/workspace-consent-integration.test.ts`; race and boundary regressions are `tests/workspace-revocation-races.test.ts` and `tests/workspace-calendar-tenant.test.ts`. They use real SQLite and production services with synthetic Google ports and an in-memory object store. The SQLite file is closed and reopened twice. No live student account, external connection, paid call, deployment or phone was used.

## Product availability remains open

At the measured source, Workspace services have no student OAuth/consent/revoke HTTP route and the standalone GW06.2 panel is not mounted in `student-live.ts`. This PR does not make the feature available on the deployed site. Student gateway composition, the separately owned page integration, real provider verification and phone-side event visibility remain required. **GW06 is not a whole-unit completion claim.** GitHub merge and deployment are separate events.

The existing GW06.1 orchestration, GW06.2 page, CI configuration and public connection contracts are unchanged. The new internal epoch table is created idempotently by the existing service constructor. Pending consent metadata without an authority epoch is refused before OAuth exchange and requires fresh consent, so a previously revoked legacy connection cannot be restored on upgrade.

## 2026-12-13 reclaim: status route and what live acceptance still needs

The orchestrator reclaimed GW06 and GW06.2 on 2026-12-13. This section adds to the evidence above. It does not rewrite it.

### Proven synthetically

| Item | Evidence | Command |
| --- | --- | --- |
| Four operations for one tenant; a revoked grant calls none of them (GW06.1) | `tests/workspace-proof.test.ts`, PR #435 | `node --import tsx --test tests/workspace-proof.test.ts` |
| Consent, local-first revocation, stale refresh/consent rejection, Calendar tenant guard | the suites listed above, PR #737 | `node --import tsx --test tests/workspace-revocation-races.test.ts tests/workspace-consent-integration.test.ts tests/workspace-calendar-tenant.test.ts` |
| Owner-scoped status route `GET/HEAD /api/student/workspace-proof`: `unavailable` without an OAuth app; `missing`, `revoked`, `synthetic` and `verified` come only from the recorded connection readback and receipts; foreign records refused; a late refresh after revoke stays `revoked` | `tests/student-workspace-route.test.ts` (6 tests, real `WorkspaceConnectionService` on SQLite), PR #924 | `node --import tsx --test tests/student-workspace-route.test.ts` |

Every Google grant in these tests is a synthetic fixture. No Google account, OAuth client, token or phone was used.

### Not proven, and why

The original GW06 acceptance needs a real Drive upload, a real read of a selected Gmail thread, a real professor draft (draft only, never sent), and a real Calendar event that shows up on the student's phone. None of these can be shown without a Google OAuth app that only the owner can create. Today the gateway has no `WORKSPACE_PROOF` binding, so the deployed route correctly answers `unavailable` (`oauth_app_not_configured`) for all four operations.

### What the owner must provide

1. **A Google Cloud project with an OAuth consent screen** in *Testing* mode. The test users must be the accounts used for acceptance. It needs exactly these scopes: `drive.file`, `gmail.readonly`, `gmail.compose` and `calendar.events` (`packages/contracts/src/workspace-connection.ts` `WORKSPACE_SCOPE_URIS`). `gmail.readonly` is a restricted scope. Testing mode with listed test users avoids Google verification for the acceptance run. Production use would need verification.
2. **An OAuth client of type "Web application"**, with the deployed gateway origin's callback URL as an authorized redirect URI. Agents will name the exact path in the consent-route PR.
3. **Client ID and client secret stored as Worker secrets** through the existing secret path (`wrangler secret put`), never in the repository, PR text or chat. Agents never see or handle the values.
4. **One test Google account** that is also signed in to Google Calendar on a phone, plus the owner's go-ahead to deploy for the acceptance run.

### Code that remains once those exist (agent work, not owner work)

- A real `GoogleOAuthPort` (token exchange, refresh and revoke against Google's endpoints) that reads the client config only from the secret binding.
- Student consent, callback and revoke HTTP routes over `WorkspaceConnectionService`.
- A `WORKSPACE_PROOF` port that records a `kind: "real"` receipt only when a provider call returned a Google resource id. The status route then reports `verified` with no change to the route.
- Phone visibility is checked by a person: the event appears in the phone's Calendar app. No test can claim it.

**GW06 is still not complete.** Until the four inputs above exist, the honest state is synthetic proof plus an `unavailable` live status.
