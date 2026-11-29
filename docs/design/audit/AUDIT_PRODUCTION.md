# AUDIT — PRODUCTION_PLAN.md (GPT-6 Pro)

Audited against: `SPEC_DRAFT_v2.md` (esp. §6 decisions, §8), `reference/WORKROOM_CI_PROCEDURE.md` §4 (pstack checklist). Document not edited.

## Verdict

Structurally the strongest possible fidelity to the workroom pstack model — units, lanes, dependency order, and per-unit evidence all present and mostly undistorted.
The plan's one systemic failure is posture: it is a **production foundation** (its own status line says so) and never adopts the owner's demo-first decision (spec §6-0); a demo is reachable only at U61 of 63 units.
The CI-driven roadmap graph (spec §6-7) is entirely absent, as expected — supplement point pinpointed below.
No Tier system, no inter-agent PASS gate, no human-approval merge gate: merge governance is compliant.
Evidence and release machinery are substantially thicker than the workroom reference and demo needs — 10 CUT/COMPRESS items listed.

## 1. PSTACK fidelity

### Compliant (5)

1. **Verifiable units, size discipline** (§5, §5.1): 71 logical work boundaries, each one observable boundary with a "Decisive proof/readback" column. Target 150–350 changed lines; a projected >400-line unit must split into named children at behavior boundaries (`U38.1/U38.2` pattern); §5.1 mandates pre-execution slicing of broad units (U03, U04, U08, U54) with per-child line counts still required. Atomic generated lockfiles get a disclosed-exception rule (own mechanical unit, actual count + reason in decisions.tsv, never claimed as ≤400 compliance) — this matches the reference's honesty stance.
2. **Dependency order explicit** (§4, §5): every unit row names predecessors; §4 gives the rationale for the order (CI bootstrap → source reconciliation → feasibility spikes → contracts → durable state → provenance → live evidence → release). Non-numeric execution is called out (U33a depends on U44), and parent completion = all children complete.
3. **Lane split for parallel work** (§3): four concurrent seats — A design/integrator (contracts, scheduler, CI, release), B acquisition (credentials, SSU, attendance), C model/media (providers, routing, STT), D knowledge/product (storage, calendar, graph, study UI) — each with primary paths. Hot files have exactly one writer (A owns contracts, lockfiles, migration numbering, the plugin-registry generator, Worker bindings), implementing `separate-before-serializing-shared-state`. Muse is explicitly not a fifth seat.
4. **Per-unit evidence covers all six reference steps** (§6 table): architect (types/signatures/module placement before implementation, no duplicate contracts), tdd (red→green), prove-it-works (exercise the boundary, reread persisted effects), blast-radius (PR section naming producers, callers/consumers, failure exposure, covering tests), show-me-your-work (decisions.tsv row in its exact existing columns 시각·결정·이유·주체·근거), sequence-verifiable-units (one unit per commit, measured diff, typecheck preserved). Self-check default matches the reference: typecheck + `test:affected` + readback, with ALL/SELECTED/SMOKE semantics deferred to CI_PLAN.
5. **N/A and anti-gaming rules** (§6): documentation-only units may record "N/A: no runtime behavior changes"; §6 builder acceptance is explicitly "a handoff-quality criterion, **not an inter-agent PASS condition**"; under `fix-root-causes` a failed boundary test must change the design/implementation, not the assertion.

### Distortions / gaps (4)

1. **Evidence apparatus exceeds the reference upward.** The workroom requires red/green outputs + readback in an evidence bundle. The plan requires, per unit: `docs/evidence/<unit>/manifest.json` (source/base/tested SHA, tool versions, changed-line count, requirement IDs, test IDs, selection label, sanitized logs, **readback hashes**) plus adjacent `architecture.md`, `red.log`, `green.log`, `readback.json`, and for tdd a **pre-fix tree/test-patch hash**. Across 71+ units (more after §5.1 slicing) this is a second bookkeeping system next to the PR + decisions.tsv the reference already mandates. Distortion by addition.
2. **Unit-card ceremony not in the reference.** Before coding, the builder must add a 12-field card to `tasks.md` (unit_id, requirement IDs, predecessors, input revision/hash or fixture, output paths, exported signatures, excluded changes, planned proof entrypoint, expected red condition, readback target, size estimate, unresolved blanks). The reference asks for types/signatures first (PR body or post) — not a 12-field pre-registration per unit.
3. **≤400-line rule has no stated enforcement point in this document.** Sizing is a plan-level target/split rule; the plan never says whether `policy` fails an oversized PR or the rule is advisory. (May live in CI_PLAN — unverified here; if it lives nowhere, the reference's "단위 ≤ ~400줄" is unenforced.)
4. **`in-your-own-words` added as a gated evidence step** (§6, first row, merged with architect). Not in the workroom checklist; it comes from the owner's standing working instructions, so it is a legitimate addition — flagged only so the deviation from the reference checklist is visible, not silent.

Nothing from the reference checklist is *missing*: all six steps, the N/A-with-reason rule, and the affected-tests default are present.

## 2. Roadmap graph — supplement point

**Present state: absent.** There is no roadmap data file, no unit-state model, no CI-event-driven state transition, no computed "ready" set, no claim mechanism, no unit-ID-in-PR rule, and no graph regeneration (bot or otherwise). The plan contains the raw ingredients in static form:

- §5 ledger = nodes (units) + edges (predecessor column), but as a prose table, not machine-readable data.
- §1.1 free zone "pick any unit whose predecessor receipts and required sources exist" = a manual, honor-system analogue of ready-claiming.
- §6 manifests = per-unit completion receipts, but no state field and no transitions.

**Supplement attaches at §5, as a new §5.2 "Roadmap graph"** (immediately after §5.1), defining:

- The roadmap data file (e.g. `roadmap/units.json` or generation from the §5 ledger): one record per unit — `unit_id`, predecessors, lane, state.
- State machine driven by CI events: `unclaimed → claimed → pr_open → ci_running → merged`, plus `blocked_source`/`blocked_authorization` (already defined in §2) as non-CI states set manually in the data file.
- **Ready** = all predecessors in `merged` state and unit unclaimed; an agent claiming a ready unit is the division-of-labor act (this mechanizes the §1.1 free zone).
- PR-must-carry-unit-ID rule (the link that makes CI events addressable to nodes).
- Graph view regenerated by a bot commit on each merge; bot commits carry `[skip ci]` to prevent regeneration loops.

Secondary hooks: §3 needs one line making lane ownership subordinate to claims (a claimed unit's files are owned by the claimant for that unit, consistent with the existing "explicit output assignment temporarily overrides primary-path defaults" rule), and §6's manifest should record the unit's terminal state so the graph and the evidence ledger cannot drift apart.

## 3. Decision compliance

- **Merge on CI green only**: compliant. §1 [Said] restates "`ci` + `policy` alone govern merging"; no approval review, no PASS line, no branch-protection condition appears anywhere in the flow.
- **No Tier system**: compliant. No Tier D/L, no path-based tier computation, no tier declarations. (Spec §8 explicitly abolished tiers; the plan does not smuggle them back.)
- **Never-block-on-the-human**: substantially compliant. §2: a unit with a missing input records `blocked_source`/`blocked_authorization`, names the exact blank, and "yields its seat to another ready unit"; §1.1: "reuse that authorization rather than asking again"; §5: "Reversible decomposition needs no owner permission"; §7 resolves the three §6-2 open items as reasoned design defaults with recorded revision triggers instead of owner questions.
  - *Soft flag 1* — U62/U63 wait on deployment, spending, and live-session authorization, and §4 requires "separately authorized" deployed readbacks. These are exactly the owner-gated categories (deploy, spend, secrets) the workroom rule itself exempts, and synthetic work is explicitly unblocked meanwhile — compliant by the rule's own terms, but they sit on the critical path's tail, so the *release* (not the build) is human-gated.
  - *Soft flag 2* — U51/§7 bind study-page publication to a user-confirmed reviewed version. This is a product-level gate taken from the spec's own inferred workflow (spec §3), not a builder blocker — noted, not a violation.
- **Demo-first posture (spec §6-0): NOT REFLECTED — the plan's main compliance gap.** The document calls itself a "proposed production foundation," optimizes for production correctness (fencing, retention gates, recovery replay, exact-SHA release), and never mentions the demo-first decision or scopes anything down for it. The only demo unit, U61 (complete F1–F5 synthetic demo), depends on U33a, U34, U45, U48, U51, U52–U54 and transitively on nearly the whole ledger, and is itself gated behind U60 (tenant/privacy/recovery replay). There is no demo cut: no subset of units is identified as "the demo path," and no point before U61 at which a presentable end-to-end slice exists. A builder following this plan faithfully reaches the competition demo last, after production hardening the owner explicitly scoped out.

## 4. Thickness — CUT / COMPRESS list

1. **§6 evidence manifest apparatus** — per-unit `manifest.json` + `architecture.md` + `red.log` + `green.log` + `readback.json`, readback hashes, sanitized-log retention. COMPRESS to the workroom level: PR body (blast radius, red→green output) + decisions.tsv row + readback note. The manifest duplicates what PR + CI already record.
2. **§5 unit card (12 mandatory fields before coding)** — COMPRESS to unit_id, predecessors, output paths, proof entrypoint, size estimate. Signatures belong to the architect step's output, not a pre-registration form.
3. **U55a named-image registry / retention gate + U56 cold-restart release verification** — production release engineering (immutable release-to-key image mapping, retention blocking, cold-restart version readback). COMPRESS to one release unit: packaging + deploy script + version readback.
4. **U60 tenant/privacy/recovery replay as a standalone gate before the demo** — full cross-user/interruption replay suite. For demo scope, FOLD the isolation spot-checks into U61's synthetic demo or drop; do not let it gate the demo.
5. **U62 + U63 two-stage authorized live smoke → exact-SHA production release** — beyond a competition demo. CUT U63 from this plan; keep U62 as an optional post-demo item.
6. **§5.1 parent-receipt formalism** — parent completes only when every child's receipt exists, downstream references "expand to all completed children." KEEP the slicing mandate; COMPRESS the receipt mechanics to the §5 predecessor column.
7. **U00 / §2 source-recovery machinery** — `sources.lock.json`, per-file "exact behavior still unverified" columns, redaction/provenance reconciliation. KEEP the blanks discipline (missing original = blank, never a plausible default); COMPRESS the lock-file apparatus to the §2 table itself.
8. **§1 constitution restatement + §7 acceptance restatement** — §1's 10-row principle table re-derives SPECKIT_PLAN's constitution, and §7 re-litigates F1–F5 acceptance already fixed in the spec. COMPRESS §1 to a pointer plus production-specific deltas; §7 to cross-cutting deltas only.
9. **U57–U59 harness self-improvement trio** (component inventory, propose/probe/compose loop, lesson accumulation) — legitimate Harness^2 reflection, but not on any demo path. DEFER post-demo; three units and their evidence load come off the critical ledger.
10. **§3 runtime-state formalism** — UserRuntimeDO owning checkpoints + budget reservations + leases + outbox, separate refresh/mutation resource leases, fencing per tenant/run, in a *production plan*. This is DESIGN-level detail restated at plan thickness. COMPRESS to the ownership one-liners; the mechanisms belong in DESIGN.md only.

## Counts

- pstack: 5 compliant areas, 4 distortions/gaps (2 of them thickness-by-addition, 1 enforcement unstated, 1 benign addition), 0 missing reference steps.
- Roadmap graph: 0 mechanisms present; supplement point = new §5.2, with hooks in §3 and §6.
- Decision compliance: 0 violations of CI-only merge / no-tier / no-PASS; 2 soft flags (owner-gated release tail; spec-sanctioned publication gate); 1 major posture gap (demo-first absent).
- Thickness: 10 CUT/COMPRESS items (§§1, 2, 3, 5, 5.1, 6; U00, U55a, U56, U57–U59, U60, U62, U63).
