import { createHash } from "node:crypto";
import { sameEmbeddingProfile, type RetrievalCandidate } from "../../../contracts/src/retrieval.js";
import type { IndexLocator, VectorizeAuthority, VectorizeGeneration, VectorizeManifest, VectorizeManifestHead, VectorizeVector } from "../../../contracts/src/vectorize-lifecycle.js";
import type { ObjectStorePort } from "../object-store.js";
import type { SqlPort } from "../sql.js";

type RecordRef = { id: string; record: string; candidate: RetrievalCandidate };
type Registration = { generation: VectorizeGeneration; head: VectorizeManifestHead; digest: string; records: RecordRef[];
  role: "active" | "shadow" | "rollback"; expiresAt: number | null; qualityReceipt?: string };
type Registry = { active: string | null; generations: Registration[] };
type Intent = { generation: VectorizeGeneration; ref: RecordRef; mutationId: string | null; seen: boolean; deleted: boolean; cancelled: boolean };
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const headOf = ({ revision, lexicalHead, deletionEpoch }: VectorizeManifestHead): VectorizeManifestHead => ({ revision, lexicalHead, deletionEpoch });
const rollbackMs = 15 * 60 * 1000;

/** Optional derived index. R2 stores only pointers, digests and intents; current authority stays outside this projection. */
export class VectorizeLifecycle {
  private readonly namespace: string;
  private readonly prefix: string;
  constructor(private readonly sql: SqlPort, private readonly objects: ObjectStorePort,
    private readonly owner: { tenantId: string; userId: string }, scopeId: string,
    private readonly locate: IndexLocator, private readonly authority: VectorizeAuthority, private readonly now: () => number = Date.now) {
    if (!owner.tenantId || !owner.userId || !scopeId) throw Error("missing vectorize owner or scope");
    this.namespace = hash(["vectorize-owner-v1", owner.tenantId, owner.userId]);
    this.prefix = "derived/vectorize/" + this.namespace + "/" + hash(scopeId) + "/";
    sql.run("CREATE TABLE IF NOT EXISTS vectorize_mutations (intent TEXT PRIMARY KEY, mutation TEXT, state TEXT NOT NULL)");
  }

  private async registry() {
    const stored = await this.objects.get(this.prefix + "registry");
    return { value: stored ? JSON.parse(new TextDecoder().decode(stored.body)) as Registry : { active: null, generations: [] }, etag: stored?.etag ?? null };
  }
  private async save(value: Registry, etag: string | null) {
    return !!await this.objects.putIfMatch(this.prefix + "registry", bytes(value), etag);
  }
  private async intent(key: string): Promise<Intent | null> {
    const stored = await this.objects.get(key);
    return stored ? JSON.parse(new TextDecoder().decode(stored.body)) as Intent : null;
  }
  private async updateIntent(key: string, change: Partial<Pick<Intent, "mutationId" | "seen" | "deleted" | "cancelled">>) {
    for (let retry = 0; retry < 4; retry++) {
      const stored = await this.objects.get(key);
      if (!stored) throw Error("vectorize writer intent disappeared");
      const value = { ...JSON.parse(new TextDecoder().decode(stored.body)) as Intent, ...change };
      if (await this.objects.putIfMatch(key, bytes(value), stored.etag)) {
        this.sql.run("INSERT INTO vectorize_mutations VALUES(?,?,?) ON CONFLICT(intent) DO UPDATE SET mutation=excluded.mutation,state=excluded.state",
          key, value.mutationId, value.cancelled ? "cancelled" : value.deleted ? "deleted" : value.seen ? "visible" : "pending");
        return;
      }
    }
    throw Error("vectorize intent changed concurrently");
  }
  private validVector(vector: readonly number[], dimensions: number) {
    return vector.length === dimensions && vector.every(n => Number.isFinite(n) && Number.isFinite(Math.fround(n)));
  }
  private records(generation: VectorizeGeneration, manifest: VectorizeManifest): { ref: RecordRef; vector: VectorizeVector }[] | null {
    if (!generation.id || !Number.isSafeInteger(generation.profile.dimensions) || generation.profile.dimensions < 1 ||
        generation.profile.dimensions > 1536 || !manifest.revision || !manifest.lexicalHead ||
        !Number.isSafeInteger(manifest.deletionEpoch) || manifest.deletionEpoch < 0 || !manifest.records.length ||
        new Set(manifest.records.map(r => r.key)).size !== manifest.records.length) return null;
    const result: { ref: RecordRef; vector: VectorizeVector }[] = [];
    for (const row of manifest.records) {
      if (!row.key || row.candidate.ref.tenantId !== this.owner.tenantId || !row.candidate.contentHash ||
          !this.validVector(row.values, generation.profile.dimensions)) return null;
      const record = hash([this.prefix, generation.id, generation.profile, manifest.deletionEpoch, row.key, row.candidate, row.values.map(Math.fround)]);
      const id = hash([this.prefix, generation.id, manifest.deletionEpoch, record]);
      const ref = { id, record, candidate: row.candidate };
      result.push({ ref, vector: { id, namespace: this.namespace, values: [...row.values], metadata: { record } } });
    }
    return result;
  }
  private async authorized(manifest: VectorizeManifest) {
    if (!await this.authority.current(headOf(manifest))) return false;
    for (const row of manifest.records) if (!await this.authority.eligible(row.candidate)) return false;
    return this.authority.current(headOf(manifest));
  }
  private matches(registration: Registration | undefined, generation: VectorizeGeneration, manifest: VectorizeManifest, refs: RecordRef[]) {
    return !!registration && sameEmbeddingProfile(registration.generation.profile, generation.profile) &&
      registration.digest === hash([headOf(manifest), refs]) &&
      !(registration.role === "rollback" && registration.expiresAt! <= this.now());
  }

  async stage(generation: VectorizeGeneration, manifest: VectorizeManifest): Promise<boolean> {
    const rows = this.records(generation, manifest), index = this.locate(generation);
    if (!rows || !index || !await this.authorized(manifest)) return false;
    const registry = await this.registry(), prior = registry.value.generations.find(r => r.generation.id === generation.id);
    if (prior && (!sameEmbeddingProfile(prior.generation.profile, generation.profile) ||
        (prior.role === "rollback" && prior.expiresAt! <= this.now()))) return false;
    const refs = rows.map(r => r.ref);
    const next: Registration = { generation, head: headOf(manifest), digest: hash([headOf(manifest), refs]), records: refs,
      role: prior?.role ?? (registry.value.active ? "shadow" : "active"), expiresAt: prior?.expiresAt ?? null };
    registry.value.generations = [...registry.value.generations.filter(r => r.generation.id !== generation.id), next];
    registry.value.active ??= generation.id;
    if (!await this.authorized(manifest) || !await this.save(registry.value, registry.etag)) return false;
    const pending: { key: string; vector: VectorizeVector }[] = [];
    for (const row of rows) {
      const key = this.prefix + "writers/" + row.ref.id;
      const intent: Intent = { generation, ref: row.ref, mutationId: null, seen: false, deleted: false, cancelled: false };
      if (await this.objects.putIfMatch(key, bytes(intent), null)) pending.push({ key, vector: row.vector });
      else {
        const stored = await this.objects.get(key);
        if (!stored) return false;
        const prior = JSON.parse(new TextDecoder().decode(stored.body)) as Intent;
        if (prior.deleted) return false;
        if (prior.cancelled) {
          if (prior.mutationId !== null || !await this.objects.putIfMatch(key, bytes(intent), stored.etag)) return false;
          pending.push({ key, vector: row.vector });
        }
      }
    }
    for (let offset = 0; offset < pending.length; offset += 1000) {
      if (!await this.authorized(manifest)) {
        for (const row of pending.slice(offset)) await this.updateIntent(row.key, { cancelled: true });
        await this.reconcile(); return false;
      }
      const batch = pending.slice(offset, offset + 1000);
      // One durable intent per vector prevents replaying an uncertain write after a restart.
      try {
        const receipt = await index.upsert(batch.map(p => p.vector));
        if (!receipt.mutationId) throw Error("missing vectorize mutation receipt");
        for (const row of batch) await this.updateIntent(row.key, { mutationId: receipt.mutationId });
      } catch {
        for (const row of pending.slice(offset + batch.length)) await this.updateIntent(row.key, { cancelled: true });
        return false;
      }
    }
    if (!await this.authorized(manifest)) { await this.reconcile(); return false; }
    return true;
  }

  private async visible(generation: VectorizeGeneration, vector: VectorizeVector) {
    const index = this.locate(generation);
    if (!index) return false;
    const [actual] = await index.getByIds([vector.id]);
    if (!actual || actual.id !== vector.id || actual.namespace !== this.namespace || actual.metadata.record !== vector.metadata.record ||
        actual.values.length !== vector.values.length || !Array.from(actual.values).every((n, i) => Math.fround(n) === Math.fround(vector.values[i]!))) return false;
    const result = await index.query(Array.from(vector.values), { namespace: this.namespace, topK: 1,
      returnValues: false, returnMetadata: "none", filter: { record: { $eq: vector.metadata.record } } });
    return result.matches.some(match => match.id === vector.id);
  }

  async coverage(generation: VectorizeGeneration, manifest: VectorizeManifest): Promise<"complete" | "pending" | "unavailable"> {
    const rows = this.records(generation, manifest);
    if (!rows || !this.locate(generation) || !await this.authorized(manifest) || !await this.reconcile()) return "unavailable";
    const registry = await this.registry();
    if (!this.matches(registry.value.generations.find(r => r.generation.id === generation.id), generation, manifest, rows.map(r => r.ref))) return "unavailable";
    for (const row of rows) {
      if (!await this.visible(generation, row.vector)) return "pending";
      await this.updateIntent(this.prefix + "writers/" + row.ref.id, { seen: true });
    }
    if (!await this.authorized(manifest)) return "unavailable";
    return (await this.registry()).etag === registry.etag ? "complete" : "unavailable";
  }

  async search(generation: VectorizeGeneration, manifest: VectorizeManifest, vector: number[], limit: number): Promise<readonly RetrievalCandidate[] | null> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !this.validVector(vector, generation.profile.dimensions) ||
        await this.activeGeneration() !== generation.id || await this.coverage(generation, manifest) !== "complete") return null;
    const rows = this.records(generation, manifest)!;
    const result = await this.locate(generation)!.query(vector, { namespace: this.namespace, topK: Math.min(100, Math.max(limit * 4, limit + 16)), returnValues: false, returnMetadata: "none" });
    const hits = new Map<string, RetrievalCandidate>();
    for (const match of result.matches.slice(0, 100)) {
      const row = rows.find(r => r.ref.id === match.id);
      if (row && Number.isFinite(match.score) && await this.authority.eligible(row.ref.candidate)) hits.set(hash(row.ref.candidate), row.ref.candidate);
    }
    const required = Math.min(limit, new Set(rows.map(r => hash(r.ref.candidate))).size);
    return hits.size >= required && await this.coverage(generation, manifest) === "complete" && await this.activeGeneration() === generation.id
      ? [...hits.values()].slice(0, limit) : null;
  }

  async activate(generation: VectorizeGeneration, manifest: VectorizeManifest, qualityReceipt: string, expectedActive: string): Promise<boolean> {
    if (!qualityReceipt || await this.coverage(generation, manifest) !== "complete") return false;
    const registry = await this.registry();
    if (registry.value.active !== expectedActive || !await this.authorized(manifest)) return false;
    const target = registry.value.generations.find(r => r.generation.id === generation.id);
    const rows = this.records(generation, manifest);
    if (!rows || !this.matches(target, generation, manifest, rows.map(r => r.ref))) return false;
    for (const row of registry.value.generations) {
      if (row.generation.id === generation.id) { row.role = "active"; row.expiresAt = null; row.qualityReceipt = qualityReceipt; }
      else if (row.generation.id === expectedActive) { row.role = "rollback"; row.expiresAt = this.now() + rollbackMs; }
    }
    registry.value.active = generation.id;
    return this.save(registry.value, registry.etag);
  }

  async activeGeneration(): Promise<string | null> { return (await this.registry()).value.active; }

  async writableGenerations(): Promise<readonly VectorizeGeneration[]> {
    return (await this.registry()).value.generations.filter(row => row.role === "active" || row.role === "shadow").map(row => row.generation);
  }

  async reconcile(): Promise<boolean> {
    let complete = true;
    for (const key of await this.objects.list(this.prefix + "writers/")) {
      const intent = await this.intent(key);
      if (!intent) return false;
      if (intent.cancelled) continue;
      const registry = await this.registry();
      const registration = registry.value.generations.find(r => r.generation.id === intent.generation.id);
      // Notebook deselection is not source deletion; only current membership can hydrate a retained vector.
      const retained = registration &&
        !(registration.role === "rollback" && registration.expiresAt! <= this.now()) && await this.authority.eligible(intent.ref.candidate);
      if (retained && !intent.deleted) continue;
      const index = this.locate(intent.generation);
      if (!index) { complete = false; continue; }
      const found = await index.getByIds([intent.ref.id]);
      const axis = Array.from({ length: intent.generation.profile.dimensions }, (_, i) => i === 0 ? 1 : 0);
      const query = await index.query(axis, { namespace: this.namespace, topK: 1, returnValues: false, returnMetadata: "none",
        filter: { record: { $eq: intent.ref.record } } });
      const present = found.some(row => row.id === intent.ref.id) || query.matches.some(row => row.id === intent.ref.id);
      if (present) {
        await this.updateIntent(key, { seen: true });
        const receipt = await index.deleteByIds([intent.ref.id]);
        if (receipt.mutationId) this.sql.run("INSERT INTO vectorize_mutations VALUES(?,?,?) ON CONFLICT(intent) DO UPDATE SET mutation=excluded.mutation,state=excluded.state",
          key, receipt.mutationId, "deleting");
        complete = false;
      } else if (!intent.seen) {
        // An accepted or interrupted upsert can still arrive. Absence alone cannot certify its purge.
        complete = false;
      } else await this.updateIntent(key, { deleted: true });
    }
    return complete;
  }
}
