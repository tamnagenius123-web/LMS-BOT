// DP04.37 check 1, slice 3d: notebook retrieval. The real gateway handler over the protected notebook fixture
// (tests/protected-notebook-search-fixture.ts: A's synthetic originals and two published notebooks, a real
// UserKnowledgeMemory on SQLite). B aims A's notebook ids and source-set revisions at course-search (search and prepare)
// and must get the answer for an id that does not exist, both as another user of the same shared tenant and as another
// tenant; A's search reads the same afterwards. research-sources needs a RESEARCH_SOURCES binding no fixture provides
// (every call answers 503), so it is recorded in the inventory instead.
import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { protectedNotebookFixture } from "./protected-notebook-search-fixture.js";

for (const [label, b] of [["same shared tenant", { tenantId: "ssu", userId: "synthetic-peer" }],
  ["another tenant", { tenantId: "app:" + "b".repeat(32), userId: "app:" + "b".repeat(32) }]] as const) {
  test(`DP04.37 (1) retrieval, B in ${label}: B aiming A's notebook and revision gets the missing-id answer`, async t => {
    const f = await protectedNotebookFixture(); t.after(f.close);
    const a = await f.env.APP_SESSIONS!.readSession("");
    let actor: object = a!;
    f.env.APP_SESSIONS = { async readSession() { return { ...actor }; } } as never;
    const as = async (who: object, body: object) => {
      actor = who === a ? a! : { ...a!, ...who };
      const r = await gateway.fetch(new Request(f.origin + "/api/student/course-search", {
        method: "POST", headers: { origin: f.origin, cookie: "__Host-lms-session=" + f.cookie, "content-type": "application/json" },
        body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }) }), f.env);
      return { status: r.status, body: await r.text() };
    };
    const search = (notebookId: string, sourceSetRevisionId: string) => ({ notebookId, sourceSetRevisionId, query: f.query, includeExcerpts: true, limit: 10 });
    const before = await as(a!, search("small", f.small));
    assert.equal(before.status, 200, "A's own search works");
    const same = async (name: string, withA: object, missing: object) => {
      const theirs = await as(b, withA), none = await as(b, missing);
      await t.test(`${name} (${theirs.status})`, () => assert.deepEqual(theirs, none, name));
    };
    await same("search: A's notebook at A's revision", search("small", f.small), search("missing-notebook", "missing-revision"));
    await same("search: A's notebook name at a missing revision", search("large", "missing-revision"), search("missing-notebook", "missing-revision"));
    await same("prepare: A's notebook at A's revision", { action: "prepare", notebookId: "small", sourceSetRevisionId: f.small },
      { action: "prepare", notebookId: "missing-notebook", sourceSetRevisionId: "missing-revision" });
    await t.test("A's search reads the same afterwards", async () => {
      const after = await as(a!, search("small", f.small));
      assert.equal(after.status, before.status);
      assert.deepEqual(JSON.parse(after.body).results, JSON.parse(before.body).results);
    });
  });
}
