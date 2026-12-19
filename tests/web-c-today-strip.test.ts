// Option C's live 오늘 strip (the live-vs-preview pass): with a real timetable every chip said the same three things —
// '공지 수집 전', '새 항목 모름' and '시간표에 요일 없음' — fourteen times, so the strip stood 399px tall where the preview's
// chips are short. A state every course shares is now one line over the strip (as on the account card), and a timetable
// that gives no course a weekday says so once in the summary. A chip keeps its own words whenever they differ.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { stripOnce } from "../apps/web/src/options/c/today-words.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const A = "test-2026-2:TST1001:01", B = "test-2026-2:TST1002:01", C = "test-2026-2:TST1003:01";
const course = (id: string, name: string, monday = false) => ({ id, name, schedule: monday ? "월 1-2" : null, room: null,
  meetings: monday ? [{ dayOfWeek: "mon" as const, periodText: "1-2교시", room: null, start: null, end: null }] : [] });
const ready = (...courses: ReturnType<typeof course>[]): StudentOverview => ({ status: "ready", updatedAt: null, courses });
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const vmOf = (overview: StudentOverview, patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview, connection: view(), now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });

test("before a round with no weekday anywhere: the shared state and the missing weekday are each said once", () => {
  const vm = vmOf(ready(course(A, "테스트 과목 A"), course(B, "테스트 과목 B"), course(C, "테스트 과목 C")));
  const once = stripOnce(vm);
  assert.deepEqual(once.shared, { state: "wait", word: "공지 수집 전" });
  assert.equal(once.noMeet, true);
});

test("a chip keeps its own words when they differ: a weekday somewhere, a round with mixed results, a single course", () => {
  assert.equal(stripOnce(vmOf(ready(course(A, "테스트 과목 A", true), course(B, "테스트 과목 B")))).noMeet, false, "one course meets on Monday");
  const mixed = vmOf(ready(course(A, "테스트 과목 A"), course(B, "테스트 과목 B")), { connection: view({ collection: { status: "committed", reason: null, result: {
    roundId: "r1", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "round", revisionId: "1" }, status: "partial",
    courses: [{ courseKey: A, status: "collected", added: 1, changed: 0 }, { courseKey: B, status: "failed", fault: "source_unavailable" }] } } }) });
  assert.equal(stripOnce(mixed).shared, null, "collected and failed chips keep their own tags");
  const one = stripOnce(vmOf(ready(course(A, "테스트 과목 A"))));
  assert.deepEqual(one, { shared: null, noMeet: false }, "a lone chip has no one to share with");
});

test("the strip draws a shared state over the chips and the missing weekday in the summary", () => {
  const source = readFileSync("apps/web/src/options/c/today-live.ts", "utf8");
  const strip = source.slice(source.indexOf("function renderStrip()"), source.indexOf("// ---------- main column"));
  assert.match(strip, /const \{ shared, noMeet \} = stripOnce\(vm\)/);
  assert.match(strip, /<p class="strip-cap"><span>\$\{vm\.courses\.length\}과목 모두<\/span>\$\{statusTag\(shared\.state, shared\.word\)\}<\/p>/);
  assert.match(strip, /\$\{shared \? "" : statusTag\(cState\(c\), courseWord\(vm, c\)\)\}/, "no tag on a chip when the line above says it");
  assert.match(strip, /\$\{noMeet \? "" : `<span class="cc-meet t-cap">/, "no meeting line on a chip when no course has a weekday");
  assert.match(strip, /모든 과목 시간표에 요일 없음/);
  const css = readFileSync("apps/web/src/options/c/style.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const at = css.indexOf(".tday-live .strip-wrap > .strip-cap {");
  assert.ok(at >= 0);
  assert.match(css.slice(at, css.indexOf("}", at)), /grid-column: 1 \/ -1/, "the line spans the chips and the summary");
});
