import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { AuditPort } from "../packages/contracts/src/gateway.js";
import { collectionNamespace } from "../packages/vault/src/collection-store.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { NoticeClassificationStore } from "../workers/digest/src/notice-classification.js";
import gateway from "../workers/gateway/src/index.js";
import type { StudentConnectionPorts } from "../workers/gateway/src/durable/user-runtime-do.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

async function fixture(t: TestContext) {
  const db = nodeSqlitePort(); t.after(db.close);
  const audit = new SqliteAudit(db.sql), bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket);
  const vault = new VaultStore(objects), originals = new ObservedNotebookOriginals(objects, vault);
  const owner = { tenantId: "ssu", userId: "student" }, peer = { ...owner, userId: "peer" };
  const term = "2026 여름", code = "A/1% (실습)", stamp = "2026-01-01T00:00:00Z", courseKey = courseKeyOf(term, code, "01");
  const other = courseKeyOf(term, code, "02"), timetable = new TimetableStore(vault, { now: () => stamp, release: "fixture" });
  const enroll = async (sections: string[], bound = true) => {
    await timetable.sync({ ...owner, syncId: crypto.randomUUID(), term, capture: { sourceLocator: "fixture:timetable",
      records: sections.map(section => ({ courseCode: code, section, title: "동명 과목", meetings: [] })) },
      mappings: bound ? sections.map(section => ({ term, courseCode: code, section, service: "canvas", sourceId: "source" + section })) : [] });
  };
  await enroll(["01", "02"]);
  const state = { actor: owner, verified: true, canRead: true };
  const env = { AUDIT: audit as AuditPort, VAULT: bucket, STUDENT_OVERVIEW: timetableOverviewPort(timetable, term),
    APP_SESSIONS: { async readSession() { return { ...state.actor, ...(state.verified ? { studentMemoryVerified: true as const } : {}),
      enabledCapabilities: state.canRead ? ["read-source"] : [], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }; } },
    // U57: no collection receipt yet, so no stored item is known to be deleted.
    STUDENT_CONNECTION: { async connectionStatus() { return { record: null, generation: 1 }; } } as unknown as StudentConnectionPorts };
  async function seed(id: string, opts: { section?: string; sourceId?: string; kind?: RawItem["kind"]; peer?: boolean; revision?: string; body?: string;
    dueAt?: string; sourceLocator?: string; attachments?: RawItem["attachments"] } = {}) {
    const section = opts.section ?? "01", sourceId = opts.sourceId ?? "source" + section;
    const data: RawItem = { tenantId: owner.tenantId, courseKey: courseKeyOf(term, code, section), kind: opts.kind ?? "notice",
      sourceId, itemId: id, title: "공지 " + id, body: opts.body ?? "원문 " + id, sourceLocator: opts.sourceLocator ?? "fixture:original",
      attachments: opts.attachments ?? [], modifiedAt: stamp, bodyFetched: true, ...(opts.dueAt ? { dueAt: opts.dueAt } : {}) };
    const artifact: Artifact<RawItem> = { schemaVersion: "1", tenantId: owner.tenantId, artifactId: "raw/" + sourceId + "/" + id,
      revisionId: opts.revision ?? "r1", contentHash: id + (opts.revision ?? "r1"), kind: "RawItem", state: "complete",
      courseKey: data.courseKey, data, producer: { pluginId: "lms-watch", version: "1", runId: "test", release: "fixture" },
      observedAt: stamp, inputRefs: [], evidenceRefs: [], provenance: { state: "original", sourceLocator: data.sourceLocator } };
    const previous = await vault.headRevision(owner.tenantId, artifact.artifactId);
    await vault.putArtifact(artifact); await vault.commitHead(artifact, previous);
    await originals.observe(opts.peer ? peer : owner, artifact, async () => true);
    return { artifactId: artifact.artifactId, revisionId: artifact.revisionId };
  }
  const send = (intent: object, valid = true) => gateway.fetch(new Request("https://fixture.invalid/api/student/course-notices", {
    method: "POST", headers: { origin: "https://fixture.invalid", ...(valid ? { cookie: "__Host-lms-session=" + "q".repeat(43) } : {}) },
    body: JSON.stringify({ requestId: crypto.randomUUID(), courseKey, ...intent }),
  }), env);
  return { audit, bucket, db, env, courseKey, other, owner, peer, state, enroll, seed, send, vault };
}

test("date pages bind course, cursor and original revision and preserve unconfirmed body spans", async t => {
  const f = await fixture(t);
  const body = "제출은 2026년 6월 8일 자정까지입니다.";
  const assignment = await f.seed("a", { kind: "assignment", body });
  await f.seed("b", { body: "내일" });
  await f.seed("c", { kind: "video", body });
  await f.seed("d", { peer: true, body });
  await f.seed("e", { section: "02", body });
  await f.seed("f");
  const list = await (await f.send({ action: "list" })).json();
  assert.ok(list.cursor);
  assert.equal((await f.send({ action: "dates", cursor: list.cursor })).status, 409);
  const page = await f.send({ action: "dates" });
  assert.equal(page.status, 200);
  const { sources, cursor } = await page.json();
  assert.ok(cursor);
  assert.equal((await f.send({ action: "list", cursor })).status, 409);
  assert.deepEqual(sources.map((source: { kind: string }) => source.kind), ["assignment", "notice"]);
  const [first, second] = sources;
  assert.deepEqual(Object.keys(first).sort(), ["artifactId", "cancellation", "dates", "kind", "revisionId", "title"]);
  assert.equal(first.artifactId, assignment.artifactId);
  assert.equal(first.revisionId, assignment.revisionId);
  assert.equal(first.dates.length, 1);
  assert.ok(first.dates[0].flags.includes("midnight-day-ambiguous"));
  assert.equal(second.dates[0].date, "2026-01-02");
  const detail = await f.send({ action: "date-source", ...assignment });
  assert.equal(detail.status, 200);
  const original = await detail.json();
  assert.equal(original.body, body);
  const candidate = first.dates[0];
  assert.equal(body.slice(candidate.span.start, candidate.span.end), candidate.text);
  assert.equal((await f.send({ action: "dates" }, false)).status, 401);
  f.state.canRead = false;
  assert.equal((await f.send({ action: "dates" })).status, 403);
  f.state.canRead = true;
  await f.enroll(["01"], false);
  assert.equal((await f.send({ action: "dates" })).status, 409);
  assert.equal((await f.send({ action: "dates", courseKey: f.other })).status, 404);
  f.env.STUDENT_OVERVIEW.readOverview = async () => { throw Error("unavailable"); };
  assert.equal((await f.send({ action: "dates" })).status, 503);
});

// U54: an assignment whose description omits its deadline still shows as due. The LMS deadline is offered as one
// 'LMS 마감' candidate in KST that cites the assignment revision; it is a candidate the student confirms, like body dates.
test("the dates route offers an assignment's LMS deadline in KST as an 'LMS 마감' candidate citing the assignment", async t => {
  const f = await fixture(t);
  const late = await f.seed("a", { kind: "assignment", body: "보고서를 제출하세요.", dueAt: "2026-12-14T14:59:59Z" });
  const midnight = await f.seed("b", { kind: "assignment", body: "", dueAt: "2026-12-14T15:00:00Z" });
  await f.seed("c", { kind: "assignment", body: "마감 없음" });
  await f.seed("d", { body: "공지", dueAt: "2026-12-14T14:59:59Z" });
  const { sources } = await (await f.send({ action: "dates" })).json();
  const byId = new Map(sources.map((source: { artifactId: string }) => [source.artifactId, source]));
  assert.deepEqual(byId.get(late.artifactId), { ...late, kind: "assignment", title: "공지 a", dates: [],
    lmsDeadline: { label: "LMS 마감", dueAt: "2026-12-14T14:59:59Z", date: "2026-12-14", time: "23:59" }, cancellation: null });
  assert.deepEqual((byId.get(midnight.artifactId) as { lmsDeadline: object }).lmsDeadline,
    { label: "LMS 마감", dueAt: "2026-12-14T15:00:00Z", date: "2026-12-15", time: "00:00" });
  for (const source of sources) if (source.title !== "공지 a" && source.title !== "공지 b") assert.equal("lmsDeadline" in source, false);
});

test("the student's timetable opens only current, personally observed notices for its exact source and section", async t => {
  const f = await fixture(t);
  const wanted = await f.seed("wanted"), other = await f.seed("other", { section: "02" }), peer = await f.seed("peer", { peer: true });
  const wrongSource = await f.seed("previous", { sourceId: "older" }), assignment = await f.seed("homework", { kind: "assignment" });
  const notices = []; let cursor: string | null = null;
  do {
    const response = await f.send({ action: "list", ...(cursor ? { cursor } : {}) });
    assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "private, no-store");
    const page = await response.json(); notices.push(...page.notices); cursor = page.cursor;
  } while (cursor);
  assert.deepEqual(notices, [{ ...wanted, title: "공지 wanted" }]);
  assert.deepEqual(await (await f.send({ action: "read", ...wanted })).json(), { title: "공지 wanted", body: "원문 wanted",
    classification: null, sourceUrl: null, attachmentCount: 0 });
  for (const ref of [other, peer, wrongSource]) assert.equal((await f.send({ action: "read", ...ref })).status, 404);
  assert.equal((await f.send({ action: "read", ...assignment })).status, 200);
  assert.doesNotMatch(JSON.stringify(f.db.sql.rows("SELECT * FROM action_audit")), /공지 wanted|원문 wanted|raw\/source01/);
});

test("only ordinary notice detail discloses stored evidence, after rechecking the student's grant", async t => {
  const f = await fixture(t), body = "시험 범위를 확인하세요.", pin = await f.seed("exam", { body });
  let generations = 0;
  const store = new NoticeClassificationStore({ vault: f.vault, release: "fixture", modelProfileRevision: "fixture-profile",
    now: () => "2026-01-01T00:00:00Z", model: { async generate() {
      generations++;
      return { provider: "openai", model: "fixture-model", effort: "medium",
        text: JSON.stringify({ categories: [{ kind: "exam", start: 0, end: 2 }], urgency: { level: "unspecified", spans: [] } }),
        receipt: { providerRequestId: "fixture-generation", inputTokens: 4, outputTokens: 2, accountedUSD: 0, accounting: "conservative-upper-bound" } };
    } } });
  const saved = await store.classify({ ...f.owner, source: { ...pin, tenantId: f.owner.tenantId }, runId: "fixture" });
  assert.equal(saved.status, "classified");
  const detail = await f.send({ action: "read", ...pin });
  assert.equal(detail.status, 200);
  assert.deepEqual(await detail.json(), { title: "공지 exam", body, classification: {
    categories: [{ kind: "exam", evidence: { start: 0, end: 2, text: "시험" } }],
    urgency: { level: "unspecified", evidence: [] },
  }, sourceUrl: null, attachmentCount: 0 });
  assert.deepEqual(await (await f.send({ action: "date-source", ...pin })).json(), { title: "공지 exam", body });
  assert.equal(generations, 1);
  assert.doesNotMatch(JSON.stringify(f.db.sql.rows("SELECT * FROM action_audit")), /시험 범위|fixture-generation/);

  const overview = f.env.STUDENT_OVERVIEW.readOverview;
  let reads = 0;
  // Publish a personal replacement while the old exact-detail request is in flight.
  const old = (await f.vault.readRevision({ tenantId: f.owner.tenantId, ...pin }))!;
  const replacement = { ...old, artifactId: (await collectionNamespace(f.owner)) + "/" + pin.artifactId,
    revisionId: "personal-r2" };
  await f.vault.putArtifact(replacement);
  f.env.STUDENT_OVERVIEW.readOverview = async (...args) => {
    if (++reads === 3) await f.vault.commitHead(replacement, null);
    return overview(...args);
  };
  const shadowed = await f.send({ action: "read", ...pin });
  assert.equal(shadowed.status, 409);
  assert.deepEqual(await shadowed.json(), {});
  reads = 0;
  f.env.STUDENT_OVERVIEW.readOverview = async (...args) => {
    if (++reads === 2) {
      const grants = await f.bucket.list({ prefix: "memory/ssu/observed-originals/" });
      for (const row of grants.objects) await f.bucket.delete(row.key);
    }
    return overview(...args);
  };
  const revoked = await f.send({ action: "read", ...pin });
  assert.equal(revoked.status, 404);
  assert.deepEqual(await revoked.json(), {});
});

test("a previous personal grant cannot disclose an old head, a peer's replacement, or a deleted notice", async t => {
  const f = await fixture(t);
  const before = await f.seed("changed"), after = await f.seed("changed", { revision: "r2", peer: true });
  for (const ref of [before, after]) assert.equal((await f.send({ action: "read", ...ref })).status, 404);
  assert.deepEqual(await (await f.send({ action: "list" })).json(), { notices: [], cursor: null });
  const removed = await f.seed("removed");
  await f.vault.deleteHead(f.owner.tenantId, removed.artifactId);
  assert.equal((await f.send({ action: "read", ...removed })).status, 404);
});

test("lack of enrollment, unresolved collection, bad keys and unavailable services have distinct readbacks", async t => {
  const f = await fixture(t);
  assert.equal((await f.send({ action: "list" }, false)).status, 401);
  for (const courseKey of ["", "loose", "2026-2/A", "2026-2//01", "2026-2/A%2fB/01", "2026-2/A%FF/01"]) {
    assert.equal((await f.send({ action: "list", courseKey })).status, 400);
  }
  assert.equal((await f.send({ action: "list", sourceId: "x" })).status, 400);
  assert.equal((await f.send({ action: "read", artifactId: "x", revisionId: "r", tenantId: "x" })).status, 400);
  f.state.verified = false;
  assert.equal((await f.send({ action: "list" })).status, 401);
  f.state.verified = true;
  f.state.canRead = false;
  assert.equal((await f.send({ action: "list" })).status, 403);
  f.state.canRead = true;
  await f.enroll(["01"], false);
  assert.equal((await f.send({ action: "list" })).status, 409);
  assert.equal((await f.send({ action: "list", courseKey: f.other })).status, 404);
  f.state.actor = f.peer;
  assert.equal((await f.send({ action: "list" })).status, 409);
  f.env.STUDENT_OVERVIEW.readOverview = async () => { throw Error("read unavailable"); };
  assert.equal((await f.send({ action: "list" })).status, 503);
});

test("removing enrollment or withdrawing an observation during disclosure withholds the original", async t => {
  const f = await fixture(t), ref = await f.seed("retired");
  const overview = f.env.STUDENT_OVERVIEW.readOverview;
  let reads = 0;
  f.env.STUDENT_OVERVIEW.readOverview = async (...args) => {
    if (++reads === 2) await f.enroll(["02"]);
    return overview(...args);
  };
  const retired = await f.send({ action: "read", ...ref });
  assert.equal(retired.status, 404); assert.deepEqual(await retired.json(), {});
  await f.enroll(["01"]); reads = 0;
  f.env.STUDENT_OVERVIEW.readOverview = async (...args) => {
    if (++reads === 2) {
      const page = await f.bucket.list({ prefix: "memory/ssu/observed-originals/" });
      assert.equal(page.objects.length, 1);
      await f.bucket.delete(page.objects[0]!.key);
    }
    return overview(...args);
  };
  const revoked = await f.send({ action: "read", ...ref });
  assert.equal(revoked.status, 404); assert.deepEqual(await revoked.json(), {});
});

test("replaying the same read after audit completion cannot retain access across an account switch", async t => {
  const f = await fixture(t), ref = await f.seed("retained");
  const intent = { action: "read", requestId: "request", ...ref };
  assert.equal((await f.send(intent)).status, 200);
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); f.state.actor = f.peer; };
  const result = await f.send(intent);
  assert.equal(result.status, 403); assert.deepEqual(await result.json(), {});
});

// U52.1: the date read carries each stored notice's class-cancellation span (from its stored classification, read
// without a model call), whichever round stored it; a later revision that withdraws the cancellation drops it.
test("date pages carry a stored notice's class-cancellation span, and a withdrawing revision drops it", async t => {
  const f = await fixture(t);
  const cancel = "1월 2일 수업은 휴강합니다.", span = "수업은 휴강합니다";
  const classifier = (store: { kind: string; text: string }) => new NoticeClassificationStore({ vault: f.vault, release: "fixture",
    modelProfileRevision: "fixture-profile", now: () => "2026-01-01T00:00:00Z", model: { async generate(req) {
      const { body } = JSON.parse(req.input) as { body: string }, at = body.indexOf(store.text);
      return { provider: "openai", model: "fixture-model", effort: "medium", text: JSON.stringify({
        categories: [{ kind: store.kind, start: Math.max(at, 0), end: at >= 0 ? at + store.text.length : 2 }], urgency: { level: "unspecified", spans: [] } }),
        receipt: { providerRequestId: "fixture", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
    } } });
  // round 1: a cancellation notice (classified) and an ordinary one (unclassified)
  const pin = await f.seed("cancel", { body: cancel });
  await f.seed("plain", { body: "1월 3일 실습은 합니다." });
  assert.equal((await classifier({ kind: "class-cancellation", text: span }).classify({ ...f.owner, source: { ...pin, tenantId: f.owner.tenantId }, runId: "r1" })).status, "classified");
  // round 2 stores nothing new: the date read still serves the stored span
  const read = async () => (await (await f.send({ action: "dates" })).json()).sources as Array<{ artifactId: string; cancellation: unknown }>;
  const first = await read();
  assert.deepEqual(first.find(x => x.artifactId === pin.artifactId)?.cancellation, { start: cancel.indexOf(span), end: cancel.indexOf(span) + span.length, text: span });
  assert.equal(first.find(x => x.artifactId !== pin.artifactId)?.cancellation, null, "an unclassified notice carries no span");
  // a later revision says class runs as usual and is classified general: the span is gone
  const revised = "1월 2일 수업은 정상 진행합니다.";
  const pin2 = await f.seed("cancel", { body: revised, revision: "r2" });
  await classifier({ kind: "general", text: "수업은" }).classify({ ...f.owner, source: { ...pin2, tenantId: f.owner.tenantId }, runId: "r2" });
  assert.equal((await read()).find(x => x.artifactId === pin2.artifactId)?.cancellation, null);
});

// U125: an assignment whose own body says it is cancelled keeps its 'LMS 마감' candidate, marked with the body's
// assignment-cancellation span (its stored classification of this exact revision, read without a model call).
test("an assignment's LMS deadline carries its body's stored assignment-cancellation span, never dropped", async t => {
  const f = await fixture(t);
  const body = "<p>이번 과제는 <b>취소되었습니다</b>. 제출하지 않아도 됩니다.</p>", span = "취소되었습니다";
  const classifier = (kind: string, text: string) => new NoticeClassificationStore({ vault: f.vault, release: "fixture",
    modelProfileRevision: "fixture-profile", now: () => "2026-01-01T00:00:00Z", model: { async generate(req) {
      const { body: read } = JSON.parse(req.input) as { body: string }, at = read.indexOf(text);
      return { provider: "openai", model: "fixture-model", effort: "medium", text: JSON.stringify({
        categories: [{ kind, start: at, end: at + text.length }], urgency: { level: "unspecified", spans: [] } }),
        receipt: { providerRequestId: "fixture", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
    } } });
  const due = "2026-12-14T14:59:59Z";
  const cancelled = await f.seed("cancelled", { kind: "assignment", body, dueAt: due });
  const plain = await f.seed("plain", { kind: "assignment", body: "<p>보고서를 제출하세요.</p>", dueAt: due });
  assert.equal((await classifier("assignment-cancellation", span).classify({ ...f.owner, source: { ...cancelled, tenantId: f.owner.tenantId }, runId: "r1" })).status, "classified");
  assert.equal((await classifier("submission", "제출하세요").classify({ ...f.owner, source: { ...plain, tenantId: f.owner.tenantId }, runId: "r1" })).status, "classified");
  type Source = { artifactId: string; lmsDeadline?: { date: string; bodyCancellation?: unknown }; cancellation: unknown };
  const read = async () => (await (await f.send({ action: "dates" })).json()).sources as Source[];
  const first = await read(), mark = first.find(x => x.artifactId === cancelled.artifactId)!;
  assert.equal(mark.lmsDeadline?.date, "2026-12-14", "the LMS deadline stays a candidate");
  assert.deepEqual(mark.lmsDeadline?.bodyCancellation, { start: body.indexOf(span), end: body.indexOf(span) + span.length, text: span });
  assert.equal(mark.cancellation, null, "an assignment cancellation is not a class cancellation");
  assert.equal("bodyCancellation" in first.find(x => x.artifactId === plain.artifactId)!.lmsDeadline!, false);
  // a later revision reinstates it and is classified as a submission: the mark is gone, the deadline stays
  const revised = "<p>과제를 다시 진행합니다. 제출하세요.</p>";
  const pin2 = await f.seed("cancelled", { kind: "assignment", body: revised, dueAt: due, revision: "r2" });
  await classifier("submission", "제출하세요").classify({ ...f.owner, source: { ...pin2, tenantId: f.owner.tenantId }, runId: "r2" });
  const again = (await read()).find(x => x.artifactId === pin2.artifactId)!;
  assert.equal(again.lmsDeadline?.date, "2026-12-14");
  assert.equal("bodyCancellation" in again.lmsDeadline!, false);
});

test("an attachment-only notice reads with its attachment count and the LMS link, never the file locators", async t => {
  const f = await fixture(t), lms = "https://canvas.ssu.ac.kr/courses/1/discussion_topics/9";
  const files = [{ name: "", sourceLocator: "https://canvas.ssu.ac.kr/files/555/download" },
    { name: "", sourceLocator: "https://canvas.ssu.ac.kr/files/556/download" }];
  const pin = await f.seed("files", { body: "", sourceLocator: lms, attachments: files });
  const read = await f.send({ action: "read", ...pin });
  assert.equal(read.status, 200);
  const detail = await read.json();
  assert.deepEqual(detail, { title: "공지 files", body: "", classification: null, sourceUrl: lms, attachmentCount: 2 });
  assert.doesNotMatch(JSON.stringify(detail), /\/files\//);
  // The date projection is unchanged: it never carries the link or the attachments.
  assert.deepEqual(await (await f.send({ action: "date-source", ...pin })).json(), { title: "공지 files", body: "" });
  // A locator that carries a capability never becomes a browser link.
  const signed = await f.seed("signed", { sourceLocator: lms + "?verifier=abc", attachments: files.slice(0, 1) });
  assert.deepEqual(await (await f.send({ action: "read", ...signed })).json(),
    { title: "공지 signed", body: "원문 signed", classification: null, sourceUrl: null, attachmentCount: 1 });
});

test("U57: without the student connection the dates route cannot know deletions, so it withholds dates", async t => {
  const f = await fixture(t);
  await f.seed("a", { body: "2026년 12월 10일 시험" });
  const response = await gateway.fetch(new Request("https://fixture.invalid/api/student/course-notices", {
    method: "POST", headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) },
    body: JSON.stringify({ action: "dates", requestId: crypto.randomUUID(), courseKey: f.courseKey }) }), { ...f.env, STUDENT_CONNECTION: undefined });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {});
});
