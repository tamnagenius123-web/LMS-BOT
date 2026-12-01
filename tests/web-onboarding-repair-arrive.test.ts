// DP03.3 repair round 1 — 00 and the example (R1, R3, R4, R5): 00 says what works today from LIVE_CAPABILITIES, its
// label and the dock's bar agree, the example says today is Thursday, and the emphasised candidate matches the quoted
// words. The browser half (R6 first frame, R7 heading face, density) is dp033/rep1/rep1-probe.mjs 'arrive'.
import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CAPABILITIES } from "../apps/web/src/core/live-model.js";
import { EXAMPLE, exampleStrings } from "../apps/web/src/core/onboarding/example.js";
import { dockProgress, freshRecord } from "../apps/web/src/core/onboarding/flow.js";
import { ARRIVE, arriveStrings, arriveToday } from "../apps/web/src/core/onboarding/stage-arrive.js";
import { candidateText } from "../apps/web/src/core/onboarding/stage-beats.js";
import type { OnboardingRecord } from "../apps/web/src/core/types.js";
import { fixtureMarkers, markerHits } from "../apps/web/scripts/fixture-markers.mjs";

const rec = (patch: Partial<OnboardingRecord> = {}): OnboardingRecord => ({ ...freshRecord(1), ...patch });

// ---------- R1 · R5 · R4 · R3: 00 and the example ----------
test("R1: 00 says what works today from LIVE_CAPABILITIES (the pitch stays what the agent is built to do)", () => {
  const today = arriveToday(LIVE_CAPABILITIES);
  assert.match(today, /내 시간표/, "timetable: true");
  for (const later of ["공지 본문", "마감", "강의 영상"]) assert.match(today, new RegExp(later), `${later} is named as not yet`);
  assert.match(today, /준비 중/);
  const all = arriveToday({ timetable: true, notices: true, deadlines: true });
  assert.doesNotMatch(all.split("준비 중")[0]!.split("·").slice(-1)[0] ?? "", /공지 본문/, "a capability that works is not 준비 중");
  assert.match(all, /강의 영상/, "lecture video has no capability at all: still 준비 중");
  assert.ok(arriveStrings().includes(today), "the line is part of 00 (and of its marker check)");
});

test("R5: the primary label and the dock's bar agree (three example scenes, then 연결)", () => {
  assert.notEqual(ARRIVE.primary, "예시로 먼저 보기 · 3단계");
  assert.match(ARRIVE.primary, /3장면/);
  assert.match(ARRIVE.primary, /연결/);
  const chips = (["body", "video", "board", "gate"] as const).map(step => dockProgress(rec({ step })).chip);
  assert.deepEqual(chips.map(c => c?.split(" · ")[0]), ["1/3", "2/3", "3/3", "연결"], "three scenes counted /3, then 연결");
  assert.equal(dockProgress(rec({ step: "gate" })).cells.length, 4, "4 cells = 3 scenes + 연결");
});

test("R4: the proof card says today is Thursday, so '오늘 3-4교시 휴강' follows from '이번 주 목요일 … 휴강합니다'", () => {
  assert.match(EXAMPLE.notice.day, /오늘/);
  assert.match(EXAMPLE.notice.day, /목요일/);
  assert.match(EXAMPLE.notice.body.join(" "), /목요일/);
  assert.match(EXAMPLE.notice.verdictTitle, /오늘/);
  assert.doesNotMatch(EXAMPLE.notice.day, /\d/, "no date and no clock time (the corpus × fixture markers stays 0)");
  assert.ok(exampleStrings().includes(EXAMPLE.notice.day));
});

test("R3: the first candidate is the one the quoted words say; both say which reading they follow", () => {
  const v = EXAMPLE.video, [first, second] = v.candidates;
  assert.match(v.span, /다음 주 금/);
  assert.equal(first!.pick, "next-week", "the quote says '다음 주 금요일': its own reading comes first");
  assert.match(candidateText(first!), /다음 주 금/);
  for (const c of v.candidates) assert.match(candidateText(c), /기준/, `${c.pick}: names its reading (오늘 기준 / 강의한 주 기준)`);
  assert.notEqual(candidateText(first!), candidateText(second!));
  assert.deepEqual([...v.candidates.map(c => c.pick)].sort(), ["next-week", "this-week"], "still two candidates; the date is the student's pick");
});

test("R1–R5 copy: no fixture marker, no English word", async () => {
  const markers = await fixtureMarkers();
  const words = [...arriveStrings(), ...exampleStrings()];
  assert.deepEqual(markerHits(words.join("\n"), markers), []);
  assert.ok(!/[A-Za-z]{4,}/.test(words.filter(x => x !== "LMS-BOT" && !/^(this|next)-week$/.test(x)).join(" ")), "the pick keys are not shown");
});
