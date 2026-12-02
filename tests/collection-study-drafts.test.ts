import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort } from "../packages/contracts/src/model.js";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import { studyService } from "../workers/study/src/index.js";
import { kstCollectionWeek, roundStudyPacks } from "../workers/study/src/round-evidence.js";
import { runStudyDraftsAfterCollection } from "../workers/gateway/src/collection-study-drafts.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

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
      summary: "Summary", readCheck: "Ready?", selfTest: [], checkpoints: [], markers: [] };
  }
  return { provider: "openai", model: "fixture", effort: request.effort, text: JSON.stringify(value),
    receipt: { providerRequestId: request.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
} };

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
    assert.ok(await f.originals.readObserved(owner, { tenantId: owner.tenantId, ...draft.sourceMap[0] }));
    assert.equal((await f.request("/api/student/study-drafts", cookie,
      { action: "confirm", requestId: crypto.randomUUID(), draft: draft.draft })).status, 200);
  }
});
