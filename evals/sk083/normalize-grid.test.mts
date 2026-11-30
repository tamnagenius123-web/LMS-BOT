import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeGrid } from "./normalize-grid.mts";
import type { Cell } from "./scorer.ts";
const c = (row: number, col: number, text = "", rowSpan = 1, colSpan = 1, header = false): Cell =>
  ({ row, col, text, rowSpan, colSpan, header });
const normalize = (cells: Cell[]) => normalizeGrid({ rows: 3, cols: 3, cells }).cells;

test("horizontal span ignores only default empty placeholder and keeps genuine empty origin", () => {
  const origin = c(0, 0, "작성 안내", 1, 2, true), outside = c(0, 2);
  assert.deepEqual(normalize([outside, c(0, 1), origin]), [origin, outside]);
});
test("covered cell does not hide text, whitespace, header, or an extra span", () => {
  const origin = c(0, 0, "작성 안내", 1, 2, true);
  for (const x of [c(0, 1, "추가 내용"), c(0, 1, " "), c(0, 1, "", 1, 1, true), c(0, 1, "", 1, 2)])
    assert.throws(() => normalize([origin, x]), /non-placeholder/);
});
test("vertical span keeps empty origin outside its occupied column", () => {
  const origin = c(0, 0, "구분", 2, 1, true), outside = c(1, 1);
  assert.deepEqual(normalize([origin, c(1, 0), outside]), [origin, outside]);
});
test("duplicate coordinates and intersecting anchors are explicit errors", () => {
  assert.throws(() => normalize([c(0, 0, "구분"), c(0, 0, "구분")]), /duplicate/);
  assert.throws(() => normalize([c(0, 1, "세로", 2, 1), c(1, 0, "가로", 1, 2)]), /overlapping origin/);
});
