# F1 — Account Access: Tasks

Conventions (all features): unit size target 150–350 changed lines, split before ~400; exact counts stay `________` until a diff exists (BUILD_DRAFT §3). Every PR carries `## Unit ID`, `## Blast radius`, and `## Verification` with actual red→green output and readback, plus a `decisions.tsv` row when code under `apps/`, `workers/`, or `packages/` changes (AGENTS.md; SPECKIT_PLAN constitution IX). Evidence types: **architect** (types/signatures first), **red** (failing case recorded), **green** (same case passing), **readback** (command against the real artifact + observed result).

## Demo-path units

### U18 — Credential/session vault
- **Input artifacts:** authenticated application tenant; separately supplied school credential fields; provider-key reference. (BUILD_DRAFT §4 U18)
- **Paths:** `packages/vault/src/credentials.ts`; gateway SecretDO wrapper in `workers/gateway/`.
- **Expected output:** SecretDO is the sole ciphertext authority for credentials and later session jars; callers receive opaque references, never plaintext. Collector stores handles and validity observations only. Replacing/removing a credential invalidates dependent sessions. No key-rotation framework.
- **Evidence:** architect — reference/handle types in `packages/contracts/` first; red — cross-tenant access attempt and invalid-input case fail visibly; green — same cases pass with denial/rejection and no secret values in logs; readback — store synthetic credentials, retrieve through the allowed operation, confirm stored data is ciphertext and a second synthetic user cannot access it.
- **Blast radius / ledger:** consumers are U19 and every later session consumer; `decisions.tsv` row required (code under `packages/`).
- **Est. changed lines:** `________` (target 150–350).
- **Completion predicate:** the readback above passes on the built artifact, and a log/repo scan finds no credential material.

### U19 — Session-first login and minimum takeover
- **Input artifacts:** U18 references; the actual LMS/Canvas/u-Saint service being accessed.
- **Paths:** `workers/collector/src/session.ts`; minimum gateway/web takeover bridge (`workers/gateway/`, `apps/web/`).
- **Expected output:** reuse an encrypted service-specific session; probe it; request takeover if absent/expired. Entry via the LMS main-page integrated-login link with the configured student number (never vault email autofill). Canvas's additional login kept distinct. Submit stall/renderer death treated as unknown outcome; control handed to the user; no automatic repeat clicks. Only the U20/U21 behavior necessary to enter the demo is included.
- **Evidence:** architect — session-state and fault types (`reauth_required`, `source_required`) first; red — expired-session fixture silently returning empty content (must not happen); green — expiry surfaces `reauth_required`, takeover resumes after an authenticated probe; readback — after takeover, a verified read-only authenticated page succeeds in that same user's session.
- **Blast radius / ledger:** consumers are all collection units (F2–F5); `decisions.tsv` row required.
- **Est. changed lines:** `________` (target 150–350; BUILD_DRAFT names the likely split U19.1 handle/probe state → U19.2 takeover + verified continuation if the diff exceeds the limit).
- **Completion predicate:** the readback succeeds, and the failure fixtures for stall/unknown-outcome show no automatic repeat submit.

## Feature tasks beyond the demo path

### F1-T1 — Full session backlog (U20/U21 scope)
- **Input artifacts:** U19's minimum entry behavior.
- **Paths:** `workers/collector/src/session.ts` (extension).
- **Expected output:** the complete U20/U21 session behaviors that U19 deliberately did not require (per PRODUCTION_PLAN's full ledger; BUILD_DRAFT §4 U19 note).
- **Evidence:** architect/red/green/readback as above, scoped to the added behaviors.
- **Blast radius / ledger:** session consumers; `decisions.tsv` row required.
- **Est. changed lines:** `________`.
- **Completion predicate:** `________` — to be fixed when the U20/U21 cards are pulled from the production ledger; not part of the demo path and not blocking it.

### F1-T2 — Live selector/probe recovery
- **Input artifacts:** observed login pages from the owner's established workflow path (grok's real-browser lane owns live observation).
- **Paths:** `config/`-level observed-route data (locator per DESIGN §2 layout, adapted to repo layout in the implementing PR); fixtures under `tests/`.
- **Expected output:** the `________` blanks in spec.md (literal selectors, positive success probe) replaced by observed values with sanitized fixtures; until then they stay blank and dependent automation stays at fixture level.
- **Evidence:** readback — each filled value cites the observation it came from; no value is promoted from a familiar Canvas default.
- **Blast radius / ledger:** U19 behavior; `decisions.tsv` row required if code changes.
- **Est. changed lines:** `________`.
- **Completion predicate:** each formerly blank field either holds an observed value with a fixture, or is explicitly carried forward as still blank.
