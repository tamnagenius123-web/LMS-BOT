# F1 — Account Access (계정 보관과 접속)

- **Directory:** `.specify/specs/001-account-access/`
- **Status:** specification only. Nothing in this directory claims implementation or live verification.
- **Primary sources:** `docs/spec/SPEC_DRAFT_v2.md` §1 item 1, §4 F1, §5, §6 decisions 0/2/8/9, §6-1; `docs/design/DESIGN.md` §2.4, §6.1–§6.3, §11; `docs/design/ORIGINALS_FIELDS.md` §1, §9.
- **Labels:** Said = explicit owner statement/decision; Implied = necessary consequence of supplied context; Inferred = estimate, with its basis and the condition that would overturn it.

## Requirements

| ID | Requirement | Source | Label | Observable result | Negative case |
|---|---|---|---|---|---|
| F1-R1 | The user's account information is stored encrypted in a vault; the agent connects directly to the LMS and to u-Saint with it. | SPEC §1.1; §4 F1 | Said | A stored credential is retrievable only as ciphertext plus an opaque reference; a read-only authenticated page loads for both services. | Plaintext credential appears in code, logs, prompts, or commits → fail. |
| F1-R2 | Login goes only through the LMS main page's '통합 로그인' (integrated login) link. The SSO gateway direct path is banned (repeated measured auth failures, 2026-10-05). | ORIGINALS_FIELDS §1 (owner instruction in `~/AGENTS.md`) | Said | Login plan names the main-page link route only. | Any flow that opens the SSO gateway direct path → fail. |
| F1-R3 | The login ID is the student number. The vault-stored username in email form is not the login ID and must be replaced in the ID field. | ORIGINALS_FIELDS §1 (owner-confirmed 2026-11-08) | Said | The login process fills the ID field with the configured student number. | A login attempt that submits the email-form value as the ID → fail. |
| F1-R4 | When automated login submission stalls, the agent requests user takeover, detects verified completion, and resumes from the interruption point. | SPEC §4 F1; DESIGN §6.3 | Said | A stalled login produces a takeover request; after takeover, an authenticated probe succeeds and the paused run resumes. | The agent reports "logged in" from a UI message alone, without an authenticated probe → fail. |
| F1-R5 | A login submit's outcome is unknown every time (renderer death / no navigation observed). The agent never repeat-clicks a submit automatically. | ORIGINALS_FIELDS §1 (measured 2026-10-14, 2026-11-08) | Said | At most one automated submit per detected expiry, then takeover or explicit retry. | A second automatic submit click → fail. |
| F1-R6 | Session expiry and login failure are surfaced to the user, never silent. An expired session visibly requests reconnection. | SPEC §4 F1; SPECKIT_PLAN §5 acceptance row 1 | Said | Expiry produces a visible `reauth_required` state and a user-facing notice (the notice surface is task U53). | A run that quietly returns empty results on an expired session → fail. |
| F1-R7 | Canvas (canvas.ssu.ac.kr) is a separate domain from the LMS mypage session and needs its own additional smartID login, performed by the user. | ORIGINALS_FIELDS §1 (measured) | Said | Canvas access requests its own login step instead of assuming the LMS session carries over. | Treating an unauthenticated Canvas response as course content → fail. |
| F1-R8 | One credential set is shared by LMS and u-Saint; sessions are kept separate per system. | SPEC §3 (inference table) | Inferred — basis: both systems sit behind the same integrated-login family. Overturned if u-Saint demands a separate credential or second factor; then split the design. | One stored credential, two distinct session records. | — |
| F1-R9 | Session cookies are stored and reused in preference to re-submitting the password. | SPEC §3 (inference table) | Inferred — basis: the owner named the session-cookie route in F2. Overturned if session lifetime is so short that re-login dominates; then re-review. | A second run reuses a probed-valid session without a password submission. | — |
| F1-R10 | The application identity is distinct from the SSU identity; every application session is bound to exactly one tenant, and one user's credentials/sessions are inaccessible to another user. | DESIGN §6.1, §11; SPECKIT_PLAN §5 row 1 | Implied | A synthetic second user cannot read or use the first user's credential reference or session. | Any cross-tenant read or session reuse → fail. |
| F1-R11 | Replacing or removing a credential invalidates its dependent sessions. | DESIGN §6.1; BUILD_DRAFT U18 | Implied | After replacement, the old session probe fails and a fresh login is required. | An old session surviving credential replacement → fail. |
| F1-R12 | Credentials, cookies, and keys pass only through the vault; the basic hygiene of never writing them into code or logs holds even at demo level. | SPEC §6 decision 0; AGENTS.md security rules | Said | Repository and log scans find no credential material. | Any committed or logged secret → fail. |
| F1-R13 | The audit log is a code guarantee, not a model judgment: every plugin/action execution passes one gate that writes an audit record **before** dispatch, and a refusal is recorded with its reason. Audit records are sanitized — they carry no credential, cookie, or key material. | SPEC §5 ("코드가 보장한다: … 감사 로그"); DESIGN §2.4, §5 (`UserRuntimeDO` sanitized audit events); BUILD_DRAFT §3 B02.3 | Implied — SPEC §5 is the spec's deterministic/probabilistic boundary, not a §1 owner statement; the write-before-dispatch mechanism is DESIGN §2.4's. | Each dispatched action has an audit record that precedes it; a denied action has a refusal record with its reason. | An action dispatched with no prior audit record, a refusal that leaves no record, or secret material in an audit record → fail. |

## Acceptance criteria (checkable)

1. Store synthetic credentials → read back: stored bytes are ciphertext; retrieval happens only through the allowed operation; a second synthetic user is denied. (F1-R1, F1-R10, F1-R12)
2. Trigger a simulated expired session → the user sees a reconnection request (`reauth_required`), and no silent empty result is produced. (F1-R6)
3. Complete a takeover → an authenticated read-only page succeeds in that same user's session before the run resumes. (F1-R4)
4. Replace a credential → its previous session no longer probes valid. (F1-R11)
5. The login plan/fixture references the main-page integrated-login route and the student-number ID rule; no SSO-gateway route exists anywhere in the feature's artifacts. (F1-R2, F1-R3)
6. One allowed action and one refused action through the gateway: the allowed action's audit record exists before its dispatch, and the refusal is recorded with its reason. (F1-R13; BUILD_DRAFT §3 B02.3)

## Scope

- **In:** credential storage and retrieval boundary, session lifecycle (store, probe, expire, refresh-by-takeover), login routing rules, failure surfacing (including the connection/status surface), and the action gateway's audit record (F1-R13 — defined here once because the gateway is this feature's mapped location; F2–F5 reference it and do not redefine it).
- **Out:** what the sessions are used for (F2 collection, F3 media), provider/API keys for models (DESIGN §7; consumed by F3–F5), any submission of anything to SSU systems (no submission capability exists — DESIGN §6.4).

## Source gaps (visible blanks)

| Gap | Value | Blocks |
|---|---|---|
| Literal CSS/DOM selectors for the integrated-login link, ID/password fields, login button | `________` | Live login automation beyond the route rule (F1-R2's route is known; its selectors are not) |
| Positive smartID success probe (element/URL pattern proving completed login) | `________` | Automated completion detection; until recovered, completion is proven by an authenticated page probe after takeover |
| smartID interaction expiry / browser-idle limit | `________` | Any timeout configuration; the observed 15 s non-response is an observation, not a setting, and is not promoted to one |
| Per-operation cookie/API route matrix | `________` | Shared with F2; session use per operation stays observation-backed |

## Free zones

- Exact auth library for the application session (DESIGN §6.1 leaves it open), internal session-record field layout, and probe scheduling — reversible choices, decided in plan.md with reasons.
