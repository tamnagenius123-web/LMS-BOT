import { z } from "zod";
import { artifactRef, refKey, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { CourseTarget } from "../../../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { studentLectureNoticesPageSchema, type StudentLectureNoticeRow, type StudentLectureNoticesPage } from "../../../packages/contracts/src/student-lecture-notices.js";
import { timetableCourseKeySchema, timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { readCurrentCollection } from "../../../packages/vault/src/current-collection.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import type { R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { TimetableStore } from "../../collector/src/timetable.js";
import { readStoredLectureComparisonWithFence } from "../../digest/src/lecture-notice.js";
import { boundedLectureObjects } from "./lecture-object-store.js";
import type { GatewayEnv } from "./student-overview.js";

type Owner = { tenantId: string; userId: string };
interface Inputs {
  bucket: R2BucketLike; owner: Owner; overview: NonNullable<GatewayEnv["STUDENT_OVERVIEW"]>;
  receipt(): Promise<StudentCollectionResult | null>; authorize(): Promise<void>; cursor?: string; generation?: number;
}
export interface StudentLectureNoticesRead { page: StudentLectureNoticesPage; fence(): Promise<boolean> }
const enrollment = z.object({ tenantId: z.string(), userId: z.string(), status: z.literal("ready"),
  courses: z.array(z.object({ id: timetableCourseKeySchema })).max(200) });
const position = z.strictObject({ version: z.literal("student-lecture-notices-v1"), scope: z.string().regex(/^[a-f0-9]{64}$/),
  offset: z.number().int().nonnegative().max(4096) });
const targetKey = (target: CourseTarget) => JSON.stringify([target.tenantId, target.courseKey, target.sourceId, target.service]);
const same = (a: ArtifactRef, b: ArtifactRef) => refKey(a) === refKey(b);
const unavailable = (): StudentLectureNoticesRead => ({ page: { items: [], cursor: null, state: "unavailable" }, fence: async () => true });
const cursorFor = (scope: string, offset: number) => btoa(JSON.stringify({ version: "student-lecture-notices-v1", scope, offset }))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
function offsetFor(cursor: string | undefined, scope: string, size: number): number {
  if (cursor === undefined) return 0;
  if (cursor.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw Error();
  const value = position.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(atob(cursor.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0)))));
  if (value.scope !== scope || value.offset >= size) throw Error();
  return value.offset;
}

/** Saved evidence only: never extracts, compares, observes, repairs or publishes. Consumers must
 * call fence immediately before disclosure; other inbox/calendar reads may outlive this read. */
export async function readStudentLectureNotices(input: Inputs): Promise<StudentLectureNoticesRead> {
  const { owner } = input;
  try {
    await input.authorize();
    const objects = boundedLectureObjects(input.bucket), vault = new VaultStore(objects);
    const originals = new ObservedNotebookOriginals(objects, vault);
    const current = await readCurrentCollection(objects, vault, owner), receipt = await input.receipt();
    if (!current || !receipt || receipt.sequence !== current.sequence || receipt.roundId !== current.snapshot.data.roundId
      || !same(receipt.snapshotRef, current.snapshot) || (input.generation !== undefined && input.generation !== current.generation)) return unavailable();
    const receiptKey = await hashValue(receipt), timetable = new TimetableStore(vault, { now: () => "", release: "lecture-notices-read" });
    const bindingScope = async () => {
      await input.authorize();
      const view = enrollment.parse(await input.overview.readOverview(owner.tenantId, owner.userId));
      if (view.tenantId !== owner.tenantId || view.userId !== owner.userId) throw new AuthorityChanged();
      const ids = view.courses.map(course => course.id);
      if (new Set(ids).size !== ids.length) throw Error();
      const scopes = [];
      for (const term of [...new Set(current.snapshot.data.targetCourses.map(target => timetableTermFromKey(target.courseKey)))].sort()) {
        if (!term) throw Error();
        const scope = await timetable.collectionScope({ ...owner, term }); if (!scope) throw Error();
        scopes.push(scope);
      }
      const targets = new Set(scopes.flatMap(scope => scope.targets.map(targetKey)));
      if (current.snapshot.data.targetCourses.some(target => !ids.includes(target.courseKey) || !targets.has(targetKey(target)))) throw Error();
      return hashValue([ids, scopes]);
    };
    const bindings = await bindingScope(), namespace = await collectionNamespace(owner);
    const candidates: { target: CourseTarget; itemId: string; ref: ArtifactRef }[] = [];
    for (const result of current.snapshot.data.results) {
      const latest = new Map(result.snapshot.seenIds.map(entry => [entry.itemId, entry.revisionId]));
      const published = new Set(result.snapshot.artifactRefs.map(refKey));
      // A completed scan excludes removed items. A partial scan can still expose a saved pending
      // comparison for an observed latest revision; it must never invent scan completeness.
      const ids = result.snapshot.completeScanIds ?? [...latest.keys()];
      for (const itemId of ids) {
        const revisionId = latest.get(itemId); if (!revisionId) continue;
        const ref = { tenantId: owner.tenantId, artifactId: `${namespace}/raw/${encodeURIComponent(result.target.sourceId)}/${encodeURIComponent(itemId)}`, revisionId };
        if (published.has(refKey(ref))) candidates.push({ target: result.target, itemId, ref });
        if (candidates.length > 4096) return unavailable();
      }
    }
    const scope = await hashValue([owner, current.version, current.generation, artifactRef(current.snapshot), bindings]);
    const start = offsetFor(input.cursor, scope, candidates.length), limit = Math.min(start + 16, candidates.length);
    let end = start;
    const items: StudentLectureNoticeRow[] = [], finalChecks: (() => Promise<boolean>)[] = [];
    for (const { target, itemId, ref } of candidates.slice(start, limit)) {
      end++;
      await input.authorize();
      const head = await vault.readHead(owner.tenantId, ref.artifactId);
      if (!head || !same(head, ref) || head.kind !== "RawItem" || typeof head.data !== "object" || head.data === null
        || !("kind" in head.data) || head.data.kind !== "video") continue;
      const source = await originals.readObserved(owner, ref);
      if (!source || source.data.kind !== "video" || source.courseKey !== target.courseKey || source.data.courseKey !== target.courseKey
        || source.data.tenantId !== owner.tenantId || source.data.sourceId !== target.sourceId || source.data.itemId !== itemId
        || source.state !== "complete" || source.provenance.state !== "original" || source.producer.pluginId !== "lms-watch"
        || source.data.bodyFetched !== true || typeof source.data.title !== "string" || source.data.title.length > 1000) continue;
      const transcript = await vault.readHead(owner.tenantId, `transcript/${target.courseKey}/${itemId}`);
      if (!transcript || transcript.kind !== "Transcript" || transcript.courseKey !== target.courseKey) continue;
      const stored = await readStoredLectureComparisonWithFence(objects, vault, owner, artifactRef(transcript));
      const comparison = stored?.artifact;
      if (!comparison || comparison.data.courseKey !== target.courseKey || !same(comparison.data.snapshot, current.snapshot)
        || comparison.data.collectionSequence !== current.sequence || comparison.data.generation !== current.generation) continue;
      finalChecks.push(stored!.fence);
      for (const entry of comparison.data.entries) {
        const time = entry.playback?.anchor.kind === "time" ? entry.playback.anchor : null;
        items.push({ id: entry.id, courseKey: target.courseKey, title: source.data.title, transcript: artifactRef(transcript),
          date: entry.date, quote: entry.quote, startSeconds: time?.startSeconds ?? null, endSeconds: time?.endSeconds ?? null,
          status: entry.comparison.status, asOf: entry.comparison.status === "video_only_as_of" ? entry.comparison.asOf : comparison.data.asOf });
        if (items.length > 256) return unavailable();
      }
      // One prepared comparison may validate many written notices. Keep its final evidence
      // checks within this request's budget, then continue at the next exact raw candidate.
      break;
    }
    const fence = async () => {
      try {
        await input.authorize();
        const live = await input.receipt();
        if (!live || await hashValue(live) !== receiptKey) return false;
        await input.authorize();
        const last = await input.receipt();
        if (!last || await hashValue(last) !== receiptKey) return false;
        const checked = await readCurrentCollection(objects, vault, owner);
        if (!checked || checked.version !== current.version || checked.generation !== current.generation
          || !same(checked.snapshot, current.snapshot) || await bindingScope() !== bindings) return false;
        // Reuse the prepared store's complete evidence fence after the consumer's last receipt
        // read: this includes every notice grant/head as well as the video, pointer and private run.
        for (const check of finalChecks) if (!await check()) return false;
        await input.authorize(); return true;
      } catch { return false; }
    };
    return { page: studentLectureNoticesPageSchema.parse({ items, cursor: end < candidates.length ? cursorFor(scope, end) : null, state: "ready" }), fence };
  } catch (error) {
    if (error instanceof AuthorityChanged) throw error;
    return unavailable();
  }
}
