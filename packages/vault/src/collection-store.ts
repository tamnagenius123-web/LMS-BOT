import { artifactRef, refKey, type Artifact, type ArtifactRef } from "../../contracts/src/artifacts.js";
import type { CollectionSnapshot, CollectionStore, CourseResult, CourseTarget, DailyBudgetSnapshot, RawItem,
  SourceSyncState } from "../../contracts/src/collection.js";
import { hashValue, revisionIdOf } from "../../core/src/collection.js";
import type { ObjectStorePort } from "./object-store.js";
import { VaultStore } from "./vault-store.js";

type Owner = { tenantId: string; userId: string };
type Pending<T> = { artifact: Artifact<T>; parent: string | null };
interface SourceRow { owner: Owner; target: CourseTarget; cursor: string | null;
  seenIds: SourceSyncState["seenIds"]; pending: Pending<RawItem> | null }
interface SnapshotRow { owner: Owner; roundId: string; latest: string | null; pending: Pending<CollectionSnapshot> | null }
interface BudgetRow extends DailyBudgetSnapshot { owner: Owner; target: CourseTarget }
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const targetKey = (t: CourseTarget) => JSON.stringify([t.tenantId, t.courseKey, t.sourceId, t.service]);
const sameOwner = (a: Owner, b: Owner) => a?.tenantId === b.tenantId && a.userId === b.userId;
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const attempts = 32;

/** Artifact IDs remain tenant-scoped, with a separate owner namespace for legacy shared tenants. */
export async function collectionNamespace(owner: Owner): Promise<string> {
  if (!text(owner?.tenantId) || !text(owner.userId)) throw new Error("invalid collection owner");
  return "student/" + await hashValue(["student-collection-owner-v1", owner.tenantId, owner.userId]);
}

/** R2 has no multi-object transaction. A durable source intent precedes Vault publication;
 * load reconciles it before exposing the seen ledger. The ledger and intent removal share one CAS.
 * An interrupted/revoked call can leave historical bytes or an intent, never a successful receipt.
 * current() must include the caller's execution lease and authority generation. Its checks are
 * deliberately not described as atomic with Identity: the caller still gates the final receipt. */
export class PersistentCollectionStore implements CollectionStore {
  private readonly owner: Owner;
  private readonly targets: readonly CourseTarget[];
  private readonly namespace: Promise<string>;
  private readonly vault: VaultStore;
  constructor(private readonly objects: ObjectStorePort, owner: Owner, targets: readonly CourseTarget[],
    private readonly options: { requestLimit: number; current(): Promise<boolean> }) {
    if (!text(owner?.tenantId) || !text(owner.userId) || !Number.isSafeInteger(options.requestLimit) || options.requestLimit < 0)
      throw new Error("invalid collection owner or request limit");
    this.owner = Object.freeze({ ...owner });
    this.targets = Object.freeze(targets.map(t => Object.freeze({ ...t })));
    if (!targets.length || targets.some(t => t.tenantId !== owner.tenantId || !text(t.courseKey) || !text(t.sourceId)
        || !["canvas", "learningx"].includes(t.service)) || new Set(targets.map(t => t.sourceId)).size !== targets.length
        || new Set(targets.map(t => t.courseKey)).size !== targets.length) throw new Error("invalid collection target scope");
    this.namespace = collectionNamespace(this.owner);
    // Guard each object boundary, including VaultStore's intermediate immutable/manifest/head writes.
    this.vault = new VaultStore({
      put: (...args) => this.remote(() => objects.put(...args)),
      get: (...args) => this.remote(() => objects.get(...args)),
      putIfMatch: (...args) => this.remote(() => objects.putIfMatch(...args)),
      list: (...args) => this.remote(() => objects.list(...args)),
      delete: (...args) => this.remote(() => objects.delete(...args)),
    });
  }

  private async current(): Promise<void> {
    if (!await this.options.current()) throw new Error("collection authority no longer current");
  }
  private async remote<T>(operation: () => Promise<T>): Promise<T> {
    await this.current();
    const value = await operation();
    await this.current();
    return value;
  }
  private target(target: CourseTarget): void {
    if (!this.targets.some(t => targetKey(t) === targetKey(target))) throw new Error("collection target scope mismatch");
  }
  private async prefix(): Promise<string> {
    return `collection-state/${encodeURIComponent(this.owner.tenantId)}/${await this.namespace}/`;
  }
  private async sourceKey(target: CourseTarget): Promise<string> {
    this.target(target);
    return await this.prefix() + "source/" + encodeURIComponent(target.sourceId);
  }
  private async read<T>(key: string): Promise<{ value: T; etag: string } | null> {
    const object = await this.remote(() => this.objects.get(key));
    return object ? { value: JSON.parse(new TextDecoder().decode(object.body)) as T, etag: object.etag } : null;
  }
  private async cas(key: string, value: unknown, etag: string | null): Promise<{ etag: string } | null> {
    return this.remote(() => this.objects.putIfMatch(key, encode(value), etag));
  }
  private initial(target: CourseTarget): SourceRow {
    return { owner: this.owner, target, cursor: null, seenIds: [], pending: null };
  }
  private checkSource(row: SourceRow, target: CourseTarget): void {
    if (!sameOwner(row.owner, this.owner) || targetKey(row.target) !== targetKey(target)
        || (row.cursor !== null && !text(row.cursor)) || !Array.isArray(row.seenIds)
        || row.seenIds.some(r => !text(r.itemId) || !text(r.revisionId))) throw new Error("stored collection scope mismatch");
  }
  private async publish<T>(pending: Pending<T>): Promise<void> {
    await this.vault.putArtifact(pending.artifact);
    if ((await this.vault.commitHead(artifactRef(pending.artifact), pending.parent)).status === "conflict")
      throw new Error("collection publication conflict");
  }
  private async source(target: CourseTarget): Promise<{ value: SourceRow; etag: string | null; key: string }> {
    const key = await this.sourceKey(target);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const saved = await this.read<SourceRow>(key), row = saved?.value ?? this.initial(target);
      this.checkSource(row, target);
      if (!row.pending) return { value: row, etag: saved?.etag ?? null, key };
      const pending = row.pending;
      await this.checkRaw(target, pending.artifact);
      const parent = row.seenIds.filter(r => r.itemId === pending.artifact.data.itemId).at(-1)?.revisionId ?? null;
      if (pending.parent !== parent || pending.artifact.revisionId !== await revisionIdOf(parent, pending.artifact.contentHash))
        throw new Error("invalid collection publication intent");
      await this.publish(pending);
      const next: SourceRow = { ...row, pending: null, seenIds: [...row.seenIds,
        { itemId: pending.artifact.data.itemId, revisionId: pending.artifact.revisionId }] };
      const written = await this.cas(key, next, saved!.etag);
      if (written) return { value: next, etag: written.etag, key };
    }
    throw new Error("collection source contention");
  }

  private async budget(target: CourseTarget, day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day)
      throw new Error("invalid collection budget day");
    const key = await this.sourceKey(target) + "/budget/" + day;
    const saved = await this.read<BudgetRow>(key);
    const value: BudgetRow = saved?.value ?? { owner: this.owner, target, day, requestLimit: this.options.requestLimit, requestsUsed: 0 };
    if (!sameOwner(value.owner, this.owner) || targetKey(value.target) !== targetKey(target) || value.day !== day
        || value.requestLimit !== this.options.requestLimit || !Number.isSafeInteger(value.requestsUsed)
        || value.requestsUsed < 0 || value.requestsUsed > value.requestLimit) throw new Error("invalid stored collection budget");
    return { key, value, etag: saved?.etag ?? null };
  }
  async load(target: CourseTarget, day: string): Promise<SourceSyncState> {
    const row = (await this.source(target)).value, { value } = await this.budget(target, day);
    return { tenantId: this.owner.tenantId, sourceId: target.sourceId, cursor: row.cursor, seenIds: row.seenIds,
      dailyBudget: { day: value.day, requestLimit: value.requestLimit, requestsUsed: value.requestsUsed } };
  }
  async consumeRequest(target: CourseTarget, day: string): Promise<DailyBudgetSnapshot | null> {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const { key, value, etag } = await this.budget(target, day);
      if (value.requestsUsed === value.requestLimit) return null;
      const next = { ...value, requestsUsed: value.requestsUsed + 1 };
      if (await this.cas(key, next, etag)) return { day, requestLimit: next.requestLimit, requestsUsed: next.requestsUsed };
    }
    throw new Error("collection budget contention");
  }
  private async checkRaw(target: CourseTarget, artifact: Artifact<RawItem>): Promise<void> {
    this.target(target);
    const raw = artifact.data;
    if (artifact.tenantId !== this.owner.tenantId || artifact.kind !== "RawItem" || artifact.state !== "complete"
        || artifact.courseKey !== target.courseKey || raw.tenantId !== target.tenantId || raw.sourceId !== target.sourceId
        || raw.courseKey !== target.courseKey || !text(raw.itemId) || typeof raw.body !== "string" || raw.bodyFetched !== true
        || !Array.isArray(raw.attachments) || artifact.provenance.state !== "original"
        || artifact.provenance.sourceLocator !== raw.sourceLocator || artifact.inputRefs.length || artifact.evidenceRefs.length
        || artifact.producer.pluginId !== "lms-watch"
        || artifact.artifactId !== `${await this.namespace}/raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(raw.itemId)}`)
      throw new Error("raw collection owner or target scope mismatch");
    const hash = await hashValue([raw.itemId, raw.modifiedAt, raw.kind, raw.title, raw.body,
      raw.sourceLocator, raw.weekKey ?? null, raw.attachments.map(a => [a.name, a.sourceLocator])]);
    if (hash !== artifact.contentHash) throw new Error("raw collection content mismatch");
  }
  async commitRaw(target: CourseTarget, artifact: Artifact<RawItem>): Promise<boolean> {
    await this.current(); await this.checkRaw(target, artifact);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const { key, value, etag } = await this.source(target);
      if (value.seenIds.some(r => r.itemId === artifact.data.itemId && r.revisionId === artifact.revisionId)) {
        const stored = await this.vault.readRevision(artifact);
        if (!stored || stored.contentHash !== artifact.contentHash) throw new Error("seen collection reference is not committed");
        return false;
      }
      const parent = value.seenIds.filter(r => r.itemId === artifact.data.itemId).at(-1)?.revisionId ?? null;
      if (artifact.revisionId !== await revisionIdOf(parent, artifact.contentHash)) throw new Error("stale collection revision");
      if (await this.vault.headRevision(this.owner.tenantId, artifact.artifactId) !== parent)
        throw new Error("raw collection head differs from its ledger");
      if (!await this.cas(key, { ...value, pending: { artifact, parent } }, etag)) continue;
      await this.source(target);
      return true;
    }
    throw new Error("collection raw contention");
  }
  async checkpointCursor(target: CourseTarget, cursor: string | null): Promise<void> {
    if (cursor !== null && !text(cursor)) throw new Error("invalid collection cursor");
    for (let attempt = 0; attempt < attempts; attempt++) {
      const { key, value, etag } = await this.source(target);
      if (await this.cas(key, { ...value, cursor }, etag)) return;
    }
    throw new Error("collection cursor contention");
  }

  private async checkSnapshot(artifact: Artifact<CollectionSnapshot>): Promise<void> {
    const data = artifact.data;
    if (artifact.tenantId !== this.owner.tenantId || artifact.kind !== "CollectionSnapshot" || !text(data.roundId)
        || artifact.artifactId !== `${await this.namespace}/collection/${encodeURIComponent(data.roundId)}`
        || JSON.stringify(data.targetCourses.map(targetKey)) !== JSON.stringify(this.targets.map(targetKey))
        || data.results.length !== this.targets.length
        || JSON.stringify(data.results.map(r => targetKey(r.target))) !== JSON.stringify(this.targets.map(targetKey))
        || artifact.contentHash !== await hashValue(data) || artifact.revisionId !== artifact.contentHash)
      throw new Error("collection snapshot owner, target or content mismatch");
    const refs = [...artifact.inputRefs, ...artifact.evidenceRefs,
      ...data.results.flatMap(r => [...r.snapshot.artifactRefs, ...r.snapshot.newRevisionRefs])];
    const refTargets = new Map<string, string>(), ledgers = new Map<string, SourceRow["seenIds"]>();
    const ledger = async (target: CourseTarget) => {
      const key = targetKey(target);
      if (!ledgers.has(key)) ledgers.set(key, (await this.source(target)).value.seenIds);
      return ledgers.get(key)!;
    };
    for (const ref of new Map(refs.map(r => [refKey(r), r])).values()) {
      if (ref.tenantId !== this.owner.tenantId || !ref.artifactId.startsWith(await this.namespace + "/raw/"))
        throw new Error("collection snapshot reference owner mismatch");
      const stored = await this.vault.readRevision(ref) as Artifact<RawItem> | null;
      const target = stored && this.targets.find(t => t.sourceId === stored.data.sourceId && t.courseKey === stored.courseKey);
      if (!stored || !target) throw new Error("collection snapshot reference is not committed");
      await this.checkRaw(target, stored);
      if (!(await ledger(target)).some(r => r.itemId === stored.data.itemId && r.revisionId === ref.revisionId))
        throw new Error("collection snapshot reference is not in the ledger");
      refTargets.set(refKey(ref), targetKey(target));
    }
    for (const result of data.results) {
      if ([...result.snapshot.artifactRefs, ...result.snapshot.newRevisionRefs]
        .some(ref => refTargets.get(refKey(ref)) !== targetKey(result.target)))
        throw new Error("collection snapshot course reference scope mismatch");
      if (result.snapshot.seenIds.length) {
        const saved = await ledger(result.target);
        if (result.snapshot.seenIds.some(seen => !saved.some(row => row.itemId === seen.itemId && row.revisionId === seen.revisionId)))
          throw new Error("collection snapshot seen entry is not in the ledger");
      }
    }
  }
  private async snapshotRow(roundId: string): Promise<{ key: string; value: SnapshotRow; etag: string | null }> {
    if (!text(roundId)) throw new Error("invalid collection round");
    const key = await this.prefix() + "snapshot/" + encodeURIComponent(roundId);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const saved = await this.read<SnapshotRow>(key);
      const value = saved?.value ?? { owner: this.owner, roundId, latest: null, pending: null };
      if (!sameOwner(value.owner, this.owner) || value.roundId !== roundId) throw new Error("snapshot owner scope mismatch");
      if (!value.pending) return { key, value, etag: saved?.etag ?? null };
      await this.checkSnapshot(value.pending.artifact);
      if (value.pending.parent !== value.latest) throw new Error("invalid snapshot publication intent");
      await this.publish(value.pending);
      const next = { ...value, pending: null, latest: value.pending.artifact.revisionId };
      const written = await this.cas(key, next, saved!.etag);
      if (written) return { key, value: next, etag: written.etag };
    }
    throw new Error("collection snapshot contention");
  }
  async saveSnapshot(artifact: Artifact<CollectionSnapshot>): Promise<void> {
    await this.current(); await this.checkSnapshot(artifact);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const { key, value, etag } = await this.snapshotRow(artifact.data.roundId);
      if (value.latest === artifact.revisionId) return;
      if (await this.vault.headRevision(this.owner.tenantId, artifact.artifactId) !== value.latest)
        throw new Error("snapshot head differs from its publication ledger");
      if (!await this.cas(key, { ...value, pending: { artifact, parent: value.latest } }, etag)) continue;
      await this.snapshotRow(artifact.data.roundId);
      return;
    }
    throw new Error("collection snapshot contention");
  }
  /** Only the execution registry may decide that a round was interrupted. This reconstructs
   * historical committed work, never a completed scan, fresh body read, or original observation. */
  async recoverSnapshot(roundId: string, now: () => string, release: string): Promise<Artifact<CollectionSnapshot>> {
    const existing = await this.loadSnapshot(this.owner.tenantId, roundId);
    if (existing) return existing;
    const observedAt = now();
    if (!text(release) || !Number.isFinite(Date.parse(observedAt))) throw new Error("recovery clock and release required");
    const fallbackDay = new Date(Date.parse(observedAt) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const results: CourseResult[] = [];
    for (const target of this.targets) {
      const row = (await this.source(target)).value;
      const prefix = await this.sourceKey(target) + "/budget/";
      const keys = await this.remote(() => this.objects.list(prefix));
      if (keys.some(key => !key.startsWith(prefix) || !/^\d{4}-\d{2}-\d{2}$/.test(key.slice(prefix.length))))
        throw new Error("invalid recovery budget reference");
      const { value: budget } = await this.budget(target, keys.sort().at(-1)?.slice(prefix.length) ?? fallbackDay);
      const refs: ArtifactRef[] = [];
      for (const seen of row.seenIds) {
        const ref = { tenantId: this.owner.tenantId,
          artifactId: `${await this.namespace}/raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(seen.itemId)}`,
          revisionId: seen.revisionId };
        const original = await this.vault.readRevision(ref) as Artifact<RawItem> | null;
        if (!original) throw new Error("recovery original is not committed");
        await this.checkRaw(target, original);
        refs.push(ref);
      }
      results.push({ target, status: "failed", fault: "source_unavailable", snapshot: {
        cursor: row.cursor, seenIds: row.seenIds,
        dailyBudget: { day: budget.day, requestLimit: budget.requestLimit, requestsUsed: budget.requestsUsed },
        artifactRefs: refs, newRevisionRefs: [], discoveredIds: [], bodyFetchedIds: [],
        paginationComplete: false, completeScanIds: null,
      } });
    }
    const refs = [...new Map(results.flatMap(r => r.snapshot.artifactRefs).map(ref => [refKey(ref), ref])).values()];
    const status = refs.length ? "partial" : "failed";
    const data: CollectionSnapshot = { roundId, targetCourses: this.targets, results, status };
    const contentHash = await hashValue(data);
    const artifact: Artifact<CollectionSnapshot> = { schemaVersion: "1", tenantId: this.owner.tenantId,
      artifactId: `${await this.namespace}/collection/${encodeURIComponent(roundId)}`, revisionId: contentHash, contentHash,
      kind: "CollectionSnapshot", state: status, observedAt, provenance: { state: "derived", method: "interrupted collection recovery" },
      producer: { pluginId: "lms-watch", version: "1.0.0", runId: roundId, release },
      inputRefs: refs, evidenceRefs: refs.map(ref => ({ ...ref, anchor: { kind: "body" } })), data };
    await this.saveSnapshot(artifact);
    return (await this.loadSnapshot(this.owner.tenantId, roundId))!;
  }
  async loadSnapshot(tenantId: string, roundId: string): Promise<Artifact<CollectionSnapshot> | null> {
    if (tenantId !== this.owner.tenantId) throw new Error("snapshot owner scope mismatch");
    const { value } = await this.snapshotRow(roundId);
    if (!value.latest) return null;
    const artifactId = `${await this.namespace}/collection/${encodeURIComponent(roundId)}`;
    const stored = await this.vault.readRevision({ tenantId, artifactId, revisionId: value.latest }) as Artifact<CollectionSnapshot> | null;
    if (!stored) throw new Error("snapshot publication is not committed");
    await this.checkSnapshot(stored);
    return stored;
  }
}
