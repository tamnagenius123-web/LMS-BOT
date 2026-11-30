import assert from "node:assert/strict";
import test from "node:test";
import { buildProposal, initialState } from "../apps/web/src/core/actions.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import { analyzeRecords, buildViewModel, excerpt } from "../apps/web/src/core/model.js";
import type { AppState, DemoFixtures, ReviewState } from "../apps/web/src/core/types.js";

const vm = (patch: Partial<AppState> = {}, review: ReviewState = "live", fixtures: DemoFixtures = demoFixtures) =>
  buildViewModel({ fixtures, state: { ...initialState(fixtures, {}, review), ...patch }, analyses: new Map(), readback: null });

test("the live story: partial run, unread courses say 모름, the needs queue is ranked, the inbox opens with the body-text judgement", () => {
  const m = vm();
  assert.equal(m.run.verdict, "부분 성공");
  assert.equal(m.run.ratio, "4/6");
  const ta = m.courses.find(c => c.id === "ta")!, fm = m.courses.find(c => c.id === "fm")!;
  assert.deepEqual([ta.status, ta.statusWord, ta.newCount], ["awaiting-auth", "인증 대기", null]);
  assert.deepEqual([fm.status, fm.newCount], ["failed", null]);
  assert.deepEqual(m.needs.map(n => [n.key, n.rank]), [["login", 1], ["draft", 2], ["candidate", 3]]);
  assert.equal(m.needs[0]?.wait, "2:11");
  // Owner decision 7: 휴강 found in a notice body first, then the date found only in a lecture video.
  assert.deepEqual(m.inbox.slice(0, 2).map(i => [i.kind, i.source.kind]), [["휴강", "notice"], ["영상에서만", "video"]]);
  assert.doesNotMatch(m.inbox[0]!.source.title, /휴강/, "the cancellation is judged from the body, not the title");
  for (const item of m.inbox) {
    const { mark } = excerpt(item.source);
    assert.ok(mark.length > 0 && item.source.body.includes(mark), item.id + " cites its original");
  }
  assert.equal(m.inbox.find(i => i.kind === "영상에서만")?.source.timecode, "18:42");
  assert.equal(m.clock.time, "09:41");
});

test("waiting for auth or budget is never rendered as complete", () => {
  for (const review of ["auth", "loading", "error"] as ReviewState[]) {
    const m = vm({}, review);
    assert.notEqual(m.run.verdict, "완료", review);
    assert.ok(m.courses.every(c => c.status === "collected" || c.newCount === null), review + ": unread courses never report 0 new");
  }
  const budget: DemoFixtures = { ...demoFixtures, courses: demoFixtures.courses.map(c => c.id === "wr" ? { ...c, status: "awaiting-budget" } : c) };
  const m = vm({}, "live", budget);
  const wr = m.courses.find(c => c.id === "wr")!;
  assert.deepEqual([wr.statusWord, wr.newCount, m.run.collected, m.run.verdict], ["한도 대기", null, 3, "부분 성공"]);
  assert.ok(m.run.unknown.some(c => c.id === "wr"));
  assert.ok(!wr.stages.every(s => s === "done"), "a budget wait never shows a finished pipeline");
});

test("review states are derived by core: auth is stale and stopped, empty is done, loading and error say so", () => {
  const auth = vm({}, "auth");
  assert.equal(auth.run.phase, "stopped");
  assert.ok(auth.courses.every(c => c.status === "awaiting-auth"));
  assert.equal(auth.run.staleAt, "12/02 21:40");
  assert.ok(auth.inbox.length > 0 && auth.inbox.every(i => i.stale));
  assert.equal(auth.needs[0]?.title, "학교 로그인 — 6과목 모두 멈춤");
  assert.equal(auth.run.handoff.scope, "all");

  const empty = vm({}, "empty");
  assert.deepEqual([empty.run.verdict, empty.inbox.length, empty.needs.length], ["완료", 0, 0]);
  assert.ok(empty.courses.every(c => c.newCount === 0));

  const loading = vm({}, "loading");
  assert.deepEqual([loading.loading, loading.run.verdict, loading.needs.length], [true, "수집 중", 0]);

  const error = vm({}, "error");
  assert.deepEqual([error.run.verdict, error.run.stale], ["실패", true]);
  assert.ok(error.courses.every(c => c.status === "failed"));
});

test("after the login hand-off the course resumes, the new notice arrives first and the clock moves on", () => {
  const verifying = vm({ handoff: "verifying" });
  assert.equal(verifying.courses.find(c => c.id === "ta")?.status, "verifying");
  assert.deepEqual(verifying.run.handoff.steps.map(s => s.state), ["done", "on", "todo"]);
  const m = vm({ handoff: "resumed" });
  assert.deepEqual([m.run.ratio, m.clock.time, m.run.handoff.wait], ["5/6", "09:43", "2:13"]);
  assert.deepEqual([m.inbox[0]?.id, m.inbox[0]?.fresh], ["i6", true]);
  assert.ok(!m.needs.some(n => n.key === "login"));
  assert.equal(m.deadlines.find(d => d.id === "d2")?.stale, false);
  assert.equal(m.classes.find(c => c.courseId === "ta")?.state, "normal");
});

test("user materials flow through analyzeMaterial with dates that need review and read progress", () => {
  const record = { id: "m1", created: 1, material: { course: "자료구조", title: "과제 안내", kind: "notice" as const,
    body: "계획서는 내일 제출하세요.\n발표는 2026년 12월 10일입니다.", sourceDate: "" } };
  const cache = new Map();
  analyzeRecords([record], cache);
  const m = vm({ materials: [record], marks: { m1: ["p0"] }, published: ["m1"] });
  const view = m.materials[0]!;
  assert.equal(cache.size, 1);
  assert.deepEqual(view.analysis.dates.map(d => [d.date, d.needsReview]), [[null, true], ["2026-12-10", false]]);
  assert.deepEqual([view.read, view.published, view.analysis.units.length], [["p0"], true, 2]);
});

test("agent proposals show as pending ghosts until decided", () => {
  const s = initialState(demoFixtures);
  const p = buildProposal(s, demoFixtures, { kind: "board-arrange" }, 1, "09:41")!;
  const m = vm({ proposals: [p] });
  const b2 = m.board.items.find(i => i.id === "b2")!;
  assert.deepEqual([b2.x, b2.y, b2.movedFrom], [656, 120, { x: 64, y: 600 }]);
  assert.equal(b2.pending?.proposalId, p.id);
  assert.ok(m.board.arrows.some(a => a.id === "ag1" && a.pending));
  assert.ok(m.board.frames.some(f => f.id === "fa" && f.pending));
  assert.equal(m.proposals[0]?.pending, p.steps.length);
});

test("an all-failed run still puts a need first, and a run in progress shows no final duration or cost", () => {
  const error = vm({}, "error");
  assert.equal(error.needs[0]?.key, "retry", "six failed courses are the top need, not 'nothing needed' (v1 inverted severity)");
  assert.deepEqual(error.needs[0]?.target, { kind: "view", view: "courses" });
  assert.deepEqual(error.needs[0]?.courseIds, demoFixtures.courses.map(c => c.id));
  assert.equal(vm().needs.some(n => n.key === "retry"), false, "the live story has one failed course, not a stopped run");

  const loading = vm({}, "loading");
  assert.notEqual(loading.run.duration, demoFixtures.run.duration);
  assert.notEqual(loading.run.cost, demoFixtures.run.cost);
  assert.equal(vm().run.duration, demoFixtures.run.duration);
});

test("sub-workers never claim more than their course: a queued, failed or waiting course has no finished workers", () => {
  for (const review of ["loading", "error", "auth"] as ReviewState[]) {
    const m = vm({}, review);
    for (const w of m.fleet.subWorkers) {
      const course = m.courses.find(c => c.id === w.parent)!;
      if (course.status !== "collected") assert.notEqual(w.status, "done", `${review}: ${w.name} under ${course.statusWord}`);
      if (course.status !== "collected" && course.status !== "awaiting-auth") assert.equal(w.action, null, `${review}: ${w.name} offers no action`);
    }
  }
  const resumed = vm({ handoff: "resumed" }, "auth");
  assert.ok(resumed.fleet.subWorkers.filter(w => resumed.courses.find(c => c.id === w.parent)?.status === "collected").every(w => w.status !== "wait"));
  assert.deepEqual(vm().fleet.subWorkers, demoFixtures.subWorkers, "the live story keeps the fixture workers");
  const empty = vm({}, "empty");
  assert.ok(empty.fleet.subWorkers.every(w => w.status === "done" || w.status === "review"), "오늘 끝: nothing scheduled or waiting");
});

test("the activity log only states what this review state ran: no finished-run line in auth, error, loading or empty", () => {
  const finished = /부분 성공|4\/6|본문 실패/;
  for (const review of ["auth", "error", "loading", "empty"] as ReviewState[]) {
    const m = vm({}, review);
    assert.ok(m.activity.length > 0, review + " still says what happened");
    for (const a of m.activity) {
      assert.doesNotMatch(a.text, finished, `${review}: «${a.text}»`);
      assert.ok(a.time <= m.clock.time, `${review}: ${a.time} is not after the ${m.clock.time} clock`);
    }
  }
  assert.match(vm({}, "auth").activity.map(a => a.text).join(" "), /인증 대기|멈춤/);
  assert.match(vm({}, "error").activity.map(a => a.text).join(" "), /응답/);
  assert.doesNotMatch(vm({}, "loading").activity.map(a => a.text).join(" "), /초안/, "the draft worker has not run while collecting");
  assert.match(vm({ handoff: "resumed" }, "auth").activity[0]!.text, /재개/);
  assert.deepEqual(vm().activity.slice(-3).map(a => a.text), demoFixtures.activity.map(a => a.text), "the live story keeps its log");
});

test("finished-run figures appear only where they were measured: no time or cost next to 인증 대기 · 실패 · 대기", () => {
  const live = vm();
  const fm = live.courses.find(c => c.id === "fm")!, ta = live.courses.find(c => c.id === "ta")!;
  assert.deepEqual([fm.collectedAt, fm.cost, ta.collectedAt, ta.cost], ["07:31:40", "$0.01", "07:30:58", "$0.00"], "the live story's own stops keep their figures");
  for (const review of ["auth", "error", "loading"] as ReviewState[]) {
    const m = vm({}, review);
    assert.notEqual(m.run.duration, demoFixtures.run.duration, review);
    assert.notEqual(m.run.cost, demoFixtures.run.cost, review);
    assert.doesNotMatch(m.run.window, /–\d/, `${review}: no end time for a run that did not finish (${m.run.window})`);
    for (const c of m.courses.filter(x => x.status !== "collected")) {
      assert.deepEqual([c.collectedAt, c.cost], ["", "$—"], `${review}: ${c.name} ${c.statusWord}`);
    }
  }
  const retrying = vm({ retrying: ["fm"] }).courses.find(c => c.id === "fm")!;
  assert.deepEqual([retrying.status, retrying.collectedAt, retrying.cost], ["collecting", "", "$—"], "a retry in progress has no figures yet");
  assert.equal(vm({}, "empty").run.duration, demoFixtures.run.duration);
});

test("a parked sub-worker drops its story detail: no '10:00 자동 재시도 예약' while its course is queued, waits for auth or the school server did not answer", () => {
  for (const review of ["loading", "auth", "error"] as ReviewState[]) {
    const m = vm({}, review), fm = m.fleet.subWorkers.find(w => w.id === "s-fm")!;
    assert.equal(fm.status, "scheduled");
    assert.doesNotMatch(fm.detail, /10:00|예약/, review);
    assert.doesNotMatch(fm.word, /예약/, review);
  }
  assert.equal(vm().fleet.subWorkers.find(w => w.id === "s-fm")?.detail, "10:00 자동 재시도 예약", "the live retry worker keeps core's own words");
});

test("the school session state is core's: valid only after a fresh collection, never while it waits, checks or fails", () => {
  const state = (patch: Partial<AppState>, review: ReviewState = "live") => vm(patch, review).run.session.state;
  assert.equal(state({}), "expired", "live: a course waits for the login hand-off");
  assert.equal(state({ handoff: "verifying" }), "checking");
  assert.equal(state({ handoff: "resumed" }), "valid");
  assert.equal(state({}, "auth"), "expired");
  assert.equal(state({ handoff: "resumed" }, "auth"), "valid");
  assert.equal(state({}, "error"), "unknown", "the school server did not answer: not valid");
  assert.equal(state({}, "loading"), "checking");
  assert.equal(state({}, "empty"), "valid");
  for (const review of ["live", "auth", "error", "loading", "empty"] as ReviewState[]) assert.ok(vm({}, review).run.session.word.length > 0);
});

test("V-13: a study draft exists only when its course was collected this run; otherwise core says 'none' and nothing offers to confirm it", () => {
  const state = (patch: Partial<AppState>, review: ReviewState = "live") => vm(patch, review).study.state;
  assert.equal(state({}), "draft", "live: 경제학 기초 was collected at 07:31");
  assert.equal(state({}, "empty"), "draft");
  assert.equal(state({ handoff: "resumed" }, "auth"), "draft", "auth after the hand-off resumed collects the course");
  for (const review of ["auth", "loading", "error"] as ReviewState[]) assert.equal(state({}, review), "none", review);
  assert.equal(state({ study: { read: [], checked: [], confirmedHash: demoFixtures.study.draftHash } }), "confirmed");
  assert.equal(state({ study: { read: [], checked: [], confirmedHash: demoFixtures.study.draftHash } }, "error"), "none", "no draft this run: nothing to show as confirmed");

  for (const review of ["auth", "loading", "error"] as ReviewState[]) {
    const m = vm({ study: { read: [0, 1], checked: [], confirmedHash: null } }, review);
    assert.equal(m.study.confirmed, false, review);
    assert.ok(!m.needs.some(n => n.key === "draft"), review + ": no draft need");
    const worker = m.fleet.subWorkers.find(w => w.id === "s-ec2")!;
    assert.doesNotMatch(worker.name, /초안/, review + ": the parked worker does not name a draft that does not exist");
    const p1 = m.plan.rows.find(r => r.kind === "task" && r.id === "p1");
    assert.ok(p1 && p1.kind === "task" && p1.progress === 0 && /초안 아직 없음/.test(p1.name), review + ": plan row p1 has no reading progress");
    const tree = m.notes.tree.flatMap(g => g.notes).find(n => n.id === demoFixtures.study.noteId)!;
    assert.equal(tree.progress, null, review + ": no 2/5 progress on a draft that does not exist");
  }
  const live = vm();
  assert.equal(live.fleet.subWorkers.find(w => w.id === "s-ec2")?.name, "복습 노트 초안");
  assert.equal(live.plan.rows.find(r => r.kind === "task" && r.id === "p1")?.kind === "task" && (live.plan.rows.find(r => r.kind === "task" && r.id === "p1") as { name: string }).name, "13주차 복습 노트 읽기");
});

test("preview carries the student's passed suggestions and the source flag", () => {
  const m = vm({ passed: ["d.ghost-hint"] });
  assert.deepEqual([m.source, m.passed], ["preview", ["d.ghost-hint"]]);
});
