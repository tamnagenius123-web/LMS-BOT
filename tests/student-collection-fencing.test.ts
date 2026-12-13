import assert from "node:assert/strict";
import test from "node:test";
import { CollectionError } from "../packages/core/src/collection.js";
import type { CollectionSnapshot } from "../packages/contracts/src/collection.js";
import type { AuditEntry, AuditRecord } from "../packages/contracts/src/gateway.js";
import { collectionNamespace } from "../packages/vault/src/collection-store.js";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function auditRecords(f: ReturnType<typeof studentCollectionFixture>): Promise<AuditRecord[]> {
  const keys = await f.objects.list("action-audit/");
  return Promise.all(keys.map(async key => {
    const stored = await f.objects.get(key); assert.ok(stored);
    return (JSON.parse(new TextDecoder().decode(stored.body)) as AuditEntry).record;
  }));
}
// These tests isolate the collection round's own audits, so they run without the calendar's digest binding
// (the fixture binds it by default; with it, a committed round also audits notice-digest/calendar-apply).
const collectionOnly = () => { const f = studentCollectionFixture(); f.env.DIGEST = undefined; return f; };
const assertRoundAudits = (records: readonly AuditRecord[]) =>
  assert.deepEqual(records.map(record => record.actionId).sort(), ["lms-watch.fanout", "student-collection.prepare"]);

for (const change of ["disconnect", "reconnect"] as const) {
  test(`a body paused before ${change} cannot publish results or observations under the old generation`, { timeout: 30_000 }, async t => {
    const f = studentCollectionFixture(); t.after(f.close);
    const cookie = await f.connect(), owner = await f.owner(cookie);
    const ports = authorityStudentConnectionEnv(f.env)!;
    const before = await ports.connectionStatus(owner.tenantId, owner.userId);
    const entered = signal(), release = signal(); t.after(release.resolve);
    f.blockBody(async () => { entered.resolve(); await release.promise; });
    const collecting = f.request("/api/student/collect", cookie, {});
    await entered.promise;
    let currentCookie = cookie;
    if (change === "disconnect") {
      assert.equal((await f.request("/api/student/disconnect", cookie, {})).status, 200);
    } else {
      currentCookie = await f.connect(cookie);
      assert.deepEqual(await f.owner(currentCookie), owner);
    }
    const after = await ports.connectionStatus(owner.tenantId, owner.userId);
    assert.ok(after.generation! > before.generation!);
    release.resolve();
    const old = await collecting;
    assert.equal(old.status, 403);
    assert.deepEqual(await old.json(), { status: "verification_required" });
    assert.deepEqual(await f.originals.listRefs(owner), { refs: [], cursor: null });
    const namespace = await collectionNamespace(owner);
    assert.deepEqual((await f.vault.listHeads(owner.tenantId)).filter(ref => ref.artifactId.startsWith(namespace + "/")), []);
    const view = await (await f.request("/api/student/connection", currentCookie)).json();
    assert.equal(view.state, change === "disconnect" ? "unconnected" : "connected");
    assert.equal(view.collection.status, "not_started");
    assert.equal(view.collection.result, undefined);
  });
}

test("a concurrent student request waits without issuing another course read or replacing the admitted round", { timeout: 30_000 }, async t => {
  const f = collectionOnly(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const entered = signal(), release = signal(); t.after(release.resolve);
  f.blockBody(async () => { entered.resolve(); await release.promise; });
  const first = f.request("/api/student/collect", cookie, {});
  await entered.promise;
  const second = await f.request("/api/student/collect", cookie, {});
  assert.equal(second.status, 200);
  const waiting = await second.json();
  assert.equal(waiting.collection.status, "blocked");
  assert.match(waiting.collection.reason, /진행 중|먼저 시작/);
  assert.equal(waiting.collection.result, undefined);
  assert.ok(f.calls.filter(call => call.kind === "list").length <= 2);
  assert.ok(f.calls.filter(call => call.kind === "body").length <= 2);
  release.resolve();
  const completed = await first;
  assert.equal(completed.status, 200);
  const result = await completed.json();
  assert.equal(result.collection.status, "committed");
  assert.equal(result.collection.result.sequence, 1);
  assert.equal(f.calls.filter(call => call.kind === "list").length, 2);
  assert.equal(f.calls.filter(call => call.kind === "body").length, 2);
  assertRoundAudits(await auditRecords(f));
  assert.equal((await f.originals.listRefs(owner)).refs.length, 2);
  const persisted = await (await f.request("/api/student/connection", cookie)).json();
  assert.deepEqual(persisted.collection.result, result.collection.result);
});

test("an unbound source leaves an explicit waiting state and becomes collectible after configuration is restored", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE;
  delete f.collectorEnv.STUDENT_COLLECTION_SOURCE;
  const response = await f.request("/api/student/collect", cookie, {});
  assert.equal(response.status, 200);
  const waiting = await response.json();
  assert.equal(waiting.state, "connected");
  assert.equal(waiting.verification.status, "verified");
  assert.equal(waiting.collection.status, "blocked");
  assert.match(waiting.collection.reason, /학교.*연결.*준비|연결 확인.*기다려/);
  assert.equal(waiting.collection.result, undefined);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(await f.originals.listRefs(owner), { refs: [], cursor: null });
  assert.deepEqual(await f.objects.list("student-collection-runs/"), []);
  assert.deepEqual(await f.objects.list("action-audit/"), []);
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = source;
  const retry = await f.request("/api/student/collect", cookie, {});
  assert.equal(retry.status, 200);
  const collected = await retry.json();
  assert.equal(collected.collection.status, "committed");
  assert.equal(collected.collection.result.sequence, 1);
});

test("an interrupted actual registry recovers committed originals after reconnect and storage reconstruction", { timeout: 30_000 }, async t => {
  const f = collectionOnly(); t.after(f.close);
  f.collectorEnv.FANOUT_POLICY = { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 50 };
  const cookie = await f.connect(), owner = await f.owner(cookie), namespace = await collectionNamespace(owner);
  const entered = signal(), release = signal(); t.after(release.resolve);
  let bodies = 0;
  f.blockBody(async () => { if (++bodies === 2) { entered.resolve(); await release.promise; } });
  const interrupted = f.request("/api/student/collect", cookie, {});
  await entered.promise;
  const observedBefore = await f.originals.listRefs(owner);
  assert.equal(observedBefore.refs.length, 1);
  const key = `student-collection-runs/${encodeURIComponent(owner.tenantId)}/${namespace}`;
  const readRun = async () => {
    const stored = await f.objects.get(key); assert.ok(stored);
    return JSON.parse(new TextDecoder().decode(stored.body)) as {
      active: { roundId: string; requestId: string; interrupted?: true } | null;
      last: { roundId: string } | null;
    };
  };
  const active = (await readRun()).active!;
  assert.ok(active.roundId);
  const firstAudits = await auditRecords(f);
  assertRoundAudits(firstAudits);
  assert.equal(await f.vault.readHead(owner.tenantId, namespace + "/collection/" + active.roundId), null);
  const replacement = await f.connect(cookie);
  release.resolve();
  assert.equal((await interrupted).status, 403);
  assert.equal((await readRun()).active?.interrupted, true);
  assert.deepEqual(await f.originals.listRefs(owner), observedBefore);
  f.reopen(); f.blockBody(undefined); f.calls.length = 0;
  const retried = await f.request("/api/student/collect", replacement, {});
  assert.equal(retried.status, 200);
  const view = await retried.json();
  assert.equal(view.collection.status, "committed");
  assert.equal(view.collection.result.sequence, 2);
  const restored = await f.vault.readHead(owner.tenantId, namespace + "/collection/" + active.roundId);
  assert.ok(restored);
  const recovered = restored.data as CollectionSnapshot;
  assert.equal(recovered.status, "partial");
  assert.deepEqual(recovered.results.map(course => course.status), ["failed", "failed"]);
  assert.equal(recovered.results.flatMap(course => course.snapshot.artifactRefs).length, 1);
  assert.ok(recovered.results.every(course => course.snapshot.completeScanIds === null && !course.snapshot.paginationComplete));
  assert.ok(recovered.results.every(course => course.snapshot.bodyFetchedIds.length === 0 && course.snapshot.newRevisionRefs.length === 0));
  const newSnapshot = await f.vault.readRevision(view.collection.result.snapshotRef);
  assert.equal((newSnapshot!.data as CollectionSnapshot).previousRoundId, active.roundId);
  assert.equal((await f.originals.listRefs(owner)).refs.length, 2);
  const finished = await readRun();
  assert.equal(finished.active, null);
  assert.equal(finished.last?.roundId, view.collection.result.roundId);
  const allAudits = await auditRecords(f), firstRequestIds = new Set(firstAudits.map(record => record.requestId));
  assertRoundAudits(allAudits.filter(record => firstRequestIds.has(record.requestId)));
  assertRoundAudits(allAudits.filter(record => !firstRequestIds.has(record.requestId)));
});

// U55: the 120 s run lease is renewed while the round progresses, so a long round that keeps making progress commits.
// Each school body read here advances the clock by 70 s: the round outlives one lease.
test("a round that keeps progressing past the 120 s lease still commits", { timeout: 30_000 }, async t => {
  const f = collectionOnly(); t.after(f.close);
  // One course at a time, so each 70 s step is one progress interval, not two reads overlapping.
  f.collectorEnv.FANOUT_POLICY = { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 50 };
  const cookie = await f.connect();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  f.blockBody(async () => { t.mock.timers.tick(70_000); });
  const response = await f.request("/api/student/collect", cookie, {});
  const view = await response.json();
  assert.equal(response.status, 200, JSON.stringify(view));
  assert.equal(view.collection.status, "committed", view.collection.reason);
  assert.equal(view.collection.result.status, "collected");
  assert.ok(Date.parse(view.collection.result.finishedAt) - Date.parse(view.collection.result.startedAt) > 120_000,
    "the round outlived one lease");
});

// U55: two endings that used to share one generic reason are named distinctly. A round that stalled past its lease
// and was taken over by a newer request says so; a school outage before the course reads says the school is down.
test("a stalled round taken over by a newer round says it was taken over, and the newer round commits", { timeout: 30_000 }, async t => {
  const f = collectionOnly(); t.after(f.close);
  f.collectorEnv.FANOUT_POLICY = { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 50 };
  const cookie = await f.connect();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const stalledIn = signal(), stalledGo = signal(), newerIn = signal(), newerGo = signal();
  t.after(stalledGo.resolve); t.after(newerGo.resolve);
  let phase: "stalled" | "newer" | "free" = "stalled";
  f.blockBody(async () => {
    if (phase === "stalled") { phase = "free"; stalledIn.resolve(); await stalledGo.promise; }
    else if (phase === "newer") { phase = "free"; newerIn.resolve(); await newerGo.promise; }
  });
  const stalled = f.request("/api/student/collect", cookie, {});
  await stalledIn.promise;
  t.mock.timers.tick(130_000);                 // the first round makes no progress for longer than its lease
  phase = "newer";
  const newer = f.request("/api/student/collect", cookie, {});
  const early = await Promise.race([newerIn.promise.then(() => null), newer.then(r => r.clone().json())]);
  assert.equal(early, null, `the newer round ended before reading: ${JSON.stringify(early)}`);
  stalledGo.resolve();                         // the stalled round wakes while the newer one is still reading
  const first = await (await stalled).json();
  assert.equal(first.collection.status, "blocked");
  assert.match(first.collection.reason, /다른 수집 요청이 이 수집을 이어받았어요/);
  newerGo.resolve();
  const second = await (await newer).json();
  assert.equal(second.collection.status, "committed", second.collection.reason);
});

test("a school outage before the course reads is named as a school outage", { timeout: 30_000 }, async t => {
  const f = collectionOnly(); t.after(f.close);
  const cookie = await f.connect();
  const open = f.collectorEnv.STUDENT_COLLECTION_SOURCE!.open;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await open(owner);
    return source && { ...source, async timetable() { throw new CollectionError("source_unavailable"); } };
  } };
  const view = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(view.collection.status, "blocked");
  assert.match(view.collection.reason, /학교 LMS 서버가 응답하지 않아요/);
  assert.equal(f.calls.length, 0, "no course was read");
});

// U55.1: the school session is asked once per school call, not around every storage operation. The one check kept
// besides those is at the commit: a school session that ended after the last school read still stops the round there.
test("a school session that ends after the last school read stops the round at its commit", { timeout: 30_000 }, async t => {
  const f = collectionOnly(); t.after(f.close);
  // One course at a time, so the school session's answers are ordered: after the last body read is checked, it ends.
  f.collectorEnv.FANOUT_POLICY = { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 50 };
  const cookie = await f.connect();
  const open = f.collectorEnv.STUDENT_COLLECTION_SOURCE!.open;
  let bodies = 0, lastReadChecked = false;
  f.blockBody(async () => { bodies++; });
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await open(owner);
    return source && { ...source, current: async () => {
      if (bodies < 2) return source.current();
      if (!lastReadChecked) { lastReadChecked = true; return source.current(); }   // the check after the last read
      return false;                                                                   // the session has ended since
    } };
  } };
  const view = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.ok(lastReadChecked, "the last school read was checked while the session was still current");
  assert.notEqual(view.collection.status, "committed", "a round whose school session ended is not reported as committed");
  assert.equal(view.collection.fault, "reauth_required", JSON.stringify(view.collection));
});
