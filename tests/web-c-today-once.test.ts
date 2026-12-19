// Live 오늘 says each status once (the 1440 E2E's findings #1 and #2 on d961b52): the hero is the one place that names
// the cause; the course strip, the 오늘 수업 pane, the agent pill and the sidebar keep short words. The hero keeps the
// preview's display face while its status fits one line, and only a longer one (core's 403 sentence) takes the reading
// face, so it is never a two-line display headline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { agentDetail, sideNoneWords } from "../apps/web/src/options/c/shell.js";
import { classesWhy, displayEm, heroFits, heroText, stripGap } from "../apps/web/src/options/c/today-words.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null, ...patch,
});
const courses = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `test-2026-2:TST${1001 + i}:01`, name: `테스트 과목 ${i + 1}`, schedule: null, room: null }));
const vmOf = (overview: StudentOverview | null, patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview, connection: view(), now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
const READY14: StudentOverview = { status: "ready", updatedAt: null, courses: courses(14) };
/** The hero's column at 1440 (today.css .idband: 1104 wide, the 450px LCD and a 28px gap) and its two sizes. */
const COLUMN = 626, WITH_NEED = 28, ALONE = 38;

test("the hero keeps the display face for a short status, like the preview's, even past 16 characters", () => {
  const hero = heroText(vmOf(READY14));
  assert.match(hero, /^시간표 14과목 · /);
  assert.ok(hero.length > 16, "the WIP's fixed 16-character cut sent this status to the reading face");
  for (const px of [WITH_NEED, ALONE]) assert.ok(heroFits(hero, COLUMN, px), `${hero} at ${px}px`);
  assert.ok(heroFits("오늘 새로 온 5건 · 휴강 1", COLUMN, ALONE), "the preview's own hero");
});

test("core's 403 sentence takes the reading face instead of a two-line display headline", () => {
  const hero = heroText(vmOf({ status: "forbidden" }));
  assert.equal(hero, "학교 로그인이 확인되기 전이라 시간표를 볼 수 없어요");
  for (const px of [WITH_NEED, ALONE]) assert.equal(heroFits(hero, COLUMN, px), false, `${px}px`);
});

test("the display-face estimate stays within 6% of Chromium's measured advance (1440, ClimateCrisis KR at 28px)", () => {
  // measured with getBoundingClientRect on the live 오늘 hero's face at 766611a + this unit
  for (const [text, px] of [["시간표 14과목 · 새 항목 모름", 431], ["학교 서버가 시간표 요청을 거부했어요", 582], ["LMS가 아직 연결되지 않았어요", 490],
    ["아직 저장된 시간표가 없어요", 437]] as const) {
    const est = displayEm(text) * 28;
    assert.ok(Math.abs(est - px) / px <= .06, `${text}: ${est.toFixed(0)} vs ${px}`);
    assert.ok(est >= px * .98, `${text}: never under-estimated, so a fitting verdict does not wrap`);
  }
});

test("the strip's row says only what the hero leaves out, never the hero's cause again", () => {
  const waiting = vmOf({ status: "awaiting_collection" }), hero = heroText(waiting), gap = stripGap(waiting)!;
  assert.equal(hero, "아직 저장된 시간표가 없어요");
  assert.equal(gap.state, "unavailable");
  assert.equal(gap.rest, "설정에서 수집을 시작하거나 다시 시도해 주세요");
  assert.doesNotMatch(gap.rest, new RegExp(hero));
  assert.equal(stripGap(vmOf({ status: "forbidden" }))!.rest, "", "the 403 sentence is the whole cause: the row keeps its tag only");
  assert.equal(stripGap(vmOf(null))!.state, "loading");
  assert.equal(stripGap(vmOf(null))!.rest, "", "checking says nothing beside its spinner tag");
  assert.equal(stripGap(vmOf(READY14)), null, "a readable timetable draws the chips instead");
});

test("the 오늘 수업 pane and the sidebar say the short timetable word; core's reason stays in the sidebar row's title", () => {
  const waiting = vmOf({ status: "awaiting_collection" });
  assert.equal(classesWhy(waiting), "시간표 모름");
  assert.equal(sideNoneWords(waiting).text, "시간표 모름");
  assert.equal(sideNoneWords(waiting).title, waiting.availability.courses.reason);
  const ready = vmOf(READY14);
  assert.equal(classesWhy(ready), ready.availability.classes.reason, "a readable timetable keeps core's reason about today");
});

test("the agent pill never doubles 확인 중 while the student account is read", () => {
  const loading = vmOf(null, { connection: null });
  assert.ok(loading.loading);
  const pill = `${loading.mascot.word} · ${agentDetail(loading).text}`;
  assert.equal(pill.match(/확인 중/g)?.length ?? 0, 1, pill);
});

test("today-live decides the face from the hero's measured column; a long status steps back with a need", () => {
  const source = readFileSync("apps/web/src/options/c/today-live.ts", "utf8");
  assert.doesNotMatch(source, /HERO_SHORT|hero\.length >/, "no fixed character cut");
  assert.match(source, /heroFits\(hero, column, parseFloat\(getComputedStyle\(h1\)\.fontSize\)\)/);
  const css = readFileSync("apps/web/src/options/c/css/today.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.idband h1\.long \{[^}]*font-family: var\(--f-ui\)/, "the reading face");
  const step = /\.tday-live\.has-need \.idband h1\.long \{[^}]*font-size: (\d+)px/.exec(css);
  assert.ok(step && Number(step[1]) < 26, "with a need the reading-face hero steps back below its 26px");
});
