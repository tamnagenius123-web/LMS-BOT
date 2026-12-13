// DP03.3 U4: the first-run stage's beats 01–03 (docs/design/ui/v3/ONBOARDING.md §10 '01–03 박자'). The DOM itself is
// walked in a browser by apps/web/scripts/check-onboarding.mjs (`check.mjs --modes onboarding`, §13): groups main,
// reduced and dark (00 → 01 → 02 pick → 03 board → 04, judged at every frame), exits (02's resume after a reload), r3c
// (the dock's n/3 counter, 03's board toast), r5 (R5D the board button, R5E the menu badges) and r7 (R7C the menu's
// read name). Here: the example choices the stage writes through the flow
// (pick, board — only in their own step, never moving it), the dock's words per state, the copy (no fixture marker, no
// English word, no '대기'), the beat timelines (each agent move ≤ 560 ms, each sequence ≤ 2.6 s), the example rows that
// follow the pick, and the flight arc.
import assert from "node:assert/strict";
import test from "node:test";
import { freshRecord } from "../apps/web/src/core/onboarding/flow.js";
import { createOnboardingFlow, type FlowDeps, type StageCommand, type StageHost } from "../apps/web/src/core/onboarding/controller.js";
import { stageStrings } from "../apps/web/src/core/onboarding/stage.js";
import { arriveStrings } from "../apps/web/src/core/onboarding/stage-arrive.js";
import { arcFrames, BEAT, beatStrings, candidateText, deadlineRow, dockWords, lcdCells, pickedLine } from "../apps/web/src/core/onboarding/stage-beats.js";
import { EXAMPLE } from "../apps/web/src/core/onboarding/example.js";
import type { OnboardingRecord } from "../apps/web/src/core/types.js";
import { fixtureMarkers, markerHits } from "../apps/web/scripts/fixture-markers.mjs";

const rec = (patch: Partial<OnboardingRecord> = {}): OnboardingRecord => ({ ...freshRecord(1), ...patch });

function harness(record: OnboardingRecord | null) {
  const log: string[] = [];
  let r = record, open = false;
  const stage: StageHost = {
    get open() { return open; },
    show(step, how) { open = true; log.push(`show ${step}${how.resume ? " resume" : ""}${how.from ? " from " + how.from : ""}`); },
    close() { open = false; log.push("close"); },
    toast(on) { log.push(`toast ${on}`); },
    land() { open = false; log.push("land"); },
    tour() { log.push("tour"); },
  };
  const deps: FlowDeps = {
    mode: "preview", search: "", record: () => r,
    write: next => { r = next; log.push(`write ${next.step} pick=${next.example.pick} boarded=${next.example.boarded}`); },
    phase: () => null, waited: () => 0, now: () => 2, later: () => () => {}, attr: () => {}, lockToday: () => {}, stage,
  };
  const flow = createOnboardingFlow(deps);
  flow.start(); flow.mounted();
  log.length = 0;
  return { flow, log, get record() { return r; } };
}

// ---------- the example choices go through the flow, and only in their own step ----------
test("02: a candidate chip writes example.pick (and 다시 고르기 clears it) without moving the step", () => {
  const h = harness(rec({ step: "video" }));
  h.flow.command("pick-next-week");
  h.flow.command("pick-next-week");
  h.flow.command("pick-this-week");
  h.flow.command("unpick");
  assert.deepEqual(h.log, ["write video pick=next-week boarded=false", "write video pick=this-week boarded=false", "write video pick=null boarded=false"],
    "the same pick twice writes once (idempotent); nothing moves the stage");
});

test("03: [휴강 카드 보드에 올려 보기] / [보드에] writes example.boarded, [되돌리기] clears it; neither moves the step", () => {
  const h = harness(rec({ step: "board", example: { pick: "this-week", boarded: false } }));
  h.flow.command("board");
  h.flow.command("board");
  h.flow.command("unboard");
  assert.deepEqual(h.log, ["write board pick=this-week boarded=true", "write board pick=this-week boarded=false"]);
});

test("example choices outside their step, or with the stage closed, write nothing", () => {
  const atBody = harness(rec({ step: "body" }));
  for (const c of ["pick-this-week", "unpick", "board", "unboard"] as StageCommand[]) atBody.flow.command(c);
  assert.deepEqual(atBody.log, [], "01 has no choice");
  const atVideo = harness(rec({ step: "video" }));
  atVideo.flow.command("board");
  assert.deepEqual(atVideo.log, [], "no board in 02");
  const closed = harness(rec({ step: "video" }));
  closed.flow.command("skip");
  closed.log.length = 0;
  closed.flow.command("pick-this-week");
  assert.deepEqual(closed.log, [], "after the stage left");
  assert.equal(closed.record?.example.pick, null);
});

test("the example choices never leave the record: a replay clears them; the record keeps only pick and boarded", () => {
  const h = harness(rec({ step: "video" }));
  h.flow.command("pick-this-week");
  h.flow.command("advance");
  h.flow.command("board");
  assert.deepEqual(h.record?.example, { pick: "this-week", boarded: true });
  h.flow.command("restart");
  assert.deepEqual(h.record?.example, { pick: null, boarded: false });
  assert.deepEqual(Object.keys(h.record ?? {}).sort(), ["completed", "example", "exit", "skipped", "step", "tour", "updatedAt", "v"]);
});

// ---------- the dock's words ----------
const WORDS = new Set(["작업 중", "나를 기다림", "완료", "확인 중", "오류"]);
test("dock words: 01 works then is done; 02 waits for the student until a pick; 03 boards, then fills with my classes", () => {
  const none = { pick: null, boarded: false } as const;
  const w01 = dockWords("body", none, true), d01 = dockWords("body", none, false);
  assert.equal(w01.word, "작업 중"); assert.equal(w01.pose, "reading");
  assert.equal(d01.word, "완료"); assert.equal(d01.pose, "done");
  assert.equal(d01.title, "본문에서 찾은 휴강은 '오늘 수업'에서 바로 지워요");
  assert.deepEqual([d01.primary, d01.command, d01.quiet], ["다음", "advance", false]);

  const v = dockWords("video", none, false), vp = dockWords("video", { pick: "this-week", boarded: false }, false);
  assert.deepEqual([v.word, v.pose, v.title], ["나를 기다림", "waiting-you", "날짜가 모호하면 후보까지만 올려요"]);
  assert.deepEqual([v.primary, v.command, v.quiet], ["고르지 않고 다음", "advance", true], "the card's chips are the main action: the dock's button stays quiet");
  assert.match(v.desc, /둘 중 하나를 골라/);
  assert.deepEqual([vp.word, vp.pose, vp.title, vp.primary, vp.quiet], ["완료", "done", "고른 것만 확정돼요", "다음", false]);

  const b = dockWords("board", { pick: null, boarded: false }, false), bb = dockWords("board", { pick: null, boarded: true }, false);
  assert.deepEqual([b.word, b.title, b.primary, b.command], ["완료", "모으는 건 에이전트, 고르고 옮기는 건 직접", "휴강 카드 보드에 올려 보기", "board"]);
  assert.deepEqual([bb.primary, bb.command], ["내 수업으로 채우기 →", "advance"]);
  for (const w of [w01, d01, v, vp, b, bb]) assert.ok(WORDS.has(w.word), `status word '${w.word}' is from the existing vocabulary`);
});

// ---------- the example rows that follow the pick ----------
test("02: two candidates until the student picks; the deadline row, the card's repeat line and the summary follow the pick", () => {
  // repair R3: the quoted words' own reading ('다음 주 금') first; each says which reading it follows
  const [nextWeek, thisWeek] = EXAMPLE.video.candidates;
  assert.equal(candidateText(nextWeek!), "다음 주 금 · 오늘 기준");
  assert.equal(candidateText(thisWeek!), "이번 주 금(내일) · 강의한 주 기준");
  assert.deepEqual(deadlineRow(null), { badge: "후보", text: "쪽지시험 · 후보 2개 · 예시", picked: false });
  assert.deepEqual(deadlineRow("this-week"), { badge: "D-1", text: "쪽지시험 · 이번 주 금 · 직접 고름", picked: true });
  assert.deepEqual(deadlineRow("next-week"), { badge: "D-8", text: "쪽지시험 · 다음 주 금 · 직접 고름", picked: true });
  assert.equal(pickedLine("this-week"), "이번 주 금으로 정했어요");
  assert.equal(pickedLine("next-week"), "다음 주 금으로 정했어요");
  assert.deepEqual(lcdCells(null).map(c => c.value), ["2", "1", "후보"], "unpicked: the quiz stays a candidate");
  assert.deepEqual(lcdCells("this-week").map(c => c.value), ["2", "1", "D-1"]);
  assert.deepEqual(lcdCells("next-week").map(c => `${c.value} ${c.label}`), ["2 새로 온 것", "1 휴강", "D-8 쪽지시험"]);
});

// ---------- copy ----------
test("01–03 copy: no fixture marker, no English word, never '대기', no unmeasured time", async () => {
  const all = [...arriveStrings(), ...stageStrings(), ...beatStrings()];
  const markers = await fixtureMarkers();
  assert.deepEqual(markerHits(all.join("\n"), markers), []);
  assert.ok(!/[A-Za-z]{4,}/.test(all.filter(x => x !== "LMS-BOT").join(" ")), "no visible English word (the leak rule's ASCII markers)");
  assert.ok(!all.some(s => s.includes("대기")), "'대기' is not a status word here (J0-7)");
  assert.ok(!/\d+\s*초/.test(all.join("\n")), "no unmeasured time (SPEC §8.3)");
  for (const s of ["고르지 않고 다음", "휴강 카드 보드에 올려 보기", "내 수업으로 채우기 →", "고른 것만 확정돼요", "다시 고르기", "보드에", "봤어요", "되돌리기"])
    assert.ok(all.includes(s), `stageStrings/beatStrings carry '${s}'`);
  assert.deepEqual(markerHits([...beatStrings(), "데이터 분석 입문"].join("\n"), markers), ["데이터 분석 입문"], "negative control");
});

// ---------- motion budgets ----------
test("beat timelines: each agent move ≤ 560 ms, each beat's sequence ends within 2.6 s, flights ≤ 560 ms", () => {
  for (const [name, ms] of Object.entries(BEAT.moves)) assert.ok(ms <= 560, `${name} ${ms} ms ≤ 560 ms`);
  for (const step of ["body", "video", "board"] as const) {
    const cues = BEAT[step];
    assert.ok(cues.done <= 2600, `${step} ends at ${cues.done} ms ≤ 2,600`);
    for (const [name, at] of Object.entries(cues)) assert.ok(at <= cues.done, `${step}.${name} at ${at} ms starts before the beat is done`);
  }
  assert.ok(BEAT.body.hatch < BEAT.body.strike && BEAT.body.strike < BEAT.body.tag && BEAT.body.tag < BEAT.body.next, "hatch → strike → tag → next class (cause, then effect)");
  assert.ok(BEAT.body.strike - BEAT.body.hatch <= 300, "the strike starts within 300 ms of the hatch (J0-6)");
});

test("flight arc: starts on the source, rises above both ends, lands centred on the target at the given scale", () => {
  const from = { left: 100, top: 400, width: 120, height: 40 }, to = { left: 20, top: 200, width: 80, height: 36 };
  const k = arcFrames(from, to, { lift: 48, scaleTo: 0.5 });
  assert.equal(k.length, 3);
  assert.equal(k[0]!.transform, "translate(100px, 400px) scale(1)");
  const end = String(k[2]!.transform);
  // centred: x = 20 + 40 - 30 = 30, y = 200 + 18 - 10 = 208
  assert.equal(end, "translate(30px, 208px) scale(0.5)");
  const mid = String(k[1]!.transform).match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
  assert.ok(mid && Number(mid[2]) < Math.min(400, 208), "the middle of the arc is above both ends");
  assert.equal(k[1]!.offset, 0.5);
});
