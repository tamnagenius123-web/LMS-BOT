# F1 — Account Access: Plan

## Mapping onto the design

DESIGN names seven Workers (`lms-web`, `lms-orchestrator`, `lms-secrets`, `lms-ssu`, `lms-media`, `lms-knowledge`, `lms-models`); the repository layout governs (SPECKIT_PLAN §3, BUILD_DRAFT §5: the seven-Worker names are replaced by the five current folders). This feature maps as:

| DESIGN owner | Repo location | F1 responsibility |
|---|---|---|
| `lms-secrets` (UserSecretDO, sole ciphertext authority) | `packages/vault/` (ciphertext store) + the gateway's SecretDO wrapper in `workers/gateway/` | Credential and session-jar ciphertext; opaque references only outside |
| `lms-ssu` (login plans, session state/probes, opaque handles) | `workers/collector/` (`session.ts`) | Session-first access, probes, takeover coordination |
| `lms-web` (application identity/session) | `apps/web/` + `workers/gateway/` | Tenant-bound application session; takeover screen bridge |
| `lms-orchestrator` (admission, run states) | `workers/gateway/` | `waiting_user` / `reauth_required` run transitions; the orchestrator is the sole state-transition writer (DESIGN §5) |

## Contracts (defined once in `packages/contracts/`)

- Session/credential reference types: opaque credential reference, service-scoped session handle, validity observation — adopted in B02.2 as their first consumer (this feature) appears.
- Broker result shape (DESIGN §2.3): `{ok: true, value, receiptRef}` or `{ok: false, fault}` with fault codes `reauth_required`, `source_required`, `permission_denied`, `outcome_unknown`.
- Single action gateway (DESIGN §2.4): every action passes the manifest-permission check with a pre-dispatch audit record; tenant scope re-verified at the tool boundary.

## Entry / output states

- **Entry:** an application tenant exists (identity established before school credentials are accepted — DESIGN §6.1); credential fields supplied separately by the user through the vault path, never through chat or documents.
- **Output states:** `session_valid` (probe passed), `reauth_required` (expired/failed, user notified), `waiting_user` (takeover in progress, run paused with durable references), `source_required` (a needed selector/probe is still blank).
- **Run states touched:** `queued → running → waiting_user → queued` (resume), per DESIGN §5.

## Failure and recovery

| Failure | Behavior | Recovery |
|---|---|---|
| Session expired at probe | Visible `reauth_required`; no silent empty result | One automated login attempt per detected expiry (DESIGN §6.2 inferred bound), then takeover |
| Submit stalls / renderer dies | Outcome recorded as unknown; no repeat click | Takeover in the same server browser session; broker re-probes authenticated state before resume (DESIGN §6.3) |
| Wrong tenant / wrong reference | `permission_denied`, recorded in audit | None — denied by design |
| Credential replaced mid-session | Dependent sessions invalidated | Fresh login under the new credential |
| Container dies during takeover | Old bridge invalidated; paused run and durable references retained | New takeover interaction issued visibly |

## Decisions, reasons, disconfirmation

| Decision | Reason | Disconfirming evidence |
|---|---|---|
| Session-first, cookie-preferred access (F1-R9) | Owner named the session-cookie route; password submission is the measured-fragile path | Session lifetime observed too short to be useful → re-review per SPEC §3 |
| One shared credential, per-system sessions (F1-R8) | Both systems sit behind the integrated-login family | u-Saint requires separate credentials/MFA → split storage and login plans |
| Takeover completion proven by authenticated probe, not UI signal | The originals record only negative signals; a "finished" message is not authentication proof (DESIGN §6.3) | A recovered positive success probe from the originals replaces the probe step |

## Dependencies

- B02.1 (pinned workspace) and B02.3 (action gateway + audit) precede this feature's units; B02.2 supplies its contract types.
- F2–F5 all consume this feature's session handles; none re-implements login.
- Demo-path units: **U18** (vault) and **U19** (session-first login + minimum takeover) are demo units 1–2 of 14.
- Beyond the demo path (PRODUCTION_PLAN §5 ledger IDs): **U20** (measured unified-login driver; writes `config/ssu/observed-routes.json`), **U21** (smartID takeover bridge), **U53** (connection/takeover/status UI in `apps/web/` — the user-facing notice of F1-R6). U19 contains only the U20/U21 behavior needed to enter the demo (BUILD_DRAFT §4 U19).
- F1-R13's audit record is produced by the enabling unit B02.3 (action gate + committed audit/refusal — BUILD_DRAFT §3); no feature unit re-implements it.

## Readback plan

- U18 readback: synthetic credential round-trip (ciphertext at rest, allowed-operation retrieval, cross-user denial).
- U19 readback: after takeover, a verified read-only authenticated page succeeds in the same user's session; a UI "finished" message alone does not count.
- B02.3 readback (F1-R13): audit is written before dispatch; a refusal is recorded (BUILD_DRAFT §3).
- U20/U21/U53 readbacks are the PRODUCTION_PLAN §5 decisive proofs quoted on their task cards.
- Live selectors/probes remain `________` (see spec.md gaps); fixture-based acceptance counts for the demo while the blanks stay visible (SPECKIT_PLAN §5).
