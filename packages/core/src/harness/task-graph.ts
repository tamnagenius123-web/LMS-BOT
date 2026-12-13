// OR05 component A — Task Graph Engine contract (ROUND5_DELTA §4.3 A, §4.4, §4.5).
// Interfaces only: the runtime that satisfies TaskGraphPort is OR08's unit.
// Product task state (owned here) and coordination state (owned by the tracker
// commission, deferred) are different records. They carry different `kind`
// discriminants and the coordination state is an opaque reference, so neither
// can stand in for the other, and no temporary claim-state vocabulary exists.
import type { AcceptedVerification } from "./components.js";

export const PRODUCT_TASK_STATES = [
  "created", "classified", "planned", "admitted", "running", "verifying", "awaiting_user", "completed",
  "waiting_budget", "waiting_dependency", "awaiting_auth", "blocked_source", "failed", "cancelled",
] as const;
export type ProductTaskState = (typeof PRODUCT_TASK_STATES)[number];
const TERMINAL: readonly ProductTaskState[] = ["completed", "failed", "cancelled"];
// Completion only follows the verification plane (§4.3 A: never treat a model
// response as completion, never bypass verification).
const COMPLETES_FROM: readonly ProductTaskState[] = ["verifying", "awaiting_user"];

export const isProductTaskState = (value: unknown): value is ProductTaskState =>
  typeof value === "string" && (PRODUCT_TASK_STATES as readonly string[]).includes(value);

export interface ProductTaskRecord {
  readonly kind: "product-task";
  readonly tenantId: string;
  readonly taskId: string;
  readonly state: ProductTaskState;
  readonly graphRevision: number;
}

// Deferred coordination semantics (§4.4): the product runtime holds these as
// versioned references and never interprets them.
declare const coordinationBrand: unique symbol;
export type CoordinationStateRef = string & { readonly [coordinationBrand]: "coordination-state" };
export interface CoordinationRecord {
  readonly kind: "coordination";
  readonly generation: number;
  readonly ownershipRef: string;
  readonly state: CoordinationStateRef;
}

export type TransitionCheck = { ok: true } | { ok: false; reason: string };

export function checkProductTransition(from: unknown, to: unknown): TransitionCheck {
  if (!isProductTaskState(from) || !isProductTaskState(to)) {
    return { ok: false, reason: "a product transition names product task states only" };
  }
  if (TERMINAL.includes(from)) return { ok: false, reason: `${from} is terminal` };
  if (to === "completed" && !COMPLETES_FROM.includes(from)) {
    return { ok: false, reason: "completion follows verification" };
  }
  return { ok: true };
}

export interface StageCheckpointRef { readonly stageId: string; readonly checkpointRef: string }

export interface TaskGraphPort {
  create(input: { tenantId: string; taskId: string }): Promise<ProductTaskRecord>;
  load(tenantId: string, taskId: string): Promise<ProductTaskRecord | null>;
  transition(record: ProductTaskRecord, to: ProductTaskState): Promise<ProductTaskRecord>;
  checkpoint(record: ProductTaskRecord, checkpoint: StageCheckpointRef): Promise<ProductTaskRecord>;
  resume(record: ProductTaskRecord, from: StageCheckpointRef): Promise<ProductTaskRecord>;
  complete(record: ProductTaskRecord, verification: AcceptedVerification): Promise<ProductTaskRecord>;
}

// §4.4 coordination deferral ports. Algorithms are deferred to the tracker.
export interface CoordinationPort {
  readonly version: 1;
  claim(request: { taskId: string; stageId: string; generation: number }): Promise<CoordinationRecord>;
  lifecycle(ownershipRef: string): Promise<readonly CoordinationRecord[]>;
}
export interface BottleneckSignalPort {
  readonly version: 1;
  rank(snapshot: { graphRevision: number }): Promise<readonly { stageId: string; signalRef: string }[]>;
}
export interface ReadyFrontierPort {
  readonly version: 1;
  frontier(graphRevision: number): Promise<{ graphRevision: number; ready: readonly string[] }>;
}
// No new writer (§4.4): rows/ and the generated index stay the ledger.
export interface LedgerProjectionPort {
  readonly version: 1;
  recordRowRef(rowRef: string): Promise<void>; // a reference to a rows/ file, never row text
  readRow(rowRef: string): Promise<string | null>;
  indexRevision(): Promise<string>;
}
