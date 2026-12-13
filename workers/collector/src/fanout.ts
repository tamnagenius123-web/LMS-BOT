import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import type { CollectionPort, CollectionRound, CollectionSnapshot, CollectionStore,
  CourseTarget, RoundDiff } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import { collectRound, diffRounds } from "../../../packages/core/src/collection.js";
import { isCollectionRound } from "../../../packages/core/src/plugins/lms-watch.js";
import type { NotebookOwner } from "../../../packages/vault/src/learner-memory/notebooks.js";
import type { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import type { TimetableSyncInput } from "../../../packages/contracts/src/timetable.js";

// Bounded course fan-out (F2, unit U31): the entry point that runs one collection
// round over a user's bound course set and returns the round-over-round diff
// alongside the persisted snapshot.
//
// What already existed and is NOT reimplemented here: the deterministic worker
// pool with global + per-service caps, per-course failure isolation, body-before-
// diff, cursor checkpoints, retry-failed / resume-auth selection, and snapshot
// reconciliation all live in packages/core/src/collection.ts (collectRound) and
// are covered by tests/collection.test.ts. What was missing — and is this unit —
// is (1) a gateway action that takes the bound target set as its input, injects
// the fan-out policy as the pool limits, and dispatches through that engine, and
// (2) the aggregated diff (diffRounds in core, fed by the completeScanIds each
// course snapshot now records). No LLM planner participates in completion: the
// round ends when the pool drains, and the snapshot accounts for every target.
// The diff baseline is its own reference (diffBaselineRoundId): core's
// previousRoundId means "continue that round", so a fresh periodic scan — a new
// round with no continuation link — names the last round here instead.
//
// The policy is injected, never read from the request: a caller may ask for a
// round but may not widen its own fan-out. F2-R10's initial default is three
// concurrent course reads per user; per-service caps default to the same bound
// (no separate measured limit exists yet), and maxPages bounds one course's
// pagination so a looping source terminates as partial instead of forever.

export interface FanoutPolicy {
  concurrency: number;
  perService: Record<CourseTarget["service"], number>;
  maxPages: number;
}
export const DEFAULT_FANOUT_POLICY: FanoutPolicy = {
  concurrency: 3, perService: { canvas: 3, learningx: 3 }, maxPages: 50,
};

export interface FanoutInput extends CollectionRound {
  userId: string;
  // The stored round the diff compares against. Deliberately separate from
  // CollectionRound.previousRoundId: that field is a continuation link (retry /
  // resume of the same round — core re-runs only the unfinished courses), while
  // a periodic fresh scan is a new round that still wants its changes measured
  // against the last one. Defaults to previousRoundId when omitted. With neither,
  // the round claims to be the first for its course set; that claim is checked
  // against the stored seen-ID ledgers, and a later round without a baseline is
  // refused rather than reported as "everything is new".
  diffBaselineRoundId?: string;
}
export interface FanoutOutput { snapshot: Artifact<CollectionSnapshot>; diff: RoundDiff }
export interface AuthenticatedCollectionSources {
  // The adapter attests the actual principal of its upstream session independently of the supplied owner.
  open(owner: NotebookOwner): Promise<{ owner: NotebookOwner; source: CollectionPort; current(): Promise<boolean>;
    // Observed school capture only. The student entrypoint assigns owner/sync identity.
    timetable?(): Promise<Pick<TimetableSyncInput, "term" | "capture" | "mappings">>;
  } | null>;
}
export interface FanoutDeps {
  source?: CollectionPort; store: CollectionStore;
  // U53: the store that reads the diff baseline round, scoped to that round's own course set, when the course set
  // has changed since it. Defaults to `store`, whose scope is this round's course set.
  baselineStore?: Pick<CollectionStore, "loadSnapshot">;
  artifactNamespace?: string;
  authenticated?: { sources: AuthenticatedCollectionSources; originals: ObservedNotebookOriginals };
  now(): string; release: string; policy: FanoutPolicy;
}

const FANOUT_KEYS: ReadonlySet<string> = new Set(
  ["tenantId", "userId", "roundId", "day", "targetCourses", "previousRoundId", "mode", "resumeCourseKeys",
    "diffBaselineRoundId"]);
const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;

// Exact shape only, like every registration: the round portion must satisfy the
// lms-watch validator unchanged, and no extra key (a client-supplied policy, a
// forged snapshot) is ignored — it is a refusal.
export function isFanoutInput(value: unknown): value is FanoutInput {
  const input = fields(value);
  if (!input || !Object.keys(input).every(key => FANOUT_KEYS.has(key)) || !text(input.userId)) return false;
  if (input.diffBaselineRoundId !== undefined && !text(input.diffBaselineRoundId)) return false;
  const { userId: _userId, diffBaselineRoundId: _baseline, ...round } = input;
  return isCollectionRound(round);
}

const manifest: PluginManifest = {
  id: "lms-watch", version: "1.0.0", contractVersion: "1",
  inputs: ["CollectionRound"], outputs: ["CollectionSnapshot", "RoundDiff"],
  capabilities: ["read-source", "write-internal"],
  stages: { collect: { kind: "code" }, reconcile: { kind: "code" }, diff: { kind: "code" } },
};

export function fanoutAction(deps: FanoutDeps): ActionRegistration<FanoutInput, FanoutOutput> {
  const { policy } = deps;
  if ([policy.concurrency, policy.maxPages, ...Object.values(policy.perService)]
    .some(n => !Number.isSafeInteger(n) || n < 1))
    throw new Error("fan-out policy limits must be positive finite integers");
  return {
    id: "lms-watch.fanout", manifest, capabilities: manifest.capabilities,
    validateInput: isFanoutInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: async input => {
      const { userId, diffBaselineRoundId, ...round } = input;
      const owner = { tenantId: input.tenantId, userId };
      const verified = await deps.authenticated?.sources.open(owner);
      const current = async () => !!verified && verified.owner.tenantId === owner.tenantId && verified.owner.userId === owner.userId && await verified.current();
      if (deps.authenticated && !await current()) throw new Error("verified collection unavailable");
      const source = verified?.source ?? deps.source;
      if (!source) throw new Error("collection source unavailable");
      const originals = deps.authenticated?.originals;
      const ports = { source, store: deps.store, now: deps.now, release: deps.release, limits: policy,
        artifactNamespace: deps.artifactNamespace,
        observedOriginal: verified && originals ? (artifact: Parameters<ObservedNotebookOriginals["observe"]>[1]) =>
          originals.observe(owner, artifact, current) : undefined };
      // The diff is a readback over stored snapshots: the baseline round is loaded
      // through the same tenant-scoped store path collectRound itself trusts,
      // never from request bytes — and before this round is collected and saved,
      // so a baseline problem costs no source read and can never compare a round
      // with itself.
      const baselineId = diffBaselineRoundId ?? input.previousRoundId;
      if (baselineId === input.roundId)
        throw new Error("diff baseline must be an earlier round, not the round being collected");
      let prior: CollectionSnapshot | null = null;
      if (baselineId !== undefined) {
        const stored = await (deps.baselineStore ?? deps.store).loadSnapshot(input.tenantId, baselineId);
        if (!stored || stored.tenantId !== input.tenantId || stored.data.roundId !== baselineId)
          throw new Error("diff baseline round is not stored for this tenant");
        prior = stored.data;
      } else {
        // No baseline is right only for a first round. A course that already has a
        // seen-ID ledger has been collected before: its baseline is missing, not absent.
        // (A foreign target is skipped here; collectRound refuses it below. An unreadable
        // state is left to the course itself, which then reports not-diffable.)
        for (const target of input.targetCourses.filter(t => t.tenantId === input.tenantId)) {
          const state = await deps.store.load(target, input.day).catch(() => null);
          if (state?.seenIds.length)
            throw new Error("diff baseline missing: this course set was collected before, name diffBaselineRoundId");
        }
      }
      const snapshot = await collectRound(round, ports);
      return { snapshot, diff: diffRounds(prior, snapshot.data) };
    },
  };
}
