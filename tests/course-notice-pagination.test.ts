import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { refKey, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import { collectRound, hashValue } from "../packages/core/src/collection.js";
import { collectionNamespace, PersistentCollectionStore } from "../packages/vault/src/collection-store.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import gateway from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

async function fixture(t: TestContext) {
  const db = nodeSqlitePort(); t.after(db.close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault), audit = new SqliteAudit(db.sql);
  const owner = { tenantId: "ssu", userId: "pagination-student" }, term = "2026-2", stamp = "2026-11-30T00:00:00Z";
  const courseKey = courseKeyOf(term, "CS", "01"), timetable = new TimetableStore(vault, { now: () => stamp, release: "fixture" });
  let sourceId = "canvas/course", actor = owner;
  const enroll = async (nextSource = sourceId) => {
    sourceId = nextSource;
    await timetable.sync({ ...actor, syncId: crypto.randomUUID(), term,
      capture: { sourceLocator: "fixture:timetable", records: [{ courseCode: "CS", section: "01", title: "과목", meetings: [] }] },
      mappings: [{ term, courseCode: "CS", section: "01", service: "canvas", sourceId }] });
  };
  await enroll();
  const env = { VAULT: bucket, AUDIT: audit, STUDENT_OVERVIEW: timetableOverviewPort(timetable, term),
    APP_SESSIONS: { readSession: async () => ({ ...actor, studentMemoryVerified: true as const,
      enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }) } };
  const ref = (id: string, source = sourceId, revisionId = "r1") => ({ tenantId: owner.tenantId,
    artifactId: `raw/${encodeURIComponent(source)}/${encodeURIComponent(id)}`, revisionId });
  const seed = async (id: string, options: { source?: string; kind?: RawItem["kind"]; revision?: string; peer?: boolean } = {}) => {
    const source = options.source ?? sourceId, pin = ref(id, source, options.revision);
    const data: RawItem = { tenantId: owner.tenantId, courseKey: source === sourceId ? courseKey : courseKeyOf(term, "OTHER", "01"),
      sourceId: source, itemId: id, kind: options.kind ?? "notice", modifiedAt: stamp, title: "공지 " + id,
      body: "원문 전체 " + id + "\n" + "합성 내용 ".repeat(100), sourceLocator: "https://lms.fixture.invalid/notice", attachments: [], bodyFetched: true };
    const artifact: Artifact<RawItem> = { ...pin, schemaVersion: "1", kind: "RawItem", state: "complete", courseKey: data.courseKey,
      contentHash: await hashValue(data), data, observedAt: stamp,
      producer: { pluginId: "lms-watch", version: "1", release: "fixture", runId: "test" }, inputRefs: [], evidenceRefs: [],
      provenance: { state: "original", sourceLocator: data.sourceLocator } };
    const previous = await vault.headRevision(owner.tenantId, artifact.artifactId);
    await vault.putArtifact(artifact); await vault.commitHead(artifact, previous);
    await originals.observe(options.peer ? { ...owner, userId: "peer" } : owner, artifact, async () => true);
    return { artifactId: pin.artifactId, revisionId: pin.revisionId, title: data.title, body: data.body };
  };
  const send = async (input: object) => {
    const response = await gateway.fetch(new Request("https://fixture.invalid/api/student/course-notices", {
      method: "POST", headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "p".repeat(43) },
      body: JSON.stringify({ requestId: crypto.randomUUID(), courseKey, ...input }),
    }), env);
    return { status: response.status, data: await response.json() };
  };
  const collect = async (ids: string[], kind: RawItem["kind"] = "notice", observed = true) => {
    const target = { tenantId: owner.tenantId, courseKey, sourceId, service: "canvas" as const };
    const items: RawItem[] = ids.map(itemId => ({ ...target, itemId, kind, modifiedAt: stamp, title: "새 공지 " + itemId,
      body: "새 원문 전체 " + itemId + "\n" + "합성 본문 ".repeat(100), bodyFetched: true,
      sourceLocator: "https://lms.fixture.invalid/notice", attachments: [] }));
    const result = await collectRound({ tenantId: owner.tenantId, roundId: crypto.randomUUID(), day: "2026-11-30",
      targetCourses: [target] }, {
      store: new PersistentCollectionStore(objects, owner, [target], { requestLimit: 100, current: async () => true }),
      source: { list: async () => ({ items, nextCursor: null }), body: async (_target, header) => items.find(item => item.itemId === header.itemId)! },
      artifactNamespace: await collectionNamespace(owner), now: () => stamp, release: "fixture",
      observedOriginal: async artifact => { if (observed) await originals.observe(owner, artifact, async () => true); },
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 1 },
    });
    assert.equal(result.data.status, "collected");
    return { refs: result.data.results[0]!.snapshot.artifactRefs, items };
  };
  return { bucket, objects, vault, originals, owner, courseKey, ref, seed, collect, send, enroll,
    switchOwner: () => { actor = { ...owner, userId: "other-student" }; } };
}

test("actual student collection pages precede legacy grants and replace duplicate old items", async t => {
  const f = await fixture(t);
  const stale = await f.seed("shared-item"), legacy = await f.seed("legacy-only");
  const collected = await f.collect(["shared-item", "new-item"]);
  const first = await f.send({ action: "list" });
  assert.equal(first.status, 200);
  assert.deepEqual(first.data.notices.map((row: { artifactId: string }) => row.artifactId).sort(),
    collected.refs.map(ref => ref.artifactId).sort());
  assert.ok(first.data.cursor, "the completed owner page retains the legacy start");
  const second = await f.send({ action: "list", cursor: first.data.cursor });
  assert.equal(second.status, 200);
  assert.deepEqual(second.data, { notices: [{ artifactId: legacy.artifactId, revisionId: legacy.revisionId, title: legacy.title }], cursor: null });
  assert.ok(![...first.data.notices, ...second.data.notices].some(row => row.artifactId === stale.artifactId));
  for (const ref of collected.refs) {
    const response = await f.send({ action: "read", artifactId: ref.artifactId, revisionId: ref.revisionId });
    assert.equal(response.status, 200);
    assert.equal(response.data.body, collected.items.find(item => ref.artifactId.endsWith("/" + encodeURIComponent(item.itemId)))!.body);
  }
});

for (const ownedCount of [6, 8]) test(`the owner to legacy transition shares the four-page budget (${ownedCount} owned rows)`, async t => {
  const f = await fixture(t);
  await f.collect(Array.from({ length: ownedCount }, (_, i) => "assignment-" + i), "assignment");
  for (let i = 0; i < 4; i++) await f.seed("assignment-" + i, { kind: "assignment" });
  const wanted = await f.seed("z-legacy-notice");
  const list = f.bucket.list.bind(f.bucket); let calls = 0;
  f.bucket.list = async options => { calls++; return list(options); };
  const first = await f.send({ action: "list" });
  assert.equal(first.status, 200); assert.deepEqual(first.data.notices, []);
  assert.ok(first.data.cursor); assert.equal(calls, 4);
  calls = 0;
  const second = await f.send({ action: "list", cursor: first.data.cursor });
  assert.equal(second.status, 200);
  assert.deepEqual(second.data, { notices: [{ artifactId: wanted.artifactId, revisionId: wanted.revisionId, title: wanted.title }], cursor: null });
  assert.ok(calls <= 4);
});

test("an ungranted current owner item cannot fall back to its older legacy body", async t => {
  const f = await fixture(t);
  await f.seed("shared-item");
  await f.collect(["shared-item"], "notice", false);
  const response = await f.send({ action: "list" });
  assert.equal(response.status, 200);
  assert.deepEqual(response.data, { notices: [], cursor: null });
});

test("many observations from other sources cannot hide the first course notice page or duplicate later pages", async t => {
  const f = await fixture(t), wanted = [];
  let lastOtherHash = "";
  for (let i = 0; i < 64; i++) {
    const id = "other-" + i, source = "different/course";
    lastOtherHash = [lastOtherHash, await hashValue(refKey(f.ref(id, source)))].sort().at(-1)!;
    await f.seed(id, { source });
  }
  // Put every desired grant after the other course in the old owner's hashed catalog.
  for (let i = 0; wanted.length < 6; i++) {
    assert.ok(i < 10000);
    const id = "wanted-" + i;
    if (await hashValue(refKey(f.ref(id))) > lastOtherHash) wanted.push(await f.seed(id));
  }
  let writes = 0;
  const put = f.bucket.put.bind(f.bucket);
  f.bucket.put = async (...args) => { writes++; return put(...args); };
  const all: { artifactId: string; revisionId: string; title: string }[] = [];
  let cursor: string | null = null, pages = 0;
  do {
    const result = await f.send({ action: "list", ...(cursor && { cursor }) });
    assert.equal(result.status, 200);
    assert.ok(result.data.notices.length > 0, "another source must not consume this course's page");
    all.push(...result.data.notices); cursor = result.data.cursor;
    assert.ok(++pages <= 6, "course traversal stays bounded by its own notices");
  } while (cursor);
  assert.equal(new Set(all.map(row => row.artifactId)).size, wanted.length);
  assert.deepEqual(all.map(row => row.artifactId).sort(), wanted.map(row => row.artifactId).sort());
  for (const row of all) {
    const response = await f.send({ action: "read", artifactId: row.artifactId, revisionId: row.revisionId });
    assert.equal(response.status, 200);
    assert.equal(response.data.body, wanted.find(w => w.artifactId === row.artifactId)!.body);
  }
  assert.equal(writes, 0, "existing personal observations need no new index or migration writes");
});

test("filtered source pages preserve a bounded continuation rather than scanning the whole source", async t => {
  const f = await fixture(t);
  for (let i = 0; i < 8; i++) await f.seed("assignment-" + i, { kind: "assignment" });
  const wanted = await f.seed("z-notice");
  const list = f.bucket.list.bind(f.bucket); let calls = 0;
  f.bucket.list = async options => { calls++; return list(options); };
  const first = await f.send({ action: "list" });
  assert.equal(first.status, 200); assert.deepEqual(first.data.notices, []);
  assert.ok(first.data.cursor); assert.equal(calls, 4, "at most four raw source pages per request");
  const second = await f.send({ action: "list", cursor: first.data.cursor });
  assert.equal(second.status, 200);
  assert.deepEqual(second.data.notices, [{ artifactId: wanted.artifactId, revisionId: wanted.revisionId, title: wanted.title }]);
  assert.equal(second.data.cursor, null);
});

test("continuations are tied to the current owner and course binding", async t => {
  const f = await fixture(t);
  for (let i = 0; i < 4; i++) await f.seed("notice-" + i);
  const first = await f.send({ action: "list" });
  assert.equal(first.status, 200); assert.ok(first.data.cursor);
  assert.equal((await f.send({ action: "list", cursor: "not-a-course-cursor" })).status, 400);
  await f.enroll("replacement/source");
  assert.equal((await f.send({ action: "list", cursor: first.data.cursor })).status, 409);
  await f.enroll("canvas/course"); f.switchOwner(); await f.enroll();
  assert.equal((await f.send({ action: "list", cursor: first.data.cursor })).status, 409);
});

test("old revisions neither consume course pages nor require historical body reads", async t => {
  const f = await fixture(t);
  let current;
  for (let i = 1; i <= 20; i++) current = await f.seed("revised", { revision: "r" + i });
  assert.ok(current);
  const bodyPrefix = `obj/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent(current.artifactId)}/`;
  const get = f.bucket.get.bind(f.bucket), bodies: string[] = [];
  f.bucket.get = async key => { if (key.startsWith(bodyPrefix)) bodies.push(key); return get(key); };
  const page = await f.send({ action: "list" });
  assert.equal(page.status, 200);
  assert.deepEqual(page.data, { notices: [{ artifactId: current.artifactId, revisionId: "r20", title: current.title }], cursor: null });
  assert.ok(bodies.length > 0); assert.ok(bodies.every(key => key.endsWith("/r20")));
  bodies.length = 0;
  assert.equal((await f.send({ action: "read", artifactId: current.artifactId, revisionId: "r1" })).status, 404);
  assert.deepEqual(bodies, [], "an old direct pin is rejected before reading historical body bytes");
});

test("bounded head listing rejects invalid limits and unavailable paging without an all-head fallback", async t => {
  const f = await fixture(t), listPage = f.objects.listPage!;
  let calls = 0, fullScans = 0;
  f.objects.listPage = async (...args) => { calls++; return listPage(...args); };
  for (const limit of [0, -1, 1.5, 21, NaN, Infinity])
    await assert.rejects(f.vault.listHeadRefsPage(f.owner.tenantId, "raw/", undefined, limit), /bounded head listing/);
  assert.equal(calls, 0);
  f.objects.list = async () => { fullScans++; return []; };
  delete f.objects.listPage;
  await assert.rejects(f.vault.listHeadRefsPage(f.owner.tenantId, "raw/"), /bounded head listing/);
  assert.equal(fullScans, 0);
});

test("a malformed head page cannot widen its encoded prefix or repeat a continuation", async t => {
  const f = await fixture(t);
  for (const keys of [["head/other-tenant/raw%2Fcourse%2Fnotice"], ["head/ssu/raw%2fcourse%2fnotice"]]) {
    f.objects.listPage = async () => ({ keys, cursor: null });
    await assert.rejects(f.vault.listHeadRefsPage(f.owner.tenantId, "raw/course/"), /invalid head page/);
  }
  f.objects.listPage = async (_prefix, cursor) => ({ keys: [], cursor: cursor! });
  await assert.rejects(f.vault.listHeadRefsPage(f.owner.tenantId, "raw/course/", "same"), /invalid head page/);
});
