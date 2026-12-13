import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { escapeTimetableKeyPart } from "../../../packages/contracts/src/timetable.js";
import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type {
  ApplyCalendarInput, ApplyCalendarOutput, CalendarEventChange, CalendarEventData,
  CalendarOccurrence, DateCandidate, NoticeDateDigestData,
  ReadCalendarEventInput, ReadCalendarEventOutput, ListCalendarEventsInput, ListCalendarEventsOutput,
} from "../../../packages/contracts/src/digest.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import { meetingOccurrence, type Timetable } from "../../../packages/contracts/src/timetable.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { CalendarDecisionStore, type EventDecisionHead } from "./calendar-decision.js";
import { decidedEvent } from "../../../packages/core/src/calendar-decided.js";

// Calendar apply (F4, unit U44): the deterministic internal calendar.
// A digest revision (U43) is applied candidate by candidate, in the
// digest's own span order, and EVERY candidate upserts the one event
// that owns its stable key — the source item's digest chain plus the
// candidate's ordinal — so re-applying a digest changes nothing, a
// changed notice updates its events in place (F4-R10), and no
// candidate is dropped without a record.
//
// The state rules are the spec's, applied mechanically (F4-R2, F4-R9):
// the agent proposes, the user confirms.
// - a candidate confirms only when nothing is left open: it is
//   resolved, carries no flag, and its slot is free;
// - an unresolved candidate, a flagged one (the text did not decide
//   the day or the time), and one whose course + date + time slot is
//   held by another confirmed event all stay "proposed" — the item the
//   user confirms — with the open point named in `reason` and the
//   candidate (flags, reason, source span) carried verbatim. A
//   proposal holds no slot and is never promoted here;
// - a period's event is its deadline: it sits on the period's END date
//   with the end's time, and keeps the start as `periodStart`;
// - when the applied digest no longer contains a candidate an event
//   was applied from, the event is cancelled — a new revision with the
//   reason recorded, never a deletion, so the confirmed history stays
//   readable on the chain;
// - an update or a cancellation names the revision it replaces in
//   `supersedesRevision`: the replaced revision is the superseded one.
// An event revision is republished only when the event's own content
// (candidate, status, reason, occurrence) changes; the revision
// records the digest it was applied from, and an unchanged candidate
// under a newer digest keeps its revision.
//
// Occurrence linkage is read-only evidence work: when a timetable
// revision is supplied, an event whose date falls on a meeting day of
// its course links that exact occurrence (the timetable's own period
// wording); a period links the occurrence of its deadline day. The timetable artifact is never written by this unit, so a
// cancellation marks the event and its occurrence — the original
// timetable stays intact (F4-R2). Only the current head of a digest
// chain may be applied: applying a stale revision over newer events
// would silently regress them, so it is refused instead.

export interface CalendarDeps {
  vault: VaultStore;
  now(): string; release: string;
}

export const ownerPrefix = (namespace: string) => `calendar-events/date-candidates/${namespace}/`;
const eventKeyOf = (data: NoticeDateDigestData, candidateIndex: number): string =>
  `${data.courseKey}#${data.itemId}#${candidateIndex}`;

const occurrenceFor = (timetable: Timetable | null, courseKey: string, date: string | null): CalendarOccurrence | null =>
  timetable && date !== null ? meetingOccurrence(timetable, courseKey, date) : null;

// Where a candidate's event sits. A period's deadline is its end, and
// the candidate's time belongs to that end; an unresolved candidate
// has no placement at all.
type Placement = Pick<CalendarEventData, "date" | "time" | "periodStart">;
function placementOf(c: DateCandidate): Placement {
  if (c.status !== "resolved" || c.date === null) return { date: null, time: null, periodStart: null };
  return c.endDate !== null ? { date: c.endDate, time: c.time, periodStart: c.date }
    : { date: c.date, time: c.time, periodStart: null };
}
// What the candidate itself leaves open, or null when nothing is: the
// reason its event must wait for the user instead of confirming.
function openPointOf(c: DateCandidate): string | null {
  if (c.status !== "resolved" || c.date === null)
    return `the date expression is unresolved — ${c.reason ?? "no reason recorded"}; it stays a proposal with no date until the user confirms one (F4-R9)`;
  if (c.flags.length)
    return `the source text leaves this open (${c.flags.join(", ")}) — the placement is the candidate's reading, not a decision; the user confirms it (F4-R9)`;
  return null;
}

// The parts of an event that decide whether a revision must advance:
// everything except the digest it was applied from and the revision it
// supersedes, which are bookkeeping about the apply, not the event.
const eventContent = (d: CalendarEventData): unknown => ({
  eventKey: d.eventKey, status: d.status, reason: d.reason, courseKey: d.courseKey,
  itemId: d.itemId, candidateIndex: d.candidateIndex, candidate: d.candidate,
  date: d.date, time: d.time, periodStart: d.periodStart, source: d.source, occurrence: d.occurrence,
});
const sameContent = (a: CalendarEventData, b: CalendarEventData): boolean =>
  JSON.stringify(eventContent(a)) === JSON.stringify(eventContent(b));

interface ExistingEvent { ref: ArtifactRef; data: CalendarEventData }
// U98: two revisions that differ only in what the slot rule decides (status and reason).
const sameBeyondSlot = (a: CalendarEventData, b: CalendarEventData): boolean =>
  sameContent({ ...a, status: b.status, reason: b.reason }, b);

export class CalendarStore {
  constructor(private readonly deps: CalendarDeps) {}

  async apply(input: ApplyCalendarInput): Promise<ApplyCalendarOutput> {
    const vault = this.deps.vault;
    const digestArt = await vault.readRevision(input.digest) as Artifact<unknown> | null;
    if (!digestArt) throw new Error(`referenced digest artifact not found: ${input.digest.artifactId}/${input.digest.revisionId}`);
    if (digestArt.tenantId !== input.tenantId) throw new Error("referenced digest artifact belongs to another tenant");
    if (digestArt.kind !== "NoticeDigest")
      return { status: "refused", reason: `unsupported digest kind ${digestArt.kind} — calendar apply reads NoticeDigest artifacts only` };
    const head = await vault.readHeadEntry(input.tenantId, input.digest.artifactId);
    if (!head || head.artifact.revisionId !== input.digest.revisionId)
      return { status: "refused",
        reason: "the named digest revision is not the current head of its chain — applying a stale revision would regress newer events" };
    const digest = digestArt.data as NoticeDateDigestData;

    const namespace = await collectionNamespace(input);
    const owner = ownerPrefix(namespace);
    const sourceId = digest.source.artifactId;
    if (input.digest.artifactId !== "date-candidates/" + sourceId ||
      (sourceId.startsWith("student/") && !sourceId.startsWith(namespace + "/")))
      return { status: "refused", reason: "digest source does not match the calendar owner" };
    // Existing owner-scoped collection events retain their stable keys.
    const prefix = sourceId.startsWith(namespace + "/") ? `calendar-events/${input.digest.artifactId}/`
      : `${owner}legacy/${input.digest.artifactId}/`;

    let timetable: Timetable | null = null;
    if (input.timetable) {
      const tt = await vault.readRevision(input.timetable) as Artifact<unknown> | null;
      if (!tt) throw new Error(`referenced timetable artifact not found: ${input.timetable.artifactId}/${input.timetable.revisionId}`);
      if (tt.tenantId !== input.tenantId) throw new Error("referenced timetable artifact belongs to another tenant");
      if (tt.kind !== "Timetable")
        return { status: "refused", reason: `unsupported timetable kind ${tt.kind} — occurrence linkage reads Timetable artifacts only` };
      if (!tt.artifactId.startsWith(`timetable/${escapeTimetableKeyPart(input.userId)}/`))
        return { status: "refused", reason: "timetable belongs to another calendar owner" };
      timetable = tt.data as Timetable;
    }

    // This item's existing events, by candidate ordinal, plus the
    // student's confirmed slots held by other items' events. U98: a slot
    // is the student's, not the course's — a notice cross-posted to two
    // courses, or two items in one hour, yields one confirmed event (F4-R10).
    // The student's own decisions count: a 내가 확정 date holds its slot at the student's date and time, a dismissed
    // proposal holds none (U82's decidedEvent), and a withdrawn event holds none.
    const mine = new Map<number, ExistingEvent & { head: EventDecisionHead }>();
    const slots = new Map<string, string>(); // date|time -> holding eventKey
    const decisions = new CalendarDecisionStore(this.deps);
    let cursor: string | null = null;
    do {
      const page = await this.eventPage(input.tenantId, owner, cursor ?? undefined);
      const heads = await decisions.heads(input.tenantId, page.rows.map(row => row.ref));
      for (const [i, { ref, data }] of page.rows.entries()) {
        if (data.digest.artifactId === input.digest.artifactId) { mine.set(data.candidateIndex, { ref, data, head: heads[i]! }); continue; }
        const effective = decidedEvent(data, heads[i]);
        if (effective?.status === "confirmed" && effective.time !== null)
          slots.set(`${effective.date}|${effective.time}`, data.eventKey);
      }
      cursor = page.cursor;
    } while (cursor !== null);

    const changes: CalendarEventChange[] = [];
    // A newer notice or a withdrawal can precede the replacement digest.
    if (!sameTenantRef(digest.source, input.tenantId)
      || await vault.headRevision(input.tenantId, digest.source.artifactId) !== digest.source.revisionId)
      return { status: "refused", reason: "the digest source is no longer current" };
    const seen = new Set<number>();
    const publish = async (data: CalendarEventData,
      change: CalendarEventChange["change"]): Promise<void> => {
      const ref = await this.publishEvent(input, digestArt, prefix, data);
      changes.push({ eventKey: data.eventKey, event: ref, candidateIndex: data.candidateIndex, change });
    };

    for (const [index, candidate] of digest.candidates.entries()) {
      seen.add(index);
      const prior = mine.get(index) ?? null;
      const eventKey = eventKeyOf(digest, index);
      const placement = placementOf(candidate);
      const slot = placement.time !== null ? `${placement.date}|${placement.time}` : null;
      let reason = openPointOf(candidate);
      if (reason === null && slot !== null) {
        const holder = slots.get(slot);
        if (holder !== undefined && holder !== eventKey)
          reason = `conflicts with confirmed event ${holder} for the same date and time — conflicting dates stay proposed (F4-R9)`;
      }
      const status: CalendarEventData["status"] = reason === null ? "confirmed" : "proposed";
      const next: CalendarEventData = { eventKey, status, reason,
        courseKey: digest.courseKey, itemId: digest.itemId, candidateIndex: index,
        candidate, ...placement,
        digest: artifactRef(input.digest), source: digest.source,
        occurrence: occurrenceFor(timetable, digest.courseKey, placement.date),
        supersedesRevision: prior?.ref.revisionId ?? null };
      // U98: the slot rule never undoes the student's own decision. A decided event whose candidate is unchanged keeps
      // its revision (a new one would leave the decision stale) and holds the slot the decision gives it.
      const decided = prior?.head.decision ? decidedEvent(prior.data, prior.head) : undefined;
      if (prior && (sameContent(prior.data, next) || (prior.head.decision && sameBeyondSlot(prior.data, next)))) {
        changes.push({ eventKey, event: prior.ref, candidateIndex: index, change: "unchanged" });
        if (decided?.status === "confirmed" && decided.time !== null) slots.set(`${decided.date}|${decided.time}`, eventKey);
        else if (decided === undefined && status === "confirmed" && slot !== null) slots.set(slot, eventKey);
        continue;
      }
      await publish(next, status === "proposed" ? "proposed" : prior ? "updated" : "created");
      if (status === "confirmed" && slot !== null) slots.set(slot, eventKey);
    }
    // Events whose candidate is gone from the applied digest entirely:
    // the appointment's basis vanished with the notice change.
    for (const [index, prior] of [...mine.entries()].sort((a, b) => a[0] - b[0])) {
      if (seen.has(index) || prior.data.status === "cancelled") continue;
      await publish({ ...prior.data, status: "cancelled",
        reason: "the candidate no longer appears in the applied source revision — the notice change removed its date expression",
        digest: artifactRef(input.digest), supersedesRevision: prior.ref.revisionId }, "cancelled");
    }
    return { status: "applied", digest: artifactRef(input.digest), changes };
  }

  private async eventPage(tenantId: string, prefix: string, cursor?: string, limit = 20) {
    const { vault } = this.deps;
    const page = await vault.listHeadRefsPage(tenantId, prefix, cursor, limit);
    const rows: ExistingEvent[] = [];
    for (const ref of page.refs) {
      const artifact = await vault.readRevision(ref);
      if (artifact?.kind === "CalendarEvent") rows.push({ ref, data: artifact.data as CalendarEventData });
    }
    return { rows, cursor: page.cursor };
  }

  /** DP04.34: with a decision reader, each event also reads back its head revision and the student's decision on it. */
  async list(input: ListCalendarEventsInput, decisions?: Pick<CalendarDecisionStore, "heads">): Promise<ListCalendarEventsOutput> {
    const page = await this.eventPage(input.tenantId, ownerPrefix(await collectionNamespace(input)), input.cursor, 4);
    const events = page.rows.map(row => row.data);
    if (!decisions) return { events, cursor: page.cursor };
    const refs = page.rows.map(row => row.ref), heads = await decisions.heads(input.tenantId, refs);
    return { events, cursor: page.cursor, heads: refs.map((event, i) => ({ event, ...heads[i]! })) };
  }

  async read(input: ReadCalendarEventInput): Promise<ReadCalendarEventOutput> {
    if (!input.event.artifactId.startsWith(ownerPrefix(await collectionNamespace(input))))
      return { status: "absent" };
    const stored = await this.deps.vault.readRevision(input.event) as Artifact<unknown> | null;
    if (!stored || stored.kind !== "CalendarEvent") return { status: "absent" };
    if (stored.tenantId !== input.tenantId) throw new Error("referenced event artifact belongs to another tenant");
    return { status: "found", event: artifactRef(input.event), detail: stored.data as CalendarEventData };
  }

  // Same publication rules as U43: revisionId is the content hash, so
  // re-applying an unchanged event is a no-op returning the committed
  // ref, and a changed event advances the head on its own chain.
  private async publishEvent(input: ApplyCalendarInput, digestArt: Artifact<unknown>, prefix: string,
    data: CalendarEventData): Promise<ArtifactRef> {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId,
      artifactId: prefix + data.candidateIndex, revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const evidenceRefs: EvidenceRef[] = [{ ...data.source,
      anchor: { kind: "span", start: data.candidate.span.start, end: data.candidate.span.end } }];
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "CalendarEvent",
      courseKey: data.courseKey, ...(digestArt.weekKey ? { weekKey: digestArt.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: "deterministic calendar apply (F4-R2, F4-R9, F4-R10)" },
      state: "complete",
      producer: { pluginId: "calendar-apply", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [artifactRef(input.digest), ...(input.timetable ? [artifactRef(input.timetable)] : [])],
      evidenceRefs, data };
    await this.deps.vault.putArtifact(artifact);
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.deps.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error(`calendar event publish conflict: ${ref.artifactId}`);
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
export function isApplyCalendarInput(value: unknown): value is ApplyCalendarInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "digest", "timetable"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && sameTenantRef(input.digest, input.tenantId)
    && (input.timetable === undefined || sameTenantRef(input.timetable, input.tenantId));
}
export function isReadCalendarEventInput(value: unknown): value is ReadCalendarEventInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "event"]));
  return !!input && text(input.tenantId) && text(input.userId) && sameTenantRef(input.event, input.tenantId);
}

const manifest: PluginManifest = {
  id: "calendar-apply", version: "0.1.0", contractVersion: "1",
  inputs: ["NoticeDigest"], outputs: ["CalendarEvent"],
  capabilities: ["read-source", "write-internal"],
  stages: { apply: { kind: "code" }, read: { kind: "code" } },
};
export function calendarApplyAction(store: CalendarStore): ActionRegistration<ApplyCalendarInput, ApplyCalendarOutput> {
  return { id: "calendar-apply.apply", manifest, capabilities: manifest.capabilities,
    validateInput: isApplyCalendarInput, inputTenant: input => input.tenantId,
    execute: input => store.apply(input) };
}
export function calendarReadAction(store: CalendarStore): ActionRegistration<ReadCalendarEventInput, ReadCalendarEventOutput> {
  return { id: "calendar-apply.read", manifest, capabilities: manifest.capabilities,
    validateInput: isReadCalendarEventInput, inputTenant: input => input.tenantId,
    execute: input => store.read(input) };
}

export function calendarListAction(store: CalendarStore,
  decisions?: Pick<CalendarDecisionStore, "heads">): ActionRegistration<ListCalendarEventsInput, ListCalendarEventsOutput> {
  const listManifest: PluginManifest = { ...manifest, capabilities: ["read-source"], stages: { list: { kind: "code" } } };
  return { id: "calendar-apply.list", manifest: listManifest, capabilities: listManifest.capabilities,
    nonReplayable: true, secretResult: ["events", "cursor", "heads"], inputTenant: input => input.tenantId,
    validateInput: (value): value is ListCalendarEventsInput => {
      const input = hasShape(value, new Set(["tenantId", "userId", "cursor"]));
      return !!input && text(input.tenantId) && text(input.userId)
        && (input.cursor === undefined || (text(input.cursor) && input.cursor.length <= 4096));
    }, execute: input => store.list(input, decisions) };
}
