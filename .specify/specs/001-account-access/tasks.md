# F1 — Account Access: Tasks

Conventions (all features): unit size target 150–350 changed lines, split before ~400; exact counts stay `________` until a diff exists (BUILD_DRAFT §3). Every PR carries `## Unit ID`, `## Blast radius`, and `## Verification` with actual red→green output and readback, plus a `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes (AGENTS.md; SPECKIT_PLAN constitution IX). Evidence types: **architect** (types/signatures first), **red** (failing case recorded), **green** (same case passing), **readback** (command against the real artifact + observed result).

Field conventions (all features):

- **Unit IDs** are the PRODUCTION_PLAN §5 ledger IDs (SPECKIT_PLAN §6 step 3: tasks derive from PRODUCTION_PLAN). A local `F<n>-T<m>` ID survives only as an alias for existing cross-references, or where the ledger has no unit for the work (stated on the card).
- **Predecessors:** for demo-path units the BUILD_DRAFT §3–§4 chain governs ("unchanged dependencies in the long production ledger do not re-expand the approved demo subset" — BUILD_DRAFT §5); the PRODUCTION_PLAN §5 ledger predecessors are listed beside it. For units beyond the demo path the ledger column is the predecessor list. `Source` means the recovered original the unit needs (PRODUCTION_PLAN §5).
- **Command:** no test runner or package manifest exists yet, so per SPECKIT_PLAN §3.1 each card records `command: ________` and `status: not-yet-defined` rather than placeholder success text. The planned proof entrypoint follows the PRODUCTION_PLAN §5 naming rule `tests/<suite>/<unit>.test.ts` (`contracts` by default, `replay` for U34); it is a planned output, not an existing file, and the builder may rename it if the card records the replacement. Normal verification is typecheck + `test:affected` + readback (PRODUCTION_PLAN §6).
- **Paths:** the ledger's `src/workers/...` paths belong to the superseded seven-Worker layout; the repository layout governs (SPECKIT_PLAN §3; BUILD_DRAFT §2, §5). Where BUILD_DRAFT names the repo file it is given as exact. Otherwise the card quotes the ledger path, names the governing repo folder, and marks a filename carried over from the ledger as a mapping the unit card may replace (PRODUCTION_PLAN §5 free zone).

## Demo-path units

### U18 — Credential/session vault
- **Predecessors:** demo path — B02 children (B02.2 contracts, B02.3 gateway/audit, B02.4 storage) (BUILD_DRAFT §3–§4); full ledger — U10 (PRODUCTION_PLAN §5).
- **Input artifacts:** authenticated application tenant; separately supplied school credential fields; provider-key reference. (BUILD_DRAFT §4 U18)
- **Paths:** `packages/vault/src/credentials.ts`; gateway SecretDO wrapper in `workers/gateway/`.
- **Expected output:** SecretDO is the sole ciphertext authority for credentials and later session jars; callers receive opaque references, never plaintext. Collector stores handles and validity observations only. Replacing/removing a credential invalidates dependent sessions. No key-rotation framework.
- **Evidence:** architect — reference/handle types in `packages/contracts/` first; red — cross-tenant access attempt and invalid-input case fail visibly; green — same cases pass with denial/rejection and no secret values in logs; readback — store synthetic credentials, retrieve through the allowed operation, confirm stored data is ciphertext and a second synthetic user cannot access it.
- **Blast radius / ledger:** consumers are U19 and every later session consumer; `decisions.tsv` row required (code under `packages/`).
- **Est. changed lines:** `________` (target 150–350).
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U18.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** the readback above passes on the built artifact, and a log/repo scan finds no credential material.

### U19 — Session-first login and minimum takeover
- **Predecessors:** demo path — U18 (BUILD_DRAFT §3–§4); full ledger — U18 (PRODUCTION_PLAN §5).
- **Input artifacts:** U18 references; the actual LMS/Canvas/u-Saint service being accessed.
- **Paths:** `workers/collector/src/session.ts`; minimum gateway/web takeover bridge (`workers/gateway/`, `apps/web/`).
- **Expected output:** reuse an encrypted service-specific session; probe it; request takeover if absent/expired. Entry via the LMS main-page integrated-login link with the configured student number (never vault email autofill). Canvas's additional login kept distinct. Submit stall/renderer death treated as unknown outcome; control handed to the user; no automatic repeat clicks. Only the U20/U21 behavior necessary to enter the demo is included.
- **Evidence:** architect — session-state and fault types (`reauth_required`, `source_required`) first; red — expired-session fixture silently returning empty content (must not happen); green — expiry surfaces `reauth_required`, takeover resumes after an authenticated probe; readback — after takeover, a verified read-only authenticated page succeeds in that same user's session.
- **Blast radius / ledger:** consumers are all collection units (F2–F5); `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350; BUILD_DRAFT names the likely split U19.1 handle/probe state → U19.2 takeover + verified continuation if the diff exceeds the limit).
- **U19.2 synthetic acceptance:** Run `node --import tsx --test --test-name-pattern U19.2 tests/collection.test.ts tests/sessions.test.ts`. An expired session pauses collection. An automatic retry performs no read. A peer's valid handle and a same-user handle still on the login page both fail to resume. After simulated human login, the collector reads and stores the expected private fixture body through that user's renewed Canvas session.
- **Interrupted login:** The second case holds one admitted synthetic login attempt open, then loses its completion write. Redelivering the same request during and after the interruption produces one dispatch in total. The school response and renderer are synthetic; the session store, Canvas adapter, collector, action gateway and SQLite audit execute locally.
- **Completion predicate:** the readback succeeds, and the failure fixtures for stall/unknown-outcome show no automatic repeat submit.

## Feature tasks beyond the demo path

### U20 — Measured unified-login driver (alias: F1-T1, login half)
- **Predecessors:** U19, Source (PRODUCTION_PLAN §5) — the Source input is F1-T2's observation below.
- **Input artifacts:** U19's minimum entry behavior; the observed login route.
- **Paths:** `config/ssu/observed-routes.json` (source-derived route allowlist — PRODUCTION_PLAN §5; DESIGN §2); ledger `src/workers/ssu/login-plan.ts` → repo folder `workers/collector/` (filename `login-plan.ts` is a mapping).
- **Expected output:** the full login plan U19 deliberately did not require (BUILD_DRAFT §4 U19): the LMS main-page integrated-login route only, the student-number ID rule, at most one automated submit per detected expiry, and a route allowlist derived from observation. Literal selectors stay `________` and return `source_required` until F1-T2 fills them.
- **Evidence:** architect — login-plan and allowlist types first; red — the SSO-gateway direct route accepted by the allowlist, or the email-form value submitted as the ID (must not happen); green — the plan resolves only the main-page route with the student number; readback — the observed login route matches the source-derived fixture (PRODUCTION_PLAN §5 U20).
- **Blast radius / ledger:** U19 and every session consumer; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U20.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** the observed login route matches the source-derived fixture, and both red cases are rejected (PRODUCTION_PLAN §5 U20; F1-R2, F1-R3, F1-R5).

### U21 — smartID takeover bridge (alias: F1-T1, takeover half)
- **Predecessors:** U14, U20 (PRODUCTION_PLAN §5).
- **Input artifacts:** a run paused in `waiting_user` with its durable references; U20's login plan.
- **Paths:** ledger `src/workers/web/takeover.ts`, `src/runtime/takeover.ts` → repo folders `apps/web/` + `workers/gateway/` (bridge, as in U19) and `packages/core/src/runtime/` (filenames are mappings).
- **Expected output:** the complete takeover bridge beyond U19's minimum: the takeover interaction is bound to the exact paused job; completion is proven by an authenticated probe, never by a UI message; a container death during takeover invalidates the old bridge and visibly issues a new interaction while the paused run and its references are retained (DESIGN §6.3).
- **Evidence:** architect — takeover/interrupt binding types first; red — a UI "finished" message alone resuming the run, or a completion resuming a different job (must not happen); green — an authenticated probe resumes the paused run; readback — verified authenticated completion resumes the exact paused job (PRODUCTION_PLAN §5 U21).
- **Blast radius / ledger:** consumers are U32, U53 and every paused collection run; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U21.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** verified authenticated completion resumes the exact paused job, and neither red case can resume a run (PRODUCTION_PLAN §5 U21; F1-R4).

### F1-T2 — Live selector/probe recovery (no ledger unit: this is U20's `Source` prerequisite)
- **Predecessors:** none in the ledger; it feeds U20. Live observation is assigned to Grok's real-browser lane (BUILD_DRAFT §1, §5).
- **Input artifacts:** observed login pages from the owner's established workflow path.
- **Paths:** `config/ssu/observed-routes.json` (PRODUCTION_PLAN §5; DESIGN §2); sanitized fixtures under `tests/` (exact fixture path `________`).
- **Expected output:** the `________` blanks in spec.md (literal selectors, positive success probe) replaced by observed values with sanitized fixtures; until then they stay blank and dependent automation stays at fixture level. The owner's account identifiers are never published.
- **Evidence:** readback — each filled value cites the observation it came from; no value is promoted from a familiar Canvas default.
- **Blast radius / ledger:** U19/U20 behavior; `decisions.tsv` row required if code changes.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` (an observation task; N/A for red/green — it changes data, not behavior).
- **Completion predicate:** each formerly blank field either holds an observed value with a fixture, or is explicitly carried forward as still blank.

### U53 — Connection / takeover / status UI
- **Predecessors:** U10b, U21, U26, U33 (PRODUCTION_PLAN §5). U10b's passkey sessions are not part of the demo slice (BUILD_DRAFT §0); the ledger predecessor is listed as written.
- **Input artifacts:** session states (`session_valid`, `reauth_required`, `waiting_user`, `source_required`), run states (`partial`, `waiting_budget`) and `AttendanceStatus`, surfaced by the gateway "as they are" (DESIGN §2.4).
- **Paths:** ledger `src/workers/web/ui/{connections,status}.tsx` → repo folder `apps/web/` (the Claude-owned connection/takeover/status surfaces — BUILD_DRAFT §2; filenames are mappings).
- **Expected output:** the user-facing notice F1-R6 requires: an expired session shows a reconnection request the user can act on; takeover requests, partial collection results and budget waits are shown as such, each with its next action.
- **Evidence:** architect — view data types first; red — an expired session rendered as an empty or normal state (must not happen); green — the `reauth_required` fixture shows the reconnection request; readback — expiry, partial results and budget waits remain actionable (PRODUCTION_PLAN §5 U53).
- **Blast radius / ledger:** web surface; consumers are F1-R6, F2's `partial` rounds, F3-R11's course-status placement and F3-R15's `waiting_budget`; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Command:** `command: ________` · `status: not-yet-defined` — planned proof entrypoint `tests/contracts/U53.test.ts` (planned, not existing); readback command `________`.
- **Completion predicate:** each of the three states (expiry, partial result, budget wait) renders with its action in a fixture, and the red case cannot render.
