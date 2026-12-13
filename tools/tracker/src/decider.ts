import type { DecisionPort, PaidMeter } from "../../../packages/contracts/src/model.js";
import { decide } from "../../../packages/core/src/decider.js";
import { PINNED_DECIDER_MODEL } from "../../../packages/contracts/src/provider-connection.js";
import { canonicalJson, sha256Hex } from "./util.js";

// Residual Decider adapter (answer section 2). The Decider is
// consulted ONLY for the five residual ambiguity classes, behind the
// deterministic guards, and only through the repository's existing
// decide() facade — never a chat model, never a raw provider call.
// The owner set the orchestration layer's paid budget to US$3 in total,
// with no reset (2026-11-30; supersedes D4's US$1/month sub-cap), and the
// Decider stays disabled when the spend to date cannot be verified. The
// live port is wired only by the CLI `consult` command when the parameter
// manifest says live (see decider-openrouter.ts, spend-ledger.ts);
// otherwise the result is a NOT_RUN receipt and the residual question is
// handed to a human unchanged.

export const TRACKER_DECIDER_TOTAL_CAP_USD = 3;

export type ResidualClass =
  | "collaborator_ranking"
  | "semantic_split"
  | "help_interpretation"
  | "escalation_summary"
  | "capability_mapping";

export interface ResidualPacket {
  readonly residualClass: ResidualClass;
  readonly question: string;
  /** Candidate answers; the Decider may only choose among these. */
  readonly candidates: readonly { readonly id: string; readonly label: string }[];
  readonly snapshotHash: string;
}

export type DeciderConsultResult =
  | { readonly status: "not_run"; readonly reason: "decider_unconfigured" | "cap_unverifiable"; readonly receipt: string }
  | { readonly status: "abstained"; readonly reason: string; readonly receipt: string }
  | { readonly status: "advised"; readonly choiceId: string; readonly model: string; readonly accountedUSD: number; readonly receipt: string };

export interface DeciderDeps {
  /** Null = no Decider wired in this environment. */
  readonly port: DecisionPort | null;
  /** Paid meter over the shared counter; required for any live call. */
  readonly meter: PaidMeter | null;
  /** Total orchestration spend to date (USD, settled + exposure) from the
   * spend ledger. The adapter cannot verify the cap without it. */
  readonly spentToDateUSD: number | null;
  readonly currentSnapshotHash: string;
}

export async function consultDecider(packet: ResidualPacket, deps: DeciderDeps): Promise<DeciderConsultResult> {
  const packetHash = sha256Hex(canonicalJson(packet));
  // Guard 1: the packet must describe the current snapshot.
  if (packet.snapshotHash !== deps.currentSnapshotHash) {
    return { status: "abstained", reason: "STALE_SNAPSHOT", receipt: `decider-abstain:${packetHash}:stale` };
  }
  // Guard 2: no port wired -> deterministic core only (NOT_RUN).
  const port = deps.port;
  if (port === null) {
    return { status: "not_run", reason: "decider_unconfigured", receipt: `decider-not-run:${packetHash}:unconfigured` };
  }
  // Guard 3: the total cap must be verifiable, and the call must be
  // metered; otherwise the Decider stays disabled.
  const meter = deps.meter;
  if (meter === null || deps.spentToDateUSD === null) {
    return { status: "not_run", reason: "cap_unverifiable", receipt: `decider-not-run:${packetHash}:cap-unverifiable` };
  }
  const remaining = TRACKER_DECIDER_TOTAL_CAP_USD - deps.spentToDateUSD;
  if (remaining <= 0) {
    return { status: "abstained", reason: "DECIDER_BUDGET_EXHAUSTED", receipt: `decider-abstain:${packetHash}:budget` };
  }
  // The port is wrapped in the paid meter with the remaining cap as
  // the bound, so the spend is reserved before the call
  // and accounted from the decision's own receipt.
  const meteredPort: DecisionPort = {
    choose: (request) =>
      meter.run(remaining, async () => {
        const decision = await port.choose(request);
        return { value: decision, accountedUSD: decision.receipt.accountedUSD };
      }),
  };
  const outcome = await decide(
    {
      tenantId: "tracker",
      requestId: `tracker-decider-${packetHash.slice(0, 16)}`,
      state: { residualClass: packet.residualClass, snapshotHash: packet.snapshotHash },
      question: packet.question,
      choices: packet.candidates.map((c) => ({ id: c.id, description: c.label })),
    },
    { port: meteredPort, allowedChoiceIds: packet.candidates.map((c) => c.id) },
  );
  if (outcome.status === "decided") {
    return {
      status: "advised",
      choiceId: outcome.decision.choiceId,
      model: PINNED_DECIDER_MODEL,
      accountedUSD: outcome.decision.receipt.accountedUSD,
      receipt: outcome.decision.receipt.providerRequestId,
    };
  }
  return { status: "abstained", reason: outcome.reason, receipt: `decider-abstain:${packetHash}:${outcome.reason}` };
}
