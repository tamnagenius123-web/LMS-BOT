import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort } from "../packages/contracts/src/model.js";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import { studyService } from "../workers/study/src/index.js";
import { kstCollectionWeek, roundStudyPacks } from "../workers/study/src/round-evidence.js";
import { runStudyDraftsAfterCollection } from "../workers/gateway/src/collection-study-drafts.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";

test("a collection week starts on the Monday in Korea", () => {
  assert.equal(kstCollectionWeek("2026-11-29T14:59:59Z"), "수집주-2026-11-23");
  assert.equal(kstCollectionWeek("2026-11-29T15:00:00Z"), "수집주-2026-11-30");
});

test("private study evidence requires a committed course snapshot and a current personal grant", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const packs = await roundStudyPacks(f.objects, owner, receipt.snapshotRef);
  assert.equal(packs.length, 2);
  const peer = { tenantId: "app:" + "e".repeat(32), userId: "app:" + "e".repeat(32) };
  assert.deepEqual(await roundStudyPacks(f.objects, peer, receipt.snapshotRef), []);
  assert.deepEqual(await roundStudyPacks(f.objects, owner, { ...receipt.snapshotRef, revisionId: "other" }), []);
  for (const key of await f.objects.list("memory/" + encodeURIComponent(owner.tenantId) + "/observed-originals/")) await f.objects.delete(key);
  assert.deepEqual(await roundStudyPacks(f.objects, owner, receipt.snapshotRef), []);
});

const model: ModelPort = { async generate(request) {
  const payload = JSON.parse(request.input);
  let value: unknown = { title: "Study draft", overview: "Summary" };
  if (request.task === "study-outline") value = { units: [{ unitId: "one", header: "Evidence",
    memberArtifactIds: payload.members.map((m: { artifactId: string }) => m.artifactId), expectedSelfTest: 0, expectedCheckpoints: 0 }] };
  if (request.task === "study-unit") {
    const source = payload.sources[0];
    value = { cue: "Review", blocks: [{ kind: "body", text: "Review the reading", locator: source.locator,
      evidence: { artifactId: source.artifactId, revisionId: source.revisionId, anchor: { kind: "body" } } }],
      summary: "Summary", readCheck: "Ready?", selfTest: [], checkpoints: [],
      // U51.2: one keyword marker, verbatim from its source (the builder re-reads it)
      markers: [{ kind: "keyword", text: String(source.text).slice(0, 2), evidence: { artifactId: source.artifactId, revisionId: source.revisionId, anchor: { kind: "body" } } }] };
  }
  return { provider: "openai", model: "fixture", effort: request.effort, text: JSON.stringify(value),
    receipt: { providerRequestId: request.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
} };

test("student collect dispatches through STUDY with its own current session and an available generation grant", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const secrets = f.env.USER_SECRET!;
  let funded = false, sent = 0;
  // The school and the payer are fixtures. The gateway still verifies the issuing session, connection generation,
  // enrollment and actual stored originals on every round; there is no direct call to the post-collection helper.
  f.env.USER_SECRET = { ...secrets, get(id) {
    const secret = secrets.get(id);
    return new Proxy(secret, { get(target, key) {
      if (key === "domainPaidReady") return async (a: StudentCollectionAuthority, action: string) =>
        funded && action === "study-page-builder.build" && await studentCollectionAuthority(f.env).current(a);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
  f.env.STUDY = { async fetch(request) {
    const envelope = await request.clone().json();
    assert.equal(envelope.authority.tenantId, owner.tenantId);
    assert.equal(await studentCollectionAuthority(f.env).current(envelope.authority), true);
    sent++; return studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: model });
  } };
  const collect = async () => (await (await f.request("/api/student/collect", cookie, {})).json()).collection;
  f.faults.set("synthetic-source-102", "unavailable");
  assert.equal((await collect()).status, "blocked"); assert.equal(sent, 0);
  funded = true; f.faults.clear();
  assert.equal((await collect()).status, "committed");
  assert.ok(sent > 0);
  const list = await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "actual-drafts" });
  assert.equal(list.status, 200);
  const drafts = (await list.json()).drafts;
  assert.equal(drafts.length, sent);
  assert.ok(drafts.every((d: { state: string }) => d.state === "draft"));
  const first = sent;
  assert.equal((await collect()).status, "committed"); assert.equal(sent, first);
});

test("withdrawn source access between model stages prevents further generation and publication", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const tasks: string[] = [];
  const study = { fetch: (request: Request) => studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: {
    async generate(input) {
      tasks.push(input.task);
      for (const key of await f.objects.list("memory/" + encodeURIComponent(owner.tenantId) + "/observed-originals/")) await f.objects.delete(key);
      return model.generate(input);
    },
  } }) };
  await runStudyDraftsAfterCollection({ owner, receipt, study, bucket: f.env.VAULT!, ready: async () => true,
    authority: { ...owner, generation: 1, sessionDigest: "a".repeat(64) }, authorize: async () => {},
    overview: { readOverview: async () => ({ ...owner, ...await (await f.request("/api/student/overview", cookie)).json() }) } });
  assert.deepEqual(tasks, ["study-outline"]);
  assert.deepEqual((await f.vault.listHeadRefsPage(owner.tenantId, "study-page/", undefined, 10)).refs, []);
});

test("a committed collection builds each changed course once and the student reads and confirms the exact evidence", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const authority: StudentCollectionAuthority = { ...owner, generation: 1, sessionDigest: "a".repeat(64) };
  const sent: string[] = [];
  const study = { async fetch(request: Request) {
    const body = await request.clone().json();
    assert.deepEqual(body.authority, authority);
    sent.push(body.requestId);
    const response = await studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: model });
    const result = await response.clone().json();
    if (result.ok) assert.equal("detail" in result.value, false);
    return response;
  } };
  const overview = { async readOverview() { const res = await f.request("/api/student/overview", cookie); return { ...owner, ...await res.json() }; } };
  const base = { study, bucket: f.env.VAULT!, overview, owner, authority, receipt, authorize: async () => {} };
  await runStudyDraftsAfterCollection({ ...base, ready: async () => false });
  await runStudyDraftsAfterCollection({ ...base, owner: { ...owner, tenantId: "ssu" }, ready: async () => true });
  assert.equal(sent.length, 0);
  // The next collection contains no new revisions. It still resumes the missed study delivery.
  await runStudyDraftsAfterCollection({ ...base, study: { async fetch() { return new Response(null, { status: 503 }); } },
    ready: async () => true });
  f.reopen();
  const next = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  await runStudyDraftsAfterCollection({ ...base, receipt: next, ready: async () => true });
  await runStudyDraftsAfterCollection({ ...base, ready: async () => true });
  await runStudyDraftsAfterCollection({ ...base, ready: async () => true });
  assert.equal(new Set(sent).size, 2);
  assert.equal(sent.length, 2);
  const read = await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "read-built" });
  assert.equal(read.status, 200);
  const { drafts } = await read.json();
  assert.equal(drafts.length, 2);
  for (const draft of drafts) {
    assert.equal(draft.state, "draft");
    assert.equal(draft.weekKey, kstCollectionWeek(receipt.finishedAt));
    assert.equal(draft.sourceMap.length, 1);
    // U51.1: the whole unit reaches the student (cue, labelled body blocks, read check), each block with its evidence,
    // and never a source locator (a collected URL may carry a credential-bearing query).
    const unit = draft.units[0];
    assert.equal(unit.cue, "Review");
    assert.equal(unit.readCheck, "Ready?");
    assert.deepEqual(unit.body, [{ kind: "body", text: "Review the reading",
      evidence: { ...draft.sourceMap[0], anchor: { kind: "body" } } }]);
    assert.equal(JSON.stringify(draft).includes("sourceLocator"), false);
    assert.equal(JSON.stringify(unit).includes("locator"), false);
    // Each block's 원문 resolves: the exact stored original behind that evidence, and nothing outside the draft's sources.
    const source = async (evidence: unknown, pin = draft.draft) => f.request("/api/student/study-drafts", cookie,
      { action: "source", requestId: crypto.randomUUID(), draft: pin, evidence });
    const opened = await source({ artifactId: unit.body[0].evidence.artifactId, revisionId: unit.body[0].evidence.revisionId });
    assert.equal(opened.status, 200);
    const original = await f.originals.readObserved(owner, { tenantId: owner.tenantId, ...draft.sourceMap[0] });
    const shown = await opened.json();
    assert.deepEqual(shown, { kind: original!.data.kind, title: original!.data.title, text: original!.data.body,
      observedAt: original!.observedAt, segments: [] });
    // U51.2: markers reach the page with their evidence
    assert.deepEqual(unit.markers, [{ kind: "keyword", text: original!.data.body.slice(0, 2),
      evidence: { ...draft.sourceMap[0], anchor: { kind: "body" } } }]);
    const other = drafts.find((d: typeof draft) => d !== draft)!;
    assert.equal((await source(other.sourceMap[0])).status, 404, "a source outside this draft's sources is never read through it");
    assert.equal((await source(draft.sourceMap[0], { ...draft.draft, revisionId: "forged" })).status, 404);
    assert.ok(await f.originals.readObserved(owner, { tenantId: owner.tenantId, ...draft.sourceMap[0] }));
    assert.equal((await f.request("/api/student/study-drafts", cookie,
      { action: "confirm", requestId: crypto.randomUUID(), draft: draft.draft })).status, 200);
  }
});
