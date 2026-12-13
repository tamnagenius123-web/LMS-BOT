---
x-lms-scope: excluded
---
# Audit — Astra Round 5 Research & Design Delta

- Audited: 2026-11-30 KST (audit lane, Muse)
- Source audited: `ROUND5_DELTA.md` (78,283 B, sha256 `c7981b10162ddb1708ed1975fd963749b82d02d656104a880e7bbc3ea808cc4b` — verified against the stated hash before audit)
- Conversation: the "LMS BOT Design Plan" ChatGPT session (design authority session)
- Commission: `~/workspace/lms-agent-service/astra-round5/` (CONTEXT_MAP.md, METAPROMPT_FINAL.md, SOURCES/)
- Audit method (house pattern): premise freshness against a self-fetched snapshot, file-level readback of every load-bearing claim, ID-collision sweep against the LIVE board, boundary sweep, identifier scan. Cross-reconciled against the Round 4 audit, the tracker commission answer + its audit, FM07 as landed (PR #183), the live `formal/claims.json`, the live `scripts/ci/formal.mjs`, BK10 as landed (PRs #128/#142/#243), the BK01 transcription split as landed (PR #253), and the C-1 decisions hybrid as landed.
- **Audit baseline (fetched by the auditor, 2026-11-30)**: repo main HEAD `e7a867ee3f09e9be5e3e2898830cd825958aa663`; board `units.json` **revision 107** — 163 units: **merged 80 · claimed 10 · unclaimed 64 · blocked_source 9**. Astra's declared checking basis was the packet's revision-93 snapshot, and §5.1/blank B14 say so explicitly.

## Verdict summary

| # | Section | Verdict |
|---|---|---|
| 1 | §0 Verdict summary + boundary confirmations | SOUND |
| 2 | §1 T0 — Task taxonomy + computable effort policy | SOUND (two wording notes) |
| 3 | §2 T1 — FM07 proof-to-build bridge | SOUND |
| 4 | §3 T2 — BK10 routing deepening | SOUND |
| 5 | §4 T3 — Purpose-built harness | CORRECT-IN-PART — design sound; §4.4's BA03.1 figure is stale |
| 6 | §5 Unit breakdown | CORRECT-IN-PART — all 13 labels free on the live board; predecessor chains dangle on the R4 landing lane's still-unregistered output; version placements inherit the unconfirmed ladder extension; the closing handoff claim is overstated for ER02 |
| 7 | §6 Deferral and dependency impact | SOUND |
| 8 | §7 Blanks B01–B25 + §7.1 non-blanks | SOUND |
| 9 | Boundary compliance | SOUND |
| 10 | Identifier scan | SOUND — 0 hits |

Totals: **SOUND 8 · CORRECT-IN-PART 2 · UNSOUND 0 · UNVERIFIABLE 0.**

**Headline findings**

1. **T0 delivers what Round 4 lacked.** All eleven task types carry the full contract (pipeline, connections, evidence, retry, human gate, observable completion), and the effort policy is genuinely computable: a closed-form function `L = min(4, max(0, B(t)+D+S+R+E+F))` over the owner's ladder, a complete adjustment table, five independently-evidenced hard-work criteria, the hard∧flash⇒Max rule with exclusion (no lower substitute), and deliberately asymmetric de-escalation. This cures the Round 4 audit's headline finding; the DESIGN §7.2 effort-table amendment that audit held can now proceed against a real policy.
2. **T1's three delegated FM07 questions are answered, and the one mechanism it adds is verified necessary.** Readback of the live `scripts/ci/formal.mjs` confirms it checks source/statement hashes, theorem identity (reviewer-selected propositions), toolchain pin, and implementation-path *existence* — but computes no digest over implementation contents. The certificate + implementationDigest mechanism (§2.2/§2.8c) is exactly the missing piece, not a reinvention. The claims migration table (§2.3) matches the live `formal/claims.json` entry for entry. The C13 §8 proof-class decision is left as owner blank B09, not decided.
3. **§4.4 repeats the Round 4 stale-figure pattern once.** "The measured BA03.1 case is 62 blocked descendants" — BA03.1 is **merged**; the tracker audit measured **83 transitive descendants, 58 still unmerged but unblocked**. 62 was the blocked count at packet time. The deferral ports themselves are fully compatible with the tracker answer (see check 5); only the figure needs a filing addendum.
4. **Registration is sequencing-bound, not collision-bound.** All 13 proposed labels (TX01, FM07.1–FM07.3, MR03–MR06, OR05–OR09) are free on the live board. But the Round 4 landing lane has registered **nothing yet** at the audit baseline — the OR/ER/MR/AR/IM families do not exist on the board — so ER02 (←OR01), MR06 (←IM01), and the whole OR05–OR09 chain (←OR01–OR04, MR01, MR02, AR01) cite predecessors that do not exist. Only the FM07.1–FM07.3 chain (v1.0.0, all external predecessors present) is registrable today without waiting on another lane or on the owner's still-open ladder-extension confirmation.

---

## 1. §0 — SOUND

- The verdict table (§0) maps one-to-one onto the body: T0 ADOPT / effort ADOPT WITH CHANGES / T1 ADOPT WITH CHANGES / T2a–d / T3 ADOPT — each verdict is what its section actually delivers (contrast Round 4, whose §8 rows asserted body content that did not exist).
- §0.1's separation (task graph cannot authorize; router cannot reserve; executor router cannot grant permissions) restates the governing separation exactly and is carried through §§1–4 without exception.
- §0.2's boundary confirmations verify against landed state, item by item: five Workers; Decider pin `perplexity/pplx-decider-v1.3` via OpenRouter; US$5/user/day reserve→settle with unknown outcomes retaining the bound; drafts-only; Lean v4.19.0 + dhkim0066; ci+policy merge rule; `decisions/rows/` write source with `decisions.tsv` as generated read-only index (verified landed — generator machinery on main, per the tracker audit's readback); BK10 as sole catalog; license rule; no framework dependency.
- §0.3's tracker deferral table is honest about what this commission does not own, and its fourth row correctly treats the ledger as already governed rather than open.

## 2. §1 T0 — SOUND (two wording notes)

**Taxonomy completeness — verified per type.** Each of T-01…T-11 carries all six commissioned fields:

| Type | Pipeline | Connections | Evidence | Retry | Human gate | Completion |
|---|---|---|---|---|---|---|
| T-01 Collection | ✓ | ✓ | ✓ | ✓ (per-page, same cursor) | ✓ (smartID takeover) | ✓ (all pages accounted, incl. failed) |
| T-02 Transcription | ✓ both sub-shapes | ✓ | ✓ | ✓ (failed chunks only) | ✓ (consent, correction) | ✓ (reconciled + readback) |
| T-03 Notice/calendar | ✓ | ✓ | ✓ | ✓ (idempotent writes) | ✓ (ambiguous dates, cancellations) | ✓ (event ID + readback) |
| T-04 Study-page | ✓ | ✓ | ✓ | ✓ (failed units only) | ✓ (publication) | ✓ (units + citations + format + progress) |
| T-05 Essay | ✓ | ✓ | ✓ | ✓ (isolated sources) | ✓ (thesis, final review) | ✓ (4–6pp, traceable claims) |
| T-06 Presentation | ✓ | ✓ | ✓ | ✓ (per-slide/asset) | ✓ (narrative, final) | ✓ (HTML reference + export readback) |
| T-07 Problem-set | ✓ | ✓ | ✓ | ✓ (notation vs math split) | ✓ (notation, final) | ✓ (consistency + notation conformance) |
| T-08 Spreadsheet | ✓ | ✓ | ✓ | ✓ (affected deps only) | ✓ (assumptions, final) | ✓ (formulas preserved, tolerance agreement) |
| T-09 Professor-email | ✓ | ✓ | ✓ | ✓ (draft-ID reconciliation) | ✓ (review + send) | ✓ (draft readback; no send capability) |
| T-10 Recording/rolling | ✓ | ✓ | ✓ | ✓ (uncommitted chunks) | ✓ (start/stop, correction) | ✓ (audio + manifest + transcript linked) |
| T-11 Live verification | ✓ | ✓ | ✓ | ✓ (invalid comparisons restart; failures stay in denominator) | ✓ (real accounts) | ✓ (timings, interventions, settled cost) |

- **Transcription sub-shapes honor the landed BK01 split (PR #253)**: lecture-stt pinned to the MAI/OpenRouter lecture profile with the stricter timestamp/diarization contract; general-transcription per-connection; §1.2 states in terms that general availability does not confer lecture-stt eligibility. §3.2 repeats the split correctly.
- **Attendance is an admission example, not a twelfth type** (§1.3): attendance-read/notify remain existing operations; attendance-execute is admitted only under U34's decided semantics — one opt-in per course/semester, quiet execution thereafter, renewed confirmation on disagreement or ambiguity. This matches owner decision (c) and the registered U33/U33a/U34 (all three verified present and unclaimed on the live board).
- **Classification discipline** (§1.4): deterministic-first, Decider only among predefined alternatives, Decider cannot invent task types, blocked_source/awaiting_user instead of manufactured facts — boundary-exact.

**Effort policy — computable as specified.** Base levels for all eleven types; the signal table names trusted evidence per signal and bars self-report ("An executing model cannot self-report a successful verification, declare its own task hard, or assign itself high stakes"); the adjustment table is complete for difficulty/stakes/reversibility/evidence/failure; transient failures are explicitly not substantive; the conflict adjustment applies once per stage. Hard-work criteria are five independently-established conditions, with the quantitative threshold deferred to ER02's policy revision (blank B01) rather than model-chosen. Flash rule: `hard ∧ flash ⇒ L = Max`, exclusion when Max is unsupported, no lower substitute — the owner's rule verbatim. De-escalation is asymmetric by construction (no immediate lowering after success; base-level return only for non-substantive failures; lower levels for later instances only after two independently successful ordinary runs). Budget admission (§1.5) sequences BK10 → T2a → T2b → T2c → BK04 reservation, with `waiting_budget` and no silent downgrade. The EffortExecutionReceipt carries `providerEffectiveEffortObserved=false` as an honest state instead of inferring effort. **ER01/ER02 stub intents are preserved** (§1.5 compatibility note, §5.2, §6.2): ER01 = five-level schema + provider mapping + receipt; ER02 = base budgets, escalation, hard-work classification, flash-Max. §7.3's held DESIGN §7.2 amendment (Round 4 audit) is now unblocked in substance.

*Wording note 1:* the input-signal table lists `deadlinePressure` among the policy's signals, but the deterministic mapping deliberately does not consume it — the prose resolves this ("Deadline pressure does not lower required effort… affects queue priority and progressive delivery"), so the function is well-defined; the table should be read with that sentence. Not a defect, but the registration of ER02 should keep the prose attached to the table.

*Wording note 2:* §1.5 says the design "fits the registered stubs" for ER01/ER02, while §5.2 and §6.2 state the true position (collision-free per the Round 4 audit, **not yet registered** at rev 93 — and still not registered at the audit baseline, rev 107). The later statements govern; the §1.5 phrase is loose wording, not a false registration claim.

## 3. §2 T1 — SOUND

**The three FM07 open questions are answered in the registered form (answer + reversal condition):**

- **(a) Promotion rule — ADOPT WITH OWNER PLUG-IN.** Load-bearing requires a verified Lean certificate + exact implementation digest + successful named conformance fixture + approved claim class. The class/assurance choice itself is left as "____ — owner decision reserved in C13 §8" and reappears as blank B09 (§7) and §6.3. **The reserved decision is not taken anywhere in the memo** — §2.7's state machine makes `proved-and-conformant` merely *eligible* for owner-approved promotion, and §6.3 keeps build-load-bearing promotion disabled for unapproved classes while allowing certificates, fixtures, and honest reporting to proceed. Exactly the commissioned shape.
- **(b) Fixture authorship — HAND-WRITTEN FIRST, GENERATED CONDITIONAL.** Generated fixtures are adoptable only when they reproduce the existing budget fixture's observed matches **and** its recorded gaps, compared across trace identities, expected transitions, production outputs, and match/mismatch/excluded classifications. "Matching only successful traces is insufficient" — the correct, non-gameable form.
- **(c) Change trigger — IMPLEMENTATION DIGEST REQUIRED.** Verified against the live checker (below).

**Claims migration vs the live file — exact.** Readback of `formal/claims.json` on main at the audit baseline: four entries — `canonical_memory_consumption_safe` (model-checked, conformance `not-run`), `promotion_preserves_boundary` (model-checked, `not-run`), `governed_execution_preserves_exposure` (model-checked, `observed-budget-subset-with-gaps`, fixture `tests/formal-conformance/budget-traces.json`), `indexed_retrieval_refines_reference` (`deferred-optional`, no statement/proof/model, empty implementation). §2.3's table matches all four, including the deferred entry's exclusion from the bridge. §2.5's worked example (implementation = `packages/core/src/action-gateway.ts` + `packages/vault/src/paid-counter.ts`; fixture = the budget-traces path) matches the live entry's fields exactly. §2.3 also correctly refuses a competing registry ("Do not introduce a competing invariants.json") and keeps units.json as roadmap source of truth.

**The digest mechanism vs `scripts/ci/formal.mjs` as it actually is — the gap is real.** The live checker (4,452 chars, read in full) verifies: registry version and toolchain pin against `formal/lean-toolchain` and the installed Lean; source-file hashes against `registry.sources`; claim IDs bound to reviewer-selected propositions (theorem identity); status vocabulary, with the governed claim's exact status/conformance/fixture pinned and every other claim required to stay `not-run`; statement/proof name forms; model path derivation and `modelSha256`; declared `modelDependencies` hashes; implementation paths **exist** (`existsSync`); then `lake build --wfail`, the Audit.lean run over statement/proof pairs, and the two budget conformance fixtures. It computes **no digest over implementation file contents** — a TypeScript module listed in `implementation[]` can change arbitrarily and no formal check notices. §2.6's characterization of the checker ("distribution, statement/source hashes, theorem identities and axioms") is accurate, §2.8(c)'s conclusion follows, and the certificate's `implementationDigest` + ordinary-CI recomputation (§2.2, §2.6 change table) is the minimal correct addition. Blank B11 (exact sorry-inspection API) is honest: sorry/axiom inspection runs through `formal/Audit.lean`, which was not embedded in the packet; blank B12 (digest integration without schema migration) is likewise a real open question — live claims carry implementation paths but no digest field. §2.4's hidden-sorry rejection list and the rule that CI trusts only the workflow-produced certificate (never a handwritten `sorryFree: true`) are the right trust shape. §2.9's division of labour keeps dhkim0066's proof assignment unchanged.

## 4. §3 T2 — SOUND

**Settled premises verify against landed code.** §3.1's catalog figures — 155 total (BAZE 145 · OpenAI 4 · Anthropic 4 · OpenRouter 2); 85 with any pricing block · 69 with complete USD input/output cards · 60 with none — match the landed registry header's 2026-11-30 re-measurement (independently verified in the Round 4 audit, P-2.3). The pin is printed in full and **verified character-for-character against live main**: `packages/contracts/src/model-routing.ts` carries `BAZE_CATALOG_REVISION = "d7defae3f674ec55f4e10bef3baeddce1c0f7a935efd7ff574153120db6f2286"` (PR #243). Re-pin cadence (monthly + immediate when a decision depends on exact membership) restated correctly. Chat defaults: `gpt-6.1-terra` Medium / `claude-sonnet-5-5` Medium — correct. **Sonnet rationale stated correctly**: "retained on the owner's per-task-total-cost rationale. Cache read/write and retries must be counted" (§3.1), reinforced in §3.4 ("a more capable model can cost less per completed task even when its list price is unchanged") — the PR #239 rationale, not the disproven list-price claim. The "24 of the 69 priced BAZE models have a published AA Intelligence Index" figure (§3.2) matches the Round 4 audit's verified count.

**All four gaps get a mechanism, none gets a registry or a counter:**

- **T2a task capability** — `TaskCapabilityProfile` keyed by T0 type/sub-shape, an explicit evidence hierarchy (exact-class AA → LMS-BOT fixed-fixture → matched real-task → owner-pinned), `TaskCapabilityEvidence` with measured variant and status vocabulary, and the missing-evidence rule: excluded from automatic assignment, no borrowing another class's evidence ("a model's coding score cannot establish financial spreadsheet correctness"). "No separate parallel task-class taxonomy is created." Sample-size/acceptance thresholds are left as an honest blank (B04) instead of invented numbers.
- **T2b effort variant** — evidence identity includes the measured variant; same-variant default; cross-variant only via a paired `EffortCompatibilityRecord` calibration (same model, same benchmark family/version, paired runs, delta + uncertainty, approval status), never extrapolated across task classes; lower-variant-only evidence excludes rather than silently substitutes; the flash-Max check runs before compatibility. This closes the exact defect the Round 4 audit verified in code (the registry records a variant that `assignModel` never reads).
- **T2c expected cost** — the price sum is demoted to a display key; the decision key becomes expected cost per accepted completion (input/output/cache read/write/retries/failed attempts/modality), estimated from BK04 receipts grouped by task type/model/route/variant, with a conservative upper-bound admission estimate, drift/error feedback that marks estimates stale, and the explicit integration line: "T2c estimates; BK04 admits and settles… **No second counter is introduced.**" **C20 is not reopened** — §3.4 and §6.4 both assign the BAZE conversion/fee arithmetic to C20 and keep `deducted_credit` as settlement authority.
- **T2d image billing** — `ImageBillingProfile` in provider-native units; the current `gpt-image-2.5-sunburst` entry correctly described as unpriced and AA-less (verified in the Round 4 audit against the registry), hence barred from automatic paid assignment; **if maximum exposure cannot be bounded before dispatch, BK04 refuses admission — "A user or owner preference does not waive the cap"**; image quality ranked by a separate evaluation suite, never by a text AA index. Closure requires one bounded synthetic request reconciled end-to-end; until then the route stays manually gated.

## 5. §4 T3 — CORRECT-IN-PART

**The harness design is sound; one measured figure in §4.4 is stale.**

Sound, verified point by point:

- **Framework ban respected in form and substance.** §4.6's table dispositions LangGraph / Temporal / Restate / Inngest / Trigger.dev as ADAPT (patterns only — typed graph nodes, durable execution, durable promises, event-driven functions, observable runs), generic autonomous-agent frameworks as REJECT AS DEPENDENCY, and Cloudflare Durable Objects as ADOPT AS PLATFORM PRIMITIVE (the existing platform, not an adopted framework). §4.1 builds natively in `packages/contracts` · `packages/core` · the five Workers, Gateway as orchestration authority. No dependency is proposed anywhere in §4.
- **Plugin non-expansion invariant** (§4.7): `C_effective = C_p ∩ C_g ∩ C_t ∩ C_r`, with an explicit cannot-list — a plugin cannot call a provider without a BK04 reservation, modify its own verification policy, alter the Decider pin, create a provider connection, change the daily cap, or grant itself submission/sending authority. The FM05 narrow-never-create rule is correctly generalized.
- **Product task state vs coordination state kept distinct** (§4.5): the product lifecycle (created → classified → planned → admitted → running → verifying → awaiting_user/completed, plus waiting_budget/waiting_dependency/awaiting_auth/blocked_source/failed/cancelled) is owned by the runtime; the tracker supplies coordination information and "does not replace the product task lifecycle"; the two are "related records, not interchangeable enums." This is exactly the separation the tracker commission's two-level model requires.
- **Deferral ports are compatible with the tracker answer's mechanisms** (the check this audit was specifically charged with): CoordinationPort defers claim states/fencing/lease — the tracker answer supplies two-level WorkItem/Claim states with monotonic assignment epochs and ACK-TTL leases; BottleneckSignalPort defers "exact CPM and descendant-weighting formula" — and critically, **R5 nowhere imports Round 4 §3.5's scalar B=D×W×A**, so nothing in R5 conflicts with the tracker audit's D19 substitution (Algorithm A's lexicographic tuple supersedes the scalar); ReadyFrontierPort defers the readiness predicate — the tracker answer's computed definition (all predecessors merged ∧ no active primary claim) slots into the port unchanged; LedgerProjectionPort defers to the landed rows/index architecture, and §6.1 adds the correct guard: any tracker proposal to replace it "must be rejected or brought back as an explicit owner decision" — consistent with the tracker audit's narrowing of its own Algorithm G. Blanks B16/B17 honestly carry the port-schema integration as open; since the tracker answer has now landed and been audited, those blanks are closable at integration time from the tracker audit, not by new design.
- **§4.8's declaration contract** dispositions all 28 confirmed inventory items (G-A1–A9, G-D1–D11, G-O1–O7) against the InternalSystemManifest, including G-O5 correctly marked "Excluded from LMS-BOT / Not applicable" (the list-up audit's REJECT), and states its own evidence limit (full C-contract texts not embedded — blank B18). One label note: G-A8 is carried under its draft name "Weakness inference"; the landed list-up filing records it under weakness-**hypothesis** vocabulary — the landing of OR07 should use the filed vocabulary. §4.9's self-application keeps development and product harnesses sharing principles, never credentials or state.

**The stale figure.** §4.4: "The measured BA03.1 case is 62 blocked descendants, not the approximately 75 figure repeated in the original Round 4 response." The correction of ~75 is right; the replacement figure is itself stale. Measured state (tracker audit, confirmed against this audit's baseline): **BA03.1 is merged**; its transitive descendant set is **83**, of which **58 remain unmerged but unblocked**; **62 was the count blocked at packet time**, when the unit was still gating. No design conclusion in §4 depends on the number — the ports are motivated by the incident class — so this is a filing-addendum correction, not a design flaw. It is the same failure shape the Round 4 audit flagged in R4 §3.5 (a packet-era figure presented as the measured case), and it should be corrected the same way: in the filing addendum, never by editing Astra's text.

## 6. §5 units — CORRECT-IN-PART

**Collision sweep against the LIVE board (rev 107), not the rev-93 snapshot:**

| Proposed | Live board | Disposition |
|---|---|---|
| TX01 | absent | free |
| FM07.1 · FM07.2 · FM07.3 | absent (FM07 itself exists, unclaimed) | free |
| MR03 · MR04 · MR05 · MR06 | absent (MR family does not exist) | free |
| OR05 · OR06 · OR07 · OR08 · OR09 | absent (OR family does not exist) | free |

All 13 labels are collision-free, and §5.1/B14 disclose that the check was run against rev 93 and must be re-run at registration — this audit is that re-run, and it passes.

**Predecessor existence — this is where the section is only correct-in-part.** The Round 4 landing lane (verbatim filing → §7.3 corrections → 16-unit registration) had **not registered any unit at the audit baseline**: no OR, ER, MR, AR, or IM unit exists on the live board. Consequences per unit:

| Unit | Predecessors as proposed | Live state of predecessors |
|---|---|---|
| TX01 | "Existing task contracts", BA02 | BA02 **merged** ✓ (the other entry is prose, not an ID) |
| ER01 | BK10, BK04 | both **merged** ✓ |
| ER02 | ER01, TX01, OR01 | OR01 **absent** — the edge is inherited faithfully from Round 4's own ER02 stub ("Predecessors: ER01, OR01"), but it dangles until the R4 lane registers OR01 |
| FM07.1 | FM01.1, FM01.2, FM07 | FM01.1/FM01.2 **merged**, FM07 **unclaimed** ✓ — fully satisfiable today |
| FM07.2 | FM07.1, FM02, FM03.1 | FM02/FM03.1 exist (**claimed**, in flight) ✓ |
| FM07.3 | FM07.1, FM07.2, FM05 | FM05 exists (**unclaimed**) ✓ |
| MR03 | BK10, TX01 | BK10 merged ✓; TX01 same-round proposal |
| MR04 | MR03, ER01 | same-round / R4-stub chain |
| MR05 | BK04, BK09.1, BK09.2, MR03, ER02 | BK04/BK09.1/BK09.2 **merged** ✓ (all three verified); MR03/ER02 chain |
| MR06 | BK04, BK10, IM01 | IM01 **absent** (an R4-audit "safe now" unit the R4 lane has not yet registered) |
| OR05 | OR01, TX01, ER01, ER02, MR01, MR02 | OR01/MR01/MR02 **absent** |
| OR06 | OR05, FM05, AR01 | AR01 **absent** — and AR01's own disposition was never settled: Round 4 proposed it (executor registry, preds OR02/BA02/PK01), the Round 4 audit's safe-16 excluded it and its held list named only AR02/AR03 (+AR04 free). OR06 cannot register until AR01 is dispositioned |
| OR07 | OR06, FM07.1 | chain |
| OR08 | OR05, OR06, OR02, OR03, OR04 | OR02–OR04 **absent** |
| OR09 | OR05, OR07 | chain |

**Version placements inherit an open owner decision.** FM07.1–.3 sit at v1.0.0 (inside the existing ladder — no extension needed). Everything else sits at v1.1.0 (TX01, OR05), v1.2.0 (ER01, ER02, MR03, MR04, MR05), v1.3.0 (OR06–OR09), or v1.4.0 (MR06) — all inside Round 4's proposed v1.1.0–v1.5.0 extension, which **the owner has not confirmed** (Round 4 audit owner decision 3). R5 §5.1's "The existing version ladder continues. This memo does not alter the v0.1.0–v1.0.0 history" is accurate but does not flag that its own placements presuppose the extension. The placements are consistent with R4's and should be registered under them **if** the owner confirms the extension; they must not be treated as settled before that.

**ER01/ER02 double-registration hazard.** R5 §5.2 re-lists ER01/ER02 (with R4's intents preserved) while the R4 landing lane is separately tasked with registering the same two units from R4 §7.2. Both lanes registering them would duplicate the board entries. The correct reading — which the landing plan below makes binding — is that R5 §5.2 is the *design fill* for the R4 stubs: **ER01/ER02 register exactly once**, from whichever registration PR lands first, with R5's §1.5/§5.2 content as the scope basis.

**Handoff claim — assessed against the live board.** The closing handoff says Muse "can begin TX01, ER01/ER02, MR03/MR04 and FM07.1 as independently claimable design/implementation work, subject to the stated predecessor and board-collision checks." Applying those very checks: **TX01 ✓** (BA02 merged; collision-free), **ER01 ✓** (BK10/BK04 merged), **FM07.1 ✓** (all predecessors exist) — begin-able now, modulo the ladder confirmation for TX01/ER01's versions. **ER02 ✗ as stated** — its OR01 predecessor does not exist, so it is not independently begin-able until the R4 lane lands OR01 (or the edge is amended). **MR03/MR04 △** — they are a chain (MR03 ← TX01; MR04 ← MR03 + ER01), begin-able in sequence, not independently. The claim is right for three of the six names, overstated for ER02, and loose for MR03/MR04.

**Held set (§5.6) is correct**: AR02/AR03 held for the tracker commission; no ledger-writer unit; no replacement registry; no new Worker; no second counter. AR04 noted as still eligible — consistent with the Round 4 audit. §5.7's dependency graph is explicitly labeled a proposal, not a registration claim. §5.8's pstack evidence requirements match house discipline (types first, red test, consumer readback, blast radius, decisions/rows entry, honest evidence labels).

## 7. §6 — SOUND

- §6.1's deferral table states, per topic, what this memo defines vs what remains deferred vs what changes when the tracker lands — and the fourth row correctly closes the ledger question ("not an open design question"). Since the tracker answer has in fact landed (with its audit), the first three rows now have their integration input; B16/B17 carry the remaining adapter questions honestly.
- §6.2: ER01/ER02 stubs are "design obligations, not implementation evidence"; this memo fills their design content; registration and acceptance (fixtures + receipts) remain separate. Correct.
- §6.3: the owner-reserved proof-class decision restated as a blank with the interim state spelled out (certificates may be generated, fixtures may run, status may be reported, promotion stays disabled). "This is not a blocker to the scaffold or initial conformance work" — accurate.
- §6.4: C20 owns the conversion/fee-order determination; MR05 consumes settlement fields and must adapt its normalization if C20 changes their meaning, without establishing an independent settlement authority. Correct and consistent with the owner's 2026-11-30 02:42 ruling.
- §6.5: catalog maintenance consumes the settled pin; no second catalog; cadence restated. Correct.

## 8. §7 blanks — SOUND

All 25 blanks (B01–B25) carry a reason and exact closure evidence; none is a disguised design decision. The load-bearing ones verify as genuinely open: B01 (hard-work numeric thresholds — correctly assigned to ER02's policy revision), B04/B05/B06 (benchmark sample sizes, cost-estimator coverage, minimum receipt history — no protocol exists to cite), B07/B25 (image billing units and pre-dispatch bounded exposure for the unpriced image model), **B09 (FM07 load-bearing proof classes and assurance levels — "Reserved by C13 §8 / Explicit owner ruling": the standing owner decision, correctly preserved)**, B11/B12/B13 (formal-checker internals — verified real against the live `formal.mjs` and `claims.json` in check 3), B14 (live-board collision re-check — discharged by this audit, check 6), B16/B17 (tracker port schema — now partially closable from the landed tracker answer), B18 (full C13/C20 texts not embedded — matches the packet's CONTEXT_MAP §7 exclusion). §7.1's non-blank list is accurate on every item checked (Decider identity, $5 cap, five Workers, single catalog, pin, Terra/Sonnet 5-5 defaults, transcription split, attendance semantics, rows/index architecture, framework ban, license-copying ban, Lean pin + contributor, ER01/ER02 scopes) — none of these should reappear as open questions, and the memo treats none of them as open.

## 9. Boundary compliance — SOUND

- **Decider**: pinned identity only (`perplexity/pplx-decider-v1.3`, OpenRouter Decisions); invoked solely for residual classification ambiguity among predefined alternatives (§1.4) and named a "fifth, separate decision authority" (§0.1); cannot invent task types, select models/effort/executors, or authorize (§§0.1, 4.3D, 4.7). No alternative Decider, no silent swap.
- **US$5/user/day cap**: one shared ceiling throughout — §0.2 (reserve→settle, unknown retains bound), §1.5 ("Route sub-budgets remain partitions of the single US$5 ceiling"), §3.4 (no second counter), §3.5 (unbounded image exposure ⇒ BK04 refuses; preference does not waive), §4.7 (plugins cannot change the cap).
- **Drafts-only**: §0.2; T-05/T-09 human gates keep submission/sending as the user's act; T-09's executor "has no send capability"; §4.7 bars plugins from granting themselves submission authority.
- **Five Workers, no sixth**: §0.2, §4.1 (exactly the five named Workers + packages), §5.6 (a new orchestration Worker "Explicitly prohibited").
- **No framework dependency**: check 5. **License rule**: §0.2 ("The owner's restrictive-license rule remains in force") and §7.1 (copying prohibition as a non-blank).
- **No invented values**: thresholds the packet did not supply are blanks with closure evidence (§7), never filled; §5.1 discloses the rev-93 checking basis; the memo closes with "No code has been implemented, no Lean theorem has been newly proved, no PR has been opened and no deployment has been performed by this memo."

## 10. Identifier scan — SOUND, 0 hits

Pattern sweep over `ROUND5_DELTA.md` (counts only): 9–10-digit number sequences 0 · email addresses 0 · password assignments 0 · known Canvas course-ID patterns 0 · owner name forms 0. One regex candidate under the key-shaped pattern was inspected and is a false positive — a substring of the English phrase "per-task-total-cost" in §3.1, not a credential. Contributor/agent identifiers in the answer (`dhkim0066`, Astra, Muse) are operational identifiers already in the public workroom/repo record. The answer is safe to file in the public repo as-is on this axis.

---

## Landing plan (recommendation only — no PR opened, nothing registered by this audit)

### A. File now

| File action | Path | Notes |
|---|---|---|
| **Add** | `docs/design/astra-round5-original/ROUND5_DELTA.md` | The answer verbatim (78,283 B, sha256 above), following the repo's Astra-original filing convention (cf. `docs/design/astra-round4-original/`). |
| **Add** | this audit alongside it | So the premise correction, the collision re-sweep at rev 107, and the sequencing constraints travel with the original. |
| Addendum (filing copy only — never edit the harvest) | §4.4's BA03.1 figure: 62 was the blocked count at packet time; the unit is merged; measured transitive descendants 83, of which 58 unmerged but unblocked (tracker audit). Also carry: G-A8's filed vocabulary is weakness-**hypothesis** (§4.8 table uses the draft name); blanks B16/B17 are now partially closable from the landed tracker answer + its audit (D19). | Each addendum item cites its evidence (tracker AUDIT.md; this audit's baseline fetch). |

### B. Registrations — sequenced

**Safe now (one chain, no ladder decision needed):**
- **FM07.1 → FM07.2 → FM07.3** (all v1.0.0). Every external predecessor exists on the live board (FM01.1/FM01.2 merged; FM07 unclaimed; FM02/FM03.1 claimed and in flight; FM05 unclaimed). Register as one chain in a single board PR, with §5.8's evidence requirements and a decisions/rows entry. Note FM07.2's conformance gate will bind claims whose implementation modules are owned by in-flight units (FM02/FM03.1) — registration is safe; its *completion* waits on those lanes.

**Gated on the owner's ladder-extension confirmation** (already-open decision, see §C-2 — not created by R5):
- **TX01** (v1.1.0) and **ER01** (v1.2.0) — predecessors fully satisfiable; register immediately once the extension is confirmed. **ER01/ER02 register exactly once**: if the Round 4 landing lane's registration PR is still the vehicle, R5 §5.2's rows are the scope basis for those two units and no second registration may be opened from this memo; if the R4 lane has not carried them, this memo's registration PR carries them with the same single-registration rule recorded in its decisions row.
- **MR03 → MR04** (v1.2.0) after TX01/ER01; **MR05** (v1.2.0) after MR03 + ER02.

**Sequenced after the Round 4 landing lane's output** (predecessors do not exist yet):
- **ER02** — after OR01 registers (or after a recorded predecessor amendment).
- **MR06** — after IM01 registers.
- **OR05–OR09** — after OR01–OR04, MR01, MR02 register; **OR06 additionally waits on the AR01 disposition** (§C-3).
- Coordinate with the R4 lane before opening any of these: the R4 lane's registration PR and an R5 registration PR must not run concurrently against the board's tail (the measured tail-contention pattern applies).

**Held (unchanged):**
- **AR02/AR03** — R5 holds them correctly. The tracker answer has since landed and its audit (decision D19) supplies the governing vocabulary and substitutes Algorithm A's lexicographic tuple for R4's B=D×W×A; registration proceeds once the owner answers D19, in the tuple form, with the substitution recorded in the registration's decision row. R5's four ports are the product-side interface those registrations will implement — no R5 change is needed.
- **DESIGN §7.2 effort-table amendment** (held by the Round 4 audit until a T2 policy exists): **the hold is now discharged in substance** — §1.5 of this memo is that policy. File the amendment with or after ER01/ER02 registration, citing R5 §1.5 as its basis.

### C. Owner decisions

**Standing (unchanged by this round):**
1. **B09 — FM07 load-bearing proof classes and assurance levels (C13 §8).** R5 designs the promotion mechanism and correctly refuses the decision itself. Until ruled: certificates generate, fixtures run, status reports honestly, no claim becomes build-load-bearing. *Reason it stays the owner's: it sets how much of the build's correctness may rest on formal proof — a risk posture, not a design detail.*

**Already open before R5 (R5 inherits; flagged so they are not mistaken for settled):**
2. **Ladder extension v1.1.0–v1.5.0 confirmation** (Round 4 audit owner decision 3). Now load-bearing for 10 of R5's 13 proposed units (all but the FM07.x chain). One decisions row at registration closes it. *Reason: registration under unconfirmed versions would silently extend the owner's version ladder by design authority alone — the same defect the R4 audit flagged.*
3. **Tracker D19** (AR02/AR03 vocabulary + formula substitution) — owned by the tracker audit's consolidated list; R5's held set waits on it.

**New, created by this answer:**
4. **AR01 disposition.** Round 4 proposed AR01 (executor registry) but the Round 4 audit never settled it — excluded from its safe-16, absent from its held list. R5's OR06 now cites AR01 as a predecessor, so the gap is load-bearing: either register AR01 with the R4 family set (its own predecessors OR02/BA02/PK01 — BA02 merged, PK01 exists, OR02 pending the R4 lane), or amend OR06's predecessor list at registration. *Reason: an undispositioned predecessor silently blocks the OR06–OR09 chain.*
5. **ER01/ER02 single-registration ownership (PM sequencing decision).** Two lanes (Round 4 landing, Round 5 landing) both carry ER01/ER02 in their registration sets. Decide which lane's PR registers them — recommended: whichever registration PR opens first, with the other lane explicitly stood down for those two units and the choice recorded in the registration's decisions row. *Reason: the board's claim discipline exists to prevent exactly this double-registration.*

---

*End of audit. No PRs were opened and no units were registered by this lane; the landing plan's step A is filing-only, step B's FM07.x chain is registrable now, and the remainder is gated on the Round 4 landing lane's output and the owner decisions in §C.*
