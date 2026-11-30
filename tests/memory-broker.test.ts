import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { MemoryBroker } from "../workers/gateway/src/memory-broker.js";
import { LearnerMemoryStore } from "../packages/vault/src/learner-memory/store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import type { ModelPort } from "../packages/contracts/src/model.js";
import { hashValue, revisionIdOf } from "../packages/core/src/collection.js";
import { MAX_PENDING_PROPOSALS, type LearnerEntryKind, type LearnerScope } from "../packages/contracts/src/learner-memory.js";
import type { SweepLearnerCopies } from "../packages/vault/src/learner-memory/store.js";
import { LearnerDependentCopies } from "../packages/vault/src/learner-memory/dependent-copies.js";

test("review reads only the verified owner's published cards and binds exact decisions", async t => {
  let now = "2026-01-01T00:00:00Z";
  const f = fixture(t, undefined, { now: () => now, expiresAt: "2099-01-01T00:00:00Z" });
  const pending = (await f.send(f.capture)).data.card;
  f.actor.enabledCapabilities = ["read-source"];
  let n = 0;
  const review = async (extra: object = {}) => {
    const response = await gateway.fetch(new Request(origin + "/memory/review", { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "s".repeat(43) },
      body: JSON.stringify({ requestId: "review-" + ++n, ...extra }) }), f.env);
    return { status: response.status, value: await response.json(), cache: response.headers.get("cache-control") };
  };
  const read = await review();
  assert.equal(read.status, 200);
  assert.equal(read.cache, "private, no-store");
  assert.equal(read.value.canManage, false);
  const [card] = read.value.items;
  assert.equal(card.state, "proposed");
  assert.equal(Object.hasOwn(card, "updatedAt"), false);
  assert.equal(card.statement, pending.candidate.data.statement);
  assert.equal(card.contentHash, pending.candidate.contentHash);
  assert.equal(card.revisionId, pending.candidate.revisionId);
  assert.equal(card.evidence[0].artifactId, pending.candidate.evidenceRefs[0].artifactId);
  assert.equal((await review({ userId: "another" })).status, 400);
  f.actor.userId = "another";
  assert.deepEqual((await review()).value.items, []);
  f.actor.userId = "student-a";
  f.actor.enabledCapabilities = [];
  assert.equal((await review()).status, 403);
  f.actor.enabledCapabilities = ["read-source", "write-internal"];
  now = "2026-01-02T00:00:00Z";
  assert.equal((await f.send({ action: "edit-and-keep", statement: "My exact edit", artifactId: card.artifactId,
    revisionId: card.revisionId, contentHash: card.contentHash })).status, 200);
  now = "2026-01-03T00:00:00Z";
  const saved = await review();
  assert.equal(saved.value.canManage, true);
  assert.equal(saved.value.items[0].state, "confirmed");
  assert.equal(saved.value.items[0].updatedAt, "2026-01-02T00:00:00Z");
  assert.equal(saved.value.items[0].statement, "My exact edit");
  assert.notEqual(saved.value.items[0].revisionId, card.revisionId);
});

const origin = "https://memory.example";
function fixture(t: TestContext, beforeModel?: () => Promise<void>, timing?: { now(): string; expiresAt: string },
  sweep?: SweepLearnerCopies, student = false) {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const objects = new MemoryObjectStore();
  const entries = new LearnerMemoryStore(new VaultStore(objects), objects);
  const actor = { tenantId: student ? "ssu" : "tenant-a", userId: "student-a", enabledCapabilities: ["write-internal"],
    ...(student ? { studentMemoryVerified: true as const } : {}) };
  const signal = { tenantId: actor.tenantId, userId: actor.userId,
    episode: { tenantId: actor.tenantId, sessionId: "session-a", turnRevision: "turn-a" },
    evidence: { tenantId: actor.tenantId, artifactId: "episode-a", revisionId: "rev-a", anchor: { kind: "body" as const } },
    summary: "Synthetic learner asks for worked examples.", scope: { kind: "user" } as LearnerScope,
    entryKind: "preference" as Exclude<LearnerEntryKind, "tuning_overlay"> };
  let modelCalls = 0, modelText = JSON.stringify({ statement: "Worked examples help me.", reason: "Chosen practice style." });
  const model: ModelPort = { async generate(request) {
    modelCalls++;
    await beforeModel?.();
    assert.equal(request.tenantId, actor.tenantId);
    assert.ok(request.maxOutputTokens <= 256);
    return { provider: "openai", model: "synthetic", effort: "low", text: modelText, receipt: {
      providerRequestId: "synthetic", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  } };
  const openBroker = () => new MemoryBroker(sql, entries, { async readEpisode(_owner, sessionId, turnRevision) {
      return { ...signal, expiresAt: timing?.expiresAt ?? null, episode: { ...signal.episode, sessionId, turnRevision } };
    } }, model, timing?.now, sweep);
  const env = { APP_SESSIONS: { async readSession() { return { ...actor, revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
    MEMORY_BROKER: openBroker(),
    MEMORY_AUDIT: new SqliteAudit(sql) };
  let n = 0;
  const send = async (body: object, headers: Record<string, string> = {}, path = "/memory/proposals") => {
    const request = new Request(origin + path, { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "m".repeat(43), ...headers },
      body: JSON.stringify({ requestId: "request-" + ++n, ...(path === "/memory/proposals" ? { operationId: "proposal-a" } : {}), ...body }) });
    const response = await gateway.fetch(request, env);
    return { status: response.status, data: await response.json() };
  };
  const capture = { action: "propose", sessionId: "session-a", turnRevision: "turn-a" };
  const project = (kind: string) => send({ action: "read-projection", kind }, {}, "/memory/projections");
  return { entries, objects, actor, env, sql, send, project, signal, capture, openBroker, count: () => modelCalls, setModel: (s: string) => { modelText = s; } };
}

for (const path of ["/memory/review", "/memory/projections"]) {
  test(path + " resolves content and session authority after the access audit completes", async t => {
    const f = fixture(t, undefined, undefined, async () => {});
    const { candidate } = (await f.send(f.capture)).data.card;
    await f.send({ action: "keep", artifactId: candidate.artifactId, revisionId: candidate.revisionId, contentHash: candidate.contentHash });
    f.actor.enabledCapabilities = ["read-source"];
    const complete = f.env.MEMORY_AUDIT.complete.bind(f.env.MEMORY_AUDIT);
    f.env.MEMORY_AUDIT.complete = async (...args) => {
      await complete(...args);
      const deletion = await f.env.MEMORY_BROKER.handle(f.actor, { requestId: "withdraw", operationId: "proposal-a",
        action: "delete", artifactId: candidate.artifactId, deletionId: "during-audit", includeEpisodes: false });
      assert.equal(deletion.state, "deleted");
    };
    const read = () => path === "/memory/review" ? f.send({}, {}, path) : f.project("user");
    const result = await read();
    assert.equal(result.status, 200);
    assert.ok(!JSON.stringify(result.data).includes(candidate.data.statement));
    if (path === "/memory/review") assert.deepEqual(result.data.items, []);
    else assert.equal(result.data.projection.result.body, "");
    f.env.MEMORY_AUDIT.complete = async (...args) => { await complete(...args); f.actor.enabledCapabilities = []; };
    assert.equal((await read()).status, 403);
  });
}

test("page assembly drops a card erased or expired while another entry was being read", async t => {
  let now = "2026-01-01T00:00:00Z";
  const f = fixture(t, undefined, { now: () => now, expiresAt: "2026-01-02T00:00:00Z" }, async () => {});
  const first = (await f.send(f.capture)).data.card.candidate;
  const second = (await f.send({ ...f.capture, operationId: "proposal-b", turnRevision: "another" })).data.card.candidate;
  const read = f.entries.readCurrentEntry.bind(f.entries);
  f.entries.readCurrentEntry = async (tenantId, artifactId) => {
    const value = await read(tenantId, artifactId);
    if (artifactId === second.artifactId) {
      await f.send({ action: "delete", deletionId: "del-during-read", artifactId: first.artifactId, includeEpisodes: false });
      now = "2026-01-03T00:00:00Z";
    }
    return value;
  };
  assert.deepEqual((await f.env.MEMORY_BROKER.review(f.actor, "")).items, []);
});

test("a verified student's own-memory decision binds owner and candidate without granting generic write", async t => {
  const f = fixture(t, undefined, undefined, async () => {}, true);
  const candidate = (await f.send(f.capture)).data.card.candidate;
  f.actor.enabledCapabilities = ["read-source"];
  const exact = { action: "keep", operationId: "proposal-a", artifactId: candidate.artifactId,
    revisionId: candidate.revisionId, contentHash: candidate.contentHash };
  const decide = (body: object) => f.send(body, {}, "/api/student/memory/decisions");
  assert.equal((await f.send(exact)).status, 403);
  f.actor.userId = "another-student";
  assert.equal((await decide(exact)).status, 404);
  assert.equal((await decide({ action: "delete", operationId: exact.operationId, artifactId: exact.artifactId,
    deletionId: "no", includeEpisodes: true })).status, 404);
  f.actor.userId = "student-a";
  assert.equal((await decide({ ...exact, revisionId: "stale" })).status, 409);
  assert.equal((await decide(exact)).status, 200);
  assert.equal((await f.env.MEMORY_BROKER.review(f.actor, "")).items[0]?.state, "confirmed");
});

test("editing a confirmed memory requires its exact head, preserves sources, and replays without a second revision", async t => {
  let now = "2026-01-01T00:00:00Z";
  const f = fixture(t, undefined, { now: () => now, expiresAt: "2099-01-01T00:00:00Z" }, async () => {}, true);
  const candidate = (await f.send(f.capture)).data.card.candidate;
  const target = (row: { artifactId: string; revisionId: string; contentHash: string }) => ({
    operationId: "proposal-a", artifactId: row.artifactId, revisionId: row.revisionId, contentHash: row.contentHash });
  f.actor.enabledCapabilities = ["read-source"];
  const decide = (body: object) => f.send(body, {}, "/api/student/memory/decisions");
  assert.equal((await decide({ ...target(candidate), action: "keep" })).status, 200);
  const [prior] = (await f.env.MEMORY_BROKER.review(f.actor, "")).items;
  assert.equal(prior!.updatedAt, "2026-01-01T00:00:00Z");
  const edit = { ...target(prior!), action: "edit-confirmed", statement: "My revised wording" };
  f.actor.userId = "another";
  assert.equal((await decide(edit)).status, 404);
  f.actor.userId = "student-a";
  assert.equal((await decide({ ...edit, contentHash: "wrong" })).status, 409);
  const put = f.objects.putIfMatch.bind(f.objects);
  let failHead = true;
  f.objects.putIfMatch = async (key, body, etag) => {
    if (failHead && key.startsWith("head/")) { failHead = false; throw Error("interrupted head commit"); }
    return put(key, body, etag);
  };
  now = "2026-01-01T12:00:00Z";
  assert.equal((await decide(edit)).status, 503);
  now = "2026-01-02T00:00:00Z";
  f.env.MEMORY_BROKER = f.openBroker();
  const saved = await decide(edit);
  assert.equal(saved.status, 200);
  const retry = await decide(edit);
  assert.deepEqual(retry, saved);
  assert.equal((await decide({ ...edit, statement: "Obsolete competing edit" })).status, 409);
  const [updated] = (await f.env.MEMORY_BROKER.review(f.actor, "")).items;
  assert.equal(updated!.statement, edit.statement);
  assert.equal(updated!.updatedAt, "2026-01-01T12:00:00Z");
  assert.deepEqual(updated!.evidence, prior!.evidence);
  assert.notEqual(updated!.revisionId, prior!.revisionId);
  assert.equal(f.sql.rows("SELECT revision FROM memory_edit_times").length, 0);
  assert.equal((await f.project("user")).data.projection.result.body, edit.statement);
  const more = ["First change", "Second change"].map(statement =>
    decide({ ...target(updated!), action: "edit-confirmed", statement }));
  assert.deepEqual((await Promise.all(more)).map(result => result.status).sort(), [200, 409]);
  assert.equal(f.sql.rows("SELECT revision FROM memory_edit_times").length, 0);
});

test("the personal files regenerate from authenticated current heads, exclude unconfirmed or foreign content and forget deleted entries", async t => {
  const f = fixture(t, undefined, undefined, async () => {}), { project } = f;
  assert.equal((await project("user")).status, 403);
  f.actor.enabledCapabilities.push("read-source");
  const { candidate } = (await f.send(f.capture)).data.card;
  const empty = await project("user");
  assert.equal(empty.status, 200);
  assert.equal(empty.data.projection.result.body, "");
  const { artifactId, revisionId, contentHash } = candidate;
  assert.equal((await f.send({ action: "keep", artifactId, revisionId, contentHash })).status, 200);
  const cached = f.sql.rows("SELECT body FROM learner_copy_fts WHERE kind='projection'");
  assert.ok(cached.some(r => String(r.body).includes(candidate.data.statement)));
  const file = await project("user");
  assert.equal(file.data.path, "memory/USER.md");
  assert.equal(file.data.projection.result.body, candidate.data.statement);
  const published = await f.entries.readCurrentEntry("tenant-a", artifactId);
  assert.equal(file.data.projection.result.projection.entryRevisions[0].revisionId, published!.revisionId);
  assert.equal((await project("memory")).data.projection.result.body, "");
  assert.equal((await project("soul")).status, 400);
  assert.equal((await f.send({ action: "read-projection", kind: "user", userId: "other" }, {}, "/memory/projections")).status, 400);
  assert.equal((await f.send({ action: "read-projection", kind: "user" })).status, 400);
  f.actor.userId = "another";
  assert.equal((await project("user")).data.projection.result.body, "");
  f.actor.userId = "student-a";
  await f.send({ action: "delete", artifactId, deletionId: "x", includeEpisodes: false });
  assert.equal((await project("user")).data.projection.result.body, "");
  assert.ok(!JSON.stringify(f.sql.rows("SELECT * FROM action_audit")).includes(candidate.data.statement));
});

test("an unchanged owner projection reuses its FTS body and a legacy copy is refreshed once", async t => {
  const f = fixture(t);
  f.actor.enabledCapabilities.push("read-source");
  const { candidate } = (await f.send(f.capture)).data.card;
  const { artifactId, revisionId, contentHash } = candidate;
  await f.send({ action: "keep", artifactId, revisionId, contentHash });
  const copies = new LearnerDependentCopies(f.sql);
  // Legacy copies contain a body and dependencies, without the current generation receipt.
  copies.save("tenant-a", "projection", JSON.stringify(["student-a", "memory/USER.md"]), [artifactId], "older");
  const save = t.mock.method(LearnerDependentCopies.prototype, "save");
  const first = await f.project("user");
  assert.equal(first.data.projection.result.body, candidate.data.statement);
  assert.equal(save.mock.callCount(), 1);
  const second = await f.project("user");
  assert.deepEqual(second.data.projection.result, first.data.projection.result);
  assert.equal(save.mock.callCount(), 1);
  assert.equal(f.sql.rows("SELECT body FROM learner_copy_fts WHERE kind='projection'").length, 1);
  f.actor.tenantId = "tenant-b";
  assert.equal((await f.project("user")).data.projection.result.body, "");
  f.actor.tenantId = "tenant-a";
  f.actor.userId = "another";
  assert.equal((await f.project("user")).data.projection.result.body, "");
});

test("personal memory includes exact global wiki pointers and leaves scoped statements in their own view", async t => {
  const f = fixture(t);
  f.signal.entryKind = "saved_note";
  f.actor.enabledCapabilities.push("read-source");
  for (const scope of [{ kind: "user" }, { kind: "notebook", notebookId: "private" }] as const) {
    f.signal.scope = scope;
    const statement = scope.kind + " synthetic note";
    f.setModel(JSON.stringify({ statement, reason: "explicit save" }));
    const { candidate } = (await f.send({ ...f.capture, turnRevision: scope.kind, operationId: scope.kind })).data.card;
    const { artifactId, revisionId, contentHash } = candidate;
    const kept = await f.send({ action: "keep", operationId: scope.kind, artifactId, revisionId, contentHash });
    assert.equal(kept.status, 200);
    const file = (await f.project("memory")).data;
    assert.equal(file.path, "memory/MEMORY.md");
    assert.equal(file.projection.result.projection.entryRevisions.length, 1);
    if (scope.kind === "user")
      assert.ok(file.projection.result.body.includes("wiki/" + artifactId + "/" + kept.data.ref.revisionId + ".md"));
    else assert.ok(!file.projection.result.body.includes(statement));
  }
  f.actor.enabledCapabilities = ["read-source"];
  assert.equal((await f.project("memory")).status, 200);
});

test("overflow returns all confirmed lines for compaction, withdraws the stale file and preserves the wiki", async t => {
  const f = fixture(t);
  f.actor.enabledCapabilities.push("read-source");
  const statements = ["가", "나", "다"].map(s => s.repeat(460) + "📖");
  for (const [i, statement] of statements.entries()) {
    const op = "op-" + i;
    f.setModel(JSON.stringify({ statement, reason: "chosen example" }));
    const { artifactId, revisionId, contentHash } = (await f.send({ ...f.capture, operationId: op, turnRevision: op })).data.card.candidate;
    assert.equal((await f.send({ action: "keep", artifactId, revisionId, contentHash, operationId: op })).status, 200);
  }
  const { projection } = (await f.project("user")).data;
  assert.equal(projection.status, "compression_proposed");
  assert.equal(projection.proposal.currentCodePoints, 1385);
  assert.deepEqual([...projection.proposal.proposedLines, ...projection.proposal.overflowLines].sort(), [...statements].sort());
  assert.equal(f.sql.rows("SELECT body FROM learner_copy_fts WHERE kind='projection'").length, 0);
  assert.deepEqual((await f.entries.listCurrentEntries("tenant-a")).map(e => e.data.statement).sort(), [...statements].sort());
});

test("a pending deletion published during the final projection head scan suppresses its text", async t => {
  const f = fixture(t);
  f.actor.enabledCapabilities.push("read-source");
  const { artifactId, revisionId, contentHash } = (await f.send(f.capture)).data.card.candidate;
  await f.send({ action: "keep", artifactId, revisionId, contentHash });
  const receipt = t.mock.method(LearnerDependentCopies.prototype, "hasProjectionReceipt");
  const list = f.entries.listCurrentEntries.bind(f.entries);
  let scans = 0;
  f.entries.listCurrentEntries = async tenant => {
    const heads = await list(tenant);
    if (++scans === 2) await f.entries.recordDeletion({ tenantId: tenant, entryId: artifactId, operationId: "forget",
      recordedAt: new Date().toISOString(), includeEpisodes: false, status: "pending" });
    return heads;
  };
  assert.equal((await f.project("user")).data.projection.result.body, "");
  assert.equal(receipt.mock.calls[0]?.result, true);
  assert.equal(f.sql.rows("SELECT body FROM learner_copy_fts WHERE kind='projection'").length, 0);
  assert.equal(f.sql.rows("SELECT 1 FROM learner_projection_receipts").length, 0);
});

test("a later validity boundary or changed source withdraws a previously readable confirmed revision", async t => {
  let clock = "2026-11-01T04:00:00Z";
  const f = fixture(t, undefined, { now: () => clock, expiresAt: "2026-12-01T00:00:00Z" });
  f.actor.enabledCapabilities.push("read-source");
  const { artifactId, revisionId, contentHash } = (await f.send(f.capture)).data.card.candidate;
  await f.send({ action: "keep", artifactId, revisionId, contentHash });
  async function revise(validUntil: string | null, sourceStatus: "current" | "source_changed") {
    const current = (await f.entries.readCurrentEntry("tenant-a", artifactId))!;
    const proposed = { ...current.data, validUntil, sourceStatus, confirmation: null };
    const hash = await hashValue(proposed);
    const confirmation = { ...current.data.confirmation!, contentHash: hash, revisionId: await revisionIdOf(current.revisionId, hash) };
    await f.entries.publishEntry({ ...current, contentHash: hash, data: { ...proposed, confirmation } }, () => clock, current.revisionId);
  }
  await revise("2026-11-01T05:00:00Z", "current");
  assert.ok((await f.project("user")).data.projection.result.body);
  const lookup = LearnerDependentCopies.prototype.hasProjectionReceipt;
  let expiredOnHit = false;
  t.mock.method(LearnerDependentCopies.prototype, "hasProjectionReceipt", function (
    this: LearnerDependentCopies, tenant: string, copyId: string, key: string,
  ) {
    const found = lookup.call(this, tenant, copyId, key);
    if (found) { clock = "2026-11-01T05:00:00Z"; expiredOnHit = true; }
    return found;
  });
  assert.equal((await f.project("user")).data.projection.result.body, "");
  assert.equal(expiredOnHit, true);
  await revise(null, "source_changed");
  assert.equal((await f.project("user")).data.projection.result.body, "");
  assert.equal(f.sql.rows("SELECT body FROM learner_copy_fts WHERE kind='projection'").length, 0);
});

test("the owner erases a proposal, search copies, and saved dependencies before restore serves memory", async t => {
  let target = "";
  const f = fixture(t, undefined, undefined, async r => {
    assert.equal(r.entryId, target);
    assert.equal(r.includeEpisodes, false);
  });
  const copies = new LearnerDependentCopies(f.sql);
  const { candidate } = (await f.send(f.capture)).data.card;
  target = candidate.artifactId;
  const deletion = { action: "delete", deletionId: "erase", artifactId: target, includeEpisodes: false };
  const prior = f.sql.rows("SELECT proposal FROM memory_proposals")[0]!.proposal;
  const restoreCopies = () => {
    f.sql.run("UPDATE memory_proposals SET phase='pending',proposal=?,result=NULL", String(prior));
    f.sql.run("DELETE FROM learner_copy_deletions");
    for (const kind of ["snapshot", "projection", "learning-example"] as const)
      copies.save("tenant-a", kind, kind + "-1", [target], "privatewords");
  };
  restoreCopies();
  f.actor.userId = "another";
  assert.equal((await f.send(deletion)).status, 404);
  f.actor.userId = "student-a";
  assert.equal((await f.send(deletion)).data.state, "deleted");
  assert.equal((await f.send(deletion)).status, 200);
  assert.equal((await f.send({ ...deletion, includeEpisodes: true })).status, 409);
  restoreCopies();
  f.env.MEMORY_BROKER = f.openBroker();
  assert.equal((await f.send({ action: "read" })).status, 410);
  assert.equal(f.sql.rows("SELECT proposal FROM memory_proposals")[0]?.proposal, null);
  assert.equal(f.sql.rows("SELECT rowid FROM learner_copy_fts WHERE learner_copy_fts MATCH 'privatewords'").length, 0);
  assert.equal(f.sql.rows("SELECT * FROM learner_copy_dependencies").length, 0);
  assert.throws(() => copies.save("tenant-a", "projection", "late", [target], "privatewords"), /deleted/);
  assert.equal((await f.send(f.capture)).status, 410);
  assert.equal(f.count(), 1);
});

test("unavailable cleanup keeps erasure pending and leaves independently retained episodes untouched", async t => {
  let available = false, episode = true;
  const f = fixture(t, undefined, undefined, async record => {
    if (!available) throw new Error("episode store unavailable");
    if (record.includeEpisodes) episode = false;
  });
  const { candidate } = (await f.send(f.capture)).data.card;
  const request = { action: "delete", deletionId: "forget", artifactId: candidate.artifactId, includeEpisodes: true };
  const refusal = await f.send(request);
  assert.equal(refusal.status, 503);
  assert.equal(refusal.data.state, "deletion-pending");
  assert.equal((await f.send({ action: "read" })).data.state, "deletion-pending");
  assert.equal(episode, true);
  available = true;
  assert.equal((await f.send(request)).data.state, "deleted");
  assert.equal(episode, false);
});

test("each successful simultaneous delete remains replayable under its own id", async t => {
  const f = fixture(t, undefined, undefined, async () => {});
  const { candidate } = (await f.send(f.capture)).data.card;
  const requests = ["first", "second"].map(deletionId => ({ action: "delete", deletionId,
    artifactId: candidate.artifactId, includeEpisodes: false }));
  const results = await Promise.all(requests.map(r => f.send(r)));
  assert.ok(results.some(r => r.status === 200));
  for (const [i,r] of results.entries()) {
    if (r.status === 200) assert.equal((await f.send(requests[i]!)).status, 200);
    else assert.equal(r.status, 409);
  }
});

test("an authenticated learner reads the exact pending revision and saves its edited text once", async t => {
  const f = fixture(t);
  assert.equal((await f.send(f.capture)).status, 200);
  assert.equal((await f.send(f.capture)).status, 200);
  assert.equal(f.count(), 1);
  const read = await f.send({ action: "read" });
  assert.equal(read.status, 200);
  const card = read.data.card;
  assert.equal(card.candidate.state, "draft");
  assert.equal(card.candidate.data.lifecycle, "proposed");
  assert.equal(card.candidate.data.confirmation, null);
  const { artifactId, revisionId, contentHash } = card.candidate;
  const decision = { action: "edit-and-keep", artifactId, revisionId, contentHash, statement: "I prefer diagrams." };
  for (const change of [{ artifactId: "another-target" }, { contentHash: "stale" }, { revisionId: "stale" }])
    assert.equal((await f.send({ ...decision, ...change })).status, 409);
  const results = await Promise.all([f.send(decision), f.send(decision)]);
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  assert.equal((await f.send({ ...decision, statement: "Different text." })).status, 409);
  const entry = await f.entries.readCurrentEntry("tenant-a", artifactId);
  assert.equal(entry?.data.statement, decision.statement);
  assert.equal(entry?.data.lifecycle, "confirmed");
  assert.equal(entry?.state, "complete");
  assert.equal(entry?.data.confirmation?.userId, "student-a");
  assert.equal(entry?.revisionId, entry?.data.confirmation?.revisionId);
  assert.ok(!JSON.stringify(f.sql.rows("SELECT * FROM action_audit")).includes(decision.statement));
});

test("page data, unowned episodes, revoked grants and foreign origins cannot confirm a learner claim", async t => {
  const f = fixture(t);
  f.setModel(JSON.stringify({ statement: "Use graphs.", reason: "Example.", action: "keep" }));
  assert.equal((await f.send(f.capture)).status, 422);
  assert.equal((await f.send({ ...f.capture, operationId: "other", userId: "student-a" })).status, 400);
  f.actor.userId = "student-b";
  assert.equal((await f.send({ ...f.capture, operationId: "other" })).status, 404);
  assert.equal((await f.send({ action: "read" })).status, 404);
  assert.equal(f.count(), 1);
  f.actor.enabledCapabilities = [];
  assert.equal((await f.send(f.capture)).status, 403);
  assert.equal((await f.send(f.capture, { origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await f.send(f.capture, { cookie: "" })).status, 401);
});

test("a negative decision archives the candidate and only don't-remember suppresses another proposal", async t => {
  for (const action of ["not-now", "dont-remember"]) {
    const f = fixture(t);
    await f.send(f.capture);
    const { candidate } = (await f.send({ action: "read" })).data.card;
    const { artifactId, revisionId, contentHash } = candidate;
    assert.equal((await f.send({ action, artifactId, revisionId, contentHash })).status, 200);
    assert.equal((await f.entries.readCurrentEntry("tenant-a", artifactId))?.data.lifecycle, "archived");
    assert.equal(f.sql.rows("SELECT proposal FROM memory_proposals")[0]?.proposal, null);
    assert.equal((await f.send({ ...f.capture, operationId: "new-proposal" })).status, action === "not-now" ? 200 : 409);
  }
});

test("a real intervening vault revision invalidates an otherwise genuine keep decision", async t => {
  const f = fixture(t);
  const { candidate } = (await f.send(f.capture)).data.card;
  const { artifactId, revisionId, contentHash } = candidate;
  const data = { ...candidate.data, statement: "A newer proposal." };
  const advanced = await f.entries.publishEntry({ ...candidate, data, contentHash: await hashValue(data) },
    () => "2026-12-01T00:00:00Z", revisionId);
  assert.equal((await f.send({ action: "keep", artifactId, revisionId, contentHash })).status, 409);
  assert.equal((await f.entries.readCurrentEntry("tenant-a", artifactId))?.revisionId, advanced.ref.revisionId);
  const another = (await f.send({ ...f.capture, operationId: "new" })).data.card.candidate;
  assert.equal((await f.send({ action: "keep", operationId: "new", artifactId: another.artifactId,
    revisionId: another.revisionId, contentHash: another.contentHash })).status, 200);
  const saved = await f.entries.readCurrentEntry("tenant-a", another.artifactId);
  assert.equal(saved?.data.statement, another.data.statement);
  assert.equal(saved?.data.lifecycle, "confirmed");
  assert.equal(saved?.state, "complete");
});

test("a user can close interrupted generation without rerunning the model or publishing a late result", async t => {
  let begin!: () => void, finish!: () => void;
  const started = new Promise<void>(resolve => { begin = resolve; }), resume = new Promise<void>(resolve => { finish = resolve; });
  const f = fixture(t, async () => { begin(); await resume; });
  const pending = f.send(f.capture);
  await started;
  try {
    assert.equal((await f.send(f.capture)).status, 409);
    assert.equal((await f.send({ action: "cancel-generation" })).data.state, "cancelled");
  } finally { finish(); }
  assert.equal((await pending).data.state, "cancelled");
  assert.equal((await f.send(f.capture)).data.state, "cancelled");
  assert.equal(f.count(), 1);
  assert.equal((await f.entries.listCurrentEntries("tenant-a")).length, 0);
});

test("a model response arriving at expiry is discarded before vault publication", async t => {
  const expiresAt = "2026-12-01T10:00:01Z";
  let now = "2026-12-01T10:00:00Z";
  const f = fixture(t, async () => { now = expiresAt; }, { now: () => now, expiresAt });
  assert.equal((await f.send(f.capture)).data.state, "expired");
  assert.equal((await f.send({ action: "read" })).status, 409);
  assert.deepEqual(await f.entries.listCurrentEntries("tenant-a"), []);
  assert.equal(f.sql.rows("SELECT proposal FROM memory_proposals")[0]?.proposal, null);
});

test("an existing card that expires during its readback is withheld", async t => {
  const expiresAt = "2026-12-01T10:00:01Z";
  let now = "2026-12-01T10:00:00Z";
  const f = fixture(t, undefined, { now: () => now, expiresAt });
  assert.equal((await f.send(f.capture)).status, 200);
  const read = f.entries.readCurrentEntry.bind(f.entries);
  f.entries.readCurrentEntry = async (...args) => { now = expiresAt; return read(...args); };
  const result = await f.send({ action: "read" });
  assert.equal(result.status, 409);
  assert.equal(result.data.state, "expired");
  assert.equal(result.data.card, undefined);
});

test("duplicate pending episodes coalesce before model dispatch and each owner's queue is bounded", async t => {
  const f = fixture(t);
  const [a, b] = await Promise.all([f.send(f.capture), f.send({ ...f.capture, operationId: "alias" })]);
  assert.equal(f.count(), 1);
  assert.ok(a.status === 200 || b.status === 200);
  const [left, right] = await Promise.all([f.send({ ...f.capture, operationId: "raced", turnRevision: "left" }),
    f.send({ ...f.capture, operationId: "raced", turnRevision: "right" })]);
  assert.deepEqual([left.status, right.status].sort(), [200, 409]);
  for (let i = 2; i < MAX_PENDING_PROPOSALS; i++)
    assert.equal((await f.send({ ...f.capture, operationId: "op-" + i, turnRevision: "turn-" + i })).status, 200);
  assert.equal((await f.send({ ...f.capture, operationId: "excess", turnRevision: "excess" })).data.state, "pending-limit");
  assert.equal(f.count(), MAX_PENDING_PROPOSALS);
});

test("a repeated decision recovers the same published revision after losing the journal completion", async t => {
  const f = fixture(t);
  const { artifactId, revisionId, contentHash } = (await f.send(f.capture)).data.card.candidate;
  const decide = { action: "keep", requestId: "stable", artifactId, revisionId, contentHash };
  const run = f.sql.run;
  f.sql.run = (query, ...params) => {
    if (query.includes("SET phase=?,result=")) { f.sql.run = run; throw new Error("injected journal interruption"); }
    run(query, ...params);
  };
  assert.equal((await f.send(decide)).status, 503);
  const saved = await f.entries.readCurrentEntry("tenant-a", artifactId);
  assert.equal(saved?.data.lifecycle, "confirmed");
  assert.equal((await f.send(decide)).data.ref.revisionId, saved?.revisionId);
});

test("a head race after decision reservation releases the episode and its pending slot", async t => {
  const f = fixture(t);
  const { candidate } = (await f.send(f.capture)).data.card;
  const publish = f.entries.publishEntry.bind(f.entries);
  f.entries.publishEntry = async (draft, now, expected) => {
    f.entries.publishEntry = publish;
    const data = { ...candidate.data, statement: "Concurrent revision." };
    await publish({ ...candidate, data, contentHash: await hashValue(data) }, now, candidate.revisionId);
    return publish(draft, now, expected);
  };
  const { artifactId, revisionId, contentHash } = candidate;
  const decision = { action: "keep", artifactId, revisionId, contentHash };
  assert.equal((await f.send(decision)).status, 409);
  assert.equal((await f.send(decision)).status, 409);
  assert.equal(f.sql.rows("SELECT phase FROM memory_proposals")[0]?.phase, "stale");
  assert.equal((await f.send({ ...f.capture, operationId: "replacement" })).status, 200);
});

test("a superseded prepared proposal closes after interrupted initial publication", async t => {
  const f = fixture(t), run = f.sql.run;
  f.sql.run = (query, ...params) => {
    if (query.includes("SET phase='pending'")) { f.sql.run = run; throw new Error("injected initial interruption"); }
    run(query, ...params);
  };
  assert.equal((await f.send(f.capture)).status, 503);
  const [head] = await f.entries.listCurrentEntries("tenant-a");
  const data = { ...head!.data, statement: "Newer draft." };
  await f.entries.publishEntry({ ...head!, data, contentHash: await hashValue(data) }, () => head!.observedAt, head!.revisionId);
  assert.equal((await f.send({ action: "read" })).status, 409);
  assert.equal(f.sql.rows("SELECT phase FROM memory_proposals")[0]?.phase, "stale");
  assert.equal((await f.send({ ...f.capture, operationId: "replacement" })).status, 200);
});
