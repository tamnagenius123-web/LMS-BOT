import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import { hashValue } from "../packages/core/src/collection.js";
import { AuthorityChanged } from "../packages/core/src/action-gateway.js";
import type { ExaHit, PaperSearchPorts } from "../packages/providers/src/paper-search.js";
import { ResearchSourceChanged, ResearchSourceStore, type ResearchSourceDeps } from "../packages/providers/src/research-sources.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { ArtifactProjection } from "../packages/vault/src/sqlite-projection.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";

// Synthetic originals only: private fixture strings must never reach the paper ports.
const OWNER = { tenantId: "synthetic-tenant", userId: "synthetic-student-20990001" };
const NOTEBOOK = "synthetic-notebook";
const NOW = "2026-11-30T10:00:00Z";
const URL = "https://arxiv.org/abs/2099.00001";
const PRIVATE_URL = "https://lms.fixture.invalid/student/20990001";
const PRIVATE_BODY = "PRIVATE_SYNTHETIC_LECTURE_BODY student 20990001";
const CARD: ExaHit = { url: URL, title: "Synthetic public paper", year: 2099, highlights: ["Public metadata fixture"] };
type Stage = "interpret" | "search" | "rerank";

function setup(owner = OWNER) {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const db = nodeSqlitePort();
  const index = new ArtifactProjection(db.sql);
  const state = { allowed: true, authorized: true, hits: [CARD] as readonly ExaHit[],
    onStage: async (_stage: Stage): Promise<void> => {} };
  const access = { async canRead(owner: typeof OWNER, ref: ArtifactRef) {
    return state.allowed && owner.tenantId === ref.tenantId;
  } };
  const notebooks = new NotebookSourceSetRepository(objects, vault, index, owner, access);
  const calls: { stage: Stage; payload: unknown }[] = [];
  const ports: PaperSearchPorts = {
    async interpret(request) {
      calls.push({ stage: "interpret", payload: request }); await state.onStage("interpret");
      return { query: request, category: "research paper", domains: ["arxiv.org"], yearFrom: null, yearTo: null };
    },
    async search(query) {
      calls.push({ stage: "search", payload: query }); await state.onStage("search"); return state.hits;
    },
    async rerank(query, hits) {
      calls.push({ stage: "rerank", payload: { query, hits } }); await state.onStage("rerank");
      return { order: hits.map(hit => hit.url), rejected: [] };
    },
  };
  const counter = new SqlitePaidCounter(db.sql, owner.tenantId, () => "2026-11-30");
  const deps: ResearchSourceDeps = { vault, notebooks, ports, counter, boundUSD: 0.01, settledUSD: 0.007,
    modelProfileRevision: "profile-a", policyRevision: "policy-a", release: "test", now: () => NOW };
  const open = (over: Partial<ResearchSourceDeps> = {}) => new ResearchSourceStore(owner, { ...deps, ...over });
  const authority = async () => state.authorized;
  const source = async (id = "paper-1", url = URL, body = PRIVATE_BODY, parent: string | null = null) => {
    const data = { body, title: "PRIVATE_SYNTHETIC_TITLE" };
    const artifact: Artifact<typeof data> = { schemaVersion: "1", tenantId: owner.tenantId,
      artifactId: id, revisionId: await hashValue([id, url, body]), kind: "RawItem",
      observedAt: NOW, contentHash: await hashValue(data), state: "complete",
      provenance: { state: "original", sourceLocator: url }, inputRefs: [], evidenceRefs: [],
      producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "test" }, data };
    const ref = await vault.putArtifact(artifact);
    assert.equal((await vault.commitHead(ref, parent)).status, "committed");
    await index.projectHead(vault, owner.tenantId, id);
    return ref;
  };
  const select = (sources: readonly ArtifactRef[], notebookId = NOTEBOOK) =>
    notebooks.publishSourceSet({ tenantId: owner.tenantId, notebookId, sources });
  return { owner, objects, vault, db, index, state, access, notebooks, calls, counter, deps, open, authority, source, select };
}

test("public paper metadata persists with its exact original and a new store reuses it without another receipt", async t => {
  const h = setup(); t.after(() => h.db.close());
  const source = await h.source(); await h.select([source]);
  const first = await h.open().read(NOTEBOOK, false, h.authority);
  assert.ok(first);
  assert.deepEqual(first.sources, [{ source, sourceHash: await hashValue({ body: PRIVATE_BODY, title: "PRIVATE_SYNTHETIC_TITLE" }), card: CARD }]);
  assert.equal(first.retrievedAt, NOW);
  const stored = await h.vault.readRevision(first.snapshot);
  assert.equal(stored?.kind, "ResearchSourceSnapshot");
  assert.deepEqual(stored?.inputRefs, [source]);
  assert.equal(h.counter.receipts().length, 1);
  assert.equal(h.counter.receipts()[0]?.status, "settled");
  assert.equal(h.counter.receipts()[0]?.accountedUSD, 0.007);
  assert.deepEqual(h.calls.map(call => call.stage), ["search", "rerank"]);
  const calls = h.calls.length;
  const warm = await h.open().read(NOTEBOOK, false, h.authority);
  assert.deepEqual(warm, first);
  assert.equal(h.calls.length, calls);
  assert.equal(h.counter.receipts().length, 1);
  assert.equal(await h.open().isCurrent(first, h.authority), true);
});

test("mixed notebook sources send only selected public URLs and filter unrelated hits before reranking", async t => {
  const h = setup(); t.after(() => h.db.close());
  const source = await h.source();
  const privateSource = await h.source("private-source", PRIVATE_URL);
  const unsupported = await h.source("unsupported", "https://unknown.fixture.invalid/paper");
  await h.select([privateSource, source, unsupported]);
  const interpret = h.deps.ports.interpret;
  h.deps.ports.interpret = async request => ({ ...await interpret(request), query: PRIVATE_BODY, domains: ["evil.fixture.invalid"] });
  h.state.hits = [CARD, { ...CARD, url: PRIVATE_URL, highlights: [PRIVATE_BODY] },
    { ...CARD, url: "https://arxiv.org/abs/unselected" }];
  const result = await h.open().read(NOTEBOOK, false, h.authority);
  assert.ok(result);
  assert.deepEqual(result.sources.map(item => item.source), [source]);
  assert.deepEqual(result.sources.map(item => item.card), [CARD]);
  assert.deepEqual(h.calls.map(call => call.stage), ["search", "rerank"]);
  assert.deepEqual(h.calls[0]?.payload, { query: URL, category: "research paper",
    domains: ["arxiv.org"], yearFrom: null, yearTo: null });
  const sent = JSON.stringify(h.calls);
  for (const forbidden of [PRIVATE_URL, PRIVATE_BODY, "PRIVATE_SYNTHETIC_TITLE", OWNER.tenantId, OWNER.userId,
    "20990001", "paper-1", NOTEBOOK, "private-source", "unsupported", "unknown.fixture.invalid", "unselected", "evil.fixture.invalid"])
    assert.equal(sent.includes(forbidden), false, `external payload contains ${forbidden}`);
  assert.equal(sent.includes(URL), true);
});

test("unsupported URL forms and ambiguous duplicate originals never trigger paper search", async t => {
  const h = setup(); t.after(() => h.db.close());
  const urls = ["http://arxiv.org/abs/1", "https://arxiv.org.evil.invalid/abs/1",
    "https://secret@arxiv.org/abs/1", "https://arxiv.org:8443/abs/1", `${URL}?student=20990001`, `${URL}#private`];
  const unsupported = await Promise.all(urls.map((url, i) => h.source(`unsupported-${i}`, url)));
  await h.select(unsupported);
  assert.equal(await h.open().read(NOTEBOOK, false, h.authority), null);
  const a = await h.source("duplicate-a"), b = await h.source("duplicate-b");
  await h.select([a, b]);
  assert.equal(await h.open().read(NOTEBOOK, false, h.authority), null);
  assert.deepEqual(h.calls, []);
  assert.equal(h.counter.receipts().length, 0);
});

test("source head changes require a new selected revision and removal or lost access hides cached metadata", async t => {
  const h = setup(); t.after(() => h.db.close());
  const source = await h.source(); await h.select([source]);
  const first = await h.open().read(NOTEBOOK, false, h.authority); assert.ok(first);
  const next = await h.source("paper-1", URL, "REVISED_PRIVATE_FIXTURE", source.revisionId);
  assert.equal(await h.open().read(NOTEBOOK, false, h.authority), null);
  assert.equal(await h.open().isCurrent(first, h.authority), false);
  assert.equal(h.counter.receipts().length, 1);
  await h.select([next]);
  const refreshed = await h.open().read(NOTEBOOK, false, h.authority); assert.ok(refreshed);
  assert.deepEqual(refreshed.sources[0]?.source, next);
  assert.notEqual(refreshed.sources[0]?.sourceHash, first.sources[0]?.sourceHash);
  assert.equal(h.counter.receipts().length, 2);
  await h.select([]);
  assert.equal(await h.open().read(NOTEBOOK, false, h.authority), null);
  assert.equal(await h.open().isCurrent(refreshed, h.authority), false);
  await h.select([next]); h.state.allowed = false;
  assert.equal(await h.open().read(NOTEBOOK, false, h.authority), null);
  assert.equal(await h.open().isCurrent(refreshed, h.authority), false);
  assert.equal(h.counter.receipts().length, 2);
});

for (const { stage, change } of [{ stage: "search", change: "revision" }, { stage: "search", change: "removal" },
  { stage: "rerank", change: "access" }, { stage: "publication", change: "authority" }] as const) {
  test(`a ${change} change during ${stage} stops subsequent work and disclosure`, async t => {
    const h = setup(); t.after(() => h.db.close());
    const source = await h.source(); await h.select([source]);
    h.state.onStage = async current => {
      if (current !== stage) return;
      if (change === "revision") await h.source("paper-1", URL, "changed during search", source.revisionId);
      if (change === "removal") await h.select([]);
      if (change === "access") h.state.allowed = false;
    };
    if (stage === "publication") {
      const put = h.vault.putArtifact.bind(h.vault);
      h.vault.putArtifact = async artifact => {
        const ref = await put(artifact);
        if (artifact.kind === "ResearchSourceSnapshot") h.state.authorized = false;
        return ref;
      };
    }
    await assert.rejects(h.open().read(NOTEBOOK, false, h.authority),
      stage === "publication" ? AuthorityChanged : ResearchSourceChanged);
    assert.deepEqual(h.calls.map(call => call.stage), stage === "search" ? ["search"] : ["search", "rerank"]);
  });
}

test("refresh and trusted profile or policy changes pay again while warm reads retain the capture time", async t => {
  const h = setup(); t.after(() => h.db.close());
  const source = await h.source(); await h.select([source]);
  const first = await h.open().read(NOTEBOOK, false, h.authority); assert.ok(first);
  const tomorrow = "2026-12-01T10:00:00Z";
  const later = h.open({ now: () => tomorrow });
  assert.equal((await later.read(NOTEBOOK, false, h.authority))?.retrievedAt, NOW);
  assert.equal(h.counter.receipts().length, 1);
  const refreshed = await later.read(NOTEBOOK, true, h.authority); assert.ok(refreshed);
  assert.equal(refreshed.retrievedAt, tomorrow);
  assert.notDeepEqual(refreshed.snapshot, first.snapshot);
  const profile = await h.open({ modelProfileRevision: "profile-b" }).read(NOTEBOOK, false, h.authority); assert.ok(profile);
  assert.notEqual(profile.cacheKey, first.cacheKey);
  const policy = await h.open({ modelProfileRevision: "profile-b", policyRevision: "policy-b" })
    .read(NOTEBOOK, false, h.authority); assert.ok(policy);
  assert.notEqual(policy.cacheKey, profile.cacheKey);
  assert.equal(h.counter.receipts().length, 4);
});

test("malformed cached cards rebuild and stale or forged readbacks cannot pass the final guard", async t => {
  const h = setup(); t.after(() => h.db.close());
  const source = await h.source(); await h.select([source]);
  const first = await h.open().read(NOTEBOOK, false, h.authority); assert.ok(first);
  const stored = (await h.vault.readRevision(first.snapshot))!;
  const data = { ...stored.data as Record<string, unknown>, sources: [{ ...first.sources[0], card: { ...CARD, url: PRIVATE_URL } }] };
  const hash = await hashValue(data);
  const corrupt = await h.vault.putArtifact({ ...stored, data, contentHash: hash, revisionId: hash });
  await h.vault.commitHead(corrupt, stored.revisionId);
  assert.equal(await h.open().isCurrent(first, h.authority), false);
  const rebuilt = await h.open().read(NOTEBOOK, false, h.authority); assert.ok(rebuilt);
  assert.deepEqual(rebuilt.sources[0]?.card, CARD);
  assert.equal(h.counter.receipts().length, 2);
  assert.equal(await h.open().isCurrent({ ...rebuilt, sources: [{ ...rebuilt.sources[0]!, card: { ...CARD, title: "forged" } }] }, h.authority), false);
  h.state.authorized = false;
  await assert.rejects(h.open().read(NOTEBOOK, false, h.authority), AuthorityChanged);
  await assert.rejects(h.open().isCurrent(rebuilt, h.authority), AuthorityChanged);
});

for (const changed of ["source", "snapshot"] as const) {
  test(`a ${changed} head moved during the final notebook read invalidates metadata`, async t => {
    const h = setup(); t.after(() => h.db.close());
    const source = await h.source(); await h.select([source]);
    const first = await h.open().read(NOTEBOOK, false, h.authority); assert.ok(first);
    const snapshot = (await h.vault.readRevision(first.snapshot))!;
    let snapshotChecked = false, sourceRetrieved = false, finalScopeCheck = false, mutated = false;
    const readHead = h.vault.readHead.bind(h.vault);
    const readRevision = h.vault.readRevision.bind(h.vault);
    const readSet = h.notebooks.readCurrentSourceSet.bind(h.notebooks);
    h.vault.readHead = async (...args) => {
      const value = await readHead(...args);
      if (args[1] === first.snapshot.artifactId) snapshotChecked = true;
      return value;
    };
    h.vault.readRevision = async (...args) => {
      const value = await readRevision(...args);
      if (snapshotChecked && args[0].artifactId === source.artifactId) sourceRetrieved = true;
      return value;
    };
    h.notebooks.readCurrentSourceSet = async (...args) => {
      const value = await readSet(...args);
      if (finalScopeCheck && !mutated) {
        mutated = true;
        if (changed === "source") await h.source("paper-1", URL, "LATE_PRIVATE_REVISION", source.revisionId);
        else {
          const data = { ...snapshot.data as Record<string, unknown>, capturedAt: "2026-12-01T00:00:00Z" };
          const hash = await hashValue(data);
          const next = await h.vault.putArtifact({ ...snapshot, data, contentHash: hash, revisionId: hash });
          await h.vault.commitHead(next, snapshot.revisionId);
        }
      }
      return value;
    };
    assert.equal(await h.open().isCurrent(first, async () => {
      if (sourceRetrieved) finalScopeCheck = true;
      return h.authority();
    }), false);
    assert.equal(mutated, true);
  });
}

test("the same notebook and public source stay isolated by user, tenant and notebook", async t => {
  const h = setup(); t.after(() => h.db.close());
  const source = await h.source(); await h.select([source]);
  const first = await h.open().read(NOTEBOOK, false, h.authority); assert.ok(first);
  for (const owner of [{ ...OWNER, userId: "other-student" }, { ...OWNER, tenantId: "other-tenant" }]) {
    const notebooks = new NotebookSourceSetRepository(h.objects, h.vault, h.index, owner, h.access);
    const store = new ResearchSourceStore(owner, { ...h.deps, notebooks });
    assert.equal(await store.read(NOTEBOOK, false, h.authority), null);
    assert.equal(await store.isCurrent(first, h.authority), false);
    if (owner.tenantId === OWNER.tenantId) {
      await notebooks.publishSourceSet({ tenantId: owner.tenantId, notebookId: NOTEBOOK, sources: [source] });
      const other = await store.read(NOTEBOOK, false, h.authority); assert.ok(other);
      assert.notEqual(other.cacheKey, first.cacheKey);
      assert.notEqual(other.snapshot.artifactId, first.snapshot.artifactId);
    }
  }
  await h.select([source], "other-notebook");
  const otherNotebook = await h.open().read("other-notebook", false, h.authority); assert.ok(otherNotebook);
  assert.notEqual(otherNotebook.cacheKey, first.cacheKey);
  assert.equal(h.counter.receipts().length, 3);
});

test("the student POST route reads real notebook metadata, reuses its paid snapshot and withholds it after audit revocation", async t => {
  const h = setup({ ...OWNER, tenantId: "ssu" }); t.after(() => h.db.close());
  const source = await h.source(); await h.select([source]);
  const audit = new SqliteAudit(h.db.sql);
  const complete = audit.complete.bind(audit);
  let revokeAfterAudit = false;
  audit.complete = async (...args) => { await complete(...args); if (revokeAfterAudit) h.state.allowed = false; };
  const env: GatewayEnv = { AUDIT: audit,
    APP_SESSIONS: { async readSession() { return { ...h.owner, studentMemoryVerified: true,
      enabledCapabilities: ["read-source", "write-internal"], expiresAt: "2099-12-31T00:00:00Z", revokedAt: null }; } },
    RESEARCH_SOURCES: { async open(owner) { assert.deepEqual(owner, h.owner); return h.open(); } } };
  const send = (requestId: string) => gateway.fetch(new Request("https://fixture.invalid/api/student/research-sources", {
    method: "POST", headers: { origin: "https://fixture.invalid", "content-type": "application/json",
      cookie: "__Host-lms-session=" + "r".repeat(36) }, body: JSON.stringify({ requestId, notebookId: NOTEBOOK }),
  }), env);
  const first = await send("research-first"); assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.notebookId, NOTEBOOK);
  assert.equal(Object.hasOwn(body, "cacheKey"), false);
  assert.deepEqual(body.sources, [{ source, sourceHash: (await h.vault.readRevision(source))!.contentHash, card: CARD }]);
  const warm = await send("research-warm"); assert.equal(warm.status, 200);
  assert.deepEqual(await warm.json(), body);
  assert.equal(h.counter.receipts().length, 1);
  revokeAfterAudit = true;
  const revoked = await send("research-revoked");
  assert.equal(revoked.status, 409);
  assert.deepEqual(await revoked.json(), {});
  assert.equal(h.counter.receipts().length, 1);
});
