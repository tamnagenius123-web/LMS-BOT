import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type {
  CalendarDecisionData, CalendarEventData, DecideCalendarEventInput, DecideCalendarEventOutput,
} from "../../../packages/contracts/src/digest.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { ownerPrefix } from "./calendar.js";

// DP04.34 (F4-R2, F4-R9: the agent proposes, the user confirms). A student's decision on a proposed event lives on its
// own chain, `calendar-decisions/<event artifactId>`, beside the event: the event, its source text and calendar-apply's
// status are never rewritten, and every decision names the exact event revision it was made on. Content-addressed
// revisions make an identical decision a no-op, so a repeated press never applies twice; undo is a new "none" revision,
// so history stays readable.

export interface CalendarDecisionDeps { vault: VaultStore; now: () => string; release: string }
// U118: decisionRevision is the decision chain's head revision (null when there never was one), whatever it holds.
export interface EventDecisionHead { decision: CalendarDecisionData | null; decisionStale: boolean; decisionRevision: string | null }

const DECISIONS = "calendar-decisions/";
// The parts that make two decisions the same decision (the chain link is bookkeeping).
const decisionContent = (d: CalendarDecisionData) => JSON.stringify([d.eventKey, d.event, d.decision, d.date, d.time, d.open]);

/** What the source left open when the student decided: the candidate's flags, an unresolved date, a slot conflict. */
function openPoints(event: CalendarEventData): string[] {
  const holder = /conflicts with confirmed event (\S+)/.exec(event.reason ?? "")?.[1];
  return [...event.candidate.flags, ...(event.date === null ? ["unresolved"] : []), ...(holder ? [`conflict:${holder}`] : [])];
}
/** The dates the candidate itself names, in its own order (a period names its start and end). */
const namedDates = (event: CalendarEventData): string[] =>
  [...new Set([event.date, event.periodStart, event.candidate.date, event.candidate.endDate].filter((d): d is string => !!d))];

export class CalendarDecisionStore {
  constructor(private readonly deps: CalendarDecisionDeps) {}

  async decide(input: DecideCalendarEventInput): Promise<DecideCalendarEventOutput> {
    const { vault } = this.deps;
    if (!input.event.artifactId.startsWith(ownerPrefix(await collectionNamespace(input))))
      return { status: "refused", reason: "the event belongs to another calendar owner" };
    const head = await vault.readHeadEntry(input.tenantId, input.event.artifactId);
    if (!head || head.artifact.kind !== "CalendarEvent") return { status: "moved", current: null };
    const current = artifactRef(head.artifact);
    if (current.revisionId !== input.event.revisionId) return { status: "moved", current };
    const event = head.artifact.data as CalendarEventData;
    const chain = DECISIONS + input.event.artifactId;
    const prior = await vault.readHeadEntry(input.tenantId, chain);
    const previous = prior ? prior.artifact.data as CalendarDecisionData : null;
    let next: CalendarDecisionData;
    const base = { eventKey: event.eventKey, event: current, supersedesRevision: prior?.artifact.revisionId ?? null };
    if (input.decision === "undo") {
      next = { ...base, decision: "none", date: null, time: null, open: [] };
    } else {
      if (event.status !== "proposed") return { status: "refused", reason: `only a proposed event takes a student decision; this one is ${event.status}` };
      if (input.decision === "dismiss") next = { ...base, decision: "dismissed", date: null, time: null, open: openPoints(event) };
      else {
        const dates = namedDates(event);
        if (!dates.length) return { status: "refused", reason: "the candidate names no date, so there is nothing to confirm until the source gives one" };
        const date = input.date ?? event.date ?? dates[0]!;
        if (!dates.includes(date)) return { status: "refused", reason: `the candidate names no such date (${date}); it names ${dates.join(", ")}` };
        next = { ...base, decision: "confirmed", date, time: date === event.date ? event.time : null, open: openPoints(event) };
      }
    }
    if (previous && decisionContent(previous) === decisionContent(next))
      return { status: "decided", decision: artifactRef(prior!.artifact), detail: previous };
    // U118: a different decision made on a row that did not show the current one (another tab decided meanwhile) is
    // not recorded; the decision that stands comes back, read exactly as the list reads it.
    if (input.decisionBase !== (prior?.artifact.revisionId ?? null)) {
      const [stands] = await this.heads(input.tenantId, [current]);
      return { status: "changed", current: stands!.decision, decisionRevision: stands!.decisionRevision };
    }
    return { status: "decided", ...await this.publish(input, chain, next, prior?.artifact.revisionId ?? null) };
  }

  /** The student's decision on each event head: null when absent or undone. A decision made on an older revision still
   *  stands when that revision's date candidate equals the current one (U97: the school edited the text around an
   *  unchanged date); otherwise, or when either revision cannot be read, it is stale. */
  async heads(tenantId: string, events: readonly ArtifactRef[]): Promise<EventDecisionHead[]> {
    return Promise.all(events.map(async event => {
      const head = await this.deps.vault.readHeadEntry(tenantId, DECISIONS + event.artifactId);
      const data = head?.artifact.kind === "CalendarDecision" ? head.artifact.data as CalendarDecisionData : null;
      const decisionRevision = head?.artifact.revisionId ?? null;
      if (!data || data.decision === "none") return { decision: null, decisionStale: false, decisionRevision };
      if (data.event.revisionId === event.revisionId || await this.sameDate(data.event, event))
        return { decision: data, decisionStale: false, decisionRevision };
      return { decision: null, decisionStale: true, decisionRevision };
    }));
  }

  /** U97: whether two revisions of one event place the same date: the candidate's text, dates, time and flags, and the
   *  event's own date and time. Anything unreadable is not the same (fail closed). */
  private async sameDate(decided: ArtifactRef, current: ArtifactRef): Promise<boolean> {
    if (decided.artifactId !== current.artifactId || decided.tenantId !== current.tenantId) return false;
    const [before, now] = await Promise.all([this.deps.vault.readRevision(decided), this.deps.vault.readRevision(current)]);
    if (before?.kind !== "CalendarEvent" || now?.kind !== "CalendarEvent") return false;
    const placed = (e: CalendarEventData) => JSON.stringify([e.eventKey, e.date, e.time, e.periodStart, e.candidate.text, e.candidate.date,
      e.candidate.endDate, e.candidate.time, [...e.candidate.flags].sort()]);
    return placed(before.data as CalendarEventData) === placed(now.data as CalendarEventData);
  }

  private async publish(input: DecideCalendarEventInput, artifactId: string, data: CalendarDecisionData, expected: string | null) {
    const { vault } = this.deps;
    const contentHash = await hashValue(data), ref: ArtifactRef = { tenantId: input.tenantId, artifactId, revisionId: contentHash };
    const artifact: Artifact<CalendarDecisionData> = { schemaVersion: "1", ...ref, kind: "CalendarDecision", observedAt: this.deps.now(), contentHash,
      provenance: { state: "user-confirmed", userId: input.userId, confirmedAt: this.deps.now() }, state: "complete",
      producer: { pluginId: "calendar-decision", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [data.event], evidenceRefs: [], data };
    await vault.putArtifact(artifact);
    const result = await vault.commitHead(ref, expected);
    // A concurrent decision won the head: report it rather than overwrite it.
    if (result.status === "conflict") throw new Error("calendar decision changed concurrently; read the calendar again");
    return { decision: ref, detail: data };
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const KEYS = new Set(["tenantId", "userId", "runId", "event", "decision", "date", "decisionBase"]);
export function isDecideCalendarEventInput(value: unknown): value is DecideCalendarEventInput {
  const input = fields(value);
  return !!input && Object.keys(input).every(k => KEYS.has(k)) && typeof input.tenantId === "string" && !!input.tenantId
    && typeof input.userId === "string" && !!input.userId && typeof input.runId === "string" && !!input.runId
    && sameTenantRef(input.event, input.tenantId) && ["confirm", "dismiss", "undo"].includes(input.decision as string)
    && (input.date === undefined || (typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date)))
    && (input.decisionBase === null || (typeof input.decisionBase === "string" && !!input.decisionBase));
}

const manifest: PluginManifest = { id: "calendar-decision", version: "0.1.0", contractVersion: "1",
  inputs: ["CalendarEvent"], outputs: ["CalendarDecision"], capabilities: ["read-source", "write-internal"], stages: { decide: { kind: "code" } } };
export function calendarDecideAction(store: CalendarDecisionStore): ActionRegistration<DecideCalendarEventInput, DecideCalendarEventOutput> {
  return { id: "calendar-decision.decide", manifest, capabilities: manifest.capabilities, validateInput: isDecideCalendarEventInput,
    inputTenant: input => input.tenantId, inputUser: input => input.userId, execute: input => store.decide(input) };
}
