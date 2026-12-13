import assert from "node:assert/strict";
import test from "node:test";
import type { SourcePassage } from "../packages/core/src/retrieval/source-passages.js";
import { chunkPassage, type PassageBudget } from "../packages/core/src/retrieval/token-chunks.js";

// An explicit deterministic tokenizer for these fixtures. Production callers supply their released tokenizer.
const budget: PassageBudget = { tokenizerRevision: "fixture-codepoints-v1", maxTokens: 28, countInput: s => [...s].length };
function passage(text: string, kind: SourcePassage["kind"]): SourcePassage {
  return { id: "source-1", candidate: { corpus: "course", ref: { tenantId: "school", artifactId: "course", revisionId: "r1",
    anchor: { kind: "page", page: 3 } }, contentHash: "h" }, kind, representation: "parsed-markdown", representationHash: "m",
    start: 100, end: 100 + text.length, text, header: "수학", fidelity: [] };
}

test("long Korean text fits the measured input budget and reconstructs the exact source without breaking surrogate pairs", () => {
  const p = passage("📌 공지입니다.\r\n" + "도함수💡".repeat(18) + "\n마지막입니다.", "paragraph");
  const parts = chunkPassage(p, budget);
  assert.ok(parts.length > 2);
  assert.ok(parts.every(c => c.mode === "bounded"));
  assert.equal(parts.map(c => c.text).join(""), p.text);
  for (const c of parts) {
    assert.equal(c.text, p.text.slice(c.start - p.start, c.end - p.start));
    assert.equal(new TextDecoder().decode(new TextEncoder().encode(c.text)), c.text);
    assert.ok(budget.countInput(c.input) <= budget.maxTokens);
    assert.deepEqual(c.candidate, p.candidate);
  }
  assert.deepEqual(parts, chunkPassage(p, budget));
  assert.notDeepEqual(parts.map(c => c.id), chunkPassage(p, { ...budget, tokenizerRevision: "v2" }).map(c => c.id));
});

test("later table rows retain exact header coordinates; a single oversized row remains retrievable in the lexical index", () => {
  const header = "|점수|단위|\n|---|---|\n";
  const rows = ["|4|점|\n", "|5|점|\n", "|" + "아주길다".repeat(20) + "|점|\n", "|7|점|"];
  const p = passage(header + rows.join(""), "table");
  const parts = chunkPassage(p, { ...budget, maxTokens: 32 });
  assert.ok(parts.length >= 3);
  assert.equal(parts.map(c => c.text).join(""), rows.join(""));
  for (const c of parts) {
    assert.equal(c.text, p.text.slice(c.start - p.start, c.end - p.start));
    assert.deepEqual(c.support, { start: 100, end: 100 + header.length });
    assert.ok(c.input.includes(header));
    if (c.mode === "bounded") assert.ok(budget.countInput(c.input) <= 32);
    else assert.ok(c.text.includes("아주길다"));
  }
});

test("invalid tokenizer measurements are refused and a non-splittable table never invents columns", () => {
  const p = passage("표".repeat(100), "table");
  assert.throws(() => chunkPassage(p, { ...budget, countInput: () => NaN }));
  const parts = chunkPassage(p, budget);
  assert.equal(parts.length, 1);
  assert.equal(parts[0]?.mode, "lexical-only");
  assert.equal(parts[0]?.text, p.text);
});
