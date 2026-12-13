import { refKey, type EvidenceRef } from "../../../contracts/src/artifacts.js";

const COURSE_SEARCH_POOL_LIMIT = 64;
export const COURSE_SEARCH_SHORTLIST_LIMIT = 24;

interface CourseSearchUnit {
  id: string;
  score: number;
  ref: EvidenceRef;
  contentHash: string;
}

function compare(a: CourseSearchUnit, b: CourseSearchUnit): number {
  // Preserve the lexical catalog's SQLite BINARY ordering for equal scores.
  return b.score - a.score || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id));
}

/** Feed only passages from the owner's authorized original revisions. Keep locators, never their text. */
export class BoundedCourseSearch {
  private readonly top: CourseSearchUnit[] = [];
  private readonly witnesses = new Map<string, CourseSearchUnit>();
  private requiresSelectionNarrowing = false;

  add(unit: CourseSearchUnit): void {
    if (!Number.isFinite(unit.score) || unit.score <= 0) return;
    if (!this.requiresSelectionNarrowing) {
      const source = refKey(unit.ref);
      const witness = this.witnesses.get(source);
      if (!witness && this.witnesses.size === COURSE_SEARCH_SHORTLIST_LIMIT) {
        // Older notebooks can exceed the student editor's 20-source bound.
        this.requiresSelectionNarrowing = true;
        this.witnesses.clear();
      } else if (!witness || compare(unit, witness) < 0) {
        this.witnesses.set(source, unit);
      }
    }

    const last = this.top.at(-1);
    if (this.top.length === COURSE_SEARCH_POOL_LIMIT && last && compare(unit, last) >= 0) return;
    const previous = this.top.findIndex(row => row.id === unit.id);
    if (previous >= 0) {
      if (compare(unit, this.top[previous]!) >= 0) return;
      this.top.splice(previous, 1);
    }
    const index = this.top.findIndex(row => compare(unit, row) < 0);
    this.top.splice(index < 0 ? this.top.length : index, 0, unit);
    if (this.top.length > COURSE_SEARCH_POOL_LIMIT) this.top.pop();
  }

  plan(limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 30) throw new RangeError("invalid visible course search limit");
    const pool = [...this.witnesses.values()].sort(compare);
    const protectedIds = new Set(pool.map(unit => unit.id));
    for (const unit of this.top) {
      if (pool.length === COURSE_SEARCH_POOL_LIMIT) break;
      if (!protectedIds.has(unit.id)) pool.push(unit);
    }
    const shortlist = pool.slice(0, COURSE_SEARCH_SHORTLIST_LIMIT);
    // Direct callers can request 25–30 hits. Extend the same shortlist with
    // the next ranked fillers. Paged student search requests at most 24.
    const visible = (limit > COURSE_SEARCH_SHORTLIST_LIMIT ? pool : shortlist).slice(0, limit);
    // The first `protectedCount` pool entries are the per-original witnesses (RAG-05 selected-source groups).
    return { pool, shortlist, visible, protectedCount: protectedIds.size, requiresSelectionNarrowing: this.requiresSelectionNarrowing };
  }
}
