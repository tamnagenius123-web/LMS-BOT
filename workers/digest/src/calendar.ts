import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type {
  ApplyCalendarInput, ApplyCalendarOutput, CalendarEventChange, CalendarEventData,
  CalendarOccurrence, DateCandidate, NoticeDateDigestData,
  ReadCalendarEventInput, ReadCalendarEventOutput,
} from "../../../packages/contracts/src/digest.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { Timetable, Weekday } from "../../../packages/contracts/src/timetable.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Calendar apply (F4, unit U44): the deterministic internal calendar.
// A digest revision (U43) is applied candidate by candidate, in the
// digest's own span order, and each resolved candidate upserts the one
// event that owns its stable key — the source item's digest chain plus
// the candidate's ordinal — so re-applying a digest changes nothing
// and a changed notice updates its events in place (F4-R10).
//
// The state rules are the spec's, applied mechanically (F4-R2, F4-R9):
// - unresolved candidates never become events;
// - a resolved candidate confirms, unless another event already holds
//   the same course + date + time slot — then it stays proposed with
//   the holder named, and nothing is forced over the conflict;
// - when the applied digest no longer resolves a candidate an event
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
// wording). The timetable artifact is never written by this unit, so a
// cancellation marks the event and its occurrence — the original
// timetable stays intact (F4-R2). Only the current head of a digest
// chain may be applied: applying a stale revision over newer events
// would silently regress them, so it is refused instead.

export interface CalendarDeps {
  vault: VaultStore;
  now(): string; release: string;
}

const WEEKDAY_NAMES: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
// The Asia/Seoul weekday of a resolved calendar date (YYYY-MM-DD).
function weekdayOf(date: string): Weekday {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAY_NAMES[(new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() + 6) % 7]!;
}

const eventArtifactId = (digestArtifactId: string, candidateIndex: number): string =>
  `calendar-events/${digestArtifactId}/${candidateIndex}`;
const eventKeyOf = (data: NoticeDateDigestData, candidateIndex: number): string =>
  `${data.courseKey}#${data.itemId}#${candidateIndex}`;

function occurrenceFor(timetable: Timetable | null, courseKey: string,
  candidate: DateCandidate): CalendarOccurrence | null {
  if (!timetable || candidate.date === null) return null;
  const course = timetable.courses.find(c => c.courseKey === courseKey);
  if (!course) return null;
  const dayOfWeek = weekdayOf(candidate.date);
  const meetings = course.meetings.filter(m => m.dayOfWeek === dayOfWeek)
    .map(m => ({ periodText: m.periodText, room: m.room }));
  return meetings.length ? { courseKey, date: candidate.date, dayOfWeek, meetings } : null;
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

    let timetable: Timetable | null = null;
    if (input.timetable) {
      const tt = await vault.readRevision(input.timetable) as Artifact<unknown> | null;
      if (!tt) throw new Error(`referenced timetable artifact not found: ${input.timetable.artifactId}/${input.timetable.revisionId}`);
      if (tt.tenantId !== input.tenantId) throw new Error("referenced timetable artifact belongs to another tenant");
      if (tt.kind !== "Timetable")
        return { status: "refused", reason: `unsupported timetable kind ${tt.kind} — occurrence linkage reads Timetable artifacts only` };
      timetable = tt.data as Timetable;
    }

    // This item's existing events, by candidate ordinal, plus the
    // course's confirmed slots held by other items' events.
    const prefix = `calendar-events/${input.digest.artifactId}/`;
    const mine = new Map<number, ExistingEvent>();
    const slots = new Map<string, string>(); // course|date|time -> holding eventKey
    for (const ref of await vault.listHeads(input.tenantId)) {
      if (!ref.artifactId.startsWith("calendar-events/")) continue;
      const art = await vault.readRevision(ref) as Artifact<unknown> | null;
      if (!art || art.kind !== "CalendarEvent") continue;
      const data = art.data as CalendarEventData;
      if (ref.artifactId.startsWith(prefix)) mine.set(data.candidateIndex, { ref, data });
      else if (data.status === "confirmed" && data.candidate.time !== null)
        slots.set(`${data.courseKey}|${data.candidate.date}|${data.candidate.time}`, data.eventKey);
    }

    const changes: CalendarEventChange[] = [];
    const unresolvedSkipped: number[] = [];
    const seen = new Set<number>();
    const publish = async (data: CalendarEventData,
      change: CalendarEventChange["change"]): Promise<void> => {
      const ref = await this.publishEvent(input, digestArt, data);
      changes.push({ eventKey: data.eventKey, event: ref, candidateIndex: data.candidateIndex, change });
    };

    for (const [index, candidate] of digest.candidates.entries()) {
      seen.add(index);
      const prior = mine.get(index) ?? null;
      if (candidate.status === "unresolved") {
        unresolvedSkipped.push(index);
        if (prior && prior.data.status !== "cancelled") {
          await publish({ ...prior.data, status: "cancelled",
            reason: "the candidate is no longer resolved in the applied source revision — its date expression no longer anchors to a calendar date",
            digest: artifactRef(input.digest), supersedesRevision: prior.ref.revisionId }, "cancelled");
        }
        continue;
      }
      const eventKey = eventKeyOf(digest, index);
      let status: CalendarEventData["status"] = "confirmed";
      let reason: string | null = null;
      if (candidate.time !== null) {
        const holder = slots.get(`${digest.courseKey}|${candidate.date}|${candidate.time}`);
        if (holder !== undefined && holder !== eventKey) {
          status = "proposed";
          reason = `conflicts with confirmed event ${holder} for the same course, date, and time — conflicting dates stay proposed (F4-R9)`;
        }
      }
      const next: CalendarEventData = { eventKey, status, reason,
        courseKey: digest.courseKey, itemId: digest.itemId, candidateIndex: index,
        candidate, date: candidate.date, time: candidate.time, periodStart: null,
        digest: artifactRef(input.digest), source: digest.source,
        occurrence: occurrenceFor(timetable, digest.courseKey, candidate),
        supersedesRevision: prior?.ref.revisionId ?? null };
      if (prior && sameContent(prior.data, next)) {
        changes.push({ eventKey, event: prior.ref, candidateIndex: index, change: "unchanged" });
      } else {
        await publish(next,
          !prior ? (status === "proposed" ? "proposed" : "created")
            : status === "proposed" ? "proposed" : "updated");
      }
      if (status === "confirmed" && candidate.time !== null)
        slots.set(`${digest.courseKey}|${candidate.date}|${candidate.time}`, eventKey);
    }
    // Events whose candidate is gone from the applied digest entirely:
    // the appointment's basis vanished with the notice change.
    for (const [index, prior] of [...mine.entries()].sort((a, b) => a[0] - b[0])) {
      if (seen.has(index) || prior.data.status === "cancelled") continue;
      await publish({ ...prior.data, status: "cancelled",
        reason: "the candidate no longer appears in the applied source revision — the notice change removed its date expression",
        digest: artifactRef(input.digest), supersedesRevision: prior.ref.revisionId }, "cancelled");
    }
    return { status: "applied", digest: artifactRef(input.digest), changes, unresolvedSkipped };
  }

  async read(input: ReadCalendarEventInput): Promise<ReadCalendarEventOutput> {
    const stored = await this.deps.vault.readRevision(input.event) as Artifact<unknown> | null;
    if (!stored || stored.kind !== "CalendarEvent") return { status: "absent" };
    if (stored.tenantId !== input.tenantId) throw new Error("referenced event artifact belongs to another tenant");
    return { status: "found", event: artifactRef(input.event), detail: stored.data as CalendarEventData };
  }

  // Same publication rules as U43: revisionId is the content hash, so
  // re-applying an unchanged event is a no-op returning the committed
  // ref, and a changed event advances the head on its own chain.
  private async publishEvent(input: ApplyCalendarInput, digestArt: Artifact<unknown>,
    data: CalendarEventData): Promise<ArtifactRef> {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId,
      artifactId: eventArtifactId(input.digest.artifactId, data.candidateIndex), revisionId: contentHash };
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
    try { await this.deps.vault.putArtifact(artifact); }
    catch { /* the revision is already stored (an earlier attempt stopped after the write); commitHead decides */ }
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
// Exact shape only, like every registration: an unknown key is a refusal.
// A named ref must belong to the input's own tenant — a ref naming
// another tenant is a shape failure here, before any read.
const isOwnRef = (value: unknown, tenantId: unknown): value is ArtifactRef => {
  const ref = hasShape(value, new Set(["tenantId", "artifactId", "revisionId"]));
  return !!ref && text(ref.artifactId) && text(ref.revisionId) && ref.tenantId === tenantId;
};
export function isApplyCalendarInput(value: unknown): value is ApplyCalendarInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "digest", "timetable"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && isOwnRef(input.digest, input.tenantId)
    && (input.timetable === undefined || isOwnRef(input.timetable, input.tenantId));
}
export function isReadCalendarEventInput(value: unknown): value is ReadCalendarEventInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "event"]));
  return !!input && text(input.tenantId) && text(input.userId) && isOwnRef(input.event, input.tenantId);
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
