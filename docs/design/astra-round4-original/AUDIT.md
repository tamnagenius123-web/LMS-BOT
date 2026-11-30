---
x-lms-scope: excluded
---
# Audit — Astra Round 4 Design Delta (Revision R4.1)

- Audited: 2026-11-30 KST (audit lane, Muse)
- Source audited: `ROUND4_DELTA.md` (47,174 B, assembled 2026-11-30 02:47 KST from chunk 1 + harvested chunks 2–9, §0–§10)
- Commission: `~/workspace/lms-agent-service/astra-round4/` (CONTEXT_MAP.md, METAPROMPT_FINAL.md — the packet directory holds no separate SOURCES/ folder; sources are inline in the context map)
- Audit method: SK03 / list-up pattern — premise freshness against a self-fetched snapshot, file-level readback of every load-bearing claim, ID-collision sweep against the live board, boundary sweep, identifier scan. This audit also answers, explicitly, the four **P-2 questions** the Round 5 packet (`astra-round5/CONTEXT_MAP.md` §5, P-2) requires from it (§2 below).
- **Audit baseline (fetched by the auditor, 2026-11-30)**: repo HEAD `42af020fdabe6bf1068e40431baf9a3b169d411b` (merge of PR #306); `units.json` **revision 91** — 158 units: **69 merged · 10 claimed · 70 unclaimed · 9 blocked_source**; 334 predecessor edges. Astra's declared readback was the packet-era snapshot (134 units, rev 35+) plus PR #128 read as an open PR.

## Verdict summary

| # | Check | Verdict |
|---|---|---|
| 1 | Premise freshness (§§0–1 readback) | CORRECT-IN-PART — separation sound; readback stale and self-contradictory |
| 2 | §2 BK10 reconciliation (four gaps) | CORRECT-IN-PART — all four gaps verified real as landed; "open PR" premise stale |
| 3 | §3 T3 agent routing / parallel orchestration | SOUND (overlap-marked vs the tracker commission, §8) |
| 4 | §4 T4 speed × quality | SOUND (two caveats recorded) |
| 5 | §5 T5 scenario backend architecture | SOUND |
| 6 | §6 remaining blanks | CORRECT-IN-PART — two blanks partially closed since writing |
| 7 | §7 T6 unit breakdown | CORRECT-IN-PART — SK01/SK02 hard collisions; other 20 labels free |
| 8 | §8 acceptance matrix | CORRECT-IN-PART — T1/T2 rows have no body sections to accept against |
| 9 | §9 final judgment | SOUND |
| 10 | Boundary compliance | SOUND |
| 11 | Identifier scan | SOUND — 0 hits |

Totals: **SOUND 6 · CORRECT-IN-PART 5 · UNSOUND 0 · UNVERIFIABLE 0.**

**Headline structural finding (cross-cutting, checks 1 and 8): the answer contains no T1 section and no T2 section.** The harvested text runs R4.1 §0.3 → §3 (T3). The T1 task taxonomy (eleven task types, each with pipeline shape, plugin connections, retry semantics, human gate — the metaprompt's T1 deliverable) and the T2 computable effort policy (signals, escalation/de-escalation rules) exist only as §0/§0.1 summaries, the ER01/ER02 unit stubs in §7.2, effort columns inside §5's scenario tables, and acceptance rows in §8 that assert them. Against the commission's own success criteria, T1 and T2 are **under-delivered in body form** — whether they were never written as sections or were lost in the answer's two-document structure (an earlier-shaped delta, §§0–2, concatenated with R4.1, §§0–10), the auditable artifact does not contain them. Round 5 must not treat the T1 taxonomy or a T2 effort policy as already designed; Round 5's T2 covers the BK10-gap half of T2 only. A completion commission (or a T1 addendum folded into Round 5's scope) is an owner decision (§10).

---

## 1. Premise freshness — CORRECT-IN-PART

- **The governing separation is sound and boundary-exact.** §0/§0.2's five-layer split (orchestration / effort routing / executor routing / model routing / verification) with the Decider restricted to genuine ambiguity — "It does not select models, executors or effort levels" — matches the immutables in the commission and the landed code (the BK10 registry header states the same separation). The five-Worker retention and "no sixth orchestration Worker" match ARCHITECTURE.md and the Round 3 canon.
- **§1's readback is stale and internally inconsistent.** §1 states "I reconciled the Round 3 design against the latest repository state rather than relying on the earlier 134-unit snapshot" — and then tabulates a 134-unit readback (43 merged, revision 37) that matches neither the packet snapshot it was given (~41 merged, rev 35+) nor any later measured state. At audit time the board is rev 91 · 158 units · 69 merged. Every board-state sentence in the delta must be re-based before landing; no design conclusion in §§3–7 depends on the exact counts, so the damage is presentational, not structural.
- §1's family table (BA · BK · MY/RI · PK · TR · RAG/SR · GW · HZ/VS · VX · FM) — all families exist on the live board; the "deployment is not equivalent to a functioning application" caution matches the gap audit's EMPTY inventory exactly.

## 2. The four P-2 answers (for the Round 5 packet)

**P-2.1 — BK10 "as landed" vs the registry Round 4 imagined.** BK10 is **on main**, not an open PR: PR #128 merged 2026-11-29 15:13Z (merge `e2f9ce7e`); the Sonnet pin fix PR #142 merged (merge `8efd6d93`); the catalog re-pin PR #243 merged 2026-11-30 02:49 KST (merge `6ffa21bf`). The landed registry (`packages/contracts/src/model-routing.ts`, read back in full for this audit) differs from the delta's §2 picture in three ways: (a) it is merged, so §6's "BK10 merge/conformance" blank is half-closed (see check 6); (b) the Anthropic chat default is pinned to the exact model **`claude-sonnet-5-5`** at medium effort (line 214; OpenAI default `gpt-6.1-terra` medium, line 210) — the delta's "Terra / Sonnet, medium" table does not distinguish Sonnet 5 from Sonnet 5-5, and the owner's final ruling (2026-11-30 02:37) is specifically 5-5, on a per-task-cost rationale; (c) the catalog pin is now `BAZE_CATALOG_REVISION = "d7defae3…"` (line 108), the 2026-11-30 full detail-record re-measurement, superseding both earlier samples. The delta's quantitative readback (145 BAZE IDs · 69 complete USD cards · 24 with a published AA index) **verifies exactly** against the landed registry (155 entries total: BAZE 145 · OpenAI 4 · Anthropic 4 · OpenRouter 2; BAZE priced = 69).

**P-2.2 — ID collisions and registration state of the §7.2 units.** **Two hard collisions**: SK01 and SK02 already exist on the board with different meanings and are **merged** (student-skills family, v0.12.0 — SK01 "Paper search skill: Exa REST academic search…", PR #263; SK02 "Citation formatting…", PR #270). The other 20 proposed labels (OR01–04, ER01–02, MR01–02, AR01–04, IM01, PD01, CA01, BE01–05) have **no collision** — those families do not exist on the board. No Round 4 unit is registered yet. Every predecessor the delta cites exists (B02, BA02, MY01, U19.2, BA03.2, BK04, BK10, PK01, PK05, GW01, U18, RAG-01, RAG-02, BK09.1, BK01 — all present; TR01/PK05/RAG-01/RAG-02 unclaimed, the rest merged). Detail and mapping proposal in check 7.

**P-2.3 — Catalog-count dispute (85 vs 69; `b6e62d9b…` vs `ef0641d8…`): SETTLED, definitionally.** The landed registry header (model-routing.ts lines 22–41) records the resolution from the 2026-11-30 full detail-record measurement of all 145 model IDs: **85 carry a pricing block · 69 carry complete USD input+output cards (the registry's priced set) · 60 carry none** (all audio/image/video). Both earlier counts were correct about different sets; the list view embeds pricing only for llm models, which produced the discrepancy. Pin `d7defae3…` supersedes both `b6e62d9b…` (BK09.1's filed sample) and `ef0641d8…` (the registry's original sample); a re-pin cadence (monthly, and immediately whenever a routing decision depends on exact membership) is recorded in the same header. Round 5's T2 may take 85/69/60 and `d7defae3…` as settled premises.

**P-2.4 — Boundary violations / overstatements touching T1–T3 inputs.** **No boundary violations** (check 10). Three overstatements touch Round 5's inputs: (a) §1's "latest repository state" framing over a stale 134-unit readback (check 1); (b) §8's T1/T2 acceptance rows imply designed body content that the answer does not contain (headline finding above) — Round 5's T2 must scope itself as designing the effort policy, not merely deepening an existing one, and T1's taxonomy remains undesigned; (c) §3.5's "roughly 75 descendants" stall figure is the packet's BA02 figure; the current measured gating case is **BA03.1 with 62 descendants** (the tracker packet's figure) — use 62 where a measured value is needed.

## 3. §3 T3 — SOUND (overlap-marked)

- Executor taxonomy, per-stage selection, and the capability-denial list for subagents (no school passwords/cookies, no provider keys, no general SQL, no unrestricted R2, no cross-tenant memory, **no submission capabilities**) are consistent with the commission's immutables and with the action-gateway design already on main.
- Claim discipline (§3.4: generation/fencing token, lease expiry, stale generations cannot publish, "never considered claimed merely because an agent was told about it") faithfully generalizes the measured board discipline. Concurrency limits (§3.3) are stated as conservative defaults requiring measured evidence to raise — and the single-paid-call-in-flight rule preserves BK04's marker rather than contradicting it.
- §3.7's independent-verification lane is a correct generalization of the dropped-document merge-tree defect (PR #90/#93) and states the verifier's contract (read the actual tree/manifest, compare against the expected manifest, verify hash and content) precisely.
- §3.5's BottleneckPriority B(u)=D×W×A is a ranking heuristic for coordination attention and explicitly "does not authorize bypassing a genuine owner or source gate" — boundary-clean. Its input figure (~75 descendants) is the packet's; see P-2.4(c).
- **Overlap with the tracker/OM commission** (packet `~/workspace/agent-workroom-pm/tracker-astra/`, dispatched 2026-11-30 ~03:10 KST) — marked in §8 of this audit; the design content itself is not in conflict, but registration must be sequenced.

## 4. §4 T4 — SOUND (two caveats)

- Dual-path delivery (§4.1) with mandatory gates on the critical path (source acquisition/attribution, formula correctness, notation constraints, citation integrity, assignment requirements, draft-only authority, human approval for consequential actions) and refinements off it — exactly the commission's "one system, not a trade-off dial". A failed mandatory gate blocks final acceptance without destroying the usable draft.
- §4.2's survey follows the required discipline (adopt/adapt/reject per family; unverifiable candidates marked CANDIDATE TO CHECK, never adopted). Its load-bearing license claims verify: anthropics/skills' four document skills (docx/pptx/xlsx — and pdf) have been Apache-2.0 since 2026-11-06 (previously source-available), so the ADOPT rows stand and the pdf row's ADAPT ("audit the exact license before vendoring") is the right caution. The mirror-collection REJECT (provenance/heterogeneous licenses) matches the owner's license ruling posture.
- §4.3 image accounting is boundary-exact: same US$5/user/day ceiling, **no** text-token price key applied to images, settlement only from the actual BAZE image billing profile/receipt, and the premise verifies as landed — `gpt-image-2.5-sunburst` is in the registry (model-routing.ts line 507) as `priced: false` with no AA index, hence invisible to `assignModel` by construction. The exclusion of generative images as authoritative representations of trees/formulae/tables is correct and consistent with the house study-page standard.
- §4.4 semester caching: tenant-scoped keys (tenant + sourceRevision + taskType + skillVersion + model/profileRevision + policyRevision), no cross-tenant personal evidence, shared immutable skill bundles only — consistent with per-user isolation.
- *Caveat 1:* §4.2's "Exa connector + LMS-specific research skill — ADOPT" is a research-route adoption; the project's own measured environment currently cannot reach Exa from this VM (egress proxy 403, recorded 2026-11-29). Not a design error — a landing note for SK01's implementation lane (which already merged on the Exa route, PR #263).
- *Caveat 2:* §4.1's dual-path diagram is truncated in the harvested text at "Delivered to student" (harvest artifact, marked in place in the source file) — the surrounding prose fully specifies the model, so no design content is lost.

## 5. §5 T5 — SOUND

All eight commissioned scenarios are present (A onboarding · B weekly study · C exam week · D deadline crunch · E presentation · F low-budget · G contributor tenant · H phone recording), each with an end-to-end flow over the canonical state ownership (§5.1: the four DO classes, R2, SQLite/FTS, five Workers — matching ARCHITECTURE.md), an effort/model posture, and honest degraded behaviour (missing Google OAuth → GW features disconnected; missing Vectorize → lexical/SQL retrieval continues; missing MAI → audio stored, transcription pending; missing app-session implementation → tenant context cannot be established). §5.7 preserves the cap's semantics exactly (route switching does not reset the counter; an unreservable stage waits rather than silently downgrading quality). §5.8's contributor prohibitions (no owner-key fallback, no shared memory/recordings/progress/receipts/budget) match the isolation immutable. §5.5: "The agent never submits the result." No scenario claims a binding or implementor exists — consistent with the gap audit's EMPTY inventory (all five wrangler.toml binding lists empty; BrowserAuthEnv ports without implementors).

## 6. §6 blanks — CORRECT-IN-PART

The blank list is accurate, specific about closure evidence, and matches the gap audit almost line for line (DO implementors, BrowserAuthEnv ports, R2 binding, web serving, secrets inventory, Google OAuth app, SIWC grant, Vectorize approval, MAI rolling latency, Python kernel runtime, skill vendor manifest). Two entries have partially closed since the delta was written, and landing must carry the updated state:

1. **"BK10 merge/conformance"** — the merge half is **closed** (PR #128 + #142 + #243 on main; see P-2.1). What remains open is the conformance half: exact effort-variant evidence in assignment results (check 2, gap 2) and complete task profiles. The blank should be re-scoped, not carried verbatim.
2. **"Web serving"** — narrowed: a Studio B site is live-served through dots' gateway Worker (owner-verified 2026-11-30), but it is a single-file app booting from fixtures, not the Vite production build of `apps/web` with authenticated API wiring that this blank (and BE03) describes. The blank stands in substance.

Cross-reference: the "BAZE conversion arithmetic" blank has since been given an owner-restored home — it is an explicit deliverable of draft contract C20 (owner ruling 2026-11-30 02:42) — so its closure path no longer depends on this delta alone. §6.1's interpretation (no sixth Worker; no D1 as a second authority) is correct against the canonical architecture.

## 7. §7 T6 — CORRECT-IN-PART

**Collision sweep (live board, rev 91):**

| Proposed | Board state | Disposition |
|---|---|---|
| SK01 (skill vendor & provenance pipeline) | **EXISTS — merged**, v0.12.0: paper-search skill (Exa) | **COLLISION** |
| SK02 (assignment artifact skill bundles) | **EXISTS — merged**, v0.12.0: citation formatting from SK01 results | **COLLISION** |
| OR01–OR04, ER01–ER02, MR01–MR02, AR01–AR04, IM01, PD01, CA01, BE01–BE05 (20 labels) | absent; families OR/ER/MR/AR/IM/PD/CA/BE do not exist on the board | free |

The collision is worse than a name clash: the delta's SK02 lists predecessor "SK01" meaning *its own* vendor pipeline, so on the live board that predecessor edge would point at the paper-search skill — a silent semantic substitution of exactly the kind the board's claim discipline exists to prevent. **Mapping proposal (for decision, not silently applied):** register the pair under a new infrastructure family — e.g. **SV01** (skill vendor & provenance pipeline) and **SV02** (assignment artifact skill bundles, predecessor SV01) — keeping the student-facing SK family for student skills; the alternative, SK15/SK16 as numeric continuation, keeps one family but blurs the student-skill vs infrastructure distinction the family boundary currently carries (and SK13's deliberate non-registration shows the family is curated). Either way the choice must be recorded in decisions.tsv at registration.

Everything else in §7 verifies: the version ladder extension (v1.1.0–v1.5.0) does not disturb existing assignments (board versions run 0.1.0–1.0.0, nine units at 1.0.0; "the MVP gate at v0.5.0 remains unchanged" is respected); internal predecessor chains are acyclic and consistent with §9's priority order (OR → ER/MR → AR → productivity → BE); every external predecessor cited exists on the board (check P-2.2).

## 8. §8 acceptance matrix — CORRECT-IN-PART; §3 overlap marking

Rows T3–T6 correspond to body content and state checkable evidence (fencing/concurrency/idempotency tests; dropped-artifact fixture detected after readback; image receipt reconciled with the paid counter; cross-tenant isolation demonstrated). The **T1 and T2 rows** ("Registered task contract, pipeline, connections, retry semantics and human gate" · "Deterministic effort planner and model-effective-effort receipts" · "Hard-task fixture rejects non-Max flash execution") describe acceptance evidence for designs the answer does not contain in body form (headline finding) — they stand as requirements, but nothing in §§0–7 can be accepted against them yet. The flash-Max rule itself is present only via ER02's stub ("the flash-tier Max rule" named as a deliverable), not as a specified policy.

**Overlap marking — Round 4 §3 vs the tracker/OM commission** (so landing sequences rather than double-registers):

| R4 proposal | Tracker-commission counterpart | Sequencing |
|---|---|---|
| §3.4 claim discipline (generation/fencing, heartbeat, lease) / unit AR02 | Tracker design's claim states + heartbeat-less → `stalled` auto-demotion; T0/T2 make claim state a computed graph state | **Hold AR02 registration** until the tracker answer lands; adopt one claim vocabulary across product runtime and workroom coordination |
| §3.5 BottleneckPriority B=D×W×A / unit AR03 | T0's deterministic CPM + descendant-weighted priority (measured case: BA03.1, 62 descendants) | **Hold AR03**; the tracker answer may supersede the formula's exact form |
| §3.8 ready-frontier signalling / unit AR03 | Tracker's computed ready set (unclaimed + all predecessors merged + no active claim) as a graph query | Held with AR03 |
| §3.6 single-writer ledger materialization | T0's single-writer serialization for append-only ledgers — and the owner's already-approved C-1 hybrid (decisions/rows/ as write source, decisions.tsv as CI-generated index; execution lane running) | **Do not register a ledger unit from R4.** The pattern converges with C-1; C-1 governs |
| §3.7 independent verification lanes / unit AR04 | No tracker counterpart (product/build verification pattern) | AR04 free to register |

## 9. §9 final judgment — SOUND

The judgment is consistent with the body (§§3–7), its priority order matches §7.2's dependency chains, and it closes with the correct honesty statement: "No implementation, deployment or acceptance test is claimed by this memo." Its one dependence on the missing T1/T2 body is inherited, not additional: "land the orchestration and effort contracts before building additional assignment-specific agents" presupposes effort contracts that ER01/ER02 only stub.

## 10. Boundary compliance — SOUND

- **Decider**: restricted to ambiguous predefined choices in §0, §0.2, §3.1 ("not used to choose among these executor types when a deterministic task rule already applies"); no alternative Decider proposed; no silent model swap anywhere.
- **US$5/user/day cap**: preserved as one shared ceiling — §4.3 (images inside the same ceiling, settled from the image billing profile, never from a text price key), §5.7 (no cross-tenant borrowing, no counter reset on route switch, no unapproved quality downgrade), §0.2 ("An expensive model cannot bypass the daily paid counter"). Route sub-budget partitioning is untouched (BK04's semantics; MR02 builds on BK04 as predecessor).
- **Drafts-only / no submission**: §0.2 ("A generated assignment is never automatically submitted"), §3.2 (subagents receive no submission capabilities), §4.1 (draft-only authority is a mandatory gate), §5.5 ("The agent never submits the result").
- **No invented source values**: §3.5 ("A source blank must never be replaced with an invented value to unblock descendants"); §6 lists blanks with closure evidence instead of filling them; §7.3 marks its corrections as "proposed supersessions, not claims that the documents or implementation have already been updated."
- **License posture**: §4.2's vendor policy (pin upstream commit, validate license, audit scripts/network, NOTICE, never clone arbitrary skills at runtime) is consistent with the owner's read-to-understand / implement-independently ruling.

## 11. Identifier scan — SOUND, 0 hits

Pattern sweep over `ROUND4_DELTA.md` (counts only): student-number pattern 0 · person-name patterns 0 · known Canvas course-ID patterns 0 · credential-shaped patterns (key prefixes, key assignments, password assignments) 0 · email addresses 0. The answer is safe to file in the public repo as-is on this axis.

---

## Landing plan (recommendation only — no PR opened by this audit)

### File now

| File action | Path | Notes |
|---|---|---|
| **Add** | `docs/design/astra-round4-original/ROUND4_DELTA.md` | The answer verbatim (47,174 B), following the repo's Astra-original filing convention (cf. `docs/design/astra-sk03-original/`). Note in the filing PR that the file is two concatenated documents (pre-R4.1 delta §§0–2 + R4.1 §§0–10) and carries one marked harvest gap (§4.1 diagram). |
| **Add** | this audit alongside it | So the P-2 answers and the T1/T2 completeness finding travel with the original. |

### §7.3 supplement corrections — disposition per document

All eight target documents exist on main (verified). Recommended: one supplement-corrections PR **after** the registration decisions below, because two corrections depend on them.

| Target | Correction | Disposition |
|---|---|---|
| DESIGN.md §7.2 | Replace the fixed three-level effort table with the five-level policy | **Hold** — the five-level policy exists only as ER01/ER02 stubs (headline finding); amending the design doc before the policy is designed would file a pointer to nothing. Land with or after the T2 completion |
| DESIGN.md §7 | Clarify Decider / model router / executor router / effort router separation | **File now** — fully specified by §0.2 |
| ARCHITECTURE.md §2, §2.3, §4 | Orchestration modules in Gateway/UserRuntimeDO; task DAG state, claim generations, frontier signalling; artifact receipts + progressive revisions | **File now** (§2/§4); §2.3's frontier/claim wording should adopt the tracker answer's vocabulary when it lands — file the DAG-state part now, frontier terms after |
| PER_USER_RSI_ADDENDUM.md | Exclude routing/effort/benchmark/model-selection/paid-counter policy from RSI promotion | **File now** — independent, boundary-protective |
| RAG_SUPPLEMENT.md | Source-revision-aware cache invalidation + semester precomputation | **File now** — specified by §4.4 |
| LIVE_VERIFICATION_PROTOCOL.md | Extend stage receipts (task DAG, effort, executor, route, first-draft latency, progressive delivery) | **File now** as receipt-schema extension; the effort fields become live when ER01/ER02 land |
| ROADMAP_VERSIONS.md | Regenerate ladder + graph from units.json | **Mechanical** — happens with the registration PR, not by hand |

### Registrations

- **Safe now** (16 units): OR01–OR04 · ER01–ER02 · MR01–MR02 · IM01 · PD01 · CA01 · BE01–BE05 — labels free, predecessors verified, no tracker overlap. Registering ER01/ER02 registers the *obligation* to design the effort policy; it does not cure the T2 body gap.
- **Held for the tracker answer**: AR02, AR03 (claim/frontier/bottleneck vocabulary and formula — §8 table). AR04 is free to register with the safe set.
- **Held for a naming decision**: the R4 SK01/SK02 pair (mapping proposal in check 7 — SV01/SV02 recommended).

### Owner decisions needed

1. **T1/T2 completion**: commission a completion round for the T1 task taxonomy and the computable T2 effort policy (or fold T1 into Round 5's scope alongside its T2 gap-deepening)? Until one lands, §7.3's DESIGN.md §7.2 amendment and §8's T1/T2 acceptance rows stay open. *Reason: the commission's two headline tasks have no body design to land.*
2. **SK-pair naming**: adopt the SV01/SV02 mapping (recommended) or SK15/SK16 continuation, recorded in decisions.tsv. *Reason: SK01/SK02 are merged student-skill units; the delta's labels cannot register as written.*
3. **Ladder extension on record**: confirm v1.1.0–v1.5.0 as the roadmap's extension when the safe registration set lands (registration implies it; one decisions row makes it explicit). *Reason: §7.1 extends the owner's version ladder by design authority alone.*
