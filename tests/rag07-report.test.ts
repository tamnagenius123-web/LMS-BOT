import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadEvalCorpus } from "../evals/rag07/corpus.js";
import { runEvaluation } from "../evals/rag07/harness.js";
import { buildReport, renderReport } from "../evals/rag07/report.js";
import { loadDenseRun } from "../evals/rag07/run-paid.js";

test("the committed report is exactly what the harness produces now, so a number cannot drift from its code", async () => {
  const dense = loadDenseRun();
  const report = buildReport(await runEvaluation(loadEvalCorpus(), { dense }), dense);
  assert.equal(readFileSync(new URL("../evals/rag07/REPORT.md", import.meta.url), "utf8"), renderReport(report));
});

test("the report names failures by query id and states what was not measured", async () => {
  const report = buildReport(await runEvaluation(loadEvalCorpus()));
  assert.equal(report.label, "synthetic, unadjudicated; not an acceptance result");
  const pack = report.arms.find(a => a.id === "sidecar-plan-rerank-pack")!;
  assert.ok(pack.status === "run" && pack.failures.supportLost.length > 0);
  assert.ok(report.notMeasured.some(n => /latency/.test(n)) && report.notMeasured.some(n => /dense/.test(n)));
  // Wall time is not part of the committed, deterministic report.
  assert.ok(!JSON.stringify(report).includes("totalMs"));
});
