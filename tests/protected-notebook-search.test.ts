import assert from "node:assert/strict";
import test from "node:test";
import { protectedNotebookFixture } from "./protected-notebook-search-fixture.js";

test("a flood of higher-ranked spans cannot suppress another matching selected original on the student route", async t => {
  const f = await protectedNotebookFixture(); t.after(f.close);
  const res = await f.search("small", f.small);
  assert.equal(res.status, 200);
  const body = await res.json();
  const ids = new Set(body.matches.map((m: { ref: { artifactId: string } }) => m.ref.artifactId));
  assert.deepEqual(ids, new Set([f.flood.artifactId, f.witnesses[0]!.artifactId]));
  assert.ok(body.matches.length <= 10);
  assert.equal(body.mode, "lexical");
  const absent = await f.search("small", f.small, 0, "QQQ00000");
  assert.equal(absent.status, 200);
  assert.deepEqual((await absent.json()).matches, []);
});

test("later student result pages preserve all matching originals and recheck the pinned source set", async t => {
  const f = await protectedNotebookFixture(); t.after(f.close);
  const pages: { ref: { artifactId: string }; title: string }[] = [];
  const first = await f.search("large", f.large, 0);
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.pagination.page, 0);
  assert.ok(firstBody.pagination.pageCount >= 2 && firstBody.pagination.pageCount <= 3);
  pages.push(...firstBody.matches);
  for (let i = 1; i < firstBody.pagination.pageCount; i++) {
    const res = await f.search("large", f.large, i);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.pagination, { page: i, pageCount: firstBody.pagination.pageCount });
    assert.ok(body.matches.length > 0 && body.matches.length <= 10);
    pages.push(...body.matches);
  }
  assert.deepEqual(new Set(pages.map(m => m.ref.artifactId)), new Set([f.flood, ...f.witnesses].map(s => s.artifactId)));
  assert.equal(new Set(pages.map(m => JSON.stringify(m.ref))).size, pages.length);
  await f.deselectWitness();
  const stale = await f.search("large", f.large, 1);
  assert.equal(stale.status, 409);
  assert.equal((await stale.text()).includes("월요일"), false);
  await f.withdrawWitness();
  const revoked = await f.search("small", f.small, 0);
  assert.ok([404, 409].includes(revoked.status));
  assert.equal((await revoked.text()).includes("월요일"), false);
});

test("an older selection with 25 matching originals remains searchable and reports shortlist overflow to paged clients", async t => {
  const f = await protectedNotebookFixture(); t.after(f.close);
  const pin = await f.legacySelection();
  const old = await f.search("legacy", pin);
  assert.equal(old.status, 200);
  const legacyBody = await old.json();
  assert.deepEqual(Object.keys(legacyBody).sort(), ["evidence", "matches", "mode"]);
  assert.ok(legacyBody.matches.length > 0);
  const paged = await f.search("legacy", pin, 0);
  assert.equal(paged.status, 200);
  assert.equal((await paged.json()).pagination.requiresSelectionNarrowing, true);
});
