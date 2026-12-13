import assert from "node:assert/strict";
import test from "node:test";
import { CORPUS_FAMILIES, loadEvalCorpus, validateEvalCorpus, type EvalCorpus } from "../evals/rag07/corpus.js";

const corpus = loadEvalCorpus();

test("the committed corpus has the memo's 120-query shape: 72 course, 24 wiki, 24 episode; 30 development and 90 protected", () => {
  const checked = validateEvalCorpus(corpus);
  assert.equal(checked.queries.length, 120);
  const byFamily = Object.fromEntries(CORPUS_FAMILIES.map(f => [f, checked.queries.filter(q => q.family === f).length]));
  assert.deepEqual(byFamily, { "course-rules": 12, "course-terminology": 12, "course-transcript": 12, "course-table": 12,
    "course-multisource": 12, "course-unanswerable": 12, wiki: 24, episode: 24 });
  assert.equal(checked.queries.filter(q => q.split === "development").length, 30);
  assert.equal(checked.queries.filter(q => q.split === "protected").length, 90);
  assert.match(corpus.provenance, /synthetic/);
  assert.match(corpus.provenance, /NOT adjudicated/);
});

test("every support quote resolves to exactly one span of its pinned source, so ground truth is coordinates, not chunks", () => {
  const checked = validateEvalCorpus(corpus);
  const f01 = checked.queries.find(q => q.id === "F01")!;
  const table = corpus.sources.find(s => s.id === "qnt-table")!;
  for (const span of f01.supportSets[0]!) assert.equal(table.text.slice(span.start, span.end), span.quote);
  // Multi-hop questions require their whole minimal support set (memo §5.3).
  assert.ok(checked.queries.filter(q => q.family === "course-multisource").every(q => q.supportSets[0]!.length >= 2));
});

test("the validator refuses corpora that would make the benchmark lie", () => {
  const mutate = (edit: (c: EvalCorpus) => void) => { const c = structuredClone(corpus); edit(c); return () => validateEvalCorpus(c); };
  const cases: [string, () => unknown, RegExp][] = [
    ["tampered source bytes", mutate(c => { c.sources[0]!.text += " "; }), /sha256/],
    ["quote not in source", mutate(c => { c.queries[0]!.supports[0]![0]![1] = "없는 문장입니다"; }), /quote/],
    ["ambiguous quote", mutate(c => { c.queries.find(q => q.id === "F01")!.supports[0]![0]![1] = "|"; }), /quote/],
    ["unknown source", mutate(c => { c.queries[0]!.supports[0]![0]![0] = "nope"; }), /unknown source/],
    ["support is also forbidden", mutate(c => { const q = c.queries[0]!; q.forbidden.push(q.supports[0]![0]![0]); }), /forbidden/],
    ["abstain with support", mutate(c => { c.queries.find(q => q.id === "U01")!.supports = [[["hum-syl", "출석 10%"]]]; }), /abstain/],
    ["group split across sides", mutate(c => { c.queries.find(q => q.id === "R01")!.split = "protected"; }), /group/],
    ["deleted episode used as support", mutate(c => { c.queries.find(q => q.id === "E01")!.supports = [[["e5", "가설검정이 어렵다"]]]; }), /deleted/],
    ["duplicate query id", mutate(c => { c.queries[1]!.id = c.queries[0]!.id; }), /duplicate/],
  ];
  for (const [label, run, message] of cases) assert.throws(run, message, label);
});
