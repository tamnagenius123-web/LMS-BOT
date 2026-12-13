import { refKey, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { StudentCollectionAuthority, StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { CollectedSourceQueue } from "./collected-source-queue.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import { readBoundCourseSources } from "./course-notices.js";
import { isAppTenant } from "./durable/authority-scope.js";
import type { GatewayEnv as OverviewEnv } from "./student-overview.js";

type Owner = { tenantId: string; userId: string };
type Authorize = () => Promise<void>;
const attempt = (status: "admitted" | "unbound") => new TextEncoder().encode(JSON.stringify({ status, nonce: crypto.randomUUID() }));

export class CollectionNoticeClassification {
  private readonly objects;
  private readonly vault;
  private readonly queue;
  constructor(private readonly bucket: R2BucketLike, private readonly digest: CollectorBindingLike,
    private readonly overview: NonNullable<OverviewEnv["STUDENT_OVERVIEW"]>,
    private readonly ready: (authority: StudentCollectionAuthority) => Promise<boolean>,
    latestReceipt: (owner: Owner) => Promise<StudentCollectionResult | null>) {
    this.objects = r2ObjectStore(bucket);
    this.vault = new VaultStore(this.objects);
    this.queue = new CollectedSourceQueue("student-notice-classification", this.objects, this.vault, latestReceipt);
  }

  async run(authority: StudentCollectionAuthority, authorize: Authorize, receipt?: StudentCollectionResult) {
    const owner = { tenantId: authority.tenantId, userId: authority.userId };
    if (!isAppTenant(owner.tenantId) || owner.tenantId !== owner.userId || !await this.ready(authority)) return;
    if (receipt) await this.queue.enqueue(owner, receipt, authorize);
    else await this.queue.recover(owner, authorize);
    await this.queue.drain(owner, authorize, async (courseKey, source, snapshot) => {
      const response = await readBoundCourseSources(owner, this.bucket, this.overview, {
        action: "read", requestId: crypto.randomUUID(), courseKey, artifactId: source.artifactId, revisionId: source.revisionId,
      }, authorize);
      if (response.status === 403) throw new AuthorityChanged();
      if (response.status === 404) return;
      if (response.status === 409 && await this.vault.headRevision(owner.tenantId, source.artifactId) !== source.revisionId) return;
      if (!response.ok) throw new Error("classification source unavailable");
      // A verified publication may already have a classification from an earlier consumer.
      if ((await response.json()).classification) return;
      await this.classify(authority, source, snapshot, authorize);
    });
  }

  private async classify(authority: StudentCollectionAuthority, source: ArtifactRef, snapshot: ArtifactRef, authorize: Authorize) {
    const { tenantId, userId } = authority;
    const runId = await hashValue([tenantId, userId, refKey(snapshot), refKey(source)]);
    // A publication may occur in two rounds. Admit its paid dispatch once even
    // if requests race or the response is lost after an external purchase.
    const key = "student-notice-dispatch/" + await hashValue([tenantId, userId, refKey(source)]);
    const prior = await this.objects.get(key);
    if (prior && JSON.parse(new TextDecoder().decode(prior.body)).status !== "unbound") return;
    await authorize();
    const claim = await this.objects.putIfMatch(key, attempt("admitted"), prior?.etag ?? null);
    if (!claim) return;
    const response = await this.digest.fetch(new Request("https://digest.internal/actions", { method: "POST", body: JSON.stringify({
      tenantId, userId, actionId: "notice-digest.classify", requestId: runId, authority,
      input: { tenantId, userId, runId, source },
    }) }));
    // Only entrypoint rejection before dispatch proves no spend. A budget wait
    // can also follow an actual purchase whose cost could not be reconciled.
    if (response.status !== 404 && response.status !== 503) return;
    const result = await response.json() as { ok?: boolean; code?: string };
    if (result.ok === false && ((response.status === 503 && result.code === "worker_unavailable") ||
        (response.status === 404 && result.code === "unknown_action"))) {
      await this.objects.putIfMatch(key, attempt("unbound"), claim.etag);
      throw new Error("classification not admitted");
    }
  }
}
