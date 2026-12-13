import { refKey, type Artifact, type ArtifactRef, type EvidenceRef } from "../../../contracts/src/artifacts.js";
import type { RawItem } from "../../../contracts/src/collection.js";
import { noticePassages, type SourcePassage } from "../../../core/src/retrieval/source-passages.js";
import { ObservedNotebookOriginals } from "../learner-memory/notebook-originals.js";
import { NotebookSourceSetRepository, type NotebookOwner } from "../learner-memory/notebooks.js";
import type { ObjectStorePort } from "../object-store.js";
import type { SqlPort } from "../sql.js";
import { VaultStore } from "../vault-store.js";
import { notebookExcerpt, notebookPassageRanking } from "./lexical-index.js";

type Hit = Pick<SourcePassage["candidate"], "ref" | "contentHash">;
export interface NotebookCourseReceipt {
  /** The committed revision digest binds the source list, notebook and owner's namespace. */
  sourceSetRevisionId: string;
  hits: readonly Hit[];
  /** `protectedHits`: the leading hits are per-original witnesses that a hybrid plan must keep. */
  coverage?: { matchingSources: number; protectedHits?: number; requiresSelectionNarrowing?: true };
}
export type NotebookCourseMatch = { ref: EvidenceRef; title: string; excerpt: string };

function isNoticeOrAssignment(source: Artifact<RawItem>) {
  return source.data?.kind === "notice" || source.data?.kind === "assignment";
}

export class NotebookCourseCatalog {
  private readonly vault: VaultStore;
  private readonly access: ObservedNotebookOriginals;
  constructor(private readonly sql: SqlPort, private readonly objects: ObjectStorePort) {
    this.vault = new VaultStore(objects);
    this.access = new ObservedNotebookOriginals(objects, this.vault);
  }

  /** Consume the checked bytes during the grant read. The repository withholds the entire set
   * if any member is unavailable or if its head changes while validating the grants. */
  private readSet(owner: NotebookOwner, notebookId: string, revision: string | undefined,
    visit?: (source: Artifact<RawItem>) => void, denied?: (ref: ArtifactRef) => void) {
    const access = visit ? { canRead: async (principal: NotebookOwner, ref: ArtifactRef) => {
      const source = await this.access.readObserved(principal, ref);
      if (!source) { denied?.(ref); return false; }
      visit(source);
      return true;
    } } : this.access;
    const repo = new NotebookSourceSetRepository(this.objects, this.vault, null, owner, access);
    return repo.readCurrentSourceSet(owner.tenantId, notebookId, revision);
  }

  async current(owner: NotebookOwner, notebookId: string, sourceSetRevisionId: string): Promise<boolean> {
    return typeof sourceSetRevisionId === "string" && !!sourceSetRevisionId && !!await this.readSet(owner, notebookId, sourceSetRevisionId);
  }

  /** Visit only current collector-granted course originals. Callers may release their derived results
   * only after the entire notebook passes the same publication fence as lexical disclosure. */
  visitOriginals(owner: NotebookOwner, notebookId: string, revision: string | undefined,
    visit: (source: Artifact<RawItem>) => void, denied?: (ref: ArtifactRef) => void) {
    return this.readSet(owner, notebookId, revision, source => { if (isNoticeOrAssignment(source)) visit(source); }, denied);
  }

  async search(owner: NotebookOwner, notebookId: string, query: string, limit: number): Promise<NotebookCourseReceipt | null> {
    if (!query.trim() || query.length > 512 || !Number.isSafeInteger(limit) || limit < 1 || limit > 30) return null;
    const ranked = notebookPassageRanking(this.sql, query, limit);
    const set = await this.readSet(owner, notebookId, undefined, source => {
      if (isNoticeOrAssignment(source)) ranked.add(noticePassages(source));
    });
    return set ? { sourceSetRevisionId: set.revisionId, ...ranked.result() } : null;
  }

  async disclose(owner: NotebookOwner, notebookId: string, receipt: NotebookCourseReceipt, query?: string): Promise<readonly NotebookCourseMatch[] | null> {
    if (!receipt || !receipt.sourceSetRevisionId || !Array.isArray(receipt.hits) || receipt.hits.length > 30) return null;
    const wanted = new Map<string, Hit[]>();
    for (const hit of receipt.hits) {
      if (hit?.ref?.anchor?.kind !== "span") return null;
      const key = refKey(hit.ref);
      const group = wanted.get(key) ?? [];
      group.push(hit); wanted.set(key, group);
    }
    const matches = new Map<Hit, NotebookCourseMatch>();
    const seen = new Set<string>();
    const excerpt = notebookExcerpt(this.sql, query);
    const set = await this.readSet(owner, notebookId, receipt.sourceSetRevisionId, source => {
      const hits = wanted.get(refKey(source));
      if (!hits || !isNoticeOrAssignment(source)) return;
      const passages = noticePassages(source);
      for (const hit of hits) {
        const anchor = hit.ref.anchor;
        if (anchor.kind !== "span" || hit.contentHash !== source.contentHash) continue;
        const passage = passages.find(p => p.start === anchor.start && p.end === anchor.end);
        if (passage && !seen.has(passage.id)) {
          seen.add(passage.id);
          matches.set(hit, { ref: passage.candidate.ref, title: source.data.title.slice(0, 160), excerpt: excerpt(passage.text) });
        }
      }
    });
    return set && matches.size === receipt.hits.length ? receipt.hits.map(hit => matches.get(hit)!) : null;
  }
}
