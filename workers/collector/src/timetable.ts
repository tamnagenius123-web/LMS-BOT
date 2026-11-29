import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef, EvidenceRef, Provenance } from "../../../packages/contracts/src/artifacts.js";
import type { CourseTarget } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  CourseBinding, CourseBindingSet, CourseMappingRecord, Timetable, TimetableCourse, TimetableMeeting,
  TimetableReadInput, TimetableReadOutput, TimetableRecord, TimetableSyncInput, TimetableSyncOutput, Weekday,
} from "../../../packages/contracts/src/timetable.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Timetable import and course binding (F2, unit U29): a captured u-Saint
// timetable response plus observed mapping records in, a stored Timetable
// and explicit CourseBindings out. Live u-Saint/Canvas probing is out of
// scope (it is the F2-T1 observation task); this unit is the pure transform
// and its storage, so every rule below is checkable on synthetic fixtures.
//
// Binding rests on term/section/source identity only (F2-R1, F2-R8): a
// course binds when exactly one mapping names its exact section; a mapping
// whose section was not captured, mappings naming other sections, and
// conflicting exact mappings all leave the course unresolved with the
// candidates named. Titles are carried as data and never used to bind —
// two courses may share one.
//
// Storage is two vault artifacts per (tenant, user, term): the Timetable
// (provenance: the capture itself) and the CourseBindingSet derived from
// it. revisionId is the content hash of the data, so re-running a sync over
// the same capture and mappings is a no-op that returns the same refs
// (already-committed), and a changed capture advances the head as a new
// revision on the same chain — the collection surface's rules (F2-R7).

export interface TimetablePorts { now(): string; release: string }

const DAY_ORDER: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const courseKeyOf = (term: string, courseCode: string, section: string): string =>
  `${term}/${courseCode}/${section}`;

// Duplicate rows for one identity merge into one course: meetings are
// unioned with exact duplicates dropped, then sorted into a deterministic
// order (weekday, period wording, room). The title comes from the first
// row seen for the identity — identity, not title, decides the merge.
export function normalizeTimetable(term: string, records: readonly TimetableRecord[]): TimetableCourse[] {
  const byKey = new Map<string, { courseCode: string; title: string; section: string; meetings: Map<string, TimetableMeeting> }>();
  for (const record of records) {
    const key = courseKeyOf(term, record.courseCode, record.section);
    let course = byKey.get(key);
    if (!course) {
      course = { courseCode: record.courseCode, title: record.title, section: record.section, meetings: new Map() };
      byKey.set(key, course);
    }
    for (const meeting of record.meetings)
      course.meetings.set(JSON.stringify([meeting.dayOfWeek, meeting.periodText, meeting.room]), meeting);
  }
  const byText = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
  return [...byKey.entries()].sort(([a], [b]) => byText(a, b)).map(([courseKey, course]) => ({
    courseKey, courseCode: course.courseCode, title: course.title, section: course.section,
    meetings: [...course.meetings.values()].sort((x, y) =>
      DAY_ORDER.indexOf(x.dayOfWeek) - DAY_ORDER.indexOf(y.dayOfWeek)
      || byText(x.periodText, y.periodText) || byText(x.room, y.room)),
  }));
}

const distinctTargets = (tenantId: string, courseKey: string, mappings: readonly CourseMappingRecord[]): CourseTarget[] =>
  [...new Map(mappings.map(m => [JSON.stringify([m.service, m.sourceId]),
    { tenantId, courseKey, sourceId: m.sourceId, service: m.service } as CourseTarget])).values()];

export function bindCourses(tenantId: string, term: string, courses: readonly TimetableCourse[],
  mappings: readonly CourseMappingRecord[], source: EvidenceRef): CourseBinding[] {
  return courses.map(course => {
    const sameCourse = mappings.filter(m => m.term === term && m.courseCode === course.courseCode);
    const exact = distinctTargets(tenantId, course.courseKey, sameCourse.filter(m => m.section === course.section));
    if (exact.length === 1) return { status: "bound", term, section: course.section, target: exact[0]!, source };
    if (exact.length > 1) return { status: "unresolved", courseKey: course.courseKey, candidates: exact,
      reason: "conflicting mappings for this section", source };
    const candidates = distinctTargets(tenantId, course.courseKey, sameCourse);
    return { status: "unresolved", courseKey: course.courseKey, candidates,
      reason: candidates.length ? "no mapping names this section" : "no mapping observed for this course", source };
  });
}

const timetableArtifactId = (userId: string, term: string): string => `timetable/${userId}/${term}`;
const bindingsArtifactId = (userId: string, term: string): string => `bindings/${userId}/${term}`;

export class TimetableStore {
  constructor(private readonly vault: VaultStore, private readonly ports: TimetablePorts) {}

  async sync(input: TimetableSyncInput): Promise<TimetableSyncOutput> {
    const courses = normalizeTimetable(input.term, input.capture.records);
    const timetable: Timetable = { term: input.term, courses,
      capture: { sourceLocator: input.capture.sourceLocator, records: input.capture.records } };
    const timetableRef = await this.publish(input, "Timetable",
      timetableArtifactId(input.userId, input.term), timetable,
      { state: "original", sourceLocator: input.capture.sourceLocator }, []);
    const source: EvidenceRef = { ...timetableRef, anchor: { kind: "body" } };
    const bindings = bindCourses(input.tenantId, input.term, courses, input.mappings, source);
    const bindingRef = await this.publish(input, "CourseBindingSet",
      bindingsArtifactId(input.userId, input.term), { term: input.term, bindings } satisfies CourseBindingSet,
      { state: "derived", method: "timetable-sync binding rules" }, [timetableRef]);
    return { status: "synced", timetable: timetableRef, bindings: bindingRef,
      targets: bindings.flatMap(b => b.status === "bound" ? [b.target] : []),
      unresolved: bindings.flatMap(b => b.status === "unresolved" ? [{ courseKey: b.courseKey, reason: b.reason }] : []) };
  }

  // Readback of the committed heads only: an uncommitted (orphan) revision
  // is never served, and another user's term lives under a different
  // artifact id, so it reads as absent rather than leaking across users.
  async read(input: TimetableReadInput): Promise<TimetableReadOutput> {
    const timetable = await this.vault.readHead(input.tenantId, timetableArtifactId(input.userId, input.term));
    if (!timetable) return { status: "absent" };
    const bindingSet = await this.vault.readHead(input.tenantId, bindingsArtifactId(input.userId, input.term));
    return { status: "found", timetable: timetable.data as Timetable,
      bindings: bindingSet ? (bindingSet.data as CourseBindingSet).bindings : [] };
  }

  private async publish<T>(input: TimetableSyncInput, kind: string, artifactId: string, data: T,
    provenance: Provenance, inputRefs: readonly ArtifactRef[]): Promise<ArtifactRef> {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId, artifactId, revisionId: contentHash };
    const head = await this.vault.readHeadEntry(input.tenantId, artifactId);
    if (head?.artifact.revisionId === contentHash) return ref; // this exact sync is already the head
    const artifact: Artifact<T> = { schemaVersion: "1", ...ref, kind, observedAt: this.ports.now(), contentHash,
      provenance, state: "complete",
      producer: { pluginId: "timetable-sync", version: "0.1.0", runId: input.syncId, release: this.ports.release },
      inputRefs, evidenceRefs: [], data };
    try { await this.vault.putArtifact(artifact); }
    catch { /* the revision is already stored (an earlier attempt stopped after the write); commitHead decides */ }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.vault.readHeadEntry(input.tenantId, artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error(`timetable publish conflict: ${artifactId}`);
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const WEEKDAYS: ReadonlySet<string> = new Set(DAY_ORDER);
const SERVICES: ReadonlySet<string> = new Set(["canvas", "learningx"]);
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
const isMeeting = (value: unknown): boolean => {
  const m = hasShape(value, new Set(["dayOfWeek", "periodText", "room"]));
  return !!m && typeof m.dayOfWeek === "string" && WEEKDAYS.has(m.dayOfWeek) && text(m.periodText) && typeof m.room === "string";
};
const isRecord = (value: unknown): boolean => {
  const r = hasShape(value, new Set(["courseCode", "title", "section", "meetings"]));
  return !!r && text(r.courseCode) && text(r.title) && text(r.section)
    && Array.isArray(r.meetings) && r.meetings.every(isMeeting);
};
const isMapping = (value: unknown): boolean => {
  const m = hasShape(value, new Set(["term", "courseCode", "section", "service", "sourceId"]));
  return !!m && text(m.term) && text(m.courseCode) && (m.section === null || text(m.section))
    && typeof m.service === "string" && SERVICES.has(m.service) && text(m.sourceId);
};
// Exact shape only, like every registration: an unknown key is a refusal, not something to ignore.
export function isTimetableSyncInput(value: unknown): value is TimetableSyncInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "syncId", "term", "capture", "mappings"]));
  if (!input || !text(input.tenantId) || !text(input.userId) || !text(input.syncId) || !text(input.term)) return false;
  const capture = hasShape(input.capture, new Set(["sourceLocator", "records"]));
  return !!capture && text(capture.sourceLocator) && Array.isArray(capture.records) && capture.records.every(isRecord)
    && Array.isArray(input.mappings) && input.mappings.every(isMapping);
}
export function isTimetableReadInput(value: unknown): value is TimetableReadInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "term"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.term);
}

const manifest: PluginManifest = {
  id: "timetable-sync", version: "0.1.0", contractVersion: "1",
  inputs: ["TimetableCapture", "CourseMapping"], outputs: ["Timetable", "CourseBindingSet"],
  capabilities: ["read-source", "write-internal"],
  stages: { sync: { kind: "code" }, read: { kind: "code" } },
};
export function timetableSyncAction(store: TimetableStore): ActionRegistration<TimetableSyncInput, TimetableSyncOutput> {
  return { id: "timetable-sync.sync", manifest, capabilities: manifest.capabilities,
    validateInput: isTimetableSyncInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.sync(input) };
}
export function timetableReadAction(store: TimetableStore): ActionRegistration<TimetableReadInput, TimetableReadOutput> {
  return { id: "timetable-sync.read", manifest, capabilities: manifest.capabilities,
    validateInput: isTimetableReadInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    nonReplayable: true,
    execute: input => store.read(input) };
}
