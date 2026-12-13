import { readFile } from "node:fs/promises";
import { consultDecider } from "./decider.js";
import type { DeciderConsultResult, ResidualPacket } from "./decider.js";
import { OpenRouterDecisionsPort } from "./decider-openrouter.js";
import { boardSnapshotHash } from "./regenerate.js";
import { NANO_PER_USD, SpendLedgerMeter, loadSpendRecords, remainingNano, replay, usdToNano } from "./spend-ledger.js";
import type { SpendPolicy } from "./spend-ledger.js";
import type { Board } from "./types.js";
import { canonicalJson, sha256Hex } from "./util.js";

// `consult`: ask the residual Decider one closed-choice question about the
// current board snapshot. Live only when every switch is on — the
// parameter manifest's decider mode is "live" (owner activation), the
// caller passes --live and sets LMS_BOT_LIVE_PAID=1, and an API key (a
// proxy-swapped surrogate) is in OPENROUTER_API_KEY. Anything less is the
// NOT_RUN receipt. Every live call is admitted and recorded by the spend
// ledger under tools/orchestration/state/spend/ (commit those files).

interface Param<T> { readonly value: T }
export interface LiveDeciderConfig {
  readonly mode: string;
  readonly pin: string;
  readonly route: string;
  readonly endpoint: string;
  readonly minChoiceProbability: number;
  readonly timeoutMs: number;
  readonly policy: SpendPolicy;
}

export function liveDeciderConfig(parameters: unknown): LiveDeciderConfig {
  const p = parameters as { decider: Record<string, Param<unknown>>; budget: Record<string, Param<unknown>> };
  const v = <T>(section: Record<string, Param<unknown>>, key: string, kind: "string" | "number"): T => {
    const value = section[key]?.value;
    if (typeof value !== kind) throw new Error(`parameters.json: ${key} must be a ${kind}`);
    return value as T;
  };
  return {
    mode: v<string>(p.decider, "mode", "string"),
    pin: v<string>(p.decider, "pin", "string"),
    route: v<string>(p.decider, "route", "string"),
    endpoint: v<string>(p.decider, "endpoint", "string"),
    minChoiceProbability: v<number>(p.decider, "minChoiceProbability", "number"),
    timeoutMs: v<number>(p.decider, "timeoutMs", "number"),
    policy: {
      capUsd: v<number>(p.budget, "usdCeiling", "number"),
      reserveUsdPerMillionInput: v<number>(p.decider, "reserveUsdPerMillionInput", "number"),
      maxInputBytes: v<number>(p.decider, "maxInputBytes", "number"),
    },
  };
}

export interface ConsultOptions {
  readonly live: boolean;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly spendDir: string;
  readonly now: () => Date;
  /** Transport override for tests; the CLI uses the global fetch. */
  readonly fetchImpl?: ConstructorParameters<typeof OpenRouterDecisionsPort>[2];
}

export async function runConsult(board: Board, packet: ResidualPacket, parameters: unknown, opts: ConsultOptions): Promise<DeciderConsultResult> {
  const current = boardSnapshotHash(board);
  const off = { port: null, meter: null, spentToDateUSD: null, currentSnapshotHash: current } as const;
  if (!opts.live) return consultDecider(packet, off);
  const cfg = liveDeciderConfig(parameters);
  const key = opts.env.OPENROUTER_API_KEY;
  if (cfg.mode !== "live" || opts.env.LMS_BOT_LIVE_PAID !== "1" || key === undefined || key === "") return consultDecider(packet, off);
  const records = await loadSpendRecords(opts.spendDir);
  const remaining = remainingNano(replay(records, cfg.policy));
  const spentToDateUSD = Number(usdToNano(cfg.policy.capUsd) - remaining) / NANO_PER_USD;
  const packetHash = sha256Hex(canonicalJson(packet));
  const port = new OpenRouterDecisionsPort({ endpoint: cfg.endpoint, route: cfg.route, pinLine: cfg.pin, minChoiceProbability: cfg.minChoiceProbability, timeoutMs: cfg.timeoutMs }, key, opts.fetchImpl);
  const meter = new SpendLedgerMeter(opts.spendDir, cfg.policy, {
    receiptId: `decider-${opts.now().toISOString().replace(/[:.]/g, "")}-${packetHash.slice(0, 12)}`,
    route: cfg.route, packetHash, inputBytes: Buffer.byteLength(canonicalJson(packet), "utf8"), now: opts.now,
    resolvedModel: () => port.lastResolvedModel,
  });
  return consultDecider(packet, { port, meter, spentToDateUSD, currentSnapshotHash: current });
}

export async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}
