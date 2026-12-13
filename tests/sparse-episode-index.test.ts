import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { assertSparseBlock } from "../packages/contracts/src/sparse-retrieval.js";
import { EpisodicMemoryStore, EPISODE_RETENTION_MS } from "../packages/vault/src/learner-memory/episodes.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

const firstDay = Date.parse("2026-11-01T00:00:00Z");
const owner = { tenantId: "partition", userId: "student" }, scope = { kind: "course", courseKey: "course" } as const;
function fixture(t: TestContext) {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const objects = new MemoryObjectStore();
  let now = firstDay;
  const episodes = new EpisodicMemoryStore(sql, objects, () => now);
  const turn = (session: string, revision: string, text: string) => ({ ...owner, scope, permission: "permitted", source: "conversation",
    recordedAt: new Date(now).toISOString(), pinned: false, text, episode: { tenantId: owner.tenantId, sessionId: session, turnRevision: revision },
    evidence: { tenantId: owner.tenantId, artifactId: "evidence", revisionId: revision, anchor: { kind: "body" } }, entryKind: null });
  return { sql, objects, episodes, turn, advance: (duration: number) => { now += duration; } };
}

test("incremental block candidates include a distant lexical match or exact linked entity without hydrating source bodies", async t => {
  const f = fixture(t);
  await f.episodes.capture(owner, { ...f.turn("old", "o1", "연습 설명 old leaf"), entityIds: ["concept-map-17"] });
  await f.episodes.capture(owner, f.turn("old", "o2", "관련된 두 번째 기록"));
  f.advance(7 * 86400_000);
  for (let i = 0; i < 15; i++) await f.episodes.capture(owner, f.turn("recent" + i, "r", "연습 recent material"));
  await f.episodes.capture(owner, { ...f.turn("elsewhere", "r", "연습 wrong class"), scope: { kind: "course", courseKey: "another" } });
  const rows = f.sql.rows.bind(f.sql);
  f.sql.rows = (statement, ...args) => {
    assert.doesNotMatch(statement, /SELECT[^;]*\bf\.text\b/i, "descriptor discovery must use the index");
    return rows(statement, ...args);
  };
  const candidates = await f.episodes.discoverBlocks(owner, scope, "연습", 3);
  assert.equal(candidates.length, 3);
  assert.ok(candidates.some(b => b.leaves.some(l => l.kind === "episode" && l.ref.sessionId === "old")));
  const entity = await f.episodes.discoverBlocks(owner, scope, "concept-map-17", 3);
  assert.equal(entity.length, 1);
  const [block] = entity;
  assertSparseBlock(block!);
  assert.equal(block!.provenance.state, "derived");
  assert.deepEqual(block!.entityIds, ["concept-map-17"]);
  assert.equal(block!.leaves.length, 2);
  assert.deepEqual(await f.episodes.discoverBlocks({ ...owner, userId: "other" }, scope, "연습", 3), []);
  assert.deepEqual(await f.episodes.discoverBlocks({ ...owner, tenantId: "other" }, scope, "연습", 3), []);
});

test("erase and retention remove sparse hints and pins, including after reopening an older SQLite snapshot", async t => {
  const f = fixture(t), first = f.turn("one", "a", "obsoletekey first"), second = f.turn("one", "b", "stillcurrent second");
  await f.episodes.capture(owner, first); await f.episodes.capture(owner, second);
  const original = (await f.episodes.discoverBlocks(owner, scope, "stillcurrent", 2))[0]!;
  const older = nodeSqlitePort(); t.after(older.close);
  const restored = new EpisodicMemoryStore(older.sql, f.objects, () => firstDay);
  await restored.capture(owner, first); await restored.capture(owner, second);
  await f.episodes.erase(owner, "one", "a");
  for (const store of [f.episodes, restored]) {
    const [updated] = await store.discoverBlocks(owner, scope, "stillcurrent", 2);
    assert.equal(updated!.blockRef.artifactId, original.blockRef.artifactId);
    assert.notEqual(updated!.blockRef.revisionId, original.blockRef.revisionId);
    assert.ok(updated!.deletionGeneration > original.deletionGeneration);
    assert.equal(updated!.leaves.length, 1);
    assert.ok(!updated!.synopsis.includes("obsoletekey"));
    assert.deepEqual(await store.discoverBlocks(owner, scope, "obsoletekey", 2), []);
  }
  f.advance(EPISODE_RETENTION_MS);
  assert.deepEqual(await f.episodes.discoverBlocks(owner, scope, "stillcurrent", 2), []);
});

test("legacy committed turns are indexed once in bounded session blocks and a failed index write rolls back capture", async t => {
  const f = fixture(t);
  for (let i = 0; i < 19; i++) await f.episodes.capture(owner, f.turn("one", "r" + i, "common retained leaf"));
  f.sql.run("DELETE FROM sparse_episode_members");
  f.sql.run("DELETE FROM sparse_episode_migrations");
  const open = () => new EpisodicMemoryStore(f.sql, f.objects, () => firstDay);
  const upgraded = open();
  const blocks = await upgraded.discoverBlocks(owner, scope, "common", 12);
  assert.deepEqual(blocks.map(b => b.leaves.length).sort((a, b) => a - b), [3, 8, 8]);
  assert.ok(blocks.every(b => b.estimatedTokens >= JSON.stringify(b).length));
  assert.deepEqual((await open().discoverBlocks(owner, scope, "common", 12)).map(b => b.blockRef), blocks.map(b => b.blockRef));
  const run = f.sql.run.bind(f.sql);
  f.sql.run = (statement, ...args) => {
    if (statement.includes("INSERT INTO sparse_episode_members")) throw new Error("synthetic index failure");
    run(statement, ...args);
  };
  await assert.rejects(upgraded.capture(owner, f.turn("failed", "r", "uncommitted searchword")), /index failure/);
  f.sql.run = run;
  assert.deepEqual(await upgraded.search(owner, scope, "searchword", 4), []);
  assert.equal(await upgraded.capture(owner, f.turn("failed", "r", "uncommitted searchword")), "retained");
  assert.equal((await upgraded.discoverBlocks(owner, scope, "searchword", 4)).length, 1);
});

test("a stale restored index membership cannot authorize another learner's committed leaf", async t => {
  const f = fixture(t);
  await f.episodes.capture(owner, f.turn("only", "first", "privatehint"));
  f.sql.run("UPDATE sparse_episode_members SET actor=? WHERE tenant=? AND actor=?", "other", owner.tenantId, owner.userId);
  assert.deepEqual(await f.episodes.discoverBlocks({ ...owner, userId: "other" }, scope, "privatehint", 4), []);
});
