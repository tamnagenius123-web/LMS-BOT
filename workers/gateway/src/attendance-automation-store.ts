import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import { ATTENDANCE_ACTION, type AttendanceAttempt, type AttendanceDispatchState, type AttendanceOptIn }
  from "../../../packages/contracts/src/attendance.js";
import { timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// U34.1: the per-student attendance opt-in and attempt ledger, kept as vault artifacts in the student's own tenant.
// An opt-in scope (course, term, action) is one artifact; each grant or revoke commits the next revision "v<version>",
// so every version stays readable on the parent chain. An attempt is one artifact per attemptKey whose revisions only
// move forward through the dispatch states. This module records; it never dispatches, plays, clicks or writes the LMS.

export interface AttendanceOwner { tenantId: string; userId: string }
export interface OptInChange { optIn: AttendanceOptIn; changed: boolean }
export interface AttemptChange { attempt: AttendanceAttempt; changed: boolean }

// The validity bound of an opt-in: the last day of its term, KST. No school calendar is in the repo, so the bound is a
// conservative fixed date per known term shape (spring "YYYY-1" by July 31, fall "YYYY-2" by December 31). Any other
// shape has no known end, and an opt-in that cannot expire is refused rather than guessed.
export function termEndOf(term: string): string | null {
  const known = /^(\d{4})-([12])$/.exec(term);
  if (!known) return null;
  return known[2] === "1" ? `${known[1]}-07-31T23:59:59+09:00` : `${known[1]}-12-31T23:59:59+09:00`;
}

const OPT_IN_PREFIX = "attendance-opt-in/";
const ATTEMPT_PREFIX = "attendance-attempt/";
const MAX_PAGES = 10; // 200 heads: far above one student's courses or one course's attempts in a term
const RANK: Record<AttendanceDispatchState, number> = { planned: 0, dispatched: 1, unknown: 2, reconciled: 3 };
const ATTEMPT_KEY = /^[A-Za-z0-9_:-][A-Za-z0-9._:-]{0,127}$/;
const producer = { pluginId: "attendance-automation", version: "1", release: "1", runId: "student" };
// Scoped by user as well as tenant: the shared student tenant holds more than one student.
const optInPrefix = (owner: AttendanceOwner) => `${OPT_IN_PREFIX}${encodeURIComponent(owner.userId)}/`;
const optInId = (owner: AttendanceOwner, courseKey: string) => optInPrefix(owner) + encodeURIComponent(courseKey);
const attemptPrefix = (owner: AttendanceOwner, courseKey: string) =>
  `${ATTEMPT_PREFIX}${encodeURIComponent(owner.userId)}/${encodeURIComponent(courseKey)}/`;
const at = (time: string) => { const ms = Date.parse(time); if (Number.isNaN(ms)) throw new Error("invalid time"); return ms; };

function termOf(courseKey: string): string {
  const term = timetableTermFromKey(courseKey);
  if (term === null) throw new Error("invalid course key");
  return term;
}

export class AttendanceAutomationStore {
  constructor(private readonly vault: VaultStore, private readonly now: () => string) {}

  async optIn(owner: AttendanceOwner, courseKey: string): Promise<AttendanceOptIn | null> {
    return (await this.vault.readHead(owner.tenantId, optInId(owner, courseKey)))?.data as AttendanceOptIn | undefined ?? null;
  }

  // Every version of one scope, oldest first.
  async versions(owner: AttendanceOwner, courseKey: string): Promise<AttendanceOptIn[]> {
    const head = await this.optIn(owner, courseKey);
    const all: AttendanceOptIn[] = [];
    for (let version = 1; head && version <= head.version; version++) {
      const artifact = await this.vault.readRevision({ tenantId: owner.tenantId, artifactId: optInId(owner, courseKey), revisionId: `v${version}` });
      if (!artifact) throw new Error("opt-in history is broken");
      all.push(artifact.data as AttendanceOptIn);
    }
    return all;
  }

  async listOptIns(owner: AttendanceOwner): Promise<AttendanceOptIn[]> {
    return (await this.heads(owner, optInPrefix(owner))).map(artifact => artifact.data as AttendanceOptIn);
  }

  // Idempotent: a standing grant is returned unchanged. After a revoke a grant is the next version. A grant for a term
  // that has ended, or whose end is unknown, is refused.
  async grant(owner: AttendanceOwner, courseKey: string): Promise<OptInChange> {
    const term = termOf(courseKey), expiresAt = termEndOf(term), now = this.now();
    if (expiresAt === null) throw new Error("term has no known end");
    if (!(at(now) < at(expiresAt))) throw new Error("term has ended");
    const current = await this.optIn(owner, courseKey);
    if (current && current.revokedAt === null && at(current.grantedAt) <= at(now) && at(now) < at(current.expiresAt))
      return { optIn: current, changed: false };
    return this.commit(owner, current, { courseKey, term, action: ATTENDANCE_ACTION, version: (current?.version ?? 0) + 1,
      grantedAt: now, expiresAt, revokedAt: null });
  }

  // Idempotent: revoking nothing, or a revoked grant, changes nothing.
  async revoke(owner: AttendanceOwner, courseKey: string): Promise<{ optIn: AttendanceOptIn | null; changed: boolean }> {
    termOf(courseKey);
    const current = await this.optIn(owner, courseKey);
    if (!current || current.revokedAt !== null) return { optIn: current, changed: false };
    return this.commit(owner, current, { ...current, version: current.version + 1, revokedAt: this.now() });
  }

  async listAttempts(owner: AttendanceOwner, courseKey: string): Promise<AttendanceAttempt[]> {
    return (await this.heads(owner, attemptPrefix(owner, courseKey))).map(artifact => artifact.data as AttendanceAttempt)
      .sort((a, b) => at(a.createdAt) - at(b.createdAt) || a.attemptKey.localeCompare(b.attemptKey));
  }

  // States only move forward (planned → dispatched | unknown → reconciled). Replaying the stored state is not a new
  // revision; a backward move is refused, and reconciled needs the post-action readback.
  async recordAttempt(owner: AttendanceOwner, attempt: AttendanceAttempt): Promise<AttemptChange> {
    if (!ATTEMPT_KEY.test(attempt.attemptKey)) throw new Error("invalid attempt key");
    if (termOf(attempt.courseKey) !== attempt.term || attempt.action !== ATTENDANCE_ACTION
      || !Number.isSafeInteger(attempt.optInVersion) || attempt.optInVersion < 1 || !(attempt.state in RANK))
      throw new Error("invalid attempt scope");
    if ((attempt.state === "reconciled") !== (attempt.postAction !== null))
      throw new Error("reconciled needs the post-action readback, and only reconciled has one");
    const artifactId = attemptPrefix(owner, attempt.courseKey) + attempt.attemptKey;
    const head = await this.vault.readHead(owner.tenantId, artifactId);
    const current = head?.data as AttendanceAttempt | undefined;
    if (current && current.state === attempt.state) return { attempt: current, changed: false };
    if (current && RANK[attempt.state] < RANK[current.state]) throw new Error(`attempt cannot move backward from ${current.state}`);
    await this.put(owner, artifactId, `s${RANK[attempt.state]}-${attempt.state}`, head?.revisionId ?? null, "AttendanceAttempt",
      attempt.courseKey, attempt);
    return { attempt, changed: true };
  }

  private async commit(owner: AttendanceOwner, current: AttendanceOptIn | null, next: AttendanceOptIn): Promise<OptInChange> {
    await this.put(owner, optInId(owner, next.courseKey), `v${next.version}`, current ? `v${current.version}` : null,
      "AttendanceOptIn", next.courseKey, next);
    return { optIn: next, changed: true };
  }

  private async put<T>(owner: AttendanceOwner, artifactId: string, revisionId: string, expected: string | null,
    kind: string, courseKey: string, data: T): Promise<void> {
    const observedAt = this.now();
    const artifact: Artifact<T> = { tenantId: owner.tenantId, artifactId, revisionId, schemaVersion: "1", kind, courseKey,
      observedAt, contentHash: await hashValue(data), provenance: { state: "user-confirmed", userId: owner.userId, confirmedAt: observedAt },
      state: "complete", producer, inputRefs: [], evidenceRefs: [], data };
    const ref = await this.vault.putArtifact(artifact);
    const result = await this.vault.commitHead(ref, expected);
    // A concurrent change won: the caller reads the new head and decides again rather than overwrite it.
    if (result.status === "conflict") throw new Error("attendance ledger changed concurrently");
  }

  private async heads(owner: AttendanceOwner, prefix: string): Promise<Artifact<unknown>[]> {
    const found: Artifact<unknown>[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const listed = await this.vault.listHeadRefsPage(owner.tenantId, prefix, cursor, 20);
      for (const ref of listed.refs) {
        const artifact = await this.vault.readRevision(ref);
        if (artifact) found.push(artifact);
      }
      if (listed.cursor === null) return found;
      cursor = listed.cursor;
    }
    throw new Error("attendance ledger listing exceeds its bound");
  }
}
