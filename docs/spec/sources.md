# B00.1 · LMS-BOT source reconciliation

Scope: competition demo source and task handoff only. Baseline: LMS-BOT
`7d0a3714a43d68011f635f4ac4c4c5c26103c636`. The earlier tree named by the
build draft (`a170f8ee0c2983418f7ea265c433d651e18e0775`) is five commits
behind this pin, with no divergence. The delta includes current project
guidance, the build drafts, standalone demo snippets and UI reference assets;
it does not install SpecKit or the product workspace.

## Authority and provenance

- [AGENTS](../../AGENTS.md) is the work constitution; [spec v2](SPEC_DRAFT_v2.md)
  owns requirements. [DESIGN](../design/DESIGN.md), [PRODUCTION_PLAN](../design/PRODUCTION_PLAN.md)
  and [CI_PLAN](../design/CI_PLAN.md) are the revised source baselines;
  [BUILD_DRAFT](../design/BUILD_DRAFT.md) §3 narrows the selected demo work and
  orders its builder units. [README](../../README.md) is the current path map.
  Do not restore superseded Worker paths or the full production dependency
  closure. The merge design requires `ci` and `policy`, no tier; this
  reconciliation neither installs nor runs those checks.
- [ORIGINALS_FIELDS](../design/ORIGINALS_FIELDS.md) §§1–9 is an extraction,
  not a new examination of the underlying private originals or fresh runtime
  evidence. Its own granularity is **21 resolved / 11 blanks / 1 conflict**.
  Historical observations and conventions below are cited at that evidence
  level. Source-specific identifiers, account values, timetable and raw
  private source content are not reproduced here.

## Resolved fields used by the demo

| Extract section | What carries forward | Planned consumer |
|---|---|---|
| §1 | Use the approved LMS login surface and explicit user takeover when needed. An indeterminate submit is not a successful login or an instruction to repeat it. Keep source sessions distinct. | collector U18–U19; gateway takeover handoff |
| §2, §6 | Attendance is the displayed attendance marker, not a progress percentage; use captured timetable/source identities, not orientation examples, to bind classes. Attendance is not a headline demo feature. | collector U29–U31 |
| §3 | Verify that each media or attachment artifact retains its source reference. Source-specific routes and captures are not reproduced here. | collector U30–U31, media U35 |
| §4 | Validate original media; mono 16 kHz, 64 kbps MP3, 600 s default chunks, zero overlap. Preserve offsets, request diarization and word timestamps with clean transcription, optional ko/en hint and source spacing of 3 s unless a documented adapter replaces it. Stitch segment text or top-level text in order with blank lines between chunks; empty chunk fails. Resume completed artifacts and track per-chunk cost. | media U36–U39; gateway broker |
| §5 | Stable unit and source locators, header → cue → body → summary → read check, dale-ui semantic tokens/markers, source counts and desktop/mobile checks. Static share omits saved progress. | study U49/U51; web/vault |
| §8 | Speech settings are supplied; not a verified speech model, price, or live provider profile. BUILD_DRAFT §1 names `gpt-6.1-terra` as a text-only profile; that does not fill the original-model blanks or verify account access. | gateway/provider contracts; media U38 |

## Original blanks retained

| ID | Extract section | Unresolved original field | Later evidence boundary |
|---|---|---|---|
| B01 | §1 | Literal integrated-login and form DOM selectors | Approved observation for U19 |
| B02 | §1 | Positive smartID success probe | Approved observation for U19 |
| B03 | §2 | Literal attendance marker DOM selector | Optional attendance scope, not a selected demo blocker |
| B04 | §3 | Per-operation authorized source access matrix | Authorized source captures for U30/U31 |
| B05 | §4 | Underlying original STT model ID | Compatible speech profile required before live U38 |
| B06 | §6 | Per-course Canvas ID bindings | Captured course mapping for U29/U30; isolated historical hint is not a binding table |
| B07 | §7 | Exact DeepSeek harness source and revision | Owner-provided locator only; not a selected demo blocker |
| B08 | §8 | Concrete model IDs in originals | Original-provenance blank; separate text direction above |
| B09 | §8 | Pricing revision | Must be verified before paid STT; historic costs are not a rate card |
| B10 | §9 | smartID interaction expiry | Not inferred from an observed wait |
| B11 | §9 | Browser idle limit | Requires separate policy or observation |

**Original conflict C01 (§5):** study skill calls for browser storage; the
school workflow records server DB progress. For this demo, the revised
architecture and BUILD_DRAFT §1 choose server-authoritative SQLite. Browser
cache may assist presentation but may not override server progress. This is a
design decision, not reconciliation of the historical statements. U51's
acceptance remains reload + server readback and a static export without progress.

## Worker and SpecKit handoff

| Current directory | Scope for future task cards |
|---|---|
| `workers/gateway/` | Session/takeover, single action gateway, paid broker and user-scoped runtime boundaries |
| `workers/collector/` | LMS/u-Saint/Canvas session, timetable, body-based collection, source discovery |
| `workers/media/` | Resolve, download, prepare audio, transcribe, stitch with persisted evidence |
| `workers/digest/` | Notice digests and dated calendar candidates from verified evidence |
| `workers/study/` | Evidence packs, draft pages and exact-revision publication handoff |

Shared contracts remain under `packages/contracts/`; app and server-side
progress owners remain `apps/web/` and `packages/vault/`. These are plan
paths, not working Workers. At the pinned tree, `.specify/specs/` contains
only `.gitkeep`, with no tasks file anywhere in the tree. **Task amendments:
N/A (no existing targets).** Reuse this reconciliation when real task files
are authorized and generated; do not create substitute templates here.
The standalone workspace under `docs/design/demo-snippets/` does not change
that absence. No credentials, services, paid execution, provider compatibility,
or product runtime were exercised.
