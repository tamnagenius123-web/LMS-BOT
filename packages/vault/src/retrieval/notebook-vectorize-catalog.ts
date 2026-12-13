import { refKey } from "../../../contracts/src/artifacts.js";
import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL } from "../../../contracts/src/provider-connection.js";
import { sameEmbeddingProfile, type EmbeddingProfile, type RetrievalCandidate } from "../../../contracts/src/retrieval.js";
import type { IndexLocator, VectorizeIndex, VectorizeManifest, VectorizeManifestHead } from "../../../contracts/src/vectorize-lifecycle.js";
import { hashValue } from "../../../core/src/collection.js";
import { noticePassages } from "../../../core/src/retrieval/source-passages.js";
import { hostedEmbeddingProfile } from "../../../providers/src/embedding-batch.js";
import { ObservedNotebookOriginals } from "../learner-memory/notebook-originals.js";
import type { NotebookOwner } from "../learner-memory/notebooks.js";
import { LearnerMemoryStore } from "../learner-memory/store.js";
import type { ObjectStorePort } from "../object-store.js";
import type { SqlPort } from "../sql.js";
import { VaultStore } from "../vault-store.js";
import { NotebookCourseCatalog, type NotebookCourseReceipt } from "./notebook-course-catalog.js";
import { NotebookDenseCatalog, type NotebookDensePin } from "./notebook-dense-catalog.js";
import { VectorizeLifecycle } from "./vectorize-lifecycle.js";

export interface NotebookVectorizeOptions { locate: IndexLocator; now?: () => number }
export interface NotebookVectorizeBindings {
  VECTORIZE_COURSE?: VectorizeIndex;
  VECTORIZE_COURSE_PROFILE?: string;
  VECTORIZE_SHADOW?: VectorizeIndex;
  VECTORIZE_SHADOW_PROFILE?: string;
}

/** Server configuration only. No browser input can choose an index or embedding profile. */
export function notebookVectorizeOptions(env: NotebookVectorizeBindings): NotebookVectorizeOptions | undefined {
  const bindings: { profile: EmbeddingProfile; index: VectorizeIndex }[] = [];
  for (const [index, json] of [[env.VECTORIZE_COURSE, env.VECTORIZE_COURSE_PROFILE],
    [env.VECTORIZE_SHADOW, env.VECTORIZE_SHADOW_PROFILE]] as const) {
    if (!index || !json) continue;
    try {
      const profile = JSON.parse(json) as EmbeddingProfile;
      if (profile.id !== OPENAI_EMBEDDING_MODEL && profile.id !== QWEN_EMBEDDING_MODEL) continue;
      const canonical = hostedEmbeddingProfile({ ...profile, model: profile.id });
      if (sameEmbeddingProfile(profile, canonical)) bindings.push({ profile: canonical, index });
    } catch { /* A missing or invalid optional route leaves the existing SQLite path intact. */ }
  }
  return bindings.length ? { locate: generation => bindings.find(b => sameEmbeddingProfile(b.profile, generation.profile))?.index ?? null } : undefined;
}

/** Optional remote projection over the existing paid SQLite vectors and authoritative notebook.
 * With no configured binding, UserKnowledge continues to use NotebookDenseCatalog directly. */
export class NotebookVectorizeCatalog {
  private readonly dense: NotebookDenseCatalog;
  private readonly courses: NotebookCourseCatalog;
  private readonly originals: ObservedNotebookOriginals;
  private readonly deletions: LearnerMemoryStore;
  constructor(private readonly sql: SqlPort, private readonly objects: ObjectStorePort,
    private readonly options: NotebookVectorizeOptions) {
    const vault = new VaultStore(objects);
    this.dense = new NotebookDenseCatalog(sql, objects);
    this.courses = new NotebookCourseCatalog(sql, objects);
    this.originals = new ObservedNotebookOriginals(objects, vault);
    this.deletions = new LearnerMemoryStore(vault, objects);
  }

  private async deletionEpoch(owner: NotebookOwner) {
    // These are the existing, durable, non-content deletion records, not a new deletion authority.
    return (await this.deletions.listDeletions(owner.tenantId)).length;
  }

  private async eligible(owner: NotebookOwner, candidate: RetrievalCandidate) {
    if (candidate.corpus !== "course" || candidate.ref.tenantId !== owner.tenantId) return false;
    const source = await this.originals.readObserved(owner, candidate.ref);
    return !!source && source.contentHash === candidate.contentHash && noticePassages(source).some(p =>
      refKey(p.candidate.ref) === refKey(candidate.ref) && JSON.stringify(p.candidate.ref.anchor) === JSON.stringify(candidate.ref.anchor));
  }

  private current(owner: NotebookOwner, pin: NotebookDensePin, head: VectorizeManifestHead) {
    return head.revision === pin.sourceSetRevisionId && head.lexicalHead === pin.sourceSetRevisionId
      ? this.deletionEpoch(owner).then(async epoch => epoch === head.deletionEpoch &&
        await this.courses.current(owner, pin.notebookId, pin.sourceSetRevisionId))
      : Promise.resolve(false);
  }

  private lifecycle(owner: NotebookOwner, pin: NotebookDensePin) {
    return new VectorizeLifecycle(this.sql, this.objects, owner, pin.notebookId, this.options.locate,
      { eligible: candidate => this.eligible(owner, candidate), current: head => this.current(owner, pin, head) }, this.options.now);
  }

  private async manifest(owner: NotebookOwner, pin: NotebookDensePin) {
    const deletionEpoch = await this.deletionEpoch(owner);
    const projection = await this.dense.projection(owner, pin);
    if (!projection) return null;
    const manifest: VectorizeManifest = { revision: pin.sourceSetRevisionId, lexicalHead: pin.sourceSetRevisionId,
      deletionEpoch, records: projection.records };
    return await this.current(owner, pin, manifest) ? { manifest, stamp: projection.stamp } : null;
  }

  async reconcile(owner: NotebookOwner, pin: NotebookDensePin) {
    return this.lifecycle(owner, pin).reconcile();
  }

  async coverageStamp(owner: NotebookOwner, pin: NotebookDensePin) {
    const lifecycle = this.lifecycle(owner, pin);
    if (!await lifecycle.reconcile()) return null;
    const projected = await this.manifest(owner, pin);
    if (!projected) return null;
    const generation = { id: pin.indexRevision, profile: pin.profile };
    if (!await lifecycle.stage(generation, projected.manifest)) return null;
    // Dual-write new eligible changes only with vectors already bought by the existing broker.
    // A missing compatible shadow batch stays incomplete; this path never starts an embedding call.
    for (const target of await lifecycle.writableGenerations()) {
      if (target.id === generation.id) continue;
      const other = await this.manifest(owner, { ...pin, indexRevision: target.id, profile: target.profile });
      if (other && !await lifecycle.stage(target, other.manifest)) return null;
    }
    if (
      await lifecycle.coverage(generation, projected.manifest) !== "complete" ||
      await lifecycle.activeGeneration() !== generation.id || !await this.current(owner, pin, projected.manifest)) return null;
    return { count: projected.stamp.count, digest: await hashValue(["notebook-vectorize-1", projected.stamp.digest,
      generation.id, projected.manifest.revision, projected.manifest.deletionEpoch]) };
  }

  async search(owner: NotebookOwner, pin: NotebookDensePin, vector: number[], limit: number): Promise<NotebookCourseReceipt | null> {
    const lifecycle = this.lifecycle(owner, pin);
    if (!await lifecycle.reconcile()) return null;
    const projected = await this.manifest(owner, pin);
    if (!projected) return null;
    const candidates = await lifecycle.search({ id: pin.indexRevision, profile: pin.profile }, projected.manifest, vector, limit);
    if (!candidates || !await this.current(owner, pin, projected.manifest)) return null;
    const seen = new Set<string>(), hits: NotebookCourseReceipt["hits"][number][] = [];
    for (const candidate of candidates) {
      if (candidate.corpus !== "course") return null;
      const key = JSON.stringify(candidate.ref);
      if (!seen.has(key)) { seen.add(key); hits.push({ ref: candidate.ref, contentHash: candidate.contentHash }); }
    }
    return { sourceSetRevisionId: pin.sourceSetRevisionId, hits };
  }

  /** Trusted migration control, deliberately absent from the student HTTP request schema. */
  async activate(owner: NotebookOwner, pin: NotebookDensePin, qualityReceipt: string, expectedActive: string) {
    const lifecycle = this.lifecycle(owner, pin), projected = await this.manifest(owner, pin);
    if (!projected || !await lifecycle.reconcile()) return false;
    const generation = { id: pin.indexRevision, profile: pin.profile };
    return await lifecycle.stage(generation, projected.manifest) &&
      lifecycle.activate(generation, projected.manifest, qualityReceipt, expectedActive);
  }
}
