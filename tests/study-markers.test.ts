import assert from "node:assert/strict";
import test from "node:test";
import { HIGHLIGHTER_COVERAGE_MAX, placeMarkers } from "../packages/contracts/src/study-markers.js";

const body = [{ text: "기말고사는 12월 셋째 주 화요일입니다" }, { text: "3장이 제일 중요해요" }];

test("a marker sits at its first verbatim occurrence in its unit's body, never at a guessed position", () => {
  const out = placeMarkers(body, [
    { kind: "evidence", text: "12월 셋째 주" }, { kind: "keyword", text: "3장" },
    { kind: "memorization", text: "중간고사" }, { kind: "emphasis", text: "셋째 주 화요일" },
  ]);
  assert.deepEqual(out.placed, [
    { marker: 0, block: 0, start: 6, end: 14 }, { marker: 1, block: 1, start: 0, end: 2 }]);
  // not verbatim in the body, or overlapping an earlier marker: listed as unplaced, in marker order
  assert.deepEqual(out.unplaced, [2, 3]);
});

test("highlighter coverage counts only placed highlighter characters over the body", () => {
  const out = placeMarkers(body, [{ kind: "core-sentence", text: "기말고사는" }, { kind: "keyword", text: "3장" },
    { kind: "evidence", text: "없는 문장" }]);
  const total = body.reduce((n, b) => n + b.text.length, 0);
  assert.deepEqual(out.coverage, { marked: 5, total });
  assert.equal(HIGHLIGHTER_COVERAGE_MAX, 0.15);
});
