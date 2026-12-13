# tools/orchestration — installed orchestration kernel

The claim-plane kernel of the distributed agent orchestration system
(repository `distributed-agent-orchestration`, `kernel/src`), installed
here by its Skill installer. LMS-BOT is one of the two projects that
system was generalized from; this installation brings back the part
LMS-BOT did not have — the owner's 2026-11-30 revision of claim
exclusivity (negotiate, cooperate, call a supervisor, yield).

| File | Role |
|---|---|
| `kernel/lease.ts` | Generation-fenced grants: atomic acquire, CAS recovery, fenced writes, same-content handoff (generation + 1), pair cooldowns, carve-outs for split children, verdict binding |
| `kernel/negotiation.ts` | join / share / split / takeover requests, holder response, counter-proposal, supervisor escalation, absolute deadline, separate commit transaction |
| `kernel/yield.ts` | Measured yield pressure; proposes, never authorizes |
| `kernel/scope.ts`, `kernel/canonical.ts` | Resource-scope semantics, canonical digests |
| `MANIFEST.json` | Source commit and sha256 of every installed file |
| `parameters.json` | This project's parameter manifest (parameter / convention / invariant, with sources) |

## Rules

- **Do not edit `kernel/` in place.** Change the kernel upstream and
  re-install. `tests/tracker-negotiation.test.ts` re-hashes every file
  against `MANIFEST.json`, so an in-place edit fails `ci`.
- The only consumer is `tools/tracker/src/negotiation.ts`, which folds
  the coordination log through these reducers. Like the rest of the
  tracker, it writes nothing.

## Re-install / verify

From a checkout of the orchestration repository:

```
node skill/scripts/install.mjs --target <LMS-BOT checkout> --modules negotiation,yield
node skill/scripts/install.mjs --verify --target <LMS-BOT checkout>
```

## Negotiation events

A negotiation is driven by coordination events of kind `negotiation`,
each carrying one kernel command:

```json
{ "kind": "negotiation", "eventId": "e1", "at": "2026-11-30T10:00:00Z",
  "command": { "type": "open", "id": "n1", "kind": "takeover", "resource": "AR02",
               "requester": "agent-b", "generation": 1, "manifestHash": "AR02@1.3.0",
               "proposal": { "scopes": [], "children": [], "evidence": ["overrun p80"], "reason": "holder overrun" } } }
```

`generation` is the value the health report lists for the unit;
`manifestHash` is `<unit_id>@<version>` from the board. Other command
types: `respond` (accept / reject / yield), `counter`, `accept_counter`,
`escalate`, `supervise` (approve / approve_modified / reject / order_yield
/ defer — supervisors are agents whose profile lists role `supervisor`),
`withdraw`, `commit` (a takeover commit carries the receiver's
`acceptedHash`, which must equal the holder's recorded content).

## Live residual Decider and the US$3 budget (owner activation, 2026-11-30)

The owner turned the tracker's residual Decider on and set the
orchestration layer's paid budget to **US$3 in total, with no reset**
(this supersedes decision D4's US$1/month sub-cap). Both are recorded
in `parameters.json` (`decider.*`, `budget.usdCeiling`).

- **Route.** The pinned model is `perplexity/pplx-decider-v1.3`.
  - The unsuffixed route answers 404 on this account.
  - The owner approved the `perplexity/pplx-decider-v1.3:free` route, which resolves to `perplexity/pplx-decider-v1.3-20261112`.
  - A resolved model outside the `perplexity/pplx-decider-v1.3` line is rejected. There is no fallback model.
- **Budget.** Every live call is admitted against the spend ledger in `state/spend/`: one write-ahead record file per call.
  - The record is replayed through the kernel's reservation reducer (`kernel/budget.ts`).
  - Each call reserves its maximum at the paid price ($0.02/M input), even on the free route.
  - It settles from the provider's reported usage.
  - A call with an unknown outcome keeps its maximum: there is no refund.
  - Commit the record files with your PR; the merged history is the ledger.
- **Run.**
  ```
  NODE_USE_ENV_PROXY=1 LMS_BOT_LIVE_PAID=1 OPENROUTER_API_KEY=<surrogate> \
    node --import tsx tools/tracker/src/cli.ts consult \
    --board docs/design/demo-snippets/roadmap/units.json --packet <packet.json> --live
  ```
  - The key is a surrogate swapped by the egress proxy, as for `scripts/run-live-openrouter-speech.py`.
  - `NODE_USE_ENV_PROXY=1` makes Node's `fetch` use that proxy. Without it the request goes out direct and gets a 401.
  - Without every switch, the result is the NOT_RUN receipt.
- **What the Decider may do.** It only picks among the packet's candidates. A choice probability below 0.7 counts as unsettled, and nothing acts on it.

## Board writes, live assignment and split execution (owner activation, 2026-11-30)

`parameters.json` `execution.boardWrites`, `liveAssignment` and
`splitExecution` are `live`. They run only through:

```
node --import tsx tools/tracker/src/cli.ts apply \
  --board docs/design/demo-snippets/roadmap/units.json \
  [--events events.json] [--profiles profiles.json] [--now iso] [--write]
```

- **Plan.** `apply` turns two things into one typed board patch:
  - Algorithm D's eligible proposals become claims for agents whose profile opts into the lane and whose heartbeat is fresh.
  - Committed split negotiations become `add_split_children`.
- **Write.** Without `--write` the command only prints the patch. With `--write` it re-reads the board, refuses a moved revision, and rewrites only the touched units plus the revision line.
- **Land.** Commit the board change in a PR. The `ci` + `policy` gate decides as for any change; nothing is pushed to main.
- **Off switch.** Setting a value back to `proposal-only` turns that path off.
