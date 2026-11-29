import assert from "node:assert/strict";
import test from "node:test";
import { synthesizeEvidence, type RetrievedPaper } from "../packages/core/src/evidence-synthesis.js";

const paper = (over: Partial<RetrievedPaper>): RetrievedPaper => ({
  url: "https://arxiv.org/abs/1",
  title: "Attention",
  year: 2017,
  authors: ["Vaswani"],
  stance: "support",
  claim: "Attention replaces recurrence.",
  ...over,
});

test("every row cites a retrieved paper, and the agreement denominator is that set", () => {
  const result = synthesizeEvidence({
    question: "Does attention replace recurrence?",
    papers: [
      paper({}),
      paper({ url: "https://arxiv.org/abs/2", title: "Survey", authors: null, year: null, stance: "oppose", claim: "Recurrence still matters." }),
      paper({ url: "https://arxiv.org/abs/3", title: "Mixed", stance: "mixed", claim: "It depends on the task." }),
    ],
    wantedClaims: ["Recurrence still matters.", "Transformers need no data."],
  });
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0]?.citation.text.includes("https://arxiv.org/abs/1"), true);
  assert.equal(result.rows[1]?.citation.gaps.includes("authors"), true);
  assert.deepEqual(result.agreement, { support: 1, oppose: 1, mixed: 1, denominator: 3 });
  assert.deepEqual(result.gaps, ["Transformers need no data."]);
  assert.equal(result.rows.some(row => row.claim === "Transformers need no data."), false);
});

test("an empty retrieved set does not invent agreement", () => {
  const result = synthesizeEvidence({
    question: "Is there a consensus?",
    papers: [],
    wantedClaims: ["Everyone agrees."],
  });
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.gaps, ["Everyone agrees."]);
  assert.equal(result.agreement.denominator, 0);
  assert.equal(result.agreement.support, 0);
});
