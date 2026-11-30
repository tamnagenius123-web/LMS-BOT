import type { ArtifactRef, EvidenceRef, Provenance } from "../../../packages/contracts/src/artifacts.js";
import { artifactRef, refKey } from "../../../packages/contracts/src/artifacts.js";
import type { CourseTarget } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  CourseBinding, CourseBindingSet, CourseMappingRecord, Timetable, TimetableCourse, TimetableMeeting,
  TimetableReadInput, TimetableReadOutput, TimetableRecord, TimetableSyncInput, TimetableSyncOutput, Weekday,
} from "../../../packages/contracts/src/timetable.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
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
// it. Both go through publishRevision: re-running a sync over the same
// capture and mappings is a no-op that returns the same refs
// (already-committed), and a changed capture — including one that returns
// to an earlier state — advances the head as a new revision on the same
// chain (F2-R7).

export interface TimetablePorts { now(): string; release: string }
export interface CollectionScope {
  timetableRef: ArtifactRef;
  bindingsRef: ArtifactRef;
  targets: readonly CourseTarget[];
  unresolved: readonly { courseKey: string; reason: string }[];
}

const DAY_ORDER: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
// Identity components are compared and keyed in one normal form: Unicode NFC,
// trimmed, inner whitespace runs collapsed — "X1 " and "X1" are one course.
// A composed key escapes its separator (and the escape character) inside each
// component, so ("A/B","C") and ("A","B/C") stay two keys. A component with
// neither "/" nor "%" keeps its bytes: existing stored keys do not move.
const clean = (value: string): string => value.normalize("NFC").trim().replace(/\s+/g, " ");
const escapeSeparator = (value: string): string => value.replace(/[%/]/g, c => encodeURIComponent(c));
export const courseKeyOf = (term: string, courseCode: string, section: string): string =>
  [term, courseCode, section].map(part => escapeSeparator(clean(part))).join("/");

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
      course = { courseCode: clean(record.courseCode), title: record.title, section: clean(record.section), meetings: new Map() };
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
    { tenantId, courseKey, sourceId: m.sourceId.trim(), service: m.service } as CourseTarget])).values()];

export function bindCourses(tenantId: string, rawTerm: string, courses: readonly TimetableCourse[],
  mappings: readonly CourseMappingRecord[], source: EvidenceRef): CourseBinding[] {
  const term = clean(rawTerm);
  const drafts = courses.map((course): CourseBinding => {
    const sameCourse = mappings.filter(m => clean(m.term) === term && clean(m.courseCode) === clean(course.courseCode));
    const exact = distinctTargets(tenantId, course.courseKey,
      sameCourse.filter(m => m.section !== null && clean(m.section) === clean(course.section)));
    if (exact.length === 1) return { status: "bound", term, section: course.section, target: exact[0]!, source };
    if (exact.length > 1) return { status: "unresolved", courseKey: course.courseKey, candidates: exact,
      reason: "conflicting mappings for this section", source,
      conflict: new Set(exact.map(t => t.service)).size > 1 ? "multiple-services" : "multiple-sources" };
    const candidates = distinctTargets(tenantId, course.courseKey, sameCourse);
    return { status: "unresolved", courseKey: course.courseKey, candidates,
      reason: candidates.length ? "no mapping names this section" : "no mapping observed for this course", source };
  });
  // One source carries one sync state, so it can be watched for one section only.
  // Sections that each bind cleanly to the same source fail here, each on its own
  // and by name — handing both to a round would fail the round for every course.
  const claims = new Map<string, number>();
  for (const b of drafts) if (b.status === "bound") claims.set(b.target.sourceId, (claims.get(b.target.sourceId) ?? 0) + 1);
  return drafts.map(b => b.status === "bound" && claims.get(b.target.sourceId)! > 1
    ? { status: "unresolved", courseKey: b.target.courseKey, candidates: [b.target],
      reason: "source is bound to more than one section", source, conflict: "shared-source" } : b);
}

// The user ID is an identity, not captured text: it is escaped, never trimmed.
const artifactIdOf = (kind: "timetable" | "bindings", userId: string, term: string): string =>
  `${kind}/${escapeSeparator(userId)}/${escapeSeparator(clean(term))}`;

export class TimetableStore {
  constructor(private readonly vault: VaultStore, private readonly ports: TimetablePorts) {}

  async sync(input: TimetableSyncInput): Promise<TimetableSyncOutput> {
    const term = clean(input.term);
    const courses = normalizeTimetable(term, input.capture.records);
    const timetable: Timetable = { term, courses,
      capture: { sourceLocator: input.capture.sourceLocator, records: input.capture.records } };
    const timetableRef = await this.publish(input, "Timetable",
      artifactIdOf("timetable", input.userId, term), timetable,
      { state: "original", sourceLocator: input.capture.sourceLocator }, []);
    const source: EvidenceRef = { ...timetableRef, anchor: { kind: "body" } };
    const bindings = bindCourses(input.tenantId, term, courses, input.mappings, source);
    const bindingRef = await this.publish(input, "CourseBindingSet",
      artifactIdOf("bindings", input.userId, term), { term, bindings } satisfies CourseBindingSet,
      { state: "derived", method: "timetable-sync binding rules" }, [timetableRef]);
    return { status: "synced", timetable: timetableRef, bindings: bindingRef,
      targets: bindings.flatMap(b => b.status === "bound" ? [b.target] : []),
      unresolved: bindings.flatMap(b => b.status === "unresolved" ? [{ courseKey: b.courseKey, reason: b.reason }] : []),
      conflicts: bindings.flatMap(b => b.status === "unresolved" && b.conflict
        ? [{ courseKey: b.courseKey, conflict: b.conflict, candidates: b.candidates }] : []) };
  }

  // Readback of the committed heads only: an uncommitted (orphan) revision
  // is never served, and another user's term lives under a different
  // artifact id, so it reads as absent rather than leaking across users.
  async read(input: TimetableReadInput): Promise<TimetableReadOutput> {
    const timetable = await this.vault.readHead(input.tenantId, artifactIdOf("timetable", input.userId, input.term));
    if (!timetable) return { status: "absent" };
    const bindingSet = await this.vault.readHead(input.tenantId, artifactIdOf("bindings", input.userId, input.term));
    // Sync commits the timetable first. Only expose the mappings derived from that exact capture.
    const source = bindingSet?.inputRefs[0];
    return { status: "found", timetable: timetable.data as Timetable,
      bindings: bindingSet && source && refKey(source) === refKey(timetable)
        ? (bindingSet.data as CourseBindingSet).bindings : [] };
  }

  async collectionScope(input: TimetableReadInput): Promise<CollectionScope | null> {
    const timetable = await this.vault.readHead(input.tenantId, artifactIdOf("timetable", input.userId, input.term));
    const bindings = await this.vault.readHead(input.tenantId, artifactIdOf("bindings", input.userId, input.term));
    if (!timetable || !bindings || !bindings.inputRefs[0] || refKey(bindings.inputRefs[0]) !== refKey(timetable)) return null;
    const courses = (timetable.data as Timetable).courses, values = (bindings.data as CourseBindingSet).bindings;
    if (courses.length !== values.length || values.some(b => !courses.some(c => c.courseKey ===
      (b.status === "bound" ? b.target.courseKey : b.courseKey)))) return null;
    if (await this.vault.headRevision(timetable.tenantId, timetable.artifactId) !== timetable.revisionId
      || await this.vault.headRevision(bindings.tenantId, bindings.artifactId) !== bindings.revisionId) return null;
    return { timetableRef: artifactRef(timetable), bindingsRef: artifactRef(bindings),
      targets: values.flatMap(b => b.status === "bound" ? [b.target] : []),
      unresolved: values.flatMap(b => b.status === "unresolved" ? [{ courseKey: b.courseKey, reason: b.reason }] : []) };
  }

  private async publish<T>(input: TimetableSyncInput, kind: string, artifactId: string, data: T,
    provenance: Provenance, inputRefs: readonly ArtifactRef[]): Promise<ArtifactRef> {
    return (await publishRevision(this.vault, { schemaVersion: "1", tenantId: input.tenantId, artifactId, kind,
      provenance, state: "complete",
      producer: { pluginId: "timetable-sync", version: "0.1.0", runId: input.syncId, release: this.ports.release },
      inputRefs, evidenceRefs: [], data }, () => this.ports.now())).ref;
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
// Blank-only text is no identity: it would normalise to an empty key component.
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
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
