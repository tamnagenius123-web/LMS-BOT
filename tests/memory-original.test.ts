import assert from "node:assert/strict";
import test from "node:test";
import { memoryOriginalFixture } from "./memory-original-fixture.js";
import { DETAIL_BODY, DETAIL_TITLE } from "./student-source-detail-fixture.js";

test("a verified reader opens an original only through their current memory card and observed course source", async t => {
  const f = await memoryOriginalFixture(); t.after(f.close);
  const read = (body: object, cookie?: string) => f.request("/memory/evidence", body, cookie);
  const success = await read(f.intent);
  assert.equal(success.status, 200);
  assert.equal(success.headers.get("cache-control"), "private, no-store");
  const { original } = await success.json();
  assert.equal(original.body, DETAIL_BODY);
  assert.equal(original.title, DETAIL_TITLE);
  assert.equal(original.artifactId, f.intent.source.artifactId);
  assert.equal(original.revisionId, f.intent.source.revisionId);
  async function denied(body: object, cookie?: string) {
    const response = await read(body, cookie);
    assert.ok([400, 401, 403, 404, 409, 410].includes(response.status), String(response.status));
    const payload = await response.text();
    assert.ok(!payload.includes("원문 마지막 문장입니다.") && !payload.includes(DETAIL_TITLE));
    assert.equal(Object.hasOwn(JSON.parse(payload), "original"), false);
  }
  await denied({ ...f.intent, source: { ...f.intent.source, revisionId: "wrong-revision" } });
  await denied({ ...f.intent, source: { ...f.intent.source, artifactId: "another-original" } });
  await denied({ ...f.intent, contentHash: "wrong-card-hash" });
  await denied(await f.seed("cross-course"));
  const foreign = await f.connect(true, "another-synthetic-reader");
  assert.ok(foreign); await denied(f.intent, foreign);
  const grants = await f.objects.list("memory/" + encodeURIComponent(f.owner.tenantId) + "/observed-originals/");
  assert.ok(grants.length > 0);
  const complete = f.audit.complete.bind(f.audit);
  let withdrawn = false;
  f.audit.complete = async (...args) => {
    await complete(...args);
    for (const key of grants) await f.objects.delete(key);
    withdrawn = true;
  };
  await denied(f.intent);
  assert.equal(withdrawn, true);
  f.audit.complete = complete;
  await denied(f.intent);
});

test("the linked assignment body opens under its canonical course section", async t => {
  const f = await memoryOriginalFixture("assignment"); t.after(f.close);
  const response = await f.request("/memory/evidence", f.intent);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).original.body, DETAIL_BODY);
});

test("withdrawing the observed original during the final memory card recheck withholds its title and body", async t => {
  const f = await memoryOriginalFixture(); t.after(f.close);
  const handle = f.broker.handle.bind(f.broker);
  let reads = 0;
  f.broker.handle = async (owner, intent) => {
    const result = await handle(owner, intent);
    if (intent.action === "read-original" && ++reads === 2) {
      assert.equal(result.status, 200);
      const grants = await f.objects.list("memory/" + encodeURIComponent(f.owner.tenantId) + "/observed-originals/");
      assert.ok(grants.length > 0);
      for (const key of grants) await f.objects.delete(key);
    }
    return result;
  };
  const response = await f.request("/memory/evidence", f.intent);
  assert.equal(reads, 2);
  assert.equal(response.status, 404);
  const payload = await response.json();
  assert.equal(Object.hasOwn(payload, "original"), false);
  assert.ok(!JSON.stringify(payload).includes(DETAIL_TITLE));
  assert.ok(!JSON.stringify(payload).includes("원문 마지막 문장입니다."));
});
