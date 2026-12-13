import assert from "node:assert/strict";
import test from "node:test";
import { BoundedCourseSearch } from "../packages/core/src/retrieval/bounded-course-search.js";

function unit(source: number, span: number, score: number) {
  const ref = { tenantId: "owner", artifactId: "source-" + source, revisionId: "r1",
    anchor: { kind: "span" as const, start: span * 10, end: span * 10 + 9 } };
  return { id: JSON.stringify([source, span]), score, ref, contentHash: "hash-" + source };
}

test("each matching original keeps its best exact passage at both bounds and before visible fillers", () => {
  const flood = Array.from({ length: 110 }, (_, i) => unit(0, i, 200 - i));
  const rare = Array.from({ length: 19 }, (_, i) => unit(i + 1, 7, 1));
  const input = [...flood, ...rare, unit(1, 8, 2)];
  const rank = (rows: typeof input) => {
    const search = new BoundedCourseSearch();
    for (const row of rows) search.add(row);
    return search.plan(10);
  };
  const plan = rank(input);
  assert.deepEqual(rank([...input].reverse()), plan);
  assert.deepEqual(rank([...input.filter((_, i) => i % 2), ...input.filter((_, i) => !(i % 2))]), plan);
  assert.equal(plan.pool.length, 64);
  assert.equal(plan.shortlist.length, 24);
  assert.equal(plan.visible.length, 10);
  assert.equal(plan.requiresSelectionNarrowing, false);
  assert.equal(plan.protectedCount, 20);
  for (const stage of [plan.pool, plan.shortlist]) {
    assert.equal(new Set(stage.slice(0, 20).map(row => row.ref.artifactId)).size, 20);
    assert.equal(new Set(stage.map(row => row.id)).size, stage.length);
    assert.deepEqual(stage.find(row => row.ref.artifactId === "source-1"), unit(1, 8, 2));
    assert.deepEqual(stage.find(row => row.ref.artifactId === "source-19"), unit(19, 7, 1));
  }
  assert.equal(new Set(plan.visible.map(row => row.ref.artifactId)).size, 10);
  assert.deepEqual(plan.pool.slice(20), flood.slice(1, 45));
  assert.deepEqual(plan.shortlist.slice(20), flood.slice(1, 5));
  assert.deepEqual(plan.visible, plan.shortlist.slice(0, 10));
});

test("equal-scored witnesses use UTF-8 binary ID order and one exact unit cannot consume two slots", () => {
  const search = new BoundedCourseSearch();
  const first = { ...unit(1, 1, 2), id: "\uE000" };
  const second = { ...unit(2, 1, 2), id: "𐀀" };
  search.add(second); search.add(first); search.add(first);
  assert.deepEqual(search.plan(10).visible, [first, second]);
});

test("an explicit legacy limit above 24 extends the protected shortlist with ranked fillers", () => {
  const search = new BoundedCourseSearch();
  for (let i = 0; i < 45; i++) search.add(unit(0, i, 100 - i));
  search.add(unit(1, 3, 1));
  for (const limit of [25, 30]) {
    const plan = search.plan(limit);
    assert.equal(plan.shortlist.length, 24);
    assert.equal(plan.visible.length, limit);
    assert.deepEqual(plan.visible.slice(0, 24), plan.shortlist);
    assert.deepEqual(plan.visible.slice(24), plan.pool.slice(24, limit));
    assert.deepEqual(plan.visible[1], unit(1, 3, 1));
  }
});

test("nonmatches reserve no slots and oversized legacy notebooks retain their score-ranked results", () => {
  const search = new BoundedCourseSearch();
  for (const score of [0, -1, NaN, Infinity]) search.add(unit(40, 0, score));
  assert.deepEqual(search.plan(1).visible, []);
  for (const n of [0, 31, 1.5]) assert.throws(() => search.plan(n), RangeError);
  for (let i = 0; i < 24; i++) search.add(unit(i, 0, 1));
  assert.equal(search.plan(30).visible.length, 24);
  assert.equal(search.plan(30).requiresSelectionNarrowing, false);
  search.add(unit(24, 0, 1));
  for (let i = 1; i <= 80; i++) search.add(unit(0, i, i + 1));
  const legacy = search.plan(30);
  assert.equal(legacy.requiresSelectionNarrowing, true);
  assert.equal(legacy.protectedCount, 0);
  assert.equal(legacy.pool.length, 64);
  assert.equal(legacy.shortlist.length, 24);
  assert.deepEqual(legacy.visible.map(row => row.score), Array.from({ length: 30 }, (_, i) => 81 - i));
});
