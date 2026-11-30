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
