// DP04.37 check 1, slice 3e: research sources. The real gateway handler with a synthetic RESEARCH_SOURCES binding: one
// shared in-memory vault (as one bucket serves every student), a real NotebookSourceSetRepository and ResearchSourceStore
// per student, and fake public paper-search ports (no Exa or model calls). A publishes a notebook and reads its paper
// sources; B aims A's notebook id at /api/student/research-sources and must get the answer for a notebook that does not
// exist, as another user of the shared tenant and as another tenant. A's sources and paid receipts are unchanged.
import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import { hashValue } from "../packages/core/src/collection.js";
import type { ExaHit, PaperSearchPorts } from "../packages/providers/src/paper-search.js";
import { ResearchSourceStore } from "../packages/providers/src/research-sources.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { ArtifactProjection } from "../packages/vault/src/sqlite-projection.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";

const NOW = "2099-01-05T10:00:00Z", PAPER = "https://arxiv.org/abs/2099.00001";
const CARD: ExaHit = { url: PAPER, title: "Synthetic public paper", year: 2099, highlights: ["Public metadata fixture"] };
type Owner = { tenantId: string; userId: string };

for (const [label, bOwner] of [["same shared tenant", { tenantId: "ssu", userId: "synthetic-peer" }],
  ["another tenant", { tenantId: "app:" + "b".repeat(32), userId: "app:" + "b".repeat(32) }]] as const) {
  test(`DP04.37 (1) research sources, B in ${label}: B aiming A's notebook gets the missing-id answer`, async t => {
    const objects = new MemoryObjectStore(), vault = new VaultStore(objects), db = nodeSqlitePort(); t.after(() => db.close());
    const index = new ArtifactProjection(db.sql), A: Owner = { tenantId: "ssu", userId: "synthetic-student" };
    const ports: PaperSearchPorts = {
      async interpret(request) { return { query: request, category: "research paper", domains: ["arxiv.org"], yearFrom: null, yearTo: null }; },
      async search() { return [CARD]; },
      async rerank(_q, hits) { return { order: hits.map(h => h.url), rejected: [] }; },
    };
    const access = { async canRead(owner: Owner, ref: ArtifactRef) { return owner.tenantId === ref.tenantId; } };
    const books = (owner: Owner) => new NotebookSourceSetRepository(objects, vault, index, owner, access);
    const counters = new Map<string, SqlitePaidCounter>();
    const counter = (owner: Owner) => counters.get(owner.tenantId)
      ?? (counters.set(owner.tenantId, new SqlitePaidCounter(db.sql, owner.tenantId, () => "2099-01-05")), counters.get(owner.tenantId)!);
    const store = (owner: Owner) => new ResearchSourceStore(owner, { vault, notebooks: books(owner), ports, counter: counter(owner),
      boundUSD: 0.01, settledUSD: 0.007, modelProfileRevision: "profile-a", policyRevision: "policy-a", release: "test", now: () => NOW });

    // A's original with a public paper link, and A's notebook selecting it.
    const data = { body: "A만의 강의 원문 " + PAPER, title: "A의 합성 자료" };
    const original: Artifact<typeof data> = { schemaVersion: "1", tenantId: A.tenantId, artifactId: "paper-a",
      revisionId: await hashValue(["paper-a", data]), kind: "RawItem", observedAt: NOW, contentHash: await hashValue(data), state: "complete",
      provenance: { state: "original", sourceLocator: PAPER }, inputRefs: [], evidenceRefs: [],
      producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "test" }, data };
    const ref = await vault.putArtifact(original);
    assert.equal((await vault.commitHead(ref, null)).status, "committed");
    await index.projectHead(vault, A.tenantId, "paper-a");
    await books(A).publishSourceSet({ tenantId: A.tenantId, notebookId: "nb-a-only", sources: [ref] });

    let actor: Owner = A;
    const env: GatewayEnv = { AUDIT: new SqliteAudit(db.sql),
      APP_SESSIONS: { async readSession() { return { ...actor, studentMemoryVerified: true, enabledCapabilities: ["read-source", "write-internal"],
        expiresAt: "2099-12-31T00:00:00Z", revokedAt: null }; } },
      RESEARCH_SOURCES: { async open(owner) { return store(owner); } } };
    const ask = async (who: Owner, notebookId: string) => {
      actor = who;
      const r = await gateway.fetch(new Request("https://fixture.invalid/api/student/research-sources", { method: "POST",
        headers: { origin: "https://fixture.invalid", "content-type": "application/json", cookie: "__Host-lms-session=" + "r".repeat(36) },
        body: JSON.stringify({ requestId: crypto.randomUUID(), notebookId }) }), env);
      return { status: r.status, body: await r.text() };
    };
    const before = await ask(A, "nb-a-only");
    assert.equal(before.status, 200, "A's own notebook has research sources");
    const receipts = () => counter(A).receipts().length;
    const paid = receipts();

    const theirs = await ask(bOwner, "nb-a-only"), none = await ask(bOwner, "nb-missing");
    await t.test(`A's notebook id (${theirs.status})`, () => {
      assert.deepEqual(theirs, none);
      assert.equal(theirs.body.includes("A만의"), false);
    });
    await t.test("A's research sources and paid receipts are unchanged", async () => {
      assert.deepEqual(await ask(A, "nb-a-only"), before);
      assert.equal(receipts(), paid);
    });
  });
}
