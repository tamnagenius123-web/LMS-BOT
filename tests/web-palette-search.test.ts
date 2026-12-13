import assert from "node:assert/strict";
import test from "node:test";
import { askNotebookQuestion, searchCourseMaterials, type SearchOutcome } from "../apps/web/src/memory/course-search.js";
import { originalRefusedLine, PALETTE_QUERY_MAX, paletteSearchView } from "../apps/web/src/options/c/palette-search.js";

// DP04.16: option C's palette searches the student's own notices and assignments through the existing
// /api/student/course-search route and asks cited questions through the existing notebook path. These tests pin the
// shared client outcomes and the palette's Korean states; synthetic ids only.
const pin = { notebookId: "nb-test-1", sourceSetRevisionId: "rev-test-1" };
const ref = (artifactId: string) => ({ tenantId: "tenant-test", artifactId, revisionId: "r1", anchor: { kind: "span" as const, start: 0, end: 12 } });
const hit = (id: string, title: string) => ({ ref: ref(id), title, excerpt: title + " 본문 일부" });
const LEAK = "LEAK-app:tenant-9f2 sk_test_DO_NOT_SHOW";
function fetcherReturning(status: number, body: unknown, seen: { url: string; body: any }[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}
const throwing = (error: unknown): typeof fetch => (async () => { throw error; }) as typeof fetch;

test("the shared search client posts the existing course-search intent and returns the mode the server used", async () => {
  const seen: { url: string; body: any }[] = [];
  const out = await searchCourseMaterials(pin, { query: "중간고사 범위" },
    fetcherReturning(200, { mode: "lexical", matches: [hit("a1", "중간고사 안내")], pagination: { page: 0, pageCount: 1 } }, seen));
  assert.equal(seen[0]!.url, "/api/student/course-search");
  assert.deepEqual({ ...seen[0]!.body, requestId: "x" }, { ...pin, requestId: "x", query: "중간고사 범위", limit: 10, includeExcerpts: true, page: 0 });
  assert.deepEqual(out, { kind: "results", mode: "lexical", matches: [hit("a1", "중간고사 안내")], pagination: { page: 0, pageCount: 1 } });
  const dense = await searchCourseMaterials(pin, { query: "범위", semantic: true }, fetcherReturning(200, { mode: "dense", matches: [] }, seen));
  assert.equal(seen[1]!.body.semantic, true);
  assert.equal(seen[1]!.body.page, undefined);
  assert.equal(dense.kind === "results" && dense.mode, "dense");
});

test("the client classifies refusals and failures without passing any response body through", async () => {
  for (const status of [401, 403, 404, 409] as const)
    assert.deepEqual(await searchCourseMaterials(pin, { query: "q" }, fetcherReturning(status, { detail: LEAK })), { kind: "denied", status });
  assert.deepEqual(await searchCourseMaterials(pin, { query: "q" }, fetcherReturning(503, { detail: LEAK })), { kind: "failed", cause: "server" });
  assert.deepEqual(await searchCourseMaterials(pin, { query: "q" }, fetcherReturning(200, { mode: "fuzzy", detail: LEAK })), { kind: "failed", cause: "invalid" });
  assert.deepEqual(await searchCourseMaterials(pin, { query: "q" }, throwing(new DOMException("t", "TimeoutError"))), { kind: "failed", cause: "timeout" });
  assert.deepEqual(await searchCourseMaterials(pin, { query: "q" }, throwing(new TypeError("Failed to fetch"))), { kind: "failed", cause: "offline" });
});

test("asking goes through the existing notebook ask path with the hits on screen, and a fallback stays a fallback", async () => {
  const seen: { url: string; body: any }[] = [];
  const passages = [{ evidence: ref("a1"), quote: "중간고사 범위는 3주차", stale: false }];
  const out = await askNotebookQuestion(pin, "범위가 어디야?", [ref("a1")],
    fetcherReturning(200, { status: "passages_only", reason: "no_route", passages }, seen));
  assert.equal(seen[0]!.url, "/api/student/notebooks");
  assert.equal(seen[0]!.body.action, "ask");
  assert.deepEqual(seen[0]!.body.passages, [{ artifactId: "a1", revisionId: "r1", anchor: { kind: "span", start: 0, end: 12 } }]);
  assert.equal(out.kind, "passages_only");
  assert.deepEqual(await askNotebookQuestion(pin, "q", [ref("a1")], fetcherReturning(401, { detail: LEAK })), { kind: "denied", status: 401 });
});

test("the palette states are honest Korean, name the mode actually used and never leak", () => {
  const status = (s: Parameters<typeof paletteSearchView>[0]) => paletteSearchView(s).status;
  assert.match(status({ phase: "no-notebook", query: "범위" }), /노트북을 먼저 고르면/);
  assert.deepEqual(paletteSearchView({ phase: "no-notebook", query: "범위" }).rows.map(r => r.kind), ["pick-notebook"]);
  assert.deepEqual(paletteSearchView({ phase: "idle", query: "범위" }).rows.map(r => [r.kind, r.lb]), [["search", "‘범위’ 공지·과제에서 찾기"]]);
  assert.match(status({ phase: "searching", query: "범위" }), /찾는 중/);
  const lexical = paletteSearchView({ phase: "done", query: "범위", outcome: { kind: "results", mode: "lexical", matches: [hit("a1", "중간고사 안내"), hit("a2", "과제 2")] } });
  assert.equal(lexical.status, "단어 검색 결과 2건");
  assert.doesNotMatch(JSON.stringify(lexical), /의미 검색/);
  assert.deepEqual(lexical.rows.map(r => r.kind), ["hit", "hit", "ask"]);
  assert.deepEqual(lexical.rows[0], { kind: "hit", lb: "중간고사 안내", sub: "중간고사 안내 본문 일부", index: 0, disabled: false });
  assert.equal(status({ phase: "done", query: "범위", outcome: { kind: "results", mode: "dense", matches: [hit("a1", "x")] } }), "의미 검색 결과 1건");
  assert.equal(status({ phase: "done", query: "범위", outcome: { kind: "results", mode: "lexical", matches: [] } }), "단어 검색에서 일치하는 공지나 과제가 없어요.");
  assert.match(status({ phase: "done", query: "범위", outcome: { kind: "results", mode: "lexical", matches: [hit("a1", "x")],
    pagination: { page: 0, pageCount: 3, requiresSelectionNarrowing: true } } }), /1\/3페이지.*노트북 선택 자료를 나눠/);
  const states: [SearchOutcome, RegExp][] = [
    [{ kind: "denied", status: 401 }, /로그인/], [{ kind: "denied", status: 403 }, /권한/], [{ kind: "denied", status: 409 }, /노트북 선택이 바뀌었어요/],
    [{ kind: "failed", cause: "server" }, /가져오지 못했어요/], [{ kind: "failed", cause: "timeout" }, /응답이 늦어/],
    [{ kind: "failed", cause: "offline" }, /오프라인/], [{ kind: "failed", cause: "invalid" }, /가져오지 못했어요/],
  ];
  for (const [outcome, pattern] of states) {
    const view = paletteSearchView({ phase: "done", query: "범위", outcome });
    assert.match(view.status, pattern);
    assert.doesNotMatch(JSON.stringify(view), /LEAK-|sk_test|tenant-/);
    assert.ok(view.rows.every(r => r.kind !== "hit"), "no results row for a refusal or failure");
  }
  // A notebook selection the server no longer accepts (404/409) offers the way back to 설정, not a dead end.
  for (const status of [404, 409] as const)
    assert.deepEqual(paletteSearchView({ phase: "done", query: "범위", outcome: { kind: "denied", status } }).rows.map(r => [r.kind, r.lb]),
      [["pick-notebook", "노트북 다시 고르기"]]);
});

test("U70: only a 409 says the notebook selection changed; one unreadable original is named, not blamed on the notebook", () => {
  const status = (code: 401 | 403 | 404 | 409) => paletteSearchView({ phase: "done", query: "범위", outcome: { kind: "denied", status: code } }).status;
  assert.match(status(409), /노트북 선택이 바뀌었어요/);
  for (const code of [401, 403, 404] as const) assert.doesNotMatch(status(code), /선택이 바뀌었어요/);
  assert.match(status(404), /노트북을 찾을 수 없어요/);
  const named = originalRefusedLine("[공지] 중간고사 범위 안내");
  assert.match(named, /‘\[공지\] 중간고사 범위 안내’ 원문을 지금 열 수 없어요/);
  assert.match(named, /다른 결과는 그대로/);
  assert.doesNotMatch(named, /노트북 선택이 바뀌었어요/);
  assert.match(originalRefusedLine(null), /^이 자료의 원문을 지금 열 수 없어요/);
  assert.match(originalRefusedLine("가".repeat(60)), /…’ 원문/);
});

test("U69: the ask row is one request per question: while its answer is pending it reads 답변 만드는 중 and is disabled", () => {
  const outcome: SearchOutcome = { kind: "results", mode: "lexical", matches: [hit("a1", "중간고사 안내")] };
  const ask = (asking: boolean) => paletteSearchView({ phase: "done", query: "범위", outcome, asking }).rows.find(r => r.kind === "ask");
  assert.deepEqual(ask(false), { kind: "ask", lb: "‘범위’ 이 결과로 묻기", sub: "인용 답변 · 원문 근거만", disabled: false });
  assert.deepEqual(ask(true), { kind: "ask", lb: "답변 만드는 중", sub: "답변이 오면 다시 물을 수 있어요", disabled: true });
});

test("U69: the palette query is capped at the gateway's 512 characters and says so; an over-long query offers no search", () => {
  assert.equal(PALETTE_QUERY_MAX, 512);
  const at = paletteSearchView({ phase: "idle", query: "가".repeat(512) });
  assert.match(at.status, /검색어는 512자까지/);
  assert.deepEqual(at.rows.map(r => r.kind), ["search"]);
  const over = paletteSearchView({ phase: "idle", query: "가".repeat(513) });
  assert.match(over.status, /검색어가 너무 길어요 · 512자 이하로 줄여 주세요/);
  assert.deepEqual(over.rows, [], "no search or retry row that the gateway would refuse");
  assert.equal(paletteSearchView({ phase: "idle", query: "범위" }).status, "");
});
