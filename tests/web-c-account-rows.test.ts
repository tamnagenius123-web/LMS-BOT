// Option C's account card and 설정 first screen (the 1440 E2E's findings #3 and #7 on d961b52): the 내 시간표 rows wear
// core's word for each course as a c tag, the rows that need the student lead and collected rows compress; a word every
// row shares is said once above the list. The connection's first step is c's ink key and 연결 해제 · 모든 기기에서
// 로그아웃 read as danger actions set apart; the 화면 settings come before the panes that only report state.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { courseRowPlan } from "../apps/web/src/options/c/account-rows.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const A = "test-2026-2:TST1001:01", B = "test-2026-2:TST1002:01", C = "test-2026-2:TST1003:01";
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: A, name: "테스트 과목 A", schedule: "월 1-2", room: null },
  { id: B, name: "테스트 과목 B", schedule: "화 5-6", room: null },
  { id: C, name: "테스트 과목 C", schedule: null, room: null },
] };
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null, ...patch,
});
const vmOf = (patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview: READY, connection: view(), now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
const MIXED = vmOf({ connection: view({ collection: { status: "blocked", reason: null, result: {
  roundId: "r1", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "round", revisionId: "1" }, status: "partial",
  courses: [{ courseKey: A, status: "collected" }, { courseKey: B, status: "failed", fault: "source_unavailable" },
    { courseKey: C, status: "awaiting-auth", fault: "reauth_required" }] } } }) });

test("rows that need the student lead: 로그인 확인 필요, then 수집 실패, then collected; each row keeps core's word", () => {
  const plan = courseRowPlan(MIXED, [A, B, C]);
  assert.deepEqual(plan.order, [C, B, A]);
  assert.deepEqual(plan.words.get(C), { state: "need", word: "로그인 확인 필요" });
  assert.deepEqual(plan.words.get(B), { state: "fail", word: "수집 실패" });
  assert.deepEqual(plan.words.get(A), { state: "ok", word: "수집 완료" });
  assert.equal(plan.shared, null, "different words stay on their rows");
});

test("a word every row shares is said once above the list, and the timetable's order stays", () => {
  const plan = courseRowPlan(vmOf(), [A, B, C]);
  assert.deepEqual(plan.order, [A, B, C]);
  assert.ok(plan.shared, "before a round every course says the same word");
  assert.equal(plan.shared!.state, "wait");
  assert.equal(plan.shared!.word, plan.words.get(A)!.word);
});

test("a row the model does not know keeps its place after the known ones and keeps the words on the rows", () => {
  const plan = courseRowPlan(MIXED, ["test-2026-2:TST9999:01", A, C]);
  assert.deepEqual(plan.order, [C, A, "test-2026-2:TST9999:01"]);
  assert.equal(plan.shared, null);
  assert.equal(courseRowPlan(vmOf(), [A]).shared, null, "one row wears its own tag");
});

test("core's rows carry the course id as a hook; option C dresses them only on live", () => {
  // setAttribute, the DOM subset core's panel already uses (tests/web-student-live.test.ts runs it on a fake without dataset)
  assert.match(readFileSync("apps/web/src/student-live.ts", "utf8"), /item\.setAttribute\("data-course", course\.id\);/);
  assert.match(readFileSync("apps/web/src/options/c/index.ts", "utf8"), /if \(live\) mountAccountRows\(app\);/);
});

// ---------- CSS: the same rule reader as web-c-live-polish ----------
const dir = "apps/web/src/options/c/";
const sheets = [`${dir}style.css`, ...readdirSync(`${dir}css`).filter(f => f.endsWith(".css")).map(f => `${dir}css/${f}`)];
const rules = sheets.flatMap(file => [...readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ selector: m[1]!.trim().replace(/\s+/g, " "), body: m[2]! })));
function selectors(list: string): string[] {
  const out: string[] = []; let depth = 0, from = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(") depth++; else if (c === ")") depth--;
    else if (c === "," && depth === 0) { out.push(list.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, list.slice(from).trim()];
}
function declared(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const r of rules) if (selectors(r.selector).includes(selector))
    for (const d of r.body.split(";")) { const at = d.indexOf(":"); if (at > 0) found[d.slice(0, at).trim()] = d.slice(at + 1).trim(); }
  return found;
}
const P = ".acct-slot .student-live";

test("the account card: the mark reads in SUIT, collected rows compress, the shared word sits above the rows", () => {
  assert.equal(declared(`${P} .live-mark`)["font-family"], "var(--f-ui)", "a Hangul label never in the pixel face");
  const row = `${P} #live-course-list > ul > li`;
  assert.equal(declared(`${row} > .c-row-tag`)["margin-left"], "auto", "the tag sits beside the row's key");
  const done = declared(`${row}[data-state="ok"]`);
  assert.equal(done["font-size"], "13px");
  assert.equal(done.background, "transparent");
  assert.equal(declared(`${row}[data-state="ok"] > button`)["min-height"], "30px", "a collected row's key steps down");
  assert.match(declared(`${row}[data-state="fail"]`)["box-shadow"] ?? "", /var\(--fail\)/);
  assert.match(declared(`${row}:is([data-state="need"], [data-state="fail"])`)["box-shadow"] ?? "", /var\(--need\)/);
  assert.equal(declared(`${P} #live-course-list > .c-rows-cap`).display, "flex");
});

test("the connection's first step is the ink key; 연결 해제 and 모든 기기에서 로그아웃 are danger actions set apart", () => {
  const first = declared(`${P} #live-connection > .live-actions > button:first-child:not([data-action="disconnect"])`);
  assert.equal(first.background, "var(--ink)");
  assert.equal(first.color, "var(--pane)");
  const danger = declared(`${P} :is([data-action="disconnect"], [data-sign-out="all"])`);
  assert.equal(danger.color, "var(--fail)");
  assert.equal(danger["margin-left"], "auto", "apart from the step beside it");
});

test("설정: 연결 and 화면 come before the AI, Workspace and attendance settings, and every report-only pane after them", () => {
  const source = readFileSync("apps/web/src/options/c/settings.ts", "utf8");
  const aside = /<aside class="set-side"[^>]*>(.*?)<\/aside>/.exec(source)?.[1] ?? "";
  const hosts = [...aside.matchAll(/id="(c-set-[a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(hosts, ["c-set-conn", "c-set-prefs", "c-set-ai", "c-set-ws", "c-set-attend", "c-set-runs", "c-set-browser", "c-set-side"]);
  assert.match(source, /must\("#c-set-prefs"\)\.innerHTML = prefsHTML\(vm\);/);
  assert.match(source, /must\("#c-set-side"\)\.innerHTML = agentHTML\(vm\);/);
});
