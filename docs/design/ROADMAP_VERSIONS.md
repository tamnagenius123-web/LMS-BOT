---
type: Roadmap
title: "ROADMAP_VERSIONS — LMS-BOT version ladder"
description: "Generated human view of the roadmap units reorganized into the v0.1.0 to v1.0.0 version ladder (MVP through v0.5.0, completion to v1.0.0); units.json remains the source of truth."
tags: [roadmap, versions]
x-lms-profile: "1"
x-lms-id: lms.design.roadmap-versions
x-lms-status: draft
---
# ROADMAP_VERSIONS.md — LMS-BOT version ladder

The roadmap (`docs/design/demo-snippets/roadmap/units.json`) reorganized
into a version ladder by owner instruction (2026-11-29 22:15 KST): version steps climbing from
v0.1.0 to v1.0.0, ordered low stage to high stage, split into an **MVP stage** (through v0.5.0)
and a **completion stage** (v0.6.0 → v1.0.0). Each unit carries its version in its new `version`
field in units.json; this document is the generated human view — units.json stays the source of truth.

**Ordering law.** Versions follow the predecessor graph, not preference: every unit's version is
greater than or equal to the version of each of its predecessors. The ladder table, the graph, and the telemetry section below are regenerated from units.json by `scripts/roadmap-progress.py` whenever the board changes (the `roadmap-telemetry` workflow opens the regeneration PR), including the live edge count and ordering-violation count; the version assignment is the durable part, and the state summaries track the board.

## The ladder

<!-- roadmap-ladder:start -->
| Version | Theme | Units | State (auto-generated) |
|---|---|---:|---|
| v0.1.0 | Foundation | 4 | merged 4 — complete |
| v0.2.0 | Collection core | 7 | merged 7 — complete |
| v0.3.0 | Media pipeline | 8 | merged 8 — complete |
| v0.4.0 | Digest & study | 17 | merged 17 — complete |
| **v0.5.0** | **MVP — the demo runs live** | 0 units · 4 work items | **open — the current frontier** |
| v0.6.0 | Browser runtime core | 18 | merged 17 · unclaimed 1 |
| v0.7.0 | BYOK & Decider routes | 14 | merged 10 · blocked 4 |
| v0.8.0 | Browser agent completion | 7 | merged 1 · unclaimed 4 · blocked 2 |
| v0.9.0 | Learner memory & RSI | 19 | merged 11 · unclaimed 8 |
| v0.10.0 | Retrieval (hybrid + sparse) | 16 | merged 13 · unclaimed 3 |
| v0.11.0 | Python kernel & refinable tools | 11 | merged 9 · unclaimed 2 |
| v0.12.0 | Ontology, feedback, experiments, automation | 48 | merged 44 · claimed 1 · unclaimed 3 |
| v0.13.0 | Voice & INORI grades | 21 | merged 13 · unclaimed 7 · blocked 1 |
| v1.0.0 | Completion — formal verification & release | 12 | merged 7 · unclaimed 5 |
| v1.1.0 | Task orchestration and durable execution | 6 | merged 6 — complete |
| v1.2.0 | Thinking policy and effort-aware model routing | 7 | merged 7 — complete |
| v1.3.0 | Executor routing and parallel orchestration | 8 | merged 4 · unclaimed 4 |
| v1.4.0 | Artifact productivity, skills, progressive delivery and caching | 6 | merged 4 · unclaimed 2 |
| v1.5.0 | Backend binding and scenario integration | 213 | merged 176 · claimed 26 · unclaimed 7 · blocked 3 |
| **Total** | | **442** | merged 358 · claimed 27 · unclaimed 46 · blocked 10 |
<!-- roadmap-ladder:end -->


## The ladder as a graph

<!-- roadmap-graph:start -->
Generated from the same units.json assignments (version fields, revision 322) — units.json is the source of truth and this graph is a generated view, per the repo's standing roadmap rule. Solid arrows are the ladder order; dotted arrows are the main cross-version dependency flows, derived mechanically from unit predecessors (flows of 3+ unit edges; smaller flows exist and are counted in the full graph check — 916 edges, 18 ordering violations).

```mermaid
flowchart TB
    V0_1_0["v0.1.0 · Foundation<br/>4 units · merged 4/4"]
    V0_2_0["v0.2.0 · Collection core<br/>7 units · merged 7/7"]
    V0_3_0["v0.3.0 · Media pipeline<br/>8 units · merged 8/8"]
    V0_4_0["v0.4.0 · Digest & study<br/>17 units · merged 17/17"]
    V0_5_0["v0.5.0 · MVP — the demo runs live<br/>4 work items · 0 roadmap units · GATE"]
    V0_6_0["v0.6.0 · Browser runtime core<br/>18 units · merged 17/18"]
    V0_7_0["v0.7.0 · BYOK & Decider routes<br/>14 units · merged 10/14"]
    V0_8_0["v0.8.0 · Browser agent completion<br/>7 units · merged 1/7"]
    V0_9_0["v0.9.0 · Learner memory & RSI<br/>19 units · merged 11/19"]
    V0_10_0["v0.10.0 · Retrieval<br/>16 units · merged 13/16"]
    V0_11_0["v0.11.0 · Python kernel & refinable tools<br/>11 units · merged 9/11"]
    V0_12_0["v0.12.0 · Ontology, feedback, experiments, automation<br/>48 units · merged 44/48"]
    V0_13_0["v0.13.0 · Voice & INORI grades<br/>21 units · merged 13/21"]
    V1_0_0["v1.0.0 · Completion — formal verification<br/>12 units · merged 7/12"]
    V1_1_0["v1.1.0 · Orchestration<br/>6 units · merged 6/6"]
    V1_2_0["v1.2.0 · Effort and model routing<br/>7 units · merged 7/7"]
    V1_3_0["v1.3.0 · Executors and parallel orchestration<br/>8 units · merged 4/8"]
    V1_4_0["v1.4.0 · Productivity and quality<br/>6 units · merged 4/6"]
    V1_5_0["v1.5.0 · Backend and scenarios<br/>213 units · merged 176/213"]
    V0_1_0 --> V0_2_0
    V0_2_0 --> V0_3_0
    V0_3_0 --> V0_4_0
    V0_4_0 --> V0_5_0
    V0_5_0 --> V0_6_0
    V0_6_0 --> V0_7_0
    V0_7_0 --> V0_8_0
    V0_8_0 --> V0_9_0
    V0_9_0 --> V0_10_0
    V0_10_0 --> V0_11_0
    V0_11_0 --> V0_12_0
    V0_12_0 --> V0_13_0
    V0_13_0 --> V1_0_0
    V1_0_0 --> V1_1_0
    V1_1_0 --> V1_2_0
    V1_2_0 --> V1_3_0
    V1_3_0 --> V1_4_0
    V1_4_0 --> V1_5_0
    V0_1_0 -.->|"3 deps"| V0_6_0
    V0_2_0 -.->|"4 deps"| V0_4_0
    V0_2_0 -.->|"6 deps"| V0_6_0
    V0_2_0 -.->|"3 deps"| V0_7_0
    V0_2_0 -.->|"9 deps"| V1_5_0
    V0_3_0 -.->|"4 deps"| V0_4_0
    V0_3_0 -.->|"14 deps"| V1_5_0
    V0_4_0 -.->|"3 deps"| V0_7_0
    V0_4_0 -.->|"6 deps"| V0_12_0
    V0_4_0 -.->|"3 deps"| V1_0_0
    V0_4_0 -.->|"23 deps"| V1_5_0
    V0_6_0 -.->|"17 deps"| V0_8_0
    V0_6_0 -.->|"3 deps"| V0_11_0
    V0_6_0 -.->|"5 deps"| V0_13_0
    V0_6_0 -.->|"3 deps"| V1_1_0
    V0_6_0 -.->|"17 deps"| V1_5_0
    V0_7_0 -.->|"8 deps"| V1_2_0
    V0_7_0 -.->|"5 deps"| V1_4_0
    V0_7_0 -.->|"8 deps"| V1_5_0
    V0_8_0 -.->|"3 deps"| V0_9_0
    V0_8_0 -.->|"5 deps"| V1_5_0
    V0_9_0 -.->|"6 deps"| V0_10_0
    V0_9_0 -.->|"4 deps"| V0_11_0
    V0_9_0 -.->|"13 deps"| V0_12_0
    V0_9_0 -.->|"7 deps"| V0_13_0
    V0_9_0 -.->|"5 deps"| V1_0_0
    V0_9_0 -.->|"7 deps"| V1_5_0
    V0_10_0 -.->|"3 deps"| V1_0_0
    V0_11_0 -.->|"4 deps"| V0_13_0
    V0_11_0 -.->|"3 deps"| V1_4_0
    V0_12_0 -.->|"3 deps"| V0_4_0
    V0_12_0 -.->|"26 deps"| V1_5_0
    V0_13_0 -.->|"5 deps"| V1_5_0
    V1_1_0 -.->|"9 deps"| V1_3_0
    V1_1_0 -.->|"6 deps"| V1_5_0
    V1_2_0 -.->|"4 deps"| V1_1_0
    V1_2_0 -.->|"8 deps"| V1_5_0
    V1_4_0 -.->|"3 deps"| V1_5_0
    V1_5_0 -.->|"4 deps"| V0_4_0
    classDef done fill:#dafbe1,stroke:#2da44e,color:#24292f;
    classDef mvp fill:#fff4d6,stroke:#d4a72c,stroke-width:3px,color:#24292f;
    classDef todo fill:#f6f8fa,stroke:#57606a,color:#24292f;
    class V0_1_0,V0_2_0,V0_3_0,V0_4_0,V1_1_0,V1_2_0 done;
    class V0_5_0 mvp;
    class V0_6_0,V0_7_0,V0_8_0,V0_9_0,V0_10_0,V0_11_0,V0_12_0,V0_13_0,V1_0_0,V1_3_0,V1_4_0,V1_5_0 todo;
```
<!-- roadmap-graph:end -->

## Progress telemetry

<!-- roadmap-telemetry:start -->
Generated by `scripts/roadmap-progress.py` from real records only — units.json observations (unit → PR) joined to the GitHub PR `merged_at` timeline. The `roadmap-telemetry` workflow re-runs the script and opens a regeneration PR whenever units.json changes on main. All of today's merges happened on a single day, so the time axis is hourly (KST); the curve is near-vertical because the day was — that is the data, not a rendering choice. As ordinary days pass, the same script stretches the axis on its own.

![Roadmap burn-up](roadmap-progress/burn-up.svg)

![PR merges per hour](roadmap-progress/activity.svg)

**The numbers.** 442 units: merged 358 · claimed 27 · unclaimed 46 · blocked_source 10. 358 merged units carry a PR timestamp, so 358 are on the curve (0 excluded). Unit completions run 16:42 → 07:50 KST; across all work, 1454 PRs merged between 15:16 and 07:56 KST, peaking at 100 merges in the 12-14 00:00 hour.

**Bottlenecks, measured — not vibes.**
- **Longest flat stretch: 16158.9 minutes (17:23 → 22:41 KST)**, between U45.1 and U43.2. The burn-up flattens whenever the work shifts from building units to deciding what the units are.
- **The BA02 trunk.** BA02 (browser-task identity) has merged; **248 of its 322 descendants have merged**, 74 remain.
- **The MY01 trunk.** MY01 (learner-memory contracts) has merged; **241 of its 300 descendants have merged**, 59 remain.
- **Ready now, mechanically:** U103, U145, U146 — the 3 unclaimed units whose predecessors are all merged.
- **Blocked clusters (10), grouped by the blank each unit's record names:** (ungrouped) **3** (U48.4, U54.2, U120) · Decider exact-route conformance **2** (BA07.1, BA07.2) · 'Sign in with ChatGPT' capabilities **2** (BK07.1, BK07.2) · Live SSU observation blanks **1** (BA15) · Cloudflare facets GA **1** (FC01) · Live-caption requirement unestablished **1** (VX08).
<!-- roadmap-telemetry:end -->
---

## v0.1.0 — Foundation

**Goal.** One reconciled spec, a trusted CI base, and an executable scaffold everything else stands on.

**Units.** B00 · B01 · B01.2 · B02 — all merged.

**Completion criteria.** Met: spec/source reconciliation landed, `ci` + `policy` workflows live,
scaffold builds and tests green.

**Upgrade notes.**
- *What's new:* the project exists as code, not just design — monorepo scaffold, CI bootstrap with
  trusted-base policy, and the demo-snippets contracts adopted byte-identical.
- *Unlocks:* every later version; nothing in the ladder has an unmet predecessor below this line.
- *Known gaps:* none at this stage.

## v0.2.0 — Collection core

**Goal.** Hold a student's credentials safely and turn a login into a bound, inventoried course list.

**Units.** U18 · U19 · U19.2 · U29 · U30 · U31 · BA01 — all merged.

**Completion criteria.** Met: encrypted credential vault with revoke, session handles with expiry,
timetable/Canvas binding, full-body course inventory with bounded fan-out and revision diff, and
the browser-agent contracts (BrowserTask / observation / receipts) defined.

**Upgrade notes.**
- *What's new:* the service can be handed a school account and comes back with what that account
  actually contains — courses, materials, revisions — through API/session routes, not screen scraping.
- *Unlocks:* the media pipeline (v0.3.0) and the browser runtime (v0.6.0).
- *Known gaps:* the evidence at this stage is contract/fixture-level; live-account behavior is
  verified at the MVP gate (v0.5.0), not here.

## v0.3.0 — Media pipeline

**Goal.** Turn a course's videos into timestamped Korean transcripts.

**Units.** U35 · U36 · U37 · U38 · U39 · U39.1 · ST01 · U42 — all merged.

**Completion criteria.** Met: source-backed video resolution via the Commons content-id route,
download prepare/complete, fixed-command audio extraction, metered STT chunk dispatch behind the
paid counter, transcript stitching with a timestamp index — and ST01's live conformance evidence:
one real 600-second, two-speaker Korean lecture chunk through the merged OpenRouter
`mai-transcribe-2` adapter, settled $0.016694 inside the $0.018370 reserve bound.

**Upgrade notes.**
- *What's new:* lectures become searchable text with word timestamps and speaker labels, at a
  measured cost of roughly $0.10 per audio hour (launch pricing through 2026-12-31).
- *Unlocks:* notice/date extraction and study pages (v0.4.0).
- *Known gaps:* the post-launch STT price is unannounced; one conformance chunk is not a WER figure.

## v0.4.0 — Digest & study

**Goal.** Close the demo loop: notices become calendar entries, transcripts become study pages.

**Units.** U43 · U44 · U49 · U51 · U61 · BK01 · FM01.1 · U45.1 · U43.1 · U49.1 · U40 · U46 · U47 ·
U48 · U43.2 · U48.1 · U46.1 — all merged.

**Completion criteria.** Met: notice and date-candidate extraction, calendar update/cancellation,
study-page draft generation, approved publication with read progress, and the bounded demo-path
synthetic readback (U61). BK01 adds the ProviderConnection contract and route registry (Decider
only via OpenRouter's pinned `perplexity/pplx-decider-v1.3`; MAI STT only via OpenRouter; BAZE as
its own `ssu-baze` identity, never disguised as direct OpenAI). FM01.1 pins the Lean project and
claim schema.

**Upgrade notes.**
- *What's new:* the full demo path exists end to end — collect → transcribe → digest → study page
  → readback — plus the first BYOK contract and the first formal-verification scaffold.
- *Unlocks:* the MVP gate (v0.5.0): everything the demo needs is built; what remains is making it run live.
- *Known gaps:* U61's readback is **synthetic**. This version is deliberately *not* called the MVP —
  see the boundary note at v0.5.0.

## v0.5.0 — MVP: the demo runs live

**Goal.** The demo path, running live end to end on a real account, on the deployed site.

**Why the boundary is here.** SPEC_DRAFT_v2 §0 (제품 자세 — 데모 우선, owner decision 2026-11-29)
sets the standard: this is a vibe-coding competition prototype, judged like a keynote-stage
iPhone prototype — **the criterion is that the demo path actually runs**, with hardening and
verification rigor only to the level the demo needs. v0.1.0–v0.4.0 built every unit on that path,
but their evidence is contract/fixture/synthetic and the deployed Workers then answered `/health` only (stage 2, PR #120, has since redeployed current main to all five — the gateway now also serves the web app and its two POST surfaces — but the live end-to-end slice still has not run). Declaring any of them "MVP" would name the parts, not the running demo. The MVP is therefore
the first version that is **not yet complete**: the one whose completion makes the demo run live.

**Units.** None — and that is the finding. The MVP gap is integration, deployment, and live
verification work, not unbuilt roadmap units. The version consists of four work items:

| # | Work item | State at landing |
|---|---|---|
| 1 | Web integration: PR #65 (UI v3, 시안 A–D) merged, with 시안 B 「스튜디오」 as the site basis (owner pick 2026-11-29 21:31 KST). B port grafted onto the #65 core on branch `claude/web-studio-b-20261129` @ cef9b218, transferred to the Codex lane (dots); graft verification (typecheck/test/build) still owed | in flight, not merged |
| 2 | **Deployment step 2**: bindings and secrets for the five Workers (today: health-only skeletons on workers.dev) | **gating item — not yet authorized** (separate owner authorization required) |
| 3 | Live slice on the owner's account: login (with takeover) → timetable → one course collected → video transcribed → study page → calendar, through the service | not yet run end to end; component evidence exists (live LMS session fills 2026-11-29, ORIGINALS_FIELDS 24/8; ST01 live call) |
| 4 | U61 live replacement: the readback shows the live slice's real output instead of synthetic fixtures | outstanding; depends on 1–3 |

**State update (2026-11-30).** Items 1 and 2 have since closed: the web integration landed and was released (PR #160; the production default is option C by owner decision, superseding the 시안 B basis in item 1), and deployment stage 2 was approved by the owner (2026-11-29 23:53 KST) and executed (PR #120) — as a redeploy of current main code to the five Workers; no bindings, secrets or data resources were created, because the code binds none (decisions.tsv stage-2 execution row). Items 3 and 4 remain open: the live slice has not run end to end, and U61 still serves the synthetic readback.

**Completion criteria (the MVP gate).** A visitor opens the deployed site, the demo runs on the
owner's real account through the whole path, and the readback they see is the live result.
Competition-submittable at this line; everything above it is depth, not demo.

**Upgrade notes.**
- *What's new for the user:* the difference between "the parts exist" and "it works" — a link you
  can hand to a judge.
- *Unlocks:* the completion stage (v0.6.0+), and the live-verification program the owner runs with
  the contributor (real accounts, compared against the current manual workflow — improvement,
  convenience, and whether RSI actually happens).
- *Known gaps:* item 2 was approved by the owner and executed (see the state update above); item 3's login still
  needs the owner's takeover click (smartID submit stalls under automation — measured, not a bug
  this version promises to remove).

---

## v0.6.0 — Browser runtime core

**Goal.** Give the browser agent an identity, an admission gate, and a computer it may use.

**Units.** BA02 · BA03.1 · BA03.2 · BA04.1 · BA04.2 · BA05 · BA06 · BA09 · BA10 · BA11 · BA16 ·
BA17 · DP01 · DP02 · DP03 · U33 · U33a · U34 — merged 17 · unclaimed 1.

**Entry criteria.** v0.5.0 gate passed; BA02 is already issued to the Codex lane (2026-11-29).

**Completion criteria.** Browser tasks run under a verified app-session principal (never
request-JSON identity), with durable paid records behind the existing counter, a typed runtime
computer service, portable encrypted auth state, human takeover, and a status surface.

**Upgrade notes.**
- *What's new:* the service stops being API-only — surfaces that exist only in a browser become
  collectable, and a human can take the wheel mid-task in the same session.
- *Unlocks:* BYOK metering joins this version's paid records (BK04, v0.7.0); memory capture
  proposals (MY03.1) build on BA02.
- *Known gaps:* ⚠ BA11 (SSU source observation) is `blocked_source` — it waits on the remaining
  ORIGINALS_FIELDS live blanks (literal selectors, cookie/API route matrix, the other courses'
  Canvas IDs, the 지각 row form). The 2026-11-29 live session filled the success probe and the
  attendance marker forms; the rest needs another owner-takeover session.

## v0.7.0 — BYOK & Decider routes

**Goal.** Students bring their own keys — SSU gateway, OpenAI, Anthropic, OpenRouter — metered
under the same US$5/user/day ceiling, with the Decider reachable only on its one pinned route.

**Units.** BA07.1 ⚠ · BA07.2 ⚠ · BK02 · BK03 · BK04 · BK05.1 · BK05.2 · BK06 · BK07.1 ⚠ · BK07.2 ⚠ ·
BK08 · BK09.1 · BK09.2 · BK10 — merged 10 · blocked 4.

**Completion criteria.** Typed credential envelopes under the existing vault, tenant-bound
provider factories, BYOK metering and receipts, a connections API/UI for per-route selection,
and an isolation proof (revoked key, exhausted credit).

**Upgrade notes.**
- *What's new:* the cost of running the demo stops being the operator's problem alone; each
  student's own quota carries their usage, visibly, per route.
- *Unlocks:* the Decider facade unblocks the browser graph (BA08) and voice dispatch (VX05);
  the Python tool bridge (PK03) spends through these factories.
- *Known gaps:* ⚠ BK06 (BAZE adapter) waits on filed evidence for BAZE product-use permission and
  the SSU account pricing profile — the 2026-11-29 console/docs measurement (no product-use
  prohibition found; credits = USD list price converted at a daily rate, no minimum charge)
  and that evidence is now filed in `docs/design/BAZE_GATEWAY_EVIDENCE.md` (PR #85) — the admission question was formally closed by the BK09.1/BK09.2 unit split (decisions.tsv, 2026-11-29 23:20 KST), and the adapter has since **merged (PR #119)**; its board state is `merged`. ⚠ BK07.1/BK07.2 wait on the
  official 'Sign in with ChatGPT' integration capabilities (registration, granted scopes, quota
  evidence). ⚠ BA07.1/BA07.2 wait on exact-route conformance for the pinned Decider
  (`perplexity/pplx-decider-v1.3` via the OpenRouter Decisions API) — the subject of the research
  packet currently with the Codex lane.

## v0.8.0 — Browser agent completion

**Goal.** The browser agent finishes a real collection job alone: observe → decide → act → readback.

**Units.** BA08 · BA12.1 · BA12.2 · BA13 · BA14 · BA15 ⚠ · FC01 ⚠ — merged 1 · unclaimed 4 ·
blocked 2.

**Completion criteria.** The observe-decide-permit-act-readback graph runs over the Decider
facade, session/API adapters carry the observed traffic, unsupported portions fall back to the
browser, the runtime registers as an MCP broker, and scheduling coalesces wakeups.

**Upgrade notes.**
- *What's new:* collection no longer stops at the first page shape it doesn't recognize.
- *Unlocks:* RSI tuning evaluation gets its browser surface (RI01/RI03); automation registration
  (AU02) binds to this scheduler.
- *Known gaps:* ⚠ BA12.1 waits on BA11's observed cookie/API route matrix. ⚠ BA15 (integration
  proof) waits on live SSU proof — unobserved school selectors/probes plus Cloudflare runtime
  readback. ⚠ FC01 (optional facets evaluation) waits on confirmation that Cloudflare facets are
  generally available; the demo path stays on plain Durable Objects until then.

## v0.9.0 — Learner memory & RSI

**Goal.** The service remembers how each student learns — with their permission, in their words —
and tunes itself only from verified examples.

**Units.** MY01 · MY02.1 · MY02.2 · MY03.1 · MY03.2 · MY04 · MY05.1 · MY05.2 · MY06 · MY07.1 ·
MY07.2 · MY08 · MY09 · MY10 · RI01 · RI02 · RI03 · RI04 · MY07.3 — merged 11 · unclaimed 8.

**Entry criteria.** MY01's predecessors are all merged, and MY01 itself has merged (PR #89) — as have the other three units the mechanical predecessor check named at the time (BA02, BK02, PK01). The board's current ready set is the one listed in the generated telemetry above.

**Completion criteria.** The Neural Wiki lifecycle runs end to end (evidence event → proposal →
Keep / Edit-and-keep / Not now / Don't remember → publish → projections), no manufactured
"mastery percentage" anywhere, and RSI promotion requires 3 verified examples from ≥2 runs plus
1 explicit feedback, inside the existing spend caps.

**Upgrade notes.**
- *What's new:* study pages stop being generic — an AdaptationPlan grounded in the student's own
  confirmed memory shapes them, and the student can read, edit, and delete that memory.
- *Unlocks:* retrieval corpora (v0.10.0) read the wiki as one of three authority-typed sources;
  feedback and experiments (v0.12.0) tune against it.
- *Known gaps:* none blocked — this version is purely unbuilt, the largest single block of work
  on the ladder (18 units).

## v0.10.0 — Retrieval (hybrid + sparse)

**Goal.** Answers grounded in the student's own materials, with receipts showing what was read.

**Units.** RAG-01 · RAG-02 · RAG-03 · RAG-04 · RAG-05 · RAG-05.1 · RAG-06 · RAG-07 · RAG-08 · SR01 ·
SR02 · SR03 · SR04 · SR05 · RAG-09 · RAG-10 — merged 13 · unclaimed 3.

**Completion criteria.** Typed hybrid retrieval over the three authority-typed corpora (course
evidence / Neural Wiki / episodic), dense index in Vectorize with eligibility and lifecycle in
DO SQLite/FTS, a bounded query loop, and a protected 120-query Korean evaluation (30 dev / 90
protected). Sparse retrieval runs anchors → whole-index search → ranked blocks → exact leaves,
with its budget on the receipt.

**Upgrade notes.**
- *What's new:* asking "where did the professor explain X" returns the exact span, its source,
  and what it cost to find.
- *Unlocks:* retrieval admission feeds the deletion proofs (FM04.2) and the optional exact-index
  refinement (FM06).
- *Known gaps:* ⚠ RAG-03 (embedding broker): the hosted-primary half of its empirical blank is closed — the bounded probe ran on 2026-11-29 and the OpenRouter Qwen3-Embedding-8B endpoint returned exactly 1,024-dimensional output (settled US$0.00000499); the unit was unblocked to `unclaimed` (decisions.tsv). The university gateway's embedding capability remains unmeasured, and Vectorize deployment still needs its own approval.

## v0.11.0 — Python kernel & refinable tools

**Goal.** The agent can write and run small, bounded Python tools — and propose improvements to
them that a human approves.

**Units.** PK01 · PK02 · PK02.1 · PK02.2 · PK03 · PK04.1 · PK04.2 · PK05 · TR01 · TR02 ·
PK02.3 — merged 9 · unclaimed 2.

**Completion criteria.** A per-user PythonKernelDO with an isolated container (no provider keys,
no browser profile, no direct credentials), a trusted tool bridge back through the action
gateway, an immutable package registry, and an end-to-end proof with one pure skill and one
bridged tool. Refinable-artifact proposals run in an isolated protected probe runner.

**Upgrade notes.**
- *What's new:* one-off data chores (a spreadsheet shape the LMS exports badly) become a cell
  the agent runs and shows you, not a feature request.
- *Unlocks:* grade-aware bundle activation (TR03, v0.13.0) and the INORI evaluator (IG02) run
  their evidence through this probe machinery.
- *Known gaps:* per-user Python tool artifacts are the one narrow, owner-approved exception to
  the configuration-only RSI surface — release-owned surfaces stay excluded.

## v0.12.0 — Ontology, feedback, experiments, automation

**Goal.** The service learns from what students do (with consent), tests changes honestly, and
offers to automate the repeated parts.

**Units.** FO01 · FO02 · FB01 · FB02 · EX01 · EX02 · AU01 · AU02 · GW01 · GW02 · GW03 · GW04 ·
GW05 · GW06 · GW06.1 · GW06.2 · SK08.1 · SK08.2 · SK08.3 · SK14 · SK01 · SK02 · SK03 · SK03.1 ·
SK03.2 · SK04 · SK05 · SK06 · SK07 · SK09 · SK10 · SK11 · SK12 · TF01 · TF02 · U41 · U45 · SK03.3 ·
SK03.4 · SK03.5 · SK03.6 · SK03.7 · SK03.8 · SK03.9 · SK03.10 · SK03.11 · SK03.12 ·
SK03.13 — merged 44 · claimed 1 · unclaimed 3.

**Completion criteria.** Source-scoped ontology drafts with provenance and frozen context views;
implicit-feedback ingestion that is consented, minimized, and initially off; an experiment
registry with fixed-horizon scorecards and kill/revert; automation proposals that become
scheduler bindings only on approval, revocable at any time.

**Upgrade notes.**
- *What's new:* repeated manual behavior (the thing you do every week by hand) comes back as a
  proposal you can accept — the workflow improvement the live-verification program measures.
- *Unlocks:* the memory/ownership lemmas (FM04.1) quantify over this version's lineage.
- *Known gaps:* the demo experiment policy (1 experiment/user, 2 variants, fixed horizon) is a
  design estimate, not a measured guarantee.

## v0.13.0 — Voice & INORI grades

**Goal.** Talk to the service, and let proven skill grades narrow — never widen — what it may do.

**Units.** VX01 · VX02 · VX02.1 · VX02.2 · VX03 · VX04 · VX05 · VX06 · VX07 · VX08 ⚠ · TR03 · IG00 ·
IG01 · IG02 · IG03 · IG04 · HZ01 · HZ02 · HZ03 · VS01 · VS02 — merged 13 · unclaimed 7 · blocked 1.

**Completion criteria.** Voice contracts and the web surface (mic consent, duplex playback)
work over the free paths; skill grades display from the canonical INORI catalog with lifecycle,
assessment, and execution grant kept as separate axes.

**Upgrade notes.**
- *What's new:* voice dispatch routes transcript-bound intents through the Decider, and the memory/skills surface shows a grade from the filed INORI catalog — or honestly shows a skill as ungraded when it has not been assessed.
- *Unlocks:* grade-aware activation (TR03) closes the refinable-tools story from v0.11.0.
- *Known gaps:* exactly one unit in this version is blocked (VX08). ⚠ VX03/VX04/VX07 no longer wait on the GPT-Live exposure blank: paid GPT-Live admission was rejected in round 3, and the three units were rescoped to recording + rolling MAI transcription and unblocked to `unclaimed`. ⚠ VX08 waits on an established standalone live-caption requirement (none exists; the lecture path stays on MAI). The INORI blank has closed: the canonical grade material was filed as `docs/design/INORI_GRADE_SOURCE.md` (PR #90/#93), IG01 has merged (PR #145), and IG02–IG04, TR03 and FM05 are `unclaimed`.

## v1.0.0 — Completion: formal verification & release

**Goal.** Prove the governed core keeps its promises, and call the roadmap done.

**Units.** FM01.2 · FM02 · FM03.1 · FM03.2 · FM04.1 · FM04.2 · FM05 · FM06 · FM07 · FM07.1 ·
FM07.2 · FM07.3 — merged 7 · unclaimed 5.

**State note.** Proof work is already underway ahead of its ladder position: the contributor's Lean lane (issue #59) has FM02, FM03.1, FM03.2, FM04.1 and FM04.2 claimed (FM01.2 merged in PR #105), with the memory-consumption and deletion bundles
model-checked and the budget model replayed against the real SQLite counter — readback 8/10,
two recorded differences (repeat-call re-reservation; unspent prior-day amounts not carried),
which is why those units are *claimed*, not merged. The ladder position expresses dependency
order (FM04.1 needs FO01; FM05 needs IG03), not a work ban.

**Completion criteria for v1.0.0 — and for the roadmap.**
1. All 153 units merged, including the three primary proof bundles
   (`canonical_memory_consumption_safe`, `promotion_preserves_boundary`,
   `governed_execution_preserves_exposure`) checked in CI with honest `sorry` = WIP labeling.
2. Every `blocked_source` blank resolved with filed evidence, or the unit formally retired by an
   owner decision recorded in decisions.tsv — no silent drops.
3. Live verification against the real workflow completed on the owner's and the contributor's
   accounts (per the owner's 2026-11-29 program): improvement over the manual workflow measured,
   convenience findings recorded, and RSI observed actually occurring — or honestly reported absent
   (protocol: `docs/design/LIVE_VERIFICATION_PROTOCOL.md`).
4. The MVP gate (v0.5.0) long since passed; the deployed service is the thing that was verified,
   not a staging copy.

**Upgrade notes.**
- *What's new:* the claims the design makes about memory, money, and permission stop being
  arguments and become theorems with a CI check behind them — model verification of the proved
  core, stated as such, never dressed up as proof of the production system.
- *Unlocks:* whatever comes after the roadmap — the service is a product now, not a plan.
- *Known gaps:* ⚠ FM05 waits on the same INORI blank as v0.13.0; if that source is never
  connected, criterion 2 forces the honest outcome — retire FM05 by decision, don't fake the grade.
## v1.1.0 — Task orchestration and durable execution

**Goal.** Give every piece of work a typed, durable execution core: task and stage
contracts, a DAG scheduler that survives restarts inside UserRuntimeDO, retry
semantics that separate transport failure from external-effect uncertainty, and a
receipt for every stage.

**Units.** OR01 · OR02 · OR03 · OR04 · TX01 · OR05 — all merged.

**State note.** Extension stage (Round 4 design §7.1; ladder extension confirmed by
the owner 2026-11-30, decision row 20261130-0904-254). Round 5 added TX01 to this
stage and the plugin-admission chain to v1.3.0.

**Upgrade notes.**
- *What's new:* work stops being a chain of ad-hoc calls and becomes scheduled
  tasks with checkpoints, resumption, and failure isolation (OR01–OR04).
- *Unlocks:* the effort policy (v1.2.0) and executor routing (v1.3.0) attach to
  the task contracts defined here.

## v1.2.0 — Thinking policy and effort-aware model routing

**Goal.** Make thinking effort a computed, receipted decision: a five-level budget
contract, a deterministic effort policy (base task budgets, escalation signals,
the flash-tier Max rule), and cheapest-qualified model assignment admitted against
the paid counter.

**Units.** ER01 · ER02 · MR01 · MR02 · MR03 · MR04 · MR05 — all merged.

**Upgrade notes.**
- *What's new:* model choice and effort stop being defaults and become policy
  outputs with receipts (ER01/ER02, MR01/MR02; Round 5 extended the routing chain
  with MR03–MR05).
- *Unlocks:* executor routing can price and admit work per task type instead of
  per call.

## v1.3.0 — Executor routing and parallel orchestration

**Goal.** Register the executors (main agent, subagent, browser agent, Python
kernel, deterministic plugin, Decider) with capability and authority boundaries,
run parallel lanes under claim leases with fencing, compute the ready frontier so
no lane idles silently, and verify artifacts independently.

**Units.** AR02 · AR03 · AR04 · AR01 · OR06 · OR07 · OR08 · OR09 — merged 4 · unclaimed 4.

**Upgrade notes.**
- *What's new:* parallelism becomes governed — claims carry generations and
  heartbeats, stale claims are reassigned, and the ready-frontier scheduler
  (AR03) works in the tracker claim vocabulary.
- *Unlocks:* the plugin admission chain (OR06–OR09) and progressive delivery
  gates have registered executors to route to.

## v1.4.0 — Artifact productivity, skills, progressive delivery and caching

**Goal.** Turn the orchestration core into student-visible productivity: vendored
skills with provenance, assignment artifact bundles behind common contracts, an
image broker with its own accounting, first-usable-draft delivery behind
mandatory quality gates, and semester precomputation with a cache lifecycle.

**Units.** IM01 · PD01 · CA01 · MR06 · SK15 · SK16 — merged 4 · unclaimed 2.

**Upgrade notes.**
- *What's new:* drafts arrive progressively instead of at the end, and repeated
  semester work is precomputed once per tenant (IM01, PD01, CA01, MR06).
- *Unlocks:* the scenario stage (v1.5.0) binds real backends behind finished
  artifact contracts.

## v1.5.0 — Backend binding and scenario integration

**Goal.** Bind the designed system to the real backend: the Durable Object classes
and BrowserAuthEnv ports, the private R2 vault with immutable commit and
readback, gateway serving of the production web build, and deployment secrets
with per-user connection registration — then prove the canonical scenarios end
to end.

**Units.** BE01 · BE01.1 · BE01.2 · BE02 · BE03 · BE03.1 · BE04 · BE05 · BE06 · BE07 · DP03.1 ·
DP03.2 · DP03.3 · BE08 · DP04.1 · DP04.2 · DP04.3 · DP04.4 · DP04.5 · DP04.6 · DP04.7 · BK11 ·
LV01 · LV02 · LV03 · LV04 · LV05 · LV06 · LV07 · LV08 · LV09 · LV06.1 · DP04.8 · DP04.9 · DP04.10 ·
DP04.11 · DP04.12 · SK03.14 · DP04.13 · DP04.14 · DP04.15 · DP04.16 · DP04.17 · DP04.19 · DP04.18 ·
DP04.20 · DP04.21 · DP04.22 · DP04.23 · DP04.24 · SK03.15 · DP04.25 · DP04.26 · DP04.27 · SK05.1 ·
DP04.28 · DP04.29 · DP04.30 · DP04.31 · TF01.1 · DP04.32 · DP04.33 · SK05.2 · SK06.1 · SK05.3 ·
DP04.34 · TF01.2 · DP04.35 · DP04.36 · U34.1 · DP04.37 · DP04.38 · DEP01 · TF01.3 · SK07.1 ·
DP04.39 · LV10 · TF01.4 · DP04.40 · U29.2 · DP04.41 · DP04.42 · U51.1 · U52 · BK04.1 · U31.1 ·
DP04.43 · DP04.44 · U46.2 · LV02.1 · SEC01 · GW07 · U48.2 · DEP02 · LV02.2 · U48.3 · U48.4 ⚠ ·
U51.2 · DP04.45 · U53 · U54 · U55 · U56 · U57 · DP04.46 · BK11.1 · U59 · U52.1 · U48.5 · U60 · U62 ·
U63 · U64 · U65 · U66 · U67 · U68 · U54.1 · DP04.47 · DP04.48 · U54.2 ⚠ · U55.1 · DP04.49 · U69 ·
U70 · U71 · U72 · U73 · U74 · U75 · U76 · DP04.50 · DP04.51 · DP04.52 · DP04.53 · DP04.54 · U77 ·
DP04.55 · U78 · U79 · DP04.56 · U80 · DP04.57 · U81 · SEC01.1 · DP04.58 · U82 · U83 · U84 · U85 ·
U86 · DP04.59 · U87 · U88 · U89 · U90 · U91 · U92 · U93 · SEC01.2 · U94 · U95 · U96 · U97 · U98 ·
U99 · U100 · U101 · U102 · U103 · U104 · U105 · U106 · U107 · U108 · U109 · U110 · U111 · U112 ·
U113 · U114 · U115 · U116 · U117 · U118 · U119 · U120 ⚠ · U121 · U122 · U123 · U124 · U125 · U126 ·
U127 · U128 · U129 · U130 · U131 · U132 · U133 · U134 · U135 · U136 · U137 · U138 · U139 · U140 ·
U141 · U142 · U143 · U144 · U145 · U146 — merged 176 · claimed 26 · unclaimed 7 · blocked 3.

**Upgrade notes.**
- *What's new:* the gap between the fixture demo and the deployed service closes;
  BE05 runs the canonical scenarios against real bindings where authorized and
  deterministic fixtures elsewhere.
- *Unlocks:* live verification on real accounts measures the deployed thing, not
  a staging copy.
