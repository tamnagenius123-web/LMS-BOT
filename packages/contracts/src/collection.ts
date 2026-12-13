import type { Artifact, ArtifactRef } from "./artifacts.js";
export interface CourseTarget { tenantId: string; courseKey: string; sourceId: string; service: "canvas" | "learningx" }
// Read-request units only: this does NOT grant a separate model/STT dollar allowance.
export interface DailyBudgetSnapshot { day: string; requestLimit: number; requestsUsed: number }
export interface SourceSyncState {
  tenantId: string; sourceId: string; cursor: string | null;
  seenIds: readonly { itemId: string; revisionId: string }[]; dailyBudget: DailyBudgetSnapshot;
}
export interface ItemHeader { itemId: string; modifiedAt: string; kind: "notice" | "assignment" | "video" | "material" }
export interface RawItem extends ItemHeader {
  tenantId: string; sourceId: string; courseKey: string;
  body: string; title: string; sourceLocator: string; bodyFetched: true; weekKey?: string;
  attachments: readonly { name: string; sourceLocator: string }[];
  // U54: the LMS deadline exactly as the school served it (Canvas due_at, a full timestamp with an offset). Absent when
  // the school set none or served one that is not a timestamp. A deadline, never a modification time.
  dueAt?: string;
}
export interface SourcePage { items: readonly ItemHeader[]; nextCursor: string | null }
export interface CourseSnapshot {
  cursor: string | null; seenIds: SourceSyncState["seenIds"]; dailyBudget: DailyBudgetSnapshot | null;
  discoveredIds: readonly string[]; bodyFetchedIds: readonly string[]; paginationComplete: boolean;
  artifactRefs: readonly ArtifactRef[]; newRevisionRefs: readonly ArtifactRef[];
  // Item IDs listed by a scan that started at cursor null and completed pagination in this
  // round — the course's current source contents as observed. Null whenever this round did
  // not perform such a scan (partial, resumed mid-list, or carried over from an older round
  // whose scan state is not this round's evidence): removal claims rest on this field only.
  completeScanIds: readonly string[] | null;
  // Set when this round could not read the course's stored seen-ID ledger (the state load
  // failed, or the target never ran). seenIds is then a carry-over or empty — not evidence
  // of what was seen — so a diff against or from this course is refused, never "all added".
  seenIdsUnknown?: true;
  // U94: set when this round did not read the course at all and carried its result over from the round it continues
  // (a retry of failed courses only). Its seenIds are still the ledger as last read, but they say nothing about what
  // the school holds now, so this round's diff for the course is 모름 (not-read), never 0.
  carriedOver?: true;
}
// Round-over-round change classification for one course, derived from the two stored
// snapshots alone (see diffRounds). `removed` is null when either round lacks a complete
// from-start scan for the course: the diff never guesses a removal it cannot evidence.
export interface CourseDiff {
  courseKey: string;
  added: readonly string[];
  changed: readonly { itemId: string; fromRevisionId: string; toRevisionId: string }[];
  removed: readonly string[] | null;
  // Present when nothing can be claimed for this course, so the lists above are empty
  // because of that, not because nothing changed: either round lacks a readable seen-ID
  // ledger (sync-state-unavailable), or the baseline round did not collect this course
  // (no-baseline, U53: a course added to the course set since that round).
  notDiffable?: "sync-state-unavailable" | "no-baseline" | "not-read";
}
export interface RoundDiff {
  roundId: string; previousRoundId?: string;
  courses: readonly CourseDiff[];
  totals: { added: number; changed: number; removed: number | null };
}
export type CollectionFault = "reauth_required" | "source_unavailable" | "request_budget_exhausted" | "invalid_output"
  // Two targets of one round share a courseKey or a sourceId: each fails alone, unread.
  | "conflicting_target"
  // The course has more pages than one round may read: the cursor is checkpointed and the
  // next round continues — a bound that was reached, not a source that was down.
  | "page_limit_reached";
export function isCollectionFault(value: unknown): value is CollectionFault {
  return typeof value === "string" && ["reauth_required", "source_unavailable", "request_budget_exhausted",
    "invalid_output", "conflicting_target", "page_limit_reached"].includes(value);
}
export interface CourseResult {
  target: CourseTarget; status: "collected" | "awaiting-auth" | "failed";
  snapshot: CourseSnapshot; fault?: CollectionFault;
}
export interface CollectionSnapshot {
  roundId: string; previousRoundId?: string; targetCourses: readonly CourseTarget[];
  results: readonly CourseResult[]; status: "collected" | "partial" | "awaiting-auth" | "failed";
}
export interface CollectionRound {
  tenantId: string; roundId: string; day: string; targetCourses: readonly CourseTarget[];
  // Names a round already stored for tenantId. collectRound loads it through CollectionStore.loadSnapshot;
  // the request never carries snapshot bytes, so a client cannot assert what was collected.
  previousRoundId?: string;
  // resume-auth is supplied by the verified takeover-completion endpoint, never automatic retry.
  mode?: "retry-failed" | "resume-auth"; resumeCourseKeys?: readonly string[];
}
export interface CollectionPort {
  // Collector authenticates the session and refuses auth redirects; body scope comes from that session/route.
  list(target: CourseTarget, cursor: string | null): Promise<SourcePage>;
  body(target: CourseTarget, header: ItemHeader): Promise<RawItem>;
}
export interface CollectionStore {
  load(target: CourseTarget, day: string): Promise<SourceSyncState>;
  consumeRequest(target: CourseTarget, day: string): Promise<DailyBudgetSnapshot | null>;
  // Atomic immutable revision + seen-ID commit; false means that exact revision already exists.
  commitRaw(target: CourseTarget, artifact: Artifact<RawItem>): Promise<boolean>;
  checkpointCursor(target: CourseTarget, cursor: string | null): Promise<void>;
  // Storage rechecks tenant ownership/existence of every input/evidence reference before writing.
  saveSnapshot(snapshot: Artifact<CollectionSnapshot>): Promise<void>;
  // Latest stored snapshot of that round within that tenant only; null when the tenant has none.
  loadSnapshot(tenantId: string, roundId: string): Promise<Artifact<CollectionSnapshot> | null>;
}
export interface CollectionPorts {
  source: CollectionPort; store: CollectionStore; now(): string; release: string;
  // Trusted composition scopes student publications within legacy shared tenants.
  artifactNamespace?: string;
  observedOriginal?(artifact: Artifact<RawItem>): Promise<void>;
  limits: { concurrency: number; perService: Record<CourseTarget["service"], number>; maxPages: number };
}
