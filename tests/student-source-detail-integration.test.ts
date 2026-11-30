import assert from "node:assert/strict";
import test from "node:test";
import { studentSourceDetailSchema } from "../packages/contracts/src/student-source-detail.js";
import { DETAIL_BODY, DETAIL_TITLE, sourceDetailFixture } from "./student-source-detail-fixture.js";

test("an actual connected student opens a collected search result in full without a provider, then loses access on disconnect", async t => {
  const outbound = t.mock.method(globalThis, "fetch", async () => { throw new Error("external network forbidden"); });
  const f = await sourceDetailFixture(); t.after(f.close);
  const pin = { artifactId: f.source.artifactId, revisionId: f.source.revisionId };
  const list = await f.request("/api/student/notebooks", { action: "list-sources" });
  assert.equal(list.status, 200);
  assert.deepEqual((await list.json()).sources, [{ ...pin, title: DETAIL_TITLE }]);
  const selected = await f.request("/api/student/notebooks", { action: "select", notebookId: "semester",
    expectedRevisionId: null, sources: [pin] });
  assert.equal(selected.status, 200);
  const { sourceSet } = await selected.json();
  const selection = { notebookId: "semester", sourceSetRevisionId: sourceSet.revisionId };
  const searched = await f.request("/api/student/course-search", { ...selection, query: "기말고사", limit: 5, includeExcerpts: true });
  assert.equal(searched.status, 200);
  const search = await searched.json();
  assert.equal(search.mode, "lexical"); assert.equal(search.matches.length, 1);
  assert.ok(search.matches[0].excerpt.length < DETAIL_BODY.length);
  assert.equal(search.matches[0].ref.revisionId, pin.revisionId);
  const intent = { ...selection, source: pin };
  for (let i = 0; i < 2; i++) {
    const response = await f.request("/api/student/source-detail", intent);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const detail = studentSourceDetailSchema.parse(await response.json());
    assert.equal(detail.body, DETAIL_BODY); assert.equal(detail.title, DETAIL_TITLE);
    assert.deepEqual(detail.source, pin); assert.equal(detail.sourceUrl, "https://lms.fixture.invalid/notices/1");
    assert.ok(detail.dates.some(date => date.date === "2026-12-03"));
    assert.ok(detail.dates.some(date => date.status === "unresolved"));
    assert.ok(detail.dates.every(date => date.date !== "2099-01-01"));
  }
  // A newer committed body cannot silently replace the explicitly selected and still-granted original.
  const newer = await f.collect("새 공지 본문: 변경된 시험 범위입니다.");
  assert.notEqual(newer.revisionId, pin.revisionId);
  const historical = await f.request("/api/student/source-detail", intent);
  assert.equal(historical.status, 200); assert.equal((await historical.json()).body, DETAIL_BODY);
  const limited = await f.connect(false);
  assert.equal(limited, null, "an unverified connect issues no session (#753)");
  assert.equal((await f.request("/api/student/source-detail", intent, "")).status, 401);
  const peer = await f.connect(); assert.ok(peer);
  const denied = await f.request("/api/student/source-detail", intent, peer);
  assert.ok([404, 409].includes(denied.status)); assert.deepEqual(await denied.json(), {});
  const disconnected = await f.request("/api/student/disconnect", {}); assert.equal(disconnected.status, 200);
  const expired = await f.request("/api/student/source-detail", intent);
  assert.equal(expired.status, 401); assert.deepEqual(await expired.json(), {});
  assert.equal(f.bodyReads(), 2, "opening an original never recollects it");
  assert.equal(outbound.mock.callCount(), 0);
  const audit = JSON.stringify(f.db.sql.rows("SELECT * FROM action_audit WHERE action_id != ?", "lms-watch.fanout"));
  assert.ok(!audit.includes(DETAIL_BODY));
  for (const store of [f.authorities.state, ...f.authorities.identityStores.values(), ...f.authorities.secretStores.values()]) {
    if (store.sql.rows("SELECT name FROM sqlite_master WHERE name='paid_receipts'").length)
      assert.equal(store.sql.rows("SELECT count(*) AS count FROM paid_receipts")[0]?.count, 0);
  }
});

test("disconnecting the real identity session during detail audit withholds the already checked original", async t => {
  const f = await sourceDetailFixture(); t.after(f.close);
  const source = { artifactId: f.source.artifactId, revisionId: f.source.revisionId };
  const selected = await f.request("/api/student/notebooks", { action: "select", notebookId: "semester",
    expectedRevisionId: null, sources: [source] });
  assert.equal(selected.status, 200);
  const { sourceSet } = await selected.json();
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => {
    await complete(...args);
    f.audit.complete = complete;
    assert.equal((await f.request("/api/student/disconnect", {})).status, 200);
  };
  const response = await f.request("/api/student/source-detail", {
    notebookId: "semester", sourceSetRevisionId: sourceSet.revisionId, source,
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {});
  assert.ok(!JSON.stringify(f.db.sql.rows("SELECT result_json FROM action_audit WHERE action_id=?", "student.source-detail")).includes(DETAIL_BODY));
});
