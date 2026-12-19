import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import { ATTENDANCE_SOURCE_LOCATOR, type AttendanceEvidence, type AttendanceStatus, type AttendanceUnconfirmedReason }
  from "../../../packages/contracts/src/attendance.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";
import type { AttendanceOwner } from "./attendance-automation-store.js";

// U128 part 1/4: the observed 출결현황 status of one lecture item (week 주차, lesson 차시), kept per student and Canvas
// course as a vault artifact in the student's own tenant. Keyed on the Canvas course id only: the u-Saint timetable to
// Canvas join is an open owner question, so nothing here binds a timetable course.
// The latest observation wins. Each change of judgement commits the next revision "o<n>", so every earlier marker stays
// readable on the parent chain. A re-read with the same judgement writes nothing, and an observation older than the
// stored one never replaces it. Only the U33 status fields are stored: anything else a caller passes (a progress rate)
// is dropped, and an unread item is null, never 결석.

export interface AttendanceItem { week: string; lesson: string }
export interface RecordResult { changed: number; skipped: number }

interface StoredObservation { canvasCourseId: string; item: AttendanceItem; sequence: number; status: AttendanceStatus }

const PREFIX = "attendance-status/";
const CANVAS_ID = /^\d{1,20}$/;
const ATTENDED = "td.xnlaltas-table-column-attendance_status > span.xnlaltas-table-column-attendance_status-inner.attendance";
const ABSENT = "td.xnlaltas-table-column-attendance_status > span.xnlaltas-table-column-attendance_status-inner.absent";
const CELL = "td.xnlaltas-table-column-attendance_status";
const REASONS: ReadonlySet<AttendanceUnconfirmedReason> = new Set(["status-cell-missing", "status-cell-empty",
  "marker-span-missing", "marker-ambiguous", "marker-unknown-class", "marker-text-mismatch", "form-unobserved"]);
const producer = { pluginId: "attendance-status", version: "1", release: "1", runId: "student" };

function courseOf(canvasCourseId: string): string {
  if (!CANVAS_ID.test(canvasCourseId)) throw new Error("invalid canvas course id");
  return canvasCourseId;
}
const artifactIdOf = (owner: AttendanceOwner, canvasCourseId: string, item: AttendanceItem) =>
  `${PREFIX}${encodeURIComponent(owner.userId)}/${courseOf(canvasCourseId)}/${encodeURIComponent(item.week)}/${encodeURIComponent(item.lesson)}`;
const timeOf = (value: unknown): number => typeof value === "string" ? Date.parse(value) : Number.NaN;
const nullableText = (value: unknown): value is string | null => value === null || typeof value === "string";

// A fresh copy holding only the U33 fields, or a refusal when the shape breaks the U33 judgement rules.
function onlyStatus(raw: AttendanceStatus): AttendanceStatus {
  const ev = raw?.evidence;
  const invalid = () => new Error("invalid attendance status");
  if (!ev || ev.sourceLocator !== ATTENDANCE_SOURCE_LOCATOR || !nullableText(ev.week) || !nullableText(ev.lesson)
    || Number.isNaN(timeOf(raw.observedAt))) throw invalid();
  const evidence: AttendanceEvidence = { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: ev.selector, week: ev.week, lesson: ev.lesson };
  if (raw.state === "attended" && raw.marker === "출석" && ev.selector === ATTENDED)
    return { state: "attended", marker: "출석", observedAt: raw.observedAt, evidence };
  if (raw.state === "not-attended" && raw.marker === "결석" && ev.selector === ABSENT)
    return { state: "not-attended", marker: "결석", observedAt: raw.observedAt, evidence };
  if (raw.state === "unconfirmed" && REASONS.has(raw.reason) && nullableText(raw.marker) && ev.selector === CELL)
    return { state: "unconfirmed", marker: raw.marker, reason: raw.reason, observedAt: raw.observedAt, evidence };
  throw invalid();
}
const sameJudgement = (a: AttendanceStatus, b: AttendanceStatus) => a.state === b.state && a.marker === b.marker
  && (a.state !== "unconfirmed" || (b.state === "unconfirmed" && a.reason === b.reason));

export class AttendanceStatusStore {
  constructor(private readonly vault: VaultStore, private readonly now: () => string) {}

  async latest(owner: AttendanceOwner, canvasCourseId: string, item: AttendanceItem): Promise<AttendanceStatus | null> {
    const head = await this.vault.readHead(owner.tenantId, artifactIdOf(owner, canvasCourseId, item));
    return (head?.data as StoredObservation | undefined)?.status ?? null;
  }

  // Every stored marker of one item, oldest first.
  async history(owner: AttendanceOwner, canvasCourseId: string, item: AttendanceItem): Promise<AttendanceStatus[]> {
    const artifactId = artifactIdOf(owner, canvasCourseId, item);
    const head = (await this.vault.readHead(owner.tenantId, artifactId))?.data as StoredObservation | undefined;
    const all: AttendanceStatus[] = [];
    for (let sequence = 1; head && sequence <= head.sequence; sequence++) {
      const artifact = await this.vault.readRevision({ tenantId: owner.tenantId, artifactId, revisionId: `o${sequence}` });
      if (!artifact) throw new Error("attendance status history is broken");
      all.push((artifact.data as StoredObservation).status);
    }
    return all;
  }

  // Stores one read of the table. Every status is checked before anything is written. A row with no week or lesson
  // cannot be keyed, and an observation older than the stored one is stale: both are skipped.
  async record(owner: AttendanceOwner, canvasCourseId: string, statuses: readonly AttendanceStatus[]): Promise<RecordResult> {
    courseOf(canvasCourseId);
    const checked = statuses.map(onlyStatus);
    const result: RecordResult = { changed: 0, skipped: 0 };
    for (const status of checked) {
      const { week, lesson } = status.evidence;
      if (!week || !lesson) { result.skipped++; continue; }
      const item = { week, lesson }, artifactId = artifactIdOf(owner, canvasCourseId, item);
      const head = await this.vault.readHead(owner.tenantId, artifactId);
      const current = head?.data as StoredObservation | undefined;
      if (current && timeOf(status.observedAt) < timeOf(current.status.observedAt)) { result.skipped++; continue; }
      if (current && sameJudgement(current.status, status)) continue;
      const sequence = (current?.sequence ?? 0) + 1;
      await this.put(owner, artifactId, `o${sequence}`, head?.revisionId ?? null, { canvasCourseId, item, sequence, status });
      result.changed++;
    }
    return result;
  }

  private async put(owner: AttendanceOwner, artifactId: string, revisionId: string, expected: string | null,
    data: StoredObservation): Promise<void> {
    const artifact: Artifact<StoredObservation> = { tenantId: owner.tenantId, artifactId, revisionId, schemaVersion: "1",
      kind: "AttendanceStatusObservation", courseKey: `canvas:${data.canvasCourseId}`, observedAt: data.status.observedAt,
      contentHash: await hashValue(data), provenance: { state: "user-confirmed", userId: owner.userId, confirmedAt: this.now() },
      state: "complete", producer, inputRefs: [], evidenceRefs: [], data };
    const ref = await this.vault.putArtifact(artifact);
    const result = await this.vault.commitHead(ref, expected);
    // A concurrent read won: the caller reads the new head and records again rather than overwrite it.
    if (result.status === "conflict") throw new Error("attendance status changed concurrently");
  }
}
