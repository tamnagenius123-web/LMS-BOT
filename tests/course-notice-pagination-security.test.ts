import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import { hashValue } from "../packages/core/src/collection.js";
import { collectionNamespace } from "../packages/vault/src/collection-store.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import gateway from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

async function fixture(t: TestContext) {
  const db = nodeSqlitePort(); t.after(db.close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const access = new ObservedNotebookOriginals(objects, vault), stamp = "2026-11-30T00:00:00Z";
  const owner = { tenantId: "app:" + "a".repeat(32), userId: "reader" }, peer = { ...owner, userId: "peer" };
  const sourceId = "canvas/A/B% (01)", term = "2026-2", code = "A/1 (notice)%";
  const courseKey = courseKeyOf(term, code, "01"), otherCourse = courseKeyOf(term, code, "02");
  const timetable = new TimetableStore(vault, { now: () => stamp, release: "synthetic" });
  const enroll = (principal = owner, boundSource = sourceId) => timetable.sync({ ...principal,
    syncId: crypto.randomUUID(), term, capture: { sourceLocator: "fixture:course", records: ["01", "02"].map(section =>
      ({ courseCode: code, section, title: "같은 이름의 과목", meetings: [] })) },
    mappings: ["01", "02"].map(section => ({ term, courseCode: code, section, service: "canvas" as const,
      sourceId: section === "01" ? boundSource : "other-source" })) });
  await enroll(); await enroll(peer);
  const state = { actor: owner, revoked: false };
  const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), STUDENT_OVERVIEW: timetableOverviewPort(timetable, term),
    APP_SESSIONS: { async readSession() { return { ...state.actor, studentMemoryVerified: true,
      enabledCapabilities: ["read-source"], revokedAt: state.revoked ? stamp : null, expiresAt: "2099-01-01T00:00:00Z" }; } } };
  async function seed(id: string, source = sourceId, principal = owner, revisionId = "r1", namespaced = false) {
    const data: RawItem = { tenantId: principal.tenantId, sourceId: source, courseKey, itemId: id,
      kind: "notice", title: "합성 공지 " + id + (revisionId === "r1" ? "" : " " + revisionId), body: "본문 " + id, bodyFetched: true,
      modifiedAt: stamp, sourceLocator: "fixture:original", attachments: [] };
    const artifact: Artifact<RawItem> = { schemaVersion: "1", tenantId: principal.tenantId,
      artifactId: `${namespaced ? await collectionNamespace(principal) + "/" : ""}raw/${encodeURIComponent(source)}/${encodeURIComponent(id)}`, revisionId,
      kind: "RawItem", state: "complete", courseKey, contentHash: await hashValue(data), observedAt: stamp,
      producer: { pluginId: "lms-watch", version: "1", runId: "fixture", release: "fixture" },
      provenance: { state: "original", sourceLocator: data.sourceLocator }, inputRefs: [], evidenceRefs: [], data };
    const previous = await vault.headRevision(principal.tenantId, artifact.artifactId);
    await vault.putArtifact(artifact); await vault.commitHead(artifact, previous);
    await access.observe(principal, artifact, async () => true);
    return { artifactId: artifact.artifactId, revisionId: artifact.revisionId, title: data.title };
  }
  const send = (intent: object = {}) => gateway.fetch(new Request("https://notice-page.invalid/api/student/course-notices", {
    method: "POST", headers: { origin: "https://notice-page.invalid", cookie: "__Host-lms-session=" + "p".repeat(43) },
    body: JSON.stringify({ requestId: crypto.randomUUID(), action: "list", courseKey, ...intent }) }), env);
  return { bucket, owner, peer, sourceId, courseKey, otherCourse, state, seed, send, enroll };
}

test("source-scoped notice pagination separates slash, percent and prefix-lookalike source IDs without hydrating them", async t => {
  const f = await fixture(t);
  const wanted = await f.seed("wanted(1)");
  const others = await Promise.all([f.sourceId + "child", "canvas%2FA/B% (01)", f.sourceId + "/child"]
    .map((source, index) => f.seed("other-" + index, source)));
  await f.seed("foreign", f.sourceId, { ...f.owner, tenantId: "synthetic-school-other" });
  const read = f.bucket.get.bind(f.bucket), forbidden = others.map(ref =>
    `obj/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent(ref.artifactId)}/`);
  let unrelatedReads = 0;
  f.bucket.get = async key => { if (forbidden.some(prefix => key.startsWith(prefix))) unrelatedReads++; return read(key); };
  const response = await f.send(); assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { notices: [wanted], cursor: null });
  assert.equal(unrelatedReads, 0);
});

test("a notice replaced after its listed head was captured cannot become a false empty final page", async t => {
  const f = await fixture(t), before = await f.seed("changing");
  const headKey = `head/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent(before.artifactId)}`;
  const get = f.bucket.get.bind(f.bucket), list = f.bucket.list.bind(f.bucket);
  let armed = false, changed = false;
  f.bucket.list = async options => {
    const page = await list(options);
    if (options?.prefix?.startsWith("head/") && !changed) armed = true;
    return page;
  };
  f.bucket.get = async key => {
    const captured = await get(key);
    if (armed && key === headKey) {
      armed = false; changed = true;
      await f.seed("changing", f.sourceId, f.owner, "r2");
    }
    return captured;
  };
  const raced = await f.send(), racedBody = await raced.json();
  assert.equal(changed, true);
  const retried = await f.send(); assert.equal(retried.status, 200);
  assert.deepEqual((await retried.json()).notices.map((notice: { revisionId: string }) => notice.revisionId), ["r2"]);
  assert.equal(raced.status, 409);
  assert.deepEqual(racedBody, {});
});

test("notice continuation cannot be reused for another course, owner or replacement collection binding", async t => {
  const f = await fixture(t);
  for (let i = 0; i < 3; i++) await f.seed("page-" + i);
  const first = await f.send(); assert.equal(first.status, 200);
  const { cursor } = await first.json(); assert.equal(typeof cursor, "string");
  const refused = async (intent: object) => {
    const response = await f.send({ cursor, ...intent });
    assert.equal(response.status, 409); assert.deepEqual(await response.json(), {});
  };
  await refused({ courseKey: f.otherCourse });
  f.state.actor = f.peer; await refused({}); f.state.actor = f.owner;
  await f.enroll(f.owner, f.sourceId + "-replacement"); await refused({});
});

test("student collection pages do not list or hydrate a peer namespace or a source prefix lookalike", async t => {
  const f = await fixture(t), wanted = await f.seed("wanted", f.sourceId, f.owner, "r1", true);
  const foreign = await Promise.all([
    f.seed("peer", f.sourceId, f.peer, "r1", true),
    f.seed("lookalike", f.sourceId + "/child", f.owner, "r1", true),
  ]);
  const get = f.bucket.get.bind(f.bucket), list = f.bucket.list.bind(f.bucket);
  const foreignObjectPrefixes = foreign.map(ref => `obj/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent(ref.artifactId)}/`);
  const peerHeadPrefix = `head/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent(await collectionNamespace(f.peer) + "/")}`;
  const lists: string[] = [], unrelatedReads: string[] = [];
  f.bucket.get = async key => { if (foreignObjectPrefixes.some(prefix => key.startsWith(prefix))) unrelatedReads.push(key); return get(key); };
  f.bucket.list = async options => { lists.push(options?.prefix ?? ""); return list(options); };
  const response = await f.send(); assert.equal(response.status, 200);
  const page = await response.json();
  assert.deepEqual(page.notices, [wanted]);
  assert.deepEqual(unrelatedReads, []);
  assert.ok(lists.every(prefix => !prefix.startsWith(peerHeadPrefix)));
});

test("notice phase continuations reject malformed routing and cannot outlive their session", async t => {
  const f = await fixture(t);
  for (let i = 0; i < 3; i++) await f.seed("page-" + i, f.sourceId, f.owner, "r1", true);
  const first = await f.send(); assert.equal(first.status, 200);
  const { cursor } = await first.json(); assert.equal(typeof cursor, "string");
  const envelope = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  assert.equal(envelope.version, 2); assert.equal(envelope.phase, "owner");
  const list = f.bucket.list.bind(f.bucket); let reads = 0;
  f.bucket.list = async options => { reads++; return list(options); };
  for (const invalid of [
    { ...envelope, phase: "student/other-owner" }, { ...envelope, phase: null },
    { ...envelope, namespace: await collectionNamespace(f.peer) }, { ...envelope, cursor: 5 },
    { ...envelope, version: 1 },
  ]) {
    const response = await f.send({ cursor: Buffer.from(JSON.stringify(invalid)).toString("base64url") });
    assert.equal(response.status, 400); assert.deepEqual(await response.json(), {});
  }
  f.state.revoked = true;
  const expired = await f.send({ cursor }); assert.equal(expired.status, 401); assert.deepEqual(await expired.json(), {});
  assert.equal(reads, 0, "invalid or revoked continuations must not scan any source namespace");
});

test("a course binding replaced during the final original check cannot disclose the previous source", async t => {
  const f = await fixture(t), notice = await f.seed("binding-race");
  const bodyKey = `obj/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent(notice.artifactId)}/r1`;
  const bindingsPrefix = `obj/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent("bindings/reader/2026-2")}/`;
  const get = f.bucket.get.bind(f.bucket);
  let originalRead = false, bindingChecked = false, changed = false;
  f.bucket.get = async key => {
    const value = await get(key);
    if (originalRead && key.startsWith(bindingsPrefix)) bindingChecked = true;
    if (key === bodyKey) {
      originalRead = true;
      if (bindingChecked && !changed) {
        changed = true;
        await f.enroll(f.owner, f.sourceId + "-replacement");
      }
    }
    return value;
  };
  const response = await f.send();
  assert.equal(changed, true, "replace the real binding during the last selected original read");
  assert.equal(response.status, 409); assert.deepEqual(await response.json(), {});
});
