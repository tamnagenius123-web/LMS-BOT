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
