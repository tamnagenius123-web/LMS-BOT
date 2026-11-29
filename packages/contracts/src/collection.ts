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
}
export interface SourcePage { items: readonly ItemHeader[]; nextCursor: string | null }
export interface CourseSnapshot {
  cursor: string | null; seenIds: SourceSyncState["seenIds"]; dailyBudget: DailyBudgetSnapshot | null;
  discoveredIds: readonly string[]; bodyFetchedIds: readonly string[]; paginationComplete: boolean;
  artifactRefs: readonly ArtifactRef[]; newRevisionRefs: readonly ArtifactRef[];
}
export type CollectionFault = "reauth_required" | "source_unavailable" | "request_budget_exhausted" | "invalid_output";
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
  limits: { concurrency: number; perService: Record<CourseTarget["service"], number>; maxPages: number };
}
