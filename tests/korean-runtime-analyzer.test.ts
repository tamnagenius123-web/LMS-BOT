import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { koreanTerms, koreanQueryTerms, KOREAN_MORPH_ANALYZER } from "../packages/core/src/retrieval/korean-terms.js";

function run(request: unknown) {
  return spawnSync(process.execPath, ["--import", "tsx", "packages/runtime/src/main.ts", "--korean-terms"], {
    input: JSON.stringify(request), encoding: "utf8", timeout: 10000,
  });
}

test("the tenant runtime analyzes a source or query on stdin with the same released Korean dictionary as search", () => {
  const text = "이번 자료구조에서는 다음과 같이 표기합니다. 너비 우선 탐색(BFS)을 사용합니다.";
  const source = run({ mode: "source", revision: KOREAN_MORPH_ANALYZER, text });
  assert.equal(source.status, 0);
  const result = JSON.parse(source.stdout);
  assert.deepEqual(result, { revision: KOREAN_MORPH_ANALYZER, terms: koreanTerms(text, KOREAN_MORPH_ANALYZER) });
  assert.ok(result.terms.includes("m:자료구조"));
  assert.ok(result.terms.includes("a:bfs"));
  assert.ok(result.terms.includes("a:너비우선탐색"));
  assert.ok(!koreanTerms("너비 우선 탐색", KOREAN_MORPH_ANALYZER).includes("a:bfs"));
  const query = run({ mode: "query", revision: KOREAN_MORPH_ANALYZER, text: "자료구조에서" });
  assert.equal(query.status, 0);
  assert.deepEqual(JSON.parse(query.stdout).terms, koreanQueryTerms("자료구조에서", KOREAN_MORPH_ANALYZER));
});

test("an unsupported profile or oversized input fails with no source text in diagnostics", () => {
  for (const [revision, text] of [["future", "private-content"], [KOREAN_MORPH_ANALYZER, "private-content".repeat(8000)]]) {
    const failed = run({ mode: "query", revision, text });
    assert.notEqual(failed.status, 0);
    assert.equal(failed.stdout.trim(), "");
    assert.ok(!failed.stderr.includes("private-content"));
  }
});
