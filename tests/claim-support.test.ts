import assert from "node:assert/strict";
import test from "node:test";
import { checkClaims } from "../packages/core/src/retrieval/claim-support.js";
import type { PackedUnit } from "../packages/core/src/retrieval/token-packer.js";

const pack: PackedUnit[] = [
  { corpus: "course", id: "notice-1", label: "E1", text: "중간고사 반영률은 30%이며 기말고사는 40%입니다." },
  { corpus: "course", id: "syllabus", label: "E2", text: "중간고사 범위는 3주차부터 7주차까지입니다." },
];

test("every kept claim maps to the evidence that supports it, with the quote's exact offsets", () => {
  const result = checkClaims([
    { text: "중간고사는 성적의 30%를 차지합니다.", citations: [{ evidence: "E1", quote: "중간고사 반영률은 30%" }] },
    { text: "시험 범위는 3주차부터 7주차입니다.", citations: [{ evidence: "E2", quote: "3주차부터 7주차까지" }] },
  ], pack);
  assert.deepEqual(result.removed, []);
  assert.deepEqual(result.claims.map(c => c.id), ["C1", "C2"]);
  assert.deepEqual(result.claims[1]!.support, [{ corpus: "course", id: "syllabus", label: "E2", quote: "3주차부터 7주차까지",
    start: 9, end: 20 }]);
  assert.deepEqual(result.map, { C1: ["E1"], C2: ["E2"] });
});

test("unsupported claims are removed with a reason and never reach the map", () => {
  const result = checkClaims([
    { text: "출석은 10%입니다.", citations: [] },
    { text: "중간고사는 30%입니다.", citations: [{ evidence: "E9", quote: "중간고사 반영률은 30%" }] },
    { text: "중간고사는 30%입니다.", citations: [{ evidence: "E2", quote: "중간고사 반영률은 30%" }] },
    // The quote is real, but the claim's number is not in any cited quote.
    { text: "중간고사는 35%입니다.", citations: [{ evidence: "E1", quote: "중간고사 반영률은 30%" }] },
    { text: "기말고사는 40%입니다.", citations: [{ evidence: "E1", quote: "기말고사는 40%" }] },
  ], pack);
  assert.deepEqual(result.removed.map(r => r.reason), ["no-citation", "unknown-evidence", "quote-not-in-source", "number-not-in-source"]);
  assert.deepEqual(result.claims.map(c => [c.id, c.text]), [["C5", "기말고사는 40%입니다."]]);
  assert.deepEqual(result.map, { C5: ["E1"] });
});

test("a claim citing several passages keeps each quote's evidence; one bad citation removes the claim", () => {
  const both = checkClaims([{ text: "중간고사는 30%이고 범위는 7주차까지입니다.", citations: [
    { evidence: "E1", quote: "중간고사 반영률은 30%" }, { evidence: "E2", quote: "7주차까지" }] }], pack);
  assert.deepEqual(both.map, { C1: ["E1", "E2"] });
  const oneBad = checkClaims([{ text: "중간고사는 30%입니다.", citations: [
    { evidence: "E1", quote: "중간고사 반영률은 30%" }, { evidence: "E2", quote: "없는 문장" }] }], pack);
  assert.deepEqual(oneBad.claims, []);
  assert.equal(oneBad.removed[0]!.reason, "quote-not-in-source");
});
