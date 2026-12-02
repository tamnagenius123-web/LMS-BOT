import { z } from "zod";
import { sameTenantRef } from "./artifacts.js";
import type { CollectionFault } from "./collection.js";
import type { StudentCollectionResult } from "./student-collection.js";

const FAULTS: ReadonlySet<string> = new Set([
  "reauth_required", "source_unavailable", "request_budget_exhausted", "invalid_output",
  "conflicting_target", "page_limit_reached",
]);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

const timestamp = z.iso.datetime({ offset: true });
const count = (value: unknown): value is number | null | undefined => value === undefined || value === null
  || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);

/** Validate the stored-round projection at both the RPC and browser boundaries. */
export function parseStudentCollectionResult(value: unknown): StudentCollectionResult | null {
  if (!record(value) || !identifier(value.roundId) || !record(value.snapshotRef)
    || !identifier(value.snapshotRef.tenantId) || !sameTenantRef(value.snapshotRef, value.snapshotRef.tenantId)
    || !identifier(value.snapshotRef.artifactId) || !identifier(value.snapshotRef.revisionId)
    || !Array.isArray(value.courses) || !value.courses.length) return null;
  if (value.status !== "collected" && value.status !== "partial" && value.status !== "awaiting-auth" && value.status !== "failed") return null;
  const { sequence, startedAt, finishedAt, baselineRoundId } = value;
  if (startedAt !== undefined && (typeof startedAt !== "string" || !timestamp.safeParse(startedAt).success)) return null;
  if (finishedAt !== undefined && (typeof finishedAt !== "string" || !timestamp.safeParse(finishedAt).success)) return null;
  if (startedAt !== undefined && finishedAt !== undefined && !(Date.parse(startedAt) <= Date.parse(finishedAt))) return null;
  if (baselineRoundId !== undefined && !identifier(baselineRoundId)) return null;
  if (sequence !== undefined && (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence <= 0)) return null;
  const courses: StudentCollectionResult["courses"][number][] = [], keys = new Set<string>();
  for (const course of value.courses) {
    if (!record(course) || !identifier(course.courseKey) || keys.has(course.courseKey)
      || (course.status !== "collected" && course.status !== "awaiting-auth" && course.status !== "failed")) return null;
    if (course.fault !== undefined && (typeof course.fault !== "string" || !FAULTS.has(course.fault)
      || course.status === "collected" || (course.fault === "reauth_required") !== (course.status === "awaiting-auth"))) return null;
    if (!count(course.added) || !count(course.changed)) return null;
    keys.add(course.courseKey);
    courses.push({ courseKey: course.courseKey, status: course.status,
      ...(course.added === undefined ? {} : { added: course.added }),
      ...(course.changed === undefined ? {} : { changed: course.changed }),
      ...(course.fault === undefined ? {} : { fault: course.fault as CollectionFault }) });
  }
  const allCollected = courses.every(course => course.status === "collected");
  const allAwaitingAuth = courses.every(course => course.status === "awaiting-auth");
  if ((value.status === "collected" && !allCollected) || (value.status === "awaiting-auth" && !allAwaitingAuth)
    || (value.status === "failed" && !courses.every(course => course.status === "failed"))
    || (value.status === "partial" && (allCollected || allAwaitingAuth))) return null;
  return { ...(startedAt === undefined ? {} : { startedAt }), ...(finishedAt === undefined ? {} : { finishedAt }),
    ...(baselineRoundId === undefined ? {} : { baselineRoundId }), roundId: value.roundId, ...(sequence === undefined ? {} : { sequence }), snapshotRef: { tenantId: value.snapshotRef.tenantId,
    artifactId: value.snapshotRef.artifactId, revisionId: value.snapshotRef.revisionId }, status: value.status, courses };
}
