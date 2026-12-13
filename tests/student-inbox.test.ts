import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CollectionFault, CollectionSnapshot, RawItem } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { studentInboxSchema } from "../packages/contracts/src/student-inbox.js";
import { NoticeClassificationStore } from "../workers/digest/src/notice-classification.js";
import { handleStudentInbox } from "../workers/gateway/src/student-inbox.js";
import { CollectionError } from "../packages/core/src/collection.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { studentCollectionFixture, COLLECTION_ORIGIN, COLLECTION_TERM } from "./student-collection-fixture.js";

type SchoolItem = Pick<RawItem, "itemId" | "kind" | "title" | "body" | "modifiedAt" | "dueAt">;
const firstCourse = COLLECTION_TERM + "/SYN-101/01", secondCourse = COLLECTION_TERM + "/SYN-102/01";
const item = (itemId: string, kind: RawItem["kind"], title: string): SchoolItem => ({ itemId, kind, title,
  body: `합성 원문 ${itemId}: 제목으로 판정하지 않는 전체 본문.`, modifiedAt: "2099-01-01T00:00:00Z" });
const objectKey = (ref: ArtifactRef) => `obj/${encodeURIComponent(ref.tenantId)}/${encodeURIComponent(ref.artifactId)}/${encodeURIComponent(ref.revisionId)}`;
const httpInbox = (env: GatewayEnv, cookie?: string, input: object = {}, origin = COLLECTION_ORIGIN) => gateway.fetch(
  new Request(COLLECTION_ORIGIN + "/api/student/inbox", { method: "POST", headers: { origin,
    ...(cookie ? { cookie } : {}), "content-type": "application/json" }, body: JSON.stringify({ requestId: crypto.randomUUID(), ...input }) }), env);

function fixture(t: TestContext) {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("external network forbidden"); });
  const f = studentCollectionFixture(); t.after(f.close);
  const items = new Map<string, SchoolItem[]>([
    ["synthetic-source-101", [item("notice-1", "notice", "합성 강의실 변경"), item("video-1", "video", "합성 영상")]],
    ["synthetic-source-102", [item("assignment-1", "assignment", "합성 과제 안내")]],
  ]);
  const faults = new Map<string, CollectionFault>();
  const original = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await original.open(owner); assert.ok(source);
    return { ...source, source: {
      async list(target) {
        const fault = faults.get(target.sourceId); if (fault) throw new CollectionError(fault);
        return { items: (items.get(target.sourceId) ?? []).map(({ itemId, kind, modifiedAt }) => ({ itemId, kind, modifiedAt })), nextCursor: null };
      },
      async body(target, header) {
        const value = items.get(target.sourceId)?.find(item => item.itemId === header.itemId); assert.ok(value);
        return { ...target, ...value, bodyFetched: true, attachments: [], sourceLocator: "https://school.synthetic.invalid/" + value.itemId };
      },
    } };
  } };
  const inbox = (cookie?: string, input: object = {}, overrides: Partial<GatewayEnv> = {}) => httpInbox({ ...f.env, ...overrides }, cookie, input);
  const collect = async (cookie: string) => {
    const response = await f.request("/api/student/collect", cookie, {});
    assert.equal(response.status, 200);
    const view = await response.json(); assert.ok(view.collection.result);
    return view.collection.result as StudentCollectionResult;
  };
  const receiptPort = (replace: (receipt: StudentCollectionResult) => StudentCollectionResult) => {
    const ports = authorityStudentConnectionEnv(f.env)!;
    return { ...ports, async connectionStatus(tenant: string, user: string) {
      const state = await ports.connectionStatus(tenant, user);
      if (!state.record?.collectionResult) return state;
      return { ...state, record: { ...state.record, collectionResult: replace(state.record.collectionResult) } };
    } };
  };
  return { ...f, items, faults, inbox, collect, receiptPort };
}

test("student inbox requires a verified app session before reading any collected item", async t => {
  const f = fixture(t);
  assert.equal((await f.inbox()).status, 401);
});

test("the first real collection exposes cross-course notice and assignment headers as an unclassified baseline", async t => {
  const f = fixture(t), cookie = await f.connect(), receipt = await f.collect(cookie);
  const response = await f.inbox(cookie);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const view = studentInboxSchema.parse(await response.json());
  assert.equal(view.roundId, receipt.roundId); assert.equal(view.sequence, receipt.sequence);
  assert.equal(view.baseline, true); assert.equal(view.cursor, null);
  assert.deepEqual(view.courses.map((course: { courseKey: string; state: string }) => [course.courseKey, course.state]).sort(),
    [[firstCourse, "known"], [secondCourse, "known"]]);
  const rows = view.courses.flatMap(course => course.items);
  assert.deepEqual(rows.map((row: { kind: string; title: string }) => [row.kind, row.title]).sort(),
    [["assignment", "합성 과제 안내"], ["notice", "합성 강의실 변경"]]);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ["artifactId", "classification", "kind", "modifiedAt", "revisionId", "title"]);
    assert.equal(row.modifiedAt, "2099-01-01T00:00:00Z"); assert.equal(row.classification, null);
  }
  const assignment = rows.find(row => row.kind === "assignment")!;
  const original = await f.request("/api/student/course-notices", cookie, { action: "read", requestId: crypto.randomUUID(),
    courseKey: secondCourse, artifactId: assignment.artifactId, revisionId: assignment.revisionId });
  assert.equal(original.status, 200);
  assert.equal((await original.json()).body, f.items.get("synthetic-source-102")![0]!.body);
  const wrongCourse = await f.request("/api/student/course-notices", cookie, { action: "read", requestId: crypto.randomUUID(),
    courseKey: firstCourse, artifactId: assignment.artifactId, revisionId: assignment.revisionId });
  assert.equal(wrongCourse.status, 404);
});

// U54 + U31.1: an assignment's LMS deadline reaches its 수집함 row, and a deadline the school moved is a new revision
// that the next round lists as changed, never a silent edit of the stored one.
test("an assignment row carries its LMS deadline, and a moved deadline comes back as a changed revision", async t => {
  const f = fixture(t), cookie = await f.connect();
  const assignment = f.items.get("synthetic-source-102")![0]!;
  assignment.dueAt = "2099-01-05T14:59:59Z";
  await f.collect(cookie);
  const rowOf = async () => studentInboxSchema.parse(await (await f.inbox(cookie)).json()).courses
    .flatMap(course => course.items).filter(row => row.kind === "assignment");
  const [first] = await rowOf();
  assert.equal(first!.dueAt, "2099-01-05T14:59:59Z");
  assignment.dueAt = "2099-01-12T14:59:59Z";
  await f.collect(cookie);
  const moved = await rowOf();
  assert.equal(moved.length, 1, "the moved deadline is listed as a change");
  assert.equal(moved[0]!.artifactId, first!.artifactId);
  assert.notEqual(moved[0]!.revisionId, first!.revisionId);
  assert.equal(moved[0]!.dueAt, "2099-01-12T14:59:59Z");
  const notices = (await f.inbox(cookie).then(r => r.json())).courses.flatMap((course: { items: { kind: string }[] }) => course.items);
  assert.ok(notices.every((row: { kind: string; dueAt?: string }) => row.kind === "assignment" || !("dueAt" in row)));
});

test("a valid inbox page resumes pending work and reads the resulting exact-body classification", async t => {
  const f = fixture(t), cookie = await f.connect(), owner = await f.owner(cookie), receipt = await f.collect(cookie);
  const ports = authorityBrowserEnv(f.env), connections = authorityStudentConnectionEnv(f.env)!;
  const overview = { async readOverview() {
    return { ...owner, status: "ready", courses: [{ id: firstCourse }, { id: secondCourse }] };
  } };
  const read = (resume: NonNullable<Parameters<typeof handleStudentInbox>[6]>, cursor?: string) => handleStudentInbox(
    new Request(COLLECTION_ORIGIN + "/api/student/inbox", { method: "POST", headers: { origin: COLLECTION_ORIGIN, cookie },
      body: JSON.stringify({ requestId: crypto.randomUUID(), cursor }) }), f.env.VAULT, ports.APP_SESSIONS,
    ports.BROWSER_AUDIT, overview, connections, resume);
  let resumed = 0;
  const snapshot = await f.vault.readRevision(receipt.snapshotRef) as Artifact<CollectionSnapshot>;
  const sources = [firstCourse, secondCourse].map(key =>
    snapshot.data.results.find(course => course.target.courseKey === key)!.snapshot.newRevisionRefs[0]!);
  const store = new NoticeClassificationStore({ vault: f.vault, modelProfileRevision: "synthetic", release: "test",
    now: () => "2099-01-02T00:00:00Z", model: { async generate(request) { return {
      provider: "openai", model: "synthetic", effort: request.effort,
      text: JSON.stringify({ categories: [{ kind: "exam", start: 0, end: 2 }], urgency: { level: "unspecified", spans: [] } }),
      receipt: { providerRequestId: "synthetic", inputTokens: 3, outputTokens: 5, accountedUSD: 0.001, accounting: "conservative-upper-bound" },
    }; } } });
  const resume: NonNullable<Parameters<typeof handleStudentInbox>[6]> = async (current, authorize) => {
    resumed++;
    assert.deepEqual(current, owner); await authorize();
    for (const source of sources)
      assert.equal((await store.classify({ ...owner, source, runId: "synthetic-inbox-read" })).status, "classified");
  };
  assert.equal((await read(resume, "not-a-cursor")).status, 400);
  assert.equal(resumed, 0);
  const result = await read(resume);
  assert.equal(resumed, 1); assert.equal(result.status, 200);
  const rows = studentInboxSchema.parse(await result.json()).courses.flatMap(course => course.items);
  assert.deepEqual(rows.map(row => row.kind).sort(), ["assignment", "notice"]);
  for (const row of rows) assert.deepEqual(row.classification?.categories,
    [{ kind: "exam", evidence: { start: 0, end: 2, text: "합성" } }]);
  assert.equal((await read(async () => { throw new Error("temporary resume failure"); })).status, 200);
  const changed = await read(async () => { await f.collect(cookie); });
  assert.equal(changed.status, 409); assert.deepEqual(await changed.json(), {});
});

test("revoking a session during the stored classification lookup withholds the entire inbox", async t => {
  const f = fixture(t), cookie = await f.connect();
  await f.collect(cookie);
  const bucket = f.env.VAULT!, get = bucket.get.bind(bucket);
  let revoked = false;
  bucket.get = async key => {
    const record = await get(key);
    if (!revoked && decodeURIComponent(key).includes("notice-classification-pointer/")) {
      revoked = true;
      assert.equal((await f.request("/api/student/disconnect", cookie, {})).status, 200);
    }
    return record;
  };
  const res = await f.inbox(cookie);
  assert.equal(revoked, true); assert.equal(res.status, 403); assert.deepEqual(await res.json(), {});
});

test("later inboxes expose only new revisions and retry the same header request without collecting again", async t => {
  const f = fixture(t), cookie = await f.connect();
  await f.collect(cookie);
  f.items.get("synthetic-source-101")![0]!.body += " 바뀐 원문.";
  const receipt = await f.collect(cookie), requestId = crypto.randomUUID();
  const response = await f.inbox(cookie, { requestId });
  assert.equal(response.status, 200);
  const view = studentInboxSchema.parse(await response.json());
  assert.equal(view.roundId, receipt.roundId); assert.equal(view.sequence, receipt.sequence);
  assert.equal(view.baseline, false);
  assert.deepEqual(view.courses.map((course: { courseKey: string; state: string; items: { title: string }[] }) =>
    [course.courseKey, course.state, course.items.map(item => item.title)]).sort(),
  [[firstCourse, "known", ["합성 강의실 변경"]], [secondCourse, "known", []]]);
  const retry = await f.inbox(cookie, { requestId });
  assert.equal(retry.status, 200); assert.deepEqual(await retry.json(), view);
  f.reopen();
  assert.deepEqual(await (await f.inbox(cookie)).json(), view);
});

test("an item revised between pages of one collected round appears once at its latest committed revision", async t => {
  const f = fixture(t), cookie = await f.connect(), school = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await school.open(owner); assert.ok(source);
    return { ...source, source: {
      async list(target, cursor) {
        if (target.sourceId !== "synthetic-source-101") return source.source.list(target, cursor);
        return { items: [{ itemId: "notice-1", kind: "notice" as const,
          modifiedAt: cursor === null ? "2099-01-01T00:00:00Z" : "2099-01-02T00:00:00Z" }],
        nextCursor: cursor === null ? "synthetic-second-page" : null };
      },
      async body(target, header) {
        const raw = await source.source.body(target, header);
        return target.sourceId !== "synthetic-source-101" ? raw : { ...raw, modifiedAt: header.modifiedAt,
          title: header.modifiedAt === "2099-01-02T00:00:00Z" ? "합성 최신 공지" : "합성 이전 공지", body: "합성 원문 " + header.modifiedAt };
      },
    } };
  } };
  const receipt = await f.collect(cookie); assert.equal(receipt.status, "collected");
  const snapshot = await f.vault.readRevision(receipt.snapshotRef) as Artifact<CollectionSnapshot>;
  const refs = snapshot.data.results.find(course => course.target.courseKey === firstCourse)!.snapshot.newRevisionRefs;
  assert.equal(refs.length, 2, "the actual collector saw two revisions of this item in one round");
  const response = await f.inbox(cookie); assert.equal(response.status, 200);
  const rows = studentInboxSchema.parse(await response.json()).courses.find(course => course.courseKey === firstCourse)!.items;
  assert.equal(rows.length, 1); assert.equal(rows[0]!.title, "합성 최신 공지");
  assert.equal(rows[0]!.revisionId, refs.at(-1)!.revisionId);
});

test("same-origin, capability, missing infrastructure and absent receipt failures stay distinct", async t => {
  const f = fixture(t), cookie = await f.connect();
  assert.equal((await httpInbox(f.env, cookie, {}, "https://other.synthetic.invalid")).status, 403);
  assert.equal((await httpInbox({}, cookie)).status, 503);
  assert.equal((await f.inbox(cookie)).status, 409);
  const sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  for (const change of [{ studentMemoryVerified: undefined }, { enabledCapabilities: [] }]) {
    const denied = await f.inbox(cookie, {}, { APP_SESSIONS: { ...sessions, async readSession(digest, tenantHint) {
      const session = await sessions.readSession(digest, tenantHint); return session ? { ...session, ...change } : null;
    } } });
    assert.equal(denied.status, 403); assert.deepEqual(await denied.json(), {});
  }
  await f.collect(cookie);
  assert.equal((await f.inbox(cookie, {}, { VAULT: undefined })).status, 503);
  const legacy = f.receiptPort(({ startedAt: _start, finishedAt: _end, ...receipt }) => receipt);
  assert.equal((await f.inbox(cookie, {}, { STUDENT_CONNECTION: legacy })).status, 409);
});

for (const fault of ["reauth_required", "source_unavailable"] as const) {
  test(`a ${fault} course is unknown rather than a known empty inbox`, async t => {
    const f = fixture(t), cookie = await f.connect();
    f.faults.set("synthetic-source-102", fault);
    await f.collect(cookie);
    const response = await f.inbox(cookie); assert.equal(response.status, 200);
    const view = studentInboxSchema.parse(await response.json());
    assert.equal(view.baseline, true);
    assert.equal(view.courses.find(course => course.courseKey === firstCourse)?.state, "known");
    assert.deepEqual(view.courses.find(course => course.courseKey === secondCourse), { courseKey: secondCourse, state: "unknown", items: [], removals: "unknown" });
  });
}

test("retrying a failed course does not relabel carried successful-course references as newly arrived", async t => {
  const f = fixture(t), cookie = await f.connect();
  f.faults.set("synthetic-source-102", "source_unavailable");
  await f.collect(cookie);
  f.faults.clear();
  await f.collect(cookie);
  const response = await f.inbox(cookie); assert.equal(response.status, 200);
  const view = studentInboxSchema.parse(await response.json());
  assert.equal(view.baseline, false);
  // U94: the retry did not read the first course: it is 모름 (unknown), and nothing carried is relabelled as new.
  assert.deepEqual(view.courses.find(course => course.courseKey === firstCourse), { courseKey: firstCourse, state: "unknown", items: [], removals: "unknown" });
  assert.deepEqual(view.courses.find(course => course.courseKey === secondCourse)?.items.map(item => item.title), ["합성 과제 안내"]);
});

test("an unreadable seen-ID ledger remains unknown after collection and restart", async t => {
  const f = fixture(t), cookie = await f.connect(), bucket = f.env.VAULT!, get = bucket.get.bind(bucket);
  bucket.get = async key => {
    if (key.startsWith("collection-state/") && key.endsWith("/source/synthetic-source-102")) throw new Error("synthetic ledger outage");
    return get(key);
  };
  const receipt = await f.collect(cookie); bucket.get = get;
  const snapshot = await f.vault.readRevision(receipt.snapshotRef) as Artifact<CollectionSnapshot>;
  assert.equal(snapshot.data.results.find(course => course.target.courseKey === secondCourse)?.snapshot.seenIdsUnknown, true);
  f.reopen();
  const response = await f.inbox(cookie); assert.equal(response.status, 200);
  const view = studentInboxSchema.parse(await response.json());
  assert.deepEqual(view.courses.find(course => course.courseKey === secondCourse), { courseKey: secondCourse, state: "unknown", items: [], removals: "unknown" });
});

test("unready enrollment, a removed course, and a failed store preserve the existing access ladder", async t => {
  const f = fixture(t), cookie = await f.connect(), owner = await f.owner(cookie);
  await f.collect(cookie);
  const disconnected = await f.inbox(cookie, {}, { STUDENT_OVERVIEW: { async readOverview() { return { ...owner, status: "disconnected", courses: [] }; } } });
  assert.equal(disconnected.status, 409); assert.deepEqual(await disconnected.json(), {});
  // U90: a course removed from the timetable since the stored round is left out; the courses still listed stay readable,
  // and nothing of the removed course (its state or items) is served.
  const removed = await f.inbox(cookie, {}, { STUDENT_OVERVIEW: { async readOverview() { return { ...owner, status: "ready", courses: [{ id: secondCourse }] }; } } });
  assert.equal(removed.status, 200);
  const view = studentInboxSchema.parse(await removed.json());
  assert.deepEqual(view.courses.map(course => course.courseKey), [secondCourse]);
  const bucket = f.env.VAULT!, get = bucket.get.bind(bucket);
  bucket.get = async () => { throw new Error("synthetic storage outage"); };
  assert.equal((await f.inbox(cookie)).status, 503);
  bucket.get = get;
});

test("a connection cannot nominate another owner's collection snapshot", async t => {
  const f = fixture(t), cookie = await f.connect();
  await f.collect(cookie);
  const peer = await f.connect(), foreign = await f.collect(peer);
  const response = await f.inbox(cookie, {}, { STUDENT_CONNECTION: f.receiptPort(() => foreign) });
  assert.equal(response.status, 404); assert.deepEqual(await response.json(), {});
});

test("a latest receipt changed during snapshot loading aborts the whole page", async t => {
  const f = fixture(t), cookie = await f.connect(), receipt = await f.collect(cookie);
  const bucket = f.env.VAULT!, get = bucket.get.bind(bucket);
  let changed = false;
  bucket.get = async key => {
    const value = await get(key);
    if (!changed && key === objectKey(receipt.snapshotRef)) { changed = true; await f.collect(cookie); }
    return value;
  };
  const response = await f.inbox(cookie);
  assert.equal(changed, true); assert.equal(response.status, 409); assert.deepEqual(await response.json(), {});
});

test("session revocation during snapshot reading prevents returning collected headers", async t => {
  const f = fixture(t), cookie = await f.connect(), receipt = await f.collect(cookie);
  const bucket = f.env.VAULT!, get = bucket.get.bind(bucket);
  let revoked = false;
  bucket.get = async key => {
    const value = await get(key);
    if (!revoked && key === objectKey(receipt.snapshotRef)) {
      revoked = true; assert.equal((await f.request("/api/student/disconnect", cookie, {})).status, 200);
    }
    return value;
  };
  const response = await f.inbox(cookie);
  assert.equal(revoked, true); assert.equal(response.status, 403); assert.deepEqual(await response.json(), {});
});

test("a source's current head or withdrawn owner grant cannot be disclosed through the latest receipt", async t => {
  const f = fixture(t), cookie = await f.connect(), receipt = await f.collect(cookie);
  const snapshot = await f.vault.readRevision(receipt.snapshotRef) as Artifact<CollectionSnapshot>;
  const ref = snapshot.data.results.find(course => course.target.courseKey === firstCourse)!.snapshot.newRevisionRefs[0]!;
  const artifact = await f.vault.readRevision(ref) as Artifact<RawItem>;
  const newer = { ...artifact, revisionId: "synthetic-head-replacement", contentHash: "synthetic-replacement", data: { ...artifact.data, body: "교체된 합성 본문" } };
  await f.vault.putArtifact(newer); await f.vault.commitHead(newer, ref.revisionId);
  let response = await f.inbox(cookie);
  assert.equal(response.status, 404); assert.deepEqual(await response.json(), {});
  // A separate valid publication loses its grant while its original bytes are being read.
  const clean = fixture(t), cleanCookie = await clean.connect(), current = await clean.collect(cleanCookie);
  const currentSnapshot = await clean.vault.readRevision(current.snapshotRef) as Artifact<CollectionSnapshot>;
  const currentRef = currentSnapshot.data.results.find(course => course.target.courseKey === firstCourse)!.snapshot.newRevisionRefs[0]!;
  let grantKey: string | undefined;
  for (const key of await clean.objects.list("memory/")) {
    if (!key.includes("/observed-originals/")) continue;
    const row = await clean.objects.get(key); assert.ok(row);
    const observation = JSON.parse(new TextDecoder().decode(row.body));
    if (observation.ref.artifactId === currentRef.artifactId && observation.ref.revisionId === currentRef.revisionId)
      grantKey = key;
  }
  assert.ok(grantKey);
  const bucket = clean.env.VAULT!, get = bucket.get.bind(bucket);
  let withdrawn = false;
  bucket.get = async key => {
    const value = await get(key);
    if (!withdrawn && key === objectKey(currentRef)) { withdrawn = true; await clean.objects.delete(grantKey!); }
    return value;
  };
  response = await clean.inbox(cleanCookie);
  assert.equal(withdrawn, true);
  assert.equal(response.status, 404); assert.deepEqual(await response.json(), {});
});

test("inbox pages are bounded and reject list, foreign-owner and outdated-receipt cursors", async t => {
  const f = fixture(t), cookie = await f.connect();
  f.items.set("synthetic-source-101", Array.from({ length: 17 }, (_, i) => item(`notice-${i}`, "notice", `합성 공지 ${i}`)));
  await f.collect(cookie);
  const firstResponse = await f.inbox(cookie); assert.equal(firstResponse.status, 200);
  const first = studentInboxSchema.parse(await firstResponse.json());
  assert.ok(first.cursor);
  const keys = first.courses.flatMap(course => course.items.map(item => item.artifactId));
  let cursor: string | null = first.cursor;
  for (let page = 0; cursor && page < 8; page++) {
    const response = await f.inbox(cookie, { cursor }); assert.equal(response.status, 200);
    const next = studentInboxSchema.parse(await response.json());
    assert.equal(next.roundId, first.roundId); assert.equal(next.sequence, first.sequence);
    keys.push(...next.courses.flatMap(course => course.items.map(item => item.artifactId)));
    cursor = next.cursor;
  }
  assert.equal(cursor, null); assert.equal(keys.length, 18); assert.equal(new Set(keys).size, 18);
  const listed = await f.request("/api/student/course-notices", cookie, { action: "list", requestId: crypto.randomUUID(), courseKey: firstCourse });
  const list = await listed.json(); assert.ok(list.cursor);
  assert.equal((await f.inbox(cookie, { cursor: list.cursor })).status, 409);
  const peer = await f.connect(); await f.collect(peer);
  assert.equal((await f.inbox(peer, { cursor: first.cursor })).status, 409);
  await f.collect(cookie);
  assert.equal((await f.inbox(cookie, { cursor: first.cursor })).status, 409);
});

test("an item the school deleted stays in the inbox as removed, with its last stored title and readable stored revision", async t => {
  const f = fixture(t), cookie = await f.connect();
  const first = await f.collect(cookie);
  const firstView = studentInboxSchema.parse(await (await f.inbox(cookie)).json());
  assert.ok(firstView.courses.every(course => course.items.every(entry => !entry.removed)), "a first collection reports no deletions");
  const stored = firstView.courses.find(course => course.courseKey === firstCourse)!.items[0]!;
  f.items.set("synthetic-source-101", f.items.get("synthetic-source-101")!.filter(entry => entry.itemId !== "notice-1"));
  const receipt = await f.collect(cookie);
  assert.notEqual(receipt.roundId, first.roundId);
  const response = await f.inbox(cookie);
  assert.equal(response.status, 200);
  const view = studentInboxSchema.parse(await response.json());
  const course = view.courses.find(course => course.courseKey === firstCourse)!;
  assert.equal(course.removals, "known");
  assert.deepEqual(course.items, [{ kind: "notice", title: "합성 강의실 변경", modifiedAt: "2099-01-01T00:00:00Z",
    artifactId: stored.artifactId, revisionId: stored.revisionId, classification: null, removed: true }]);
  assert.deepEqual(view.courses.find(course => course.courseKey === secondCourse)!.items, []);
  // The stored revision is never deleted: the exact last body still opens through the audited course read.
  const original = await f.request("/api/student/course-notices", cookie, { action: "read", requestId: crypto.randomUUID(),
    courseKey: firstCourse, artifactId: stored.artifactId, revisionId: stored.revisionId });
  assert.equal(original.status, 200);
  assert.equal((await original.json()).body, item("notice-1", "notice", "").body);
});

test("a course whose round could not compare complete scans says its removals are unknown", async t => {
  const f = fixture(t), cookie = await f.connect();
  await f.collect(cookie);
  f.faults.set("synthetic-source-102", "reauth_required");
  await f.collect(cookie);
  const view = studentInboxSchema.parse(await (await f.inbox(cookie)).json());
  assert.deepEqual(view.courses.map(course => [course.courseKey, course.state, course.removals]).sort(),
    [[firstCourse, "known", "known"], [secondCourse, "unknown", "unknown"]]);
});

test("a deleted assignment keeps its stored body but its LMS deadline is no longer offered", async t => {
  const f = fixture(t), cookie = await f.connect();
  f.items.get("synthetic-source-102")![0]!.dueAt = "2099-01-05T14:59:59Z";
  await f.collect(cookie);
  f.items.set("synthetic-source-102", []);
  await f.collect(cookie);
  const view = studentInboxSchema.parse(await (await f.inbox(cookie)).json());
  const [row] = view.courses.find(course => course.courseKey === secondCourse)!.items;
  assert.equal(row?.removed, true); assert.equal(row?.title, "합성 과제 안내");
  assert.equal(row && "dueAt" in row, false, "a deleted assignment's deadline is not proposed");
});
