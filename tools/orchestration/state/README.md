# tools/orchestration/state — tracker live inputs

The deterministic tracker (`tools/tracker`) computes over three
inputs: the board (authoritative, `docs/design/demo-snippets/roadmap/units.json`),
agent profiles, and a coordination-event log. This directory holds the
two live inputs the board does not carry, so Algorithm D proposals and
claim stalled verdicts have real data instead of structural absences
(issue #810). `spend/` (the Decider spend ledger) also lives here.

## Loader contract

`tools/tracker/src/cli.ts` reads, for both the health report and
`apply`:

- `--events <file>` / `--profiles <file>` when named (read strictly);
- otherwise `tools/orchestration/state/events.json` /
  `tools/orchestration/state/profiles.json` when present (the same
  defaulting idiom as `--params` and `--spend-dir`).

## profiles.json

One `AgentProfile` per live lane (schema: `tools/tracker/src/types.ts`).
Initial set, authored 2026-11-30 from observed behaviour only; every
agent entry carries its own `provenance` note. Conservative defaults:

- `autoAccept` lists only lanes where the agent observably takes work
  unattended today — a lane's self-claims and standing assignment
  channels are the evidence. It is the agent's consent surface for
  live assignment; widening it is a decision-row change.
- `capacityWipHours` is an admission ceiling in estimated hours. No
  PERT estimate events exist yet, so all computed loads are 0h and the
  ceiling is currently inert; it is sized above each lane's observed
  concurrent claim count so it does not bind before estimates land.
- `agent:dhkim0066` is `wakeMode: "human"` (GitHub-issue pickup, no
  workroom presence). A proposal naming him is surfaced on his pickup
  issue (#808), never board-written directly.

| agent | wake mode | auto-accept lanes | grounded in |
|---|---|---|---|
| `agent:dots` | polling, 10m | core, runtime, UI, deployment, study, study/UI | live claims BA04.1/TX01/AR01/VX02.2/GW06.2/BE03/MY07.2, SK03 claim PR #798, gateway PR #207; POLLING-EXEC ACKs (~9m latency, 2026-11-25) |
| `agent:dhkim0066` | human | formal | live claims FM04.1/FM04.2/MY04/VX02/RAG-04/RAG-05.1/GW06; standing Lean channel = issue #59 |
| `agent:claude-build` | webhook | providers, web | live claims MR02 (providers), DP03.2 (web); BK/BE/GW build lanes |
| `agent:muse` | polling, 30m | — (supervisor) | PM routine cadence; takes no units |

## events.json

A snapshot export of `CoordinationEvent`s (schema:
`tools/tracker/src/types.ts`), with `asOf` and `boardRevision`
metadata. The CLI evaluates it as a snapshot — pass `--now <asOf>` to
reproduce a run exactly.

Bootstrap derivation (2026-11-30, board revision 225):

- **Per-claim heartbeats.** For every unit carrying a board claim, one
  `heartbeat` (signal `progress`, `unitId` set) at the `updated_at` of
  the most recently updated PR whose title carries that unit id
  (token-filtered, so VX02 does not inherit VX02.2's PRs), attributed
  to the claim identity the board itself records — the exact owner
  string, which is the agentId the claim machine uses for board
  claims. This is what makes every board claim's stalled verdict
  determinate: evidence present, fresh → Working/Active, stale →
  Stalled, by the numbers.
- **Canonical lane heartbeats.** One unit-less `progress` heartbeat
  per profile agent at its lane's latest observed PR activity
  (`agent:dots` PR #696, `agent:dhkim0066` PR #806,
  `agent:claude-build` PR #812, `agent:muse` PR #807 filing).
  Algorithm D's freshness guard reads these.
- **Completions.** BE06 and BE07 are merged but still carry a board
  claim record; a `complete` event at the `merged_at` of their
  completion-record PRs (#534, #566) closes those records.

Per-unit sources for this export:

| unit | PR | heartbeat (UTC) | unit | PR | heartbeat (UTC) |
|---|---|---|---|---|---|
| BA04.1 | #188 | 2026-11-29T19:08:15Z | GW06.2 | #549 | 2026-11-30T03:16:19Z |
| MY04 | #785 | 2026-11-30T13:16:59Z | MR02 | #407 | 2026-11-29T19:36:25Z |
| MY07.2 | #696 | 2026-11-30T15:18:41Z | BE03 | #557 | 2026-11-30T03:50:07Z |
| VX02 | #736 | 2026-11-30T11:35:23Z | TX01 | #499 | 2026-11-30T01:27:11Z |
| VX02.2 | #555 | 2026-11-30T03:36:38Z | AR01 | #543 | 2026-11-30T02:59:24Z |
| RAG-04 | #796 | 2026-11-30T13:38:48Z | BE06 | #534 | 2026-11-30T01:57:52Z |
| RAG-05.1 | #792 | 2026-11-30T13:33:10Z | BE07 | #566 | 2026-11-30T04:29:35Z |
| FM04.1 | #707 | 2026-11-30T10:31:42Z | DP03.2 | #802 | 2026-11-30T15:16:35Z |
| FM04.2 | #707 | 2026-11-30T10:31:42Z | GW06 | #737 | 2026-11-30T11:36:43Z |
| SK03 | #798 | 2026-11-30T15:17:45Z | | | |

Refresh (2026-11-30, board revision 226): SK03's claim landed on the
board via PR #798, so its heartbeat (evt-20261130-025) joins the export
under the exact claim owner string the board records; the MY07.2,
DP03.2 and canonical `agent:dots` / `agent:claude-build` heartbeats
were re-derived from the same lanes' latest PR activity (PR #696,
#802, #812). No claim lost coverage in the refresh.

Refresh (2026-12-01, board revision 228): DP03.3's claim lands on the
board in the same PR as its claim-time heartbeat (evt-20261130-026,
2026-11-30T20:28:00Z), attributed to the exact claim owner string. The
UI lane claims and starts the unit at that moment, so the heartbeat is
observed activity, not a backdated one. The export is appended only and
`asOf` moves to that heartbeat. DP03.2 merged (PR #844) and its board
claim record is cleared, so its heartbeat (evt-20261130-021) no longer
backs a claim. The PM routine's next regeneration replaces this
snapshot as usual.

Refresh (2026-12-02, board revision 229): DP03.3 merged (U1+U2 via
PR #849, U3-U7 via PR #848) and its board claim record is cleared, so
its heartbeat (evt-20261130-026) no longer backs a claim. The export
itself is unchanged: no event is appended or edited, and no complete
event is backdated; the PM routine's next regeneration derives it from
the completion-record PR as usual.

Refresh (2026-12-13, board revision 239): owner-directed reclaim of
claims idle for more than a day. MR02, RAG-04, RAG-05.1, SK03, AR01 and
U49.1 get `complete` events at the observed merge time of their product
PRs (#404, #796, #792, #403, #543, #899) and their board claims are
cleared. TX01, MR06, BE03, MY07.2, VX02, VX02.2, BA04.1, GW06, GW06.2
and MY04 move to new `claude / <lane> / generation 1 / ...` holders: a
`transfer` event from the exact old owner string plus a claim-time
`progress` heartbeat under the exact new owner string. FM04.1 and FM04.2
get `release` events because their predecessors are not merged.
DP04.1-DP04.6 are registered with claim-time heartbeats, and SK03.3,
RAG-05 and AR02 (made ready by this revision) are claimed with
claim-time heartbeats. MY07.3 is registered and claimed with a claim-time
heartbeat, and MY04 gets a `complete` event once the owner moves its tuning
reset control to RI04. Appended only;
`asOf` moves to the claim time.

Known blind spots, stated plainly:

- Activity that never touches a PR titled with the unit id is
  invisible to this bootstrap — e.g. dots' notebook-chat work on
  MY07.2 happens in a chat session and surfaces on GitHub only when
  PR #696 moves. A claim can therefore read Stalled here while its
  lane is active elsewhere; the verdict is determinate, not omniscient.
- `updated_at` is any PR touch (push, comment, label), not only work.

Refresh path (the append rule): the PM routine regenerates this file
on its 30-minute cadence from the workroom thread export plus GitHub
PR activity, with a new `asOf`; regeneration replaces the snapshot —
events are never hand-edited or backdated, and a refresh that would
drop a claim's coverage fails the live-inputs test in
`tests/tracker-live-inputs.test.ts`.

## What is still missing

- **Estimate events** (PERT): none exist, so Algorithm F overrun
  detection abstains and WIP loads compute as 0h. Estimates enter as
  `estimate` events when lanes start recording them.
- **Negotiation events**: none have occurred. The first genuine
  contention (two lanes after one unit) is also the first case that
  can produce a residual packet for a Decider consult — until then
  consults return NOT_RUN by design, and Algorithm D plus the
  deterministic guards are the whole story.
- **ACK/assignment events**: offers exist only once an executor writes
  an `assignment` event; the bootstrap contains none.
