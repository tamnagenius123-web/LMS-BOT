import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { MemoryBroker } from "../workers/gateway/src/memory-broker.js";
import { EpisodicMemoryStore } from "../packages/vault/src/learner-memory/episodes.js";
import { LearnerMemoryStore } from "../packages/vault/src/learner-memory/store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";

function fixture(t: TestContext, now = Date.now) {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const objects = new MemoryObjectStore(), episodes = new EpisodicMemoryStore(sql, objects, now);
  const entries = new LearnerMemoryStore(new VaultStore(objects), objects);
  const owner = { tenantId: "ssu", userId: "learner" }, scope = { kind: "user" } as const;
  const actor = { ...owner, studentMemoryVerified: true as boolean, enabledCapabilities: ["read-source"] };
  const record = { ...owner, source: "conversation", permission: "permitted", scope, recordedAt: new Date(now()).toISOString(), pinned: false,
    episode: { tenantId: owner.tenantId, sessionId: "session", turnRevision: "rev" }, text: "practice recall only", entryKind: "goal",
    evidence: { tenantId: owner.tenantId, artifactId: "event", revisionId: "rev", anchor: { kind: "body" } } };
  const audit = new SqliteAudit(sql);
  const openBroker = () => new MemoryBroker(sql, entries, episodes, { async generate() { return {
    provider: "openai", model: "synthetic", effort: "low", text: JSON.stringify({ statement: "Confirm this example.", reason: "requested" }),
    receipt: { providerRequestId: "fixture", inputTokens: 0, outputTokens: 0, accountedUSD: 0, accounting: "conservative-upper-bound" } }; } },
    () => new Date(now()).toISOString(), undefined, { async readPermittedTurn() { return record; } });
  const env = { MEMORY_BROKER: openBroker(), APP_SESSIONS: { async readSession() {
    const { studentMemoryVerified, ...auth } = actor;
    return { ...auth, ...(studentMemoryVerified && { studentMemoryVerified: true }), expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } }, MEMORY_AUDIT: audit };
  let requestId = 0;
  const send = async (body: object, path = "/memory/episodes") => {
    const response = await gateway.fetch(new Request("https://fixture.invalid" + path, { method: "POST",
      headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) },
      body: JSON.stringify({ requestId: "test-" + ++requestId, ...body }) }), env);
    return { status: response.status, data: await response.json() };
  };
  const target = { sessionId: "session", turnRevision: "rev" };
  const search = { action: "search", scope, query: "recall", limit: 3 };
  return { episodes, entries, send, owner, actor, sql, audit, search, target, record, env, openBroker };
}

test("verified History retains an exact trusted turn, searches its corpus and explicitly erases it without exposing audit text", async t => {
  const f = fixture(t);
  f.actor.studentMemoryVerified = false;
  assert.equal((await f.send(f.search)).status, 403);
  f.actor.studentMemoryVerified = true;
  assert.equal((await f.send({ ...f.search, query: "()" })).status, 400);
  assert.equal((await f.send({ action: "retain", ...f.target, text: "untrusted body" })).status, 400);
  assert.equal((await f.send({ action: "retain", ...f.target, turnRevision: "different" })).status, 404);
  assert.equal((await f.send({ action: "retain", ...f.target })).data.state, "retained");
  const result = (await f.send(f.search)).data;
  assert.deepEqual(result.episodes.map((episode: { text: string }) => episode.text), [f.record.text]);
  assert.equal(result.episodes[0].corpus, "episode");
  assert.deepEqual(await f.entries.listCurrentEntries(f.owner.tenantId), []);
  assert.equal((await f.send({ action: "erase", ...f.target })).data.state, "deleted");
  assert.equal((await f.send({ action: "erase", ...f.target })).status, 200);
  assert.deepEqual((await f.send(f.search)).data.episodes, []);
  assert.ok(!JSON.stringify(f.sql.rows("SELECT * FROM action_audit")).includes(f.record.text));
});

test("deleting a learner claim erases its original episode only on the explicit underlying-episode choice", async t => {
  for (const includeEpisodes of [false, true]) {
    const f = fixture(t);
    await f.episodes.capture(f.owner, f.record);
    f.actor.enabledCapabilities.push("write-internal");
    const op = { operationId: "op" };
    const { candidate } = (await f.send({ action: "propose", ...op, ...f.target }, "/memory/proposals")).data.card;
    const forgotten = await f.send({ action: "delete", ...op, artifactId: candidate.artifactId, deletionId: "erase-note", includeEpisodes },
      "/api/student/memory/decisions");
    assert.equal(forgotten.data.state, "deleted");
    assert.equal((await f.send(f.search)).data.episodes.length, includeEpisodes ? 0 : 1);
  }
});

test("a student opens only the retained source episode of the exact current memory card", async t => {
  const f = fixture(t);
  await f.episodes.capture(f.owner, f.record);
  f.actor.enabledCapabilities.push("write-internal");
  const { candidate } = (await f.send({ action: "propose", operationId: "mine", ...f.target }, "/memory/proposals")).data.card;
  f.actor.enabledCapabilities = ["read-source"];
  const exact = { operationId: "mine", artifactId: candidate.artifactId, revisionId: candidate.revisionId, contentHash: candidate.contentHash };
  const source = (target: object = exact) => f.send({ ...target, action: "read-evidence" }, "/memory/evidence");
  assert.equal((await source()).data.episode.text, f.record.text);
  f.actor.userId = "other";
  assert.equal((await source()).status, 404);
  f.actor.userId = f.owner.userId;
  assert.equal((await source({ ...exact, revisionId: "old" })).status, 409);
  assert.equal((await source({ ...exact, sessionId: "caller-selected" })).status, 400);
  const kept = await f.send({ ...exact, action: "keep" }, "/api/student/memory/decisions");
  const [current] = (await f.env.MEMORY_BROKER.review(f.owner, "")).items;
  assert.equal(kept.status, 200);
  assert.equal((await source()).status, 409);
  const saved = { ...exact, revisionId: current!.revisionId, contentHash: current!.contentHash };
  assert.equal((await source(saved)).data.episode.text, f.record.text);
  const read = f.entries.readCurrentEntry.bind(f.entries);
  let reads = 0;
  f.entries.readCurrentEntry = async (...args) => {
    const current = await read(...args);
    if (++reads === 2) await f.episodes.erase(f.owner, f.target.sessionId, f.target.turnRevision);
    return current;
  };
  const unavailable = await source(saved);
  assert.equal(unavailable.status, 404);
  assert.ok(!JSON.stringify(unavailable.data).includes(f.record.text));
  assert.ok(!JSON.stringify(f.sql.rows("SELECT * FROM action_audit")).includes(f.record.text));
});

test("erasure while the evidence access audit completes prevents disclosure of the prior text", async t => {
  const f = fixture(t);
  await f.episodes.capture(f.owner, f.record);
  f.actor.enabledCapabilities.push("write-internal");
  const { candidate } = (await f.send({ action: "propose", operationId: "mine", ...f.target }, "/memory/proposals")).data.card;
  f.actor.enabledCapabilities = ["read-source"];
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => {
    await complete(...args);
    await f.episodes.erase(f.owner, f.target.sessionId, f.target.turnRevision);
  };
  const response = await f.send({ action: "read-evidence", operationId: "mine", artifactId: candidate.artifactId,
    revisionId: candidate.revisionId, contentHash: candidate.contentHash }, "/memory/evidence");
  assert.equal(response.status, 404);
  assert.ok(!JSON.stringify(response.data).includes(f.record.text));
  assert.ok(!JSON.stringify(f.sql.rows("SELECT * FROM action_audit")).includes(f.record.text));
});

test("a confirmed memory cannot disclose an episode that expires at the final read", async t => {
  let now = Date.now();
  const f = fixture(t, () => now);
  await f.episodes.capture(f.owner, f.record);
  f.actor.enabledCapabilities.push("write-internal");
  const { candidate } = (await f.send({ action: "propose", operationId: "mine", ...f.target }, "/memory/proposals")).data.card;
  await f.send({ action: "keep", operationId: "mine", artifactId: candidate.artifactId, revisionId: candidate.revisionId,
    contentHash: candidate.contentHash }, "/api/student/memory/decisions");
  const [saved] = (await f.env.MEMORY_BROKER.review(f.owner, "")).items;
  const read = f.episodes.readEpisodeByKey.bind(f.episodes);
  let reads = 0;
  f.episodes.readEpisodeByKey = async (...args) => {
    const result = await read(...args);
    if (++reads === 2 && result?.expiresAt) now = Date.parse(result.expiresAt);
    return result;
  };
  const response = await f.send({ action: "read-evidence", operationId: "mine", artifactId: saved!.artifactId,
    revisionId: saved!.revisionId, contentHash: saved!.contentHash }, "/memory/evidence");
  assert.equal(response.status, 404);
  assert.ok(!JSON.stringify(response.data).includes(f.record.text));
});

test("History reads the episode corpus once after the access audit commits and skips the read on audit failure", async t => {
  const f = fixture(t);
  await f.episodes.capture(f.owner, f.record);
  const search = f.episodes.search.bind(f.episodes), complete = f.audit.complete.bind(f.audit);
  const order: string[] = [];
  f.episodes.search = async (...args) => { order.push("search"); return search(...args); };
  f.audit.complete = async () => { throw new Error("synthetic completion failure"); };
  assert.equal((await f.send(f.search)).status, 503);
  assert.equal(order.length, 0);
  f.audit.complete = async (...args) => { await complete(...args); order.push("audit"); };
  const result = await f.send(f.search);
  assert.equal(result.status, 200);
  assert.equal(result.data.episodes[0].text, f.record.text);
  assert.deepEqual(order, ["audit", "search"]);
});

test("authority lost while the search audit commits prevents any history disclosure", async t => {
  const f = fixture(t);
  await f.episodes.capture(f.owner, f.record);
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); f.actor.studentMemoryVerified = false; };
  const result = await f.send(f.search);
  assert.equal(result.status, 403);
  assert.ok(!JSON.stringify(result.data).includes(f.record.text));
});

test("restoring a pre-proposal journal still fulfills the explicit underlying episode erasure", async t => {
  const f = fixture(t);
  await f.episodes.capture(f.owner, f.record);
  f.actor.enabledCapabilities.push("write-internal");
  const op = { operationId: "explicit" };
  const { candidate } = (await f.send({ action: "propose", ...op, ...f.target }, "/memory/proposals")).data.card;
  const fence = f.episodes.fenceKnownEpisode.bind(f.episodes);
  f.episodes.fenceKnownEpisode = async () => { throw new Error("synthetic interruption"); };
  const reply = await f.send({ action: "delete", ...op, artifactId: candidate.artifactId, deletionId: "erase-all", includeEpisodes: true },
    "/api/student/memory/decisions");
  assert.equal(reply.data.state, "deletion-pending");
  f.sql.run("DELETE FROM memory_proposals");
  f.episodes.fenceKnownEpisode = fence;
  f.env.MEMORY_BROKER = f.openBroker();
  assert.deepEqual((await f.send(f.search)).data.episodes, []);
  assert.equal((await f.entries.deletionFor(f.owner.tenantId, candidate.artifactId))?.status, "complete");
  assert.equal(f.sql.rows("SELECT text FROM learner_episode_fts").length, 0);
});
