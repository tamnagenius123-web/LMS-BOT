import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { EpisodicMemoryStore, EPISODE_RETENTION_MS, MAX_EPISODES } from "../packages/vault/src/learner-memory/episodes.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { hashValue } from "../packages/core/src/collection.js";

const owner = { tenantId: "tenant-a", userId: "learner-a" }, scope = { kind: "user" } as const;
const start = Date.parse("2026-11-01T00:00:00Z");
function fixture(t: TestContext) {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const objects = new MemoryObjectStore();
  let clock = start;
  const open = () => new EpisodicMemoryStore(sql, objects, () => clock);
  const store = open();
  const turn = (rev: string) => ({ ...owner, episode: { tenantId: owner.tenantId, sessionId: "s1", turnRevision: rev }, scope,
    source: "conversation" as const, permission: "permitted" as const, text: "연습 문제를 함께 풀어요.", recordedAt: new Date(clock).toISOString(),
    pinned: false, evidence: { tenantId: owner.tenantId, artifactId: "event-1", revisionId: rev, anchor: { kind: "body" as const } },
    entryKind: "preference" as const });
  return { sql, objects, store, open, turn, advance: (n: number) => { clock += n; } };
}

test("permitted episode text remains searchable only for the owner and exact scope, with a separate proposal signal", async t => {
  const f = fixture(t), first = f.turn("r1"), notebook = { kind: "notebook" as const, notebookId: "n" };
  assert.equal(await f.store.capture(owner, first), "retained");
  assert.equal(await f.store.capture(owner, first), "retained");
  await f.store.capture(owner, { ...f.turn("r2"), scope: notebook });
  const results = await f.store.search(owner, scope, "연습", 5);
  assert.equal(results.length, 1);
  assert.equal(results[0]?.corpus, "episode");
  assert.deepEqual(results[0]?.ref, first.episode);
  assert.equal(results[0]?.text, first.text);
  assert.equal((await f.store.readEpisode(owner, "s1", "r1"))?.summary, first.text);
  assert.equal((await f.store.search({ ...owner, userId: "other" }, scope, "연습", 5)).length, 0);
  assert.equal((await f.store.search({ ...owner, tenantId: "other" }, scope, "연습", 5)).length, 0);
  assert.deepEqual((await f.store.search(owner, notebook, "연습", 5)).map(e => e.ref.turnRevision), ["r2"]);
  await assert.rejects(f.store.capture(owner, { ...first, text: "different immutable turn" }));
  await assert.rejects(f.store.search(owner, scope, "연습", 1000));
});

test("foreign, unpermitted, credential-bearing and oversize turns never enter the SQLite text index", async t => {
  const f = fixture(t), first = f.turn("r1");
  for (const override of [{ userId: "other" }, { permission: "refused" }, { source: "credential" }, { text: "password=fixture-value" },
    { text: "Authorization: Bearer fixture-value" }, { password: "synthetic" }, { text: "x".repeat(5000) },
    { evidence: { ...first.evidence, tenantId: "foreign" } }])
    await assert.rejects(f.store.capture(owner, { ...first, ...override }));
  assert.deepEqual(f.sql.rows("SELECT text FROM learner_episode_fts"), []);
});

test("expiry prunes original FTS rows and explicit erasure persists across database restoration", async t => {
  const f = fixture(t), first = f.turn("r1"), kept = { ...f.turn("r2"), pinned: true };
  await f.store.capture(owner, first);
  await f.store.capture(owner, kept);
  f.advance(EPISODE_RETENTION_MS);
  assert.deepEqual((await f.store.search(owner, scope, "연습", 5)).map(e => e.ref.turnRevision), ["r2"]);
  assert.equal(await f.store.readEpisode(owner, "s1", "r1"), null);
  assert.equal(f.sql.rows("SELECT text FROM learner_episode_fts").length, 1);
  const fresh = nodeSqlitePort();
  t.after(fresh.close);
  const restored = new EpisodicMemoryStore(fresh.sql, f.objects, () => start + EPISODE_RETENTION_MS);
  await restored.capture(owner, kept);
  assert.equal(await f.store.erase(owner, "s1", "r2"), true);
  assert.equal(await f.store.eraseEpisodeByKey(owner, await hashValue(["s1", "r2"])), true);
  assert.equal(await restored.readEpisode(owner, "s1", "r2"), null);
  assert.deepEqual(await restored.search(owner, scope, "연습", 5), []);
  assert.equal(fresh.sql.rows("SELECT text FROM learner_episode_fts").length, 0);
  assert.equal(await restored.capture(owner, kept), "unavailable");
  assert.equal(await f.store.erase({ ...owner, userId: "other" }, "s1", "r2"), false);
});

test("the 10,000-turn boundary prunes the oldest unpinned row inside one owner's transaction", async t => {
  const f = fixture(t);
  await f.store.capture(owner, f.turn("oldest"));
  const other = { ...owner, userId: "another" };
  await f.store.capture(other, { ...f.turn("oldest"), ...other });
  f.sql.run(`WITH RECURSIVE nums(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM nums WHERE n<?)
    INSERT INTO learner_episodes(tenant,actor,ek,session,turn,scope,scope_json,recorded,pinned,evidence,entry_kind,digest)
    SELECT ?,?,printf('seed-%d',n),'s','t','user','{}',?,0,'{}',NULL,'seed' FROM nums`, MAX_EPISODES - 1, owner.tenantId, owner.userId, start + 1);
  f.advance(2);
  await f.store.capture(owner, f.turn("newest"));
  assert.deepEqual((await f.store.search(owner, scope, "연습", 5)).map(e => e.ref.turnRevision), ["newest"]);
  assert.equal((await f.store.search(other, scope, "연습", 5)).length, 1);
  assert.equal(f.sql.rows("SELECT COUNT(*) AS n FROM learner_episodes WHERE tenant=? AND actor=?", owner.tenantId, owner.userId)[0]?.n, MAX_EPISODES);
});

test("a concurrent durable erasure after enumeration blocks disclosure from an older database", async t => {
  const f = fixture(t), record = f.turn("r1"), snapshot = nodeSqlitePort();
  t.after(snapshot.close);
  const older = new EpisodicMemoryStore(snapshot.sql, f.objects, () => start);
  await f.store.capture(owner, record);
  await older.capture(owner, record);
  const list = f.objects.list.bind(f.objects);
  f.objects.list = async prefix => {
    const ids = await list(prefix);
    f.objects.list = list;
    await f.store.erase(owner, "s1", "r1");
    return ids;
  };
  assert.deepEqual(await older.search(owner, scope, "연습", 4), []);
  assert.equal(snapshot.sql.rows("SELECT text FROM learner_episode_fts").length, 0);
});
