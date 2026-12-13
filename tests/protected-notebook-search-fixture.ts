import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { seedNotebookOriginal } from "./student-notebook-fixture.js";

export async function protectedNotebookFixture() {
  const owner = { tenantId: "ssu", userId: "synthetic" };
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const db = nodeSqlitePort(), query = "보강 ZK99";
  const seed = (id: string, body: string) => seedNotebookOriginal(vault, originals, owner, id, true, id, "notice", body);
  const flood = await seed("frequent", Array.from({ length: 90 }, (_, i) => "# ZK99 " + i + "\n보강 ZK99").join("\n"));
  const witnesses = await Promise.all(Array.from({ length: 12 }, (_, i) => seed("witness-" + i, "보강은 월요일입니다.")));
  const irrelevant = await seed("unrelated", "장학금 공고입니다.");
  await seed("outside-selection", "보강 ZK99");
  const notebooks = new NotebookSourceSetRepository(objects, vault, null, owner, originals);
  const publish = async (notebookId: string, sources: typeof witnesses) =>
    (await notebooks.publishSourceSet({ tenantId: owner.tenantId, notebookId,
      sources: sources.map(s => ({ tenantId: owner.tenantId, ...s })) })).sourceSet.revisionId;
  const small = await publish("small", [flood, witnesses[0]!, irrelevant]);
  const large = await publish("large", [flood, ...witnesses, irrelevant]);
  const origin = "https://protected-course.invalid", cookie = "q".repeat(43);
  const env: GatewayEnv = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql),
    APP_SESSIONS: { async readSession() { return { ...owner, studentMemoryVerified: true, enabledCapabilities: ["read-source"],
      revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
    USER_KNOWLEDGE: { idFromName: name => name, get(id) {
      return new UserKnowledgeMemory(db.sql, objects, async tenant => await knowledgeShard(tenant) === id.toString());
    } },
  };
  const search = (notebookId: string, revision: string, page?: number, text = query) => gateway.fetch(
    new Request(origin + "/api/student/course-search", { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + cookie, "content-type": "application/json" },
      body: JSON.stringify({ requestId: crypto.randomUUID(), notebookId, sourceSetRevisionId: revision,
        query: text, includeExcerpts: true, limit: 10, page }),
    }), env);
  return { env, origin, cookie, query, small, large, search, witnesses, flood, close: db.close,
    async legacySelection() {
      // Older stored source sets can exceed the current editor's 20-item limit.
      const extra = await Promise.all(Array.from({ length: 12 }, (_, i) => seed("legacy-" + i, "보강 자료입니다.")));
      return publish("legacy", [flood, ...witnesses, ...extra]);
    },
    deselectWitness: () => publish("large", [flood, ...witnesses.slice(1), irrelevant]),
    withdrawWitness: () => vault.deleteHead(owner.tenantId, witnesses[0]!.artifactId) };
}
