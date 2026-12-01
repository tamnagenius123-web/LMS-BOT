// DP03.3 U3: the first-run stage's controller (core/onboarding/controller.ts) and the 00 arrive screen's DOM-free parts.
// The controller decides with shouldOnboard, writes the record before it moves the stage (a reload mid-transition lands
// on the result statically), keeps the route on today while the stage is up, closes on another tab's completion, and
// waits for the first live answer. U5: the gate is the stage's own step (04) and every exit from the stage's steps lands
// (05: the landing, then the tour offer). The stage itself (DOM) is faked here and walked in a browser (dp033/u3, u4, u5).
import assert from "node:assert/strict";
import test from "node:test";
import { freshRecord, LIVE_WAIT_MS } from "../apps/web/src/core/onboarding/flow.js";
import { createOnboardingFlow, type FlowDeps, type OnbAttr, type StageHost } from "../apps/web/src/core/onboarding/controller.js";
import { createStageMotion, stageStrings } from "../apps/web/src/core/onboarding/stage.js";
import { ARRIVE, arriveStrings, PROOF, proofEnd } from "../apps/web/src/core/onboarding/stage-arrive.js";
import { EXAMPLE } from "../apps/web/src/core/onboarding/example.js";
import type { Change, DataSource, LivePhase, OnboardingRecord } from "../apps/web/src/core/types.js";
import { fixtureMarkers, markerHits } from "../apps/web/scripts/fixture-markers.mjs";

const rec = (patch: Partial<OnboardingRecord> = {}): OnboardingRecord => ({ ...freshRecord(1), ...patch });

/** A flow over fakes: every effect lands in `log` in the order it happened. */
function harness(o: { mode?: DataSource; search?: string; record?: OnboardingRecord | null; phase?: LivePhase | null; waited?: number } = {}) {
  const log: string[] = [];
  let record = o.record ?? null, phase = o.phase ?? null, waited = o.waited ?? 0, clock = 100;
  let attr: OnbAttr = null;
  const timers: { ms: number; run: () => void; live: boolean }[] = [];
  let open = false;
  const stage: StageHost = {
    get open() { return open; },
    show(step, how) { open = true; log.push(`show ${step}${how.resume ? " resume" : ""}${how.from ? " from " + how.from : ""}`); },
    close() { open = false; log.push("close"); },
    toast(on) { log.push(`toast ${on}`); },
    land(how, reveal) { open = false; log.push(`land${how.still ? " still" : ""}`); reveal(); },
    tour() { log.push("tour"); },
  };
  const deps: FlowDeps = {
    mode: o.mode ?? "preview", search: o.search ?? "",
    record: () => record,
    write: r => { record = r; log.push(`write ${r.step}${r.completed ? " completed" : ""}${r.skipped ? " skipped" : ""}${r.exit ? " exit " + r.exit : ""}${r.tour === "done" ? " tour done" : ""}`); },
    phase: () => phase, waited: () => waited, now: () => ++clock,
    later(ms, run) { const t = { ms, run, live: true }; timers.push(t); return () => { t.live = false; }; },
    attr: v => { attr = v; log.push(`attr ${v}`); },
    lockToday: () => log.push("lock today"),
    stage,
  };
  const flow = createOnboardingFlow(deps);
  return {
    flow, log, stage,
    get record() { return record; }, set record(r: OnboardingRecord | null) { record = r; },
    get attr() { return attr; },
    setPhase(p: LivePhase | null) { phase = p; },
    wait(ms: number) { waited += ms; for (const t of timers.splice(0)) if (t.live && t.ms <= ms) t.run(); else if (t.live) timers.push({ ...t, ms: t.ms - ms }); },
    pending: () => timers.filter(t => t.live).map(t => t.ms),
    clear() { log.length = 0; },
  };
}
const boot = (h: ReturnType<typeof harness>) => { h.flow.start(); h.log.push("-- option mounted"); h.flow.mounted(); };
const change = (source: Change["source"], scopes: Change["scopes"] = ["onboarding"]): Change => ({ scopes, source });

// ---------- deciding before the option mounts ----------
test("first preview visit: html[data-lms-onb] and the today lock come before the option mounts; the record is written before the stage draws", () => {
  const h = harness();
  boot(h);
  assert.deepEqual(h.log, ["attr stage", "lock today", "-- option mounted", "write arrive", "show arrive", "toast false"]);
  assert.equal(h.flow.state, "stage");
  assert.equal(h.attr, "stage");
});

test("?onboarding=0, ?state= and a completed record never open the stage and never write", () => {
  for (const [search, record] of [["?onboarding=0", null], ["?state=auth", null], ["", rec({ step: "done", completed: true })],
    ["?onboarding=0&onboarding=1", null]] as const) {
    const h = harness({ search, record });
    boot(h);
    assert.deepEqual(h.log, ["attr null", "-- option mounted"], search || "completed");
    assert.equal(h.flow.state, "idle");
  }
});

test("a reload resumes an unfinished record at its step statically, with the resume toast; the record is not rewritten", () => {
  const h = harness({ record: rec({ step: "video" }) });
  boot(h);
  assert.deepEqual(h.log, ["attr stage", "lock today", "-- option mounted", "show video resume", "toast true"]);
  const at00 = harness({ record: rec({ step: "arrive" }) });
  boot(at00);
  assert.deepEqual(at00.log.slice(-2), ["show arrive resume", "toast false"], "nothing to resume from at 00: no toast");
});

test("?onboarding=1 replays from 00 over a completed record, which stays completed", () => {
  const h = harness({ search: "?onboarding=1", record: rec({ step: "done", completed: true, exit: "later" }) });
  boot(h);
  assert.deepEqual(h.log.slice(-3), ["write arrive completed exit later", "show arrive", "toast false"]);
  h.clear();
  h.flow.command("advance");
  assert.deepEqual(h.log, ["write body completed exit later", "show body from arrive", "toast false"], "the replay can move on (the step is arrive again)");
});

// ---------- live: the first answer ----------
test("live: while the phase is checking the stage waits (html[data-lms-onb]=wait) up to 2.5 s from boot, then opens 00", () => {
  const h = harness({ mode: "live", phase: "checking", waited: 800 });
  boot(h);
  assert.deepEqual(h.log, ["attr wait", "-- option mounted"]);
  assert.deepEqual(h.pending(), [LIVE_WAIT_MS - 800]);
  h.wait(1700);
  assert.deepEqual(h.log.slice(2), ["attr stage", "lock today", "write arrive", "show arrive", "toast false"]);
});

test("live: an answer before the deadline decides at once (signed-out opens; a connection is a returning student, never shown)", () => {
  const out = harness({ mode: "live", phase: "checking" });
  boot(out);
  out.setPhase("signed-out"); out.flow.live();
  assert.deepEqual(out.log.slice(2), ["attr stage", "lock today", "write arrive", "show arrive", "toast false"]);
  assert.deepEqual(out.pending(), [], "the 2.5 s timer is cancelled");

  const back = harness({ mode: "live", phase: "checking" });
  boot(back);
  back.setPhase("verified"); back.flow.live();
  assert.deepEqual(back.log.slice(2), ["attr null", "write done completed exit returning tour done"]);
  assert.equal(back.record?.tour, "done");
  assert.equal(back.stage.open, false);
});

test("live: answered at boot — signed-out opens before the option mounts; a submit made here and now connected lands statically", () => {
  const h = harness({ mode: "live", phase: "signed-out" });
  boot(h);
  assert.deepEqual(h.log.slice(0, 3), ["attr stage", "lock today", "-- option mounted"]);
  const landed = harness({ mode: "live", phase: "unverified", record: rec({ step: "gate", exit: "connect", skipped: true }) });
  boot(landed);
  assert.deepEqual(landed.log, ["attr null", "write done completed skipped exit connect", "-- option mounted", "write done completed skipped exit connect tour done", "land still", "attr null"],
    "U5: the landing is drawn statically once the option has mounted");
});

test("live: a stage opened after the 2.5 s deadline closes statically when a connection answer arrives late (returning)", () => {
  const h = harness({ mode: "live", phase: "checking" });
  boot(h);
  h.wait(LIVE_WAIT_MS);
  assert.equal(h.flow.state, "stage");
  h.clear();
  h.setPhase("verified"); h.flow.live();
  assert.deepEqual(h.log, ["write done completed exit returning tour done", "close", "attr null"]);
  assert.equal(h.flow.state, "idle");
  // signed-out arriving late changes nothing
  const s = harness({ mode: "live", phase: "checking" });
  boot(s); s.wait(LIVE_WAIT_MS); s.clear();
  s.setPhase("signed-out"); s.flow.live();
  assert.deepEqual(s.log, []);
});

test("live: navigating away while the stage still waits cancels it for this load (the student is already using the app)", () => {
  const h = harness({ mode: "live", phase: "checking" });
  boot(h);
  h.flow.route("calendar");
  assert.deepEqual(h.log.slice(2), ["attr null"]);
  h.wait(LIVE_WAIT_MS);
  assert.deepEqual(h.log.slice(2), ["attr null"], "the deadline no longer opens anything");
});

// ---------- the student's commands: write first, then move ----------
test("[예시로 먼저 보기] writes body before the stage moves; each step moves one forward", () => {
  const h = harness();
  boot(h); h.clear();
  h.flow.command("advance");
  h.flow.command("advance");
  h.flow.command("advance");
  assert.deepEqual(h.log.filter(l => l !== "toast false"), ["write body", "show body from arrive", "write video", "show video from body", "write board", "show board from video"]);
  assert.equal(h.log.at(-1), "toast false", "every move takes the resume toast away");
});

test("건너뛰기 / Esc: done, skipped, exit later, then the stage lands ('나중에') and html[data-lms-onb] goes when it reveals today", () => {
  const h = harness();
  boot(h); h.clear();
  h.flow.command("skip");
  assert.deepEqual(h.log, ["write done completed skipped exit later", "write done completed skipped exit later tour done", "land", "attr null"],
    "the landing offers the tour (its dock), so the offer is spent: tour done before the stage moves");
  assert.equal(h.flow.state, "idle");
  h.flow.command("advance");
  assert.equal(h.log.length, 4, "a command after the stage closed does nothing");
});

test("처음부터 (the resume toast) replays from 00 and the toast goes", () => {
  const h = harness({ record: rec({ step: "board", example: { pick: "next-week", boarded: true } }) });
  boot(h); h.clear();
  h.flow.command("restart");
  assert.deepEqual(h.log, ["write arrive", "show arrive from board", "toast false"]);
  assert.deepEqual(h.record?.example, { pick: null, boarded: false });
});

test("바로 학교 계정 연결: gate (skipped) is written, then the stage moves to its own gate (04), never a sheet over it", () => {
  const h = harness();
  boot(h); h.clear();
  h.flow.command("connect-now");
  assert.deepEqual(h.log, ["write gate skipped", "show gate from arrive", "toast false"]);
  assert.equal(h.flow.state, "stage");
  assert.equal(h.attr, "stage", "the option stays hidden and inert behind the gate");
});

test("the main path reaches the gate in four clicks; [내 수업으로 채우기 →] moves 03 → 04", () => {
  const h = harness();
  boot(h); h.clear();
  for (let i = 0; i < 4; i++) h.flow.command("advance");
  assert.deepEqual(h.log.filter(l => l.startsWith("show")), ["show body from arrive", "show video from body", "show board from video", "show gate from board"]);
  h.flow.command("advance");
  assert.equal(h.log.filter(l => l.startsWith("show")).length, 4, "advance at the gate does nothing (the form or the gate's own button moves on)");
});

test("gate: 나중에 연결 writes done/later, then lands; a submit made here is recorded (exit connect, never its outcome) and stays a fact", () => {
  const h = harness();
  boot(h); h.flow.command("connect-now"); h.clear();
  h.flow.command("later");
  assert.deepEqual(h.log, ["write done completed skipped exit later", "write done completed skipped exit later tour done", "land", "attr null"]);
  assert.equal(h.flow.state, "idle");

  const sent = harness({ record: rec({ step: "board" }) });
  boot(sent); sent.flow.command("advance"); sent.clear();
  sent.flow.submitted();
  sent.flow.submitted();
  assert.deepEqual(sent.log, ["write gate exit connect"], "written once; the record never learns the outcome");
  assert.deepEqual(Object.keys(sent.record!).sort(), ["completed", "example", "exit", "skipped", "step", "tour", "updatedAt", "v"]);
  sent.flow.command("land");
  assert.deepEqual(sent.log.slice(1), ["write done completed exit connect", "write done completed exit connect tour done", "land", "attr null"], "오늘로 가기 / landing A");
});

test("gate: Esc (skip) means 나중에 연결; the stage's choice and advance commands do nothing at the gate", () => {
  const h = harness();
  boot(h); h.flow.command("connect-now"); h.clear();
  h.flow.command("pick-this-week");
  h.flow.command("board");
  assert.deepEqual(h.log, [], "the example's choices belong to 02 and 03");
  h.flow.command("skip");
  assert.deepEqual(h.log, ["write done completed skipped exit later", "write done completed skipped exit later tour done", "land", "attr null"]);
});

test("land / later outside the gate do nothing; a submit outside the stage's gate is not this flow's", () => {
  const h = harness();
  boot(h); h.clear();
  h.flow.command("later"); h.flow.command("land"); h.flow.submitted();
  assert.deepEqual(h.log, []);
  const after = harness({ record: rec({ step: "done", completed: true, exit: "later" }) });
  boot(after); after.clear();
  after.flow.submitted();
  assert.deepEqual(after.log, [], "the standalone sheet's submit after onboarding writes nothing");
});

test("a reload at the gate step resumes the stage's own gate statically, with the resume toast", () => {
  const h = harness({ record: rec({ step: "gate", skipped: true }) });
  boot(h);
  assert.deepEqual(h.log, ["attr stage", "lock today", "-- option mounted", "show gate resume", "toast true"]);
});

test("the tour: the landing's dock offers it (tour done once offered); actions.onboarding.tour asks again — today, the tour, the request spent", () => {
  const h = harness();
  boot(h); h.flow.command("skip"); h.clear();
  assert.equal(h.record?.tour, "done", "offered by the landing's dock");
  h.record = { ...h.record!, tour: "pending" }; // settings' '이 화면 둘러보기' (actions.onboarding.tour)
  h.flow.changed(change("action"));
  assert.deepEqual(h.log, ["lock today", "tour", "write done completed skipped exit later tour done"]);
  h.flow.changed(change("action"));
  assert.equal(h.log.length, 3, "a spent request does nothing");
  const fresh = harness({ record: rec({ step: "done", completed: true, exit: "later", tour: "pending" }) });
  boot(fresh); fresh.clear();
  fresh.flow.changed(change("effect"));
  assert.deepEqual(fresh.log, [], "only the action asks for the tour");
});

// ---------- route, storage sync, actions ----------
test("route lock: another view while the stage is up closes it as 건너뛰기 and the route is respected (no lock)", () => {
  const h = harness();
  boot(h); h.clear();
  h.flow.route("today");
  assert.deepEqual(h.log, [], "today keeps the stage");
  h.flow.route("settings");
  assert.deepEqual(h.log, ["write done completed skipped exit later", "close", "attr null"]);
});

test("storage sync: another tab completing closes this stage statically without writing; another tab's step is drawn here statically", () => {
  const h = harness({ record: rec({ step: "body" }) });
  boot(h); h.clear();
  h.flow.changed(change("sync", ["materials"]));
  assert.deepEqual(h.log, [], "other scopes are not the stage's");
  h.record = rec({ step: "video" });
  h.flow.changed(change("sync"));
  assert.deepEqual(h.log, ["show video resume", "toast false"],
    "repair R13: another tab moving steps redraws this one at the record's step, statically, writing nothing (its buttons act on what it shows)");
  h.clear();
  h.record = rec({ step: "done", completed: true, exit: "later" });
  h.flow.changed(change("effect"));
  assert.deepEqual(h.log, [], "this tab's own writes are effects, never reacted to");
  h.flow.changed(change("sync"));
  assert.deepEqual(h.log, ["close", "attr null"]);
});

test("actions.onboarding.replay (settings, ⌘K, the example slot) opens the stage from 00 on today", () => {
  const h = harness({ record: rec({ step: "done", completed: true, exit: "later" }) });
  boot(h); h.clear();
  h.record = rec({ step: "arrive", completed: true, exit: "later" });
  h.flow.changed(change("action"));
  assert.deepEqual(h.log, ["attr stage", "lock today", "show arrive", "toast false"]);
  h.flow.changed(change("action"));
  assert.equal(h.log.length, 4, "a second change while it is up does not redraw");
});

// ---------- the stage's motion scope ----------
test("stage motion: an activation input finishes running animations, cancels pending timers and settles to the end state", () => {
  const ran: string[] = [], timers = new Map<number, () => void>();
  let id = 0;
  const m = createStageMotion({ setTimer: (fn, ms) => { timers.set(++id, fn); ran.push(`timer ${ms}`); return id; }, clearTimer: t => timers.delete(t as number), reduced: () => false });
  const anim = { done: false, finished: new Promise<void>(() => {}), finish() { this.done = true; } };
  m.play(anim as unknown as Animation);
  m.later(300, () => ran.push("late step"));
  const off = m.settle(() => ran.push("end state"));
  m.cut();
  assert.equal(anim.done, true);
  assert.equal(timers.size, 0, "pending timer cancelled");
  assert.deepEqual(ran, ["timer 300", "end state"]);
  m.cut();
  assert.deepEqual(ran, ["timer 300", "end state"], "settles once");
  off();
  const r = createStageMotion({ setTimer: (_fn, ms) => { ran.push(`reduced ${ms}`); return 0; }, clearTimer: () => {}, reduced: () => true });
  r.later(1000, () => {});
  assert.deepEqual(ran.slice(-1), ["reduced 350"], "reduced motion: delays ×0.35, same order");
});

// ---------- 00 arrive: copy and the proof card's timing ----------
test("00 arrive and the stage's own copy: says what it is (숭실대 LMS), the slogan, and shares no fixture marker", async () => {
  assert.equal(ARRIVE.h1.join(" "), "학교 LMS는 에이전트가 읽고, 너는 고르기만");
  assert.equal(ARRIVE.eyebrow.chip, "숭실대 LMS");
  assert.equal(ARRIVE.primary, "예시 3장면 보기 · 그다음 연결", "repair R5: three scenes, then 연결 — the dock's bar counts the same");
  assert.equal(ARRIVE.secondary, "바로 학교 계정 연결");
  assert.ok(!/\d+\s*초/.test(arriveStrings().join("\n")), "no unmeasured time in the copy (SPEC §8.3)");
  const markers = await fixtureMarkers();
  assert.deepEqual(markerHits([...arriveStrings(), ...stageStrings()].join("\n"), markers), []);
  assert.ok(!/[A-Za-z]{4,}/.test([...arriveStrings(), ...stageStrings()].filter(x => x !== "LMS-BOT").join(" ")), "no visible English word (the leak rule's ASCII markers)");
  assert.deepEqual(markerHits([...arriveStrings(), "데이터 분석 입문"].join("\n"), markers), ["데이터 분석 입문"], "negative control");
});

test("proof card: the verdict comes from the body, keeps its source line, and the title turns within the 3.0 s budget", () => {
  assert.ok(!EXAMPLE.notice.title.includes("휴강"), "the title alone says nothing");
  assert.ok(EXAMPLE.notice.body.join(" ").includes(EXAMPLE.notice.span), "the highlighted span is in the body");
  assert.match(EXAMPLE.notice.source, /예시$/);
  // PROOF times are ms from the stage opening; boot plus the preview's font wait is capped at 1,000 ms.
  assert.ok(PROOF.start >= 500 && PROOF.titleTurn < PROOF.end, "plays after the entrance, the title turns before the end");
  assert.ok(proofEnd() <= 2000, `ends ${proofEnd()} ms after the stage opens (≤ 2,000 + 1,000 boot/font cap = 3.0 s)`);
  assert.ok(proofEnd() - PROOF.start <= 2400, "the sequence itself ≤ 2.4 s");
  for (const [name, ms] of Object.entries(PROOF.moves)) assert.ok(ms <= 560, `${name} ${ms} ms ≤ 560 ms per agent move`);
});
