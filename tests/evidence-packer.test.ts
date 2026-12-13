import assert from "node:assert/strict";
import test from "node:test";
import { packEvidence, renderPack, type PackBudget, type PackCandidate } from "../packages/core/src/retrieval/token-packer.js";

const chars = (max: number): PackBudget => ({ tokenizerRevision: "chars-1", maxTokens: max, countInput: s => s.length });
const unit = (id: string, text: string, groups?: string[]): PackCandidate =>
  ({ corpus: "course", id, label: id.toUpperCase(), text, ...(groups && { groups }) });
const ids = (units: readonly { id: string }[]) => units.map(u => u.id);

test("discretionary evidence fills the budget in reranked order and every cut is reported", () => {
  const order = [unit("a", "가".repeat(40)), unit("b", "나".repeat(80)), unit("c", "다".repeat(30)), unit("d", "라".repeat(10))];
  const pack = packEvidence(order, chars(100));
  assert.equal(pack.status, "packed");
  // b does not fit after a, but the smaller c and d still do: the packer keeps trying in order.
  assert.deepEqual(ids(pack.units), ["a", "c", "d"]);
  assert.deepEqual(pack.dropped, [{ corpus: "course", id: "b", reason: "budget" }]);
  assert.equal(pack.input, renderPack(pack.units));
  assert.equal(pack.tokens, pack.input.length);
  assert.ok(pack.tokens <= 100);
  assert.deepEqual(pack.receipt, { tokenizerRevision: "chars-1", maxTokens: 100, tokens: pack.tokens,
    required: { units: 0, groups: 0 }, discretionary: { kept: 3, dropped: 1 } });
});

test("a protected group is kept whole ahead of higher-ranked discretionary text", () => {
  const order = [unit("top", "가".repeat(60)), unit("row1", "표 머리", ["table"]), unit("row2", "표 행 1".repeat(5), ["table"]),
    unit("fix", "정정 공지", ["fix"])];
  const pack = packEvidence(order, chars(70));
  assert.equal(pack.status, "packed");
  assert.deepEqual(ids(pack.units), ["row1", "row2", "fix"]);
  assert.deepEqual(pack.dropped, [{ corpus: "course", id: "top", reason: "budget" }]);
  assert.deepEqual(pack.receipt.required, { units: 3, groups: 2 });
});

test("duplicate text is dropped once, but a protected duplicate is never dropped", () => {
  const order = [unit("a", "같은 본문"), unit("b", "같은 본문"), unit("c", "같은 본문", ["notice"])];
  const pack = packEvidence(order, chars(1000));
  assert.deepEqual(ids(pack.units), ["a", "c"]);
  assert.deepEqual(pack.dropped, [{ corpus: "course", id: "b", reason: "duplicate-text" }]);
});

test("required evidence that alone overflows becomes a sectioned plan, never a silent prune", () => {
  // Groups sharing a unit are one indivisible block.
  const order = [unit("p1", "가".repeat(40), ["pair"]), unit("p2", "나".repeat(40), ["pair", "support"]),
    unit("s1", "다".repeat(10), ["support"]), unit("t1", "라".repeat(50), ["table"]), unit("big", "마".repeat(300), ["huge"]),
    unit("free", "바".repeat(5))];
  const pack = packEvidence(order, chars(120));
  assert.equal(pack.status, "sectioned");
  assert.deepEqual(pack.sections!.map(s => ids(s.units)), [["p1", "p2", "s1"], ["t1", "free"]]);
  for (const s of pack.sections!) assert.ok(s.tokens <= 120 && s.input === renderPack(s.units));
  // A single group larger than the whole budget is reported, not cut.
  assert.deepEqual(pack.unpackable, [{ groups: ["huge"], members: [{ corpus: "course", id: "big" }] }]);
  assert.deepEqual(pack.units, []);
  assert.deepEqual(pack.dropped, []);
});

test("invalid budgets, labels and tokenizer readings are refused", () => {
  assert.throws(() => packEvidence([unit("a", "x")], chars(0)), RangeError);
  assert.throws(() => packEvidence([unit("a", "x"), unit("a", "y")], chars(10)), RangeError);
  assert.throws(() => packEvidence([unit("a", "x"), { ...unit("b", "y"), label: "A" }], chars(10)), RangeError);
  assert.throws(() => packEvidence([unit("a", "x")], { ...chars(10), countInput: () => Number.NaN }), RangeError);
  assert.deepEqual(packEvidence([], chars(10)).units, []);
});
