import { sameTenantRef, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot } from "../../../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

type Owner = { tenantId: string; userId: string };
type Authorize = () => Promise<void>;
type Visit = (courseKey: string, source: ArtifactRef, snapshot: ArtifactRef) => Promise<void>;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

/** An independent, bounded cursor per consumer. Store references only, never a login session. */
export class CollectedSourceQueue {
  constructor(private readonly prefix: "student-calendar" | "student-notice-classification" | "student-lecture-media",
    private readonly objects: ObjectStorePort, private readonly vault: VaultStore,
    private readonly latestReceipt: (owner: Owner) => Promise<StudentCollectionResult | null>) {}

  private snapshotKey(namespace: string, round: string, ref: ArtifactRef) {
    const key = namespace + "/" + encodeURIComponent(round);
    return this.prefix === "student-calendar" ? key : key + "/" + encodeURIComponent(ref.revisionId);
  }

  private async queueSnapshot(suffix: string, ref: ArtifactRef) {
    if (!await this.objects.get(`${this.prefix}/completed/${suffix}`))
      await this.objects.putIfMatch(`${this.prefix}/pending/${suffix}`, bytes({ snapshot: ref, offset: 0 }), null);
  }

  async enqueue(owner: Owner, receipt: StudentCollectionResult, authorize: Authorize) {
    if (receipt.status !== "collected" && receipt.status !== "partial") return;
    const namespace = await collectionNamespace(owner);
    if (!sameTenantRef(receipt.snapshotRef, owner.tenantId) ||
      receipt.snapshotRef.artifactId !== namespace + "/collection/" + encodeURIComponent(receipt.roundId))
      throw new Error("invalid collection snapshot");
    await authorize();
    await this.queueSnapshot(this.snapshotKey(namespace, receipt.roundId, receipt.snapshotRef), receipt.snapshotRef);
  }

  async recover(owner: Owner, authorize: Authorize): Promise<boolean> {
    const latest = await this.latestReceipt(owner);
    if (!latest) return false;
    const namespace = await collectionNamespace(owner), key = `${this.prefix}/recovery/${namespace}`;
    const saved = await this.objects.get(key);
    const prior = saved ? JSON.parse(new TextDecoder().decode(saved.body)) as { round: string; revision?: string; cursor: string | null } : null;
    if (prior?.round === latest.roundId && prior.cursor === null &&
      (this.prefix === "student-calendar" || prior.revision === latest.snapshotRef.revisionId)) return false;
    let round = latest.roundId, cursor: string | null = null;
    if (!prior?.cursor && (latest.sequence === 1 || (prior && (latest.baselineRoundId === prior.round || latest.roundId === prior.round)))) {
      await this.enqueue(owner, latest, authorize);
    } else {
      if (prior?.cursor) round = prior.round;
      const page = await this.vault.listHeadRefsPage(owner.tenantId, namespace + "/collection/", prior?.cursor ?? undefined, 4);
      for (const ref of page.refs) {
        await authorize();
        const artifact = await this.vault.readRevision(ref);
        if (artifact?.kind !== "CollectionSnapshot") throw new Error("collection snapshot unavailable");
        const snapshot = artifact.data as CollectionSnapshot;
        if (ref.artifactId !== namespace + "/collection/" + encodeURIComponent(snapshot.roundId)) throw new Error("invalid collection round");
        if (snapshot.status === "collected" || snapshot.status === "partial")
          await this.queueSnapshot(this.snapshotKey(namespace, snapshot.roundId, ref), ref);
      }
      cursor = page.cursor;
    }
    const revision = prior?.cursor ? prior.revision : latest.snapshotRef.revisionId;
    const committed = await this.objects.putIfMatch(key, bytes({ round, cursor, revision }), saved?.etag ?? null);
    return !committed || cursor !== null || round !== latest.roundId;
  }

  async drain(owner: Owner, authorize: Authorize, visit: Visit) {
    const namespace = await collectionNamespace(owner);
    const queue = await this.objects.listPage!(`${this.prefix}/pending/${namespace}/`, undefined, 1);
    const key = queue.keys[0];
    if (!key) return;
    const row = await this.objects.get(key);
    if (!row) return;
    let etag = row.etag;
    const task = JSON.parse(new TextDecoder().decode(row.body)) as { snapshot: ArtifactRef; offset: number };
    if (!sameTenantRef(task.snapshot, owner.tenantId) || !task.snapshot.artifactId.startsWith(namespace + "/collection/") ||
      !Number.isSafeInteger(task.offset) || task.offset < 0) throw new Error("invalid collection checkpoint");
    const stored = await this.vault.readRevision(task.snapshot);
    if (stored?.kind !== "CollectionSnapshot") throw new Error("collection snapshot unavailable");
    const snapshot = stored.data as CollectionSnapshot;
    const suffix = this.snapshotKey(namespace, snapshot.roundId, task.snapshot);
    if (key !== `${this.prefix}/pending/${suffix}`) throw new Error("collection round mismatch");
    // Per-revision consumers (notice classification, lecture media) read only fully collected courses.
    const courses = this.prefix !== "student-calendar" ? snapshot.results.filter(c => c.status === "collected") : snapshot.results;
    const items = courses.flatMap(c => c.snapshot.newRevisionRefs.map(source => ({ courseKey: c.target.courseKey, source })));
    for (const { courseKey, source } of items.slice(task.offset, task.offset + 3)) {
      await authorize();
      await visit(courseKey, source, task.snapshot);
      task.offset++;
      const next = await this.objects.putIfMatch(key, bytes(task), etag);
      if (!next) return;
      etag = next.etag;
    }
    if (task.offset >= items.length) {
      await this.objects.putIfMatch(`${this.prefix}/completed/${suffix}`, bytes(task.snapshot), null);
      await this.objects.delete(key);
    }
  }
}
