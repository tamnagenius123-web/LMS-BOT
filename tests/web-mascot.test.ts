import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { initialState } from "../apps/web/src/core/actions.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import { buildViewModel, MASCOT_POSES, mascotPose } from "../apps/web/src/core/model.js";
import type { AppState, DemoFixtures, MascotArt, MascotPose, NeedView, ReviewState, ViewModel } from "../apps/web/src/core/types.js";

// The mascot only accompanies a status chip (docs/design/ui/v3/mascot/README.md): one pose per model state,
// computed by core from the view model, with the chip word from the README vocabulary.
const art = Object.fromEntries(MASCOT_POSES.map(p => [p, `data:image/webp;base64,${p}`])) as MascotArt;
const vm = (patch: Partial<AppState> = {}, review: ReviewState = "live", fixtures: DemoFixtures = demoFixtures): ViewModel =>
  buildViewModel({ fixtures, state: { ...initialState(fixtures, {}, review), ...patch }, analyses: new Map(), readback: null, art });
const seen = (m: ViewModel) => [m.mascot.pose, m.mascot.word];
const reached = new Set<MascotPose>();
const look = (m: ViewModel) => { reached.add(m.mascot.pose); assert.equal(m.mascot.src, art[m.mascot.pose], "src is the art for the pose"); return seen(m); };

/** The student has done everything the live story asks: login resumed, draft confirmed, date confirmed. */
const settled = (): Partial<AppState> => {
  const s = initialState(demoFixtures);
  return { handoff: "resumed", study: { ...s.study, confirmedHash: demoFixtures.study.draftHash }, candidates: { c1: { day: 4, label: "12/7(월)" } } };
};
const allCollected: DemoFixtures = { ...demoFixtures, courses: demoFixtures.courses.map(c => c.id === "fm" ? { ...c, status: "collected" } : c) };

test("every review state has its pose and the chip word says the status", () => {
  const table: [ReviewState, string, string][] = [
    ["live", "waiting-you", "나를 기다림"],
    ["auth", "waiting-you", "나를 기다림"],
    ["empty", "sleepy", "완료"],
    ["loading", "reading", "작업 중"],
    ["error", "oops", "오류"],
  ];
  for (const [review, pose, word] of table) assert.deepEqual(look(vm({}, review)), [pose, word], review);
});

test("the live story: the login waits on the student, verifying is the agent's turn, then the student's confirmations, then an honest partial", () => {
  assert.deepEqual(look(vm()), ["waiting-you", "나를 기다림"], "the login hand-off is the top need");
  assert.deepEqual(look(vm({ handoff: "verifying" })), ["reading", "작업 중"], "the student is done; core verifies");
  const resumed = vm({ handoff: "resumed" });
  assert.equal(resumed.needs[0]?.key, "draft");
  assert.deepEqual(look(resumed), ["waiting-you", "나를 기다림"], "the draft still waits for the student's confirmation");
  const done = vm(settled());
  assert.deepEqual([done.needs.length, done.run.verdict], [0, "부분 성공"]);
  assert.deepEqual(look(done), ["oops", "부분 완료"], "a failed course stays 모름: never a celebration");
  assert.deepEqual(look(vm({ ...settled(), retrying: ["fm"] })), ["reading", "작업 중"], "a retry in progress is the agent working");
  assert.deepEqual(look(vm({ retrying: ["fm"] })), ["waiting-you", "나를 기다림"], "the student's login still comes before the agent's retry");
});

test("the auth review follows the same hand-off", () => {
  assert.deepEqual(look(vm({ handoff: "verifying" }, "auth")), ["reading", "작업 중"]);
  assert.deepEqual(look(vm({ handoff: "resumed" }, "auth")), ["waiting-you", "나를 기다림"]);
});

test("an all-failed run is oops until a retry runs; done needs a whole run with nothing waiting", () => {
  assert.deepEqual(look(vm({ retrying: ["fm"] }, "error")), ["reading", "작업 중"]);
  const whole = vm(settled(), "live", allCollected);
  assert.deepEqual([whole.run.phase, whole.needs.length, whole.inboxTotal > 0], ["complete", 0, true]);
  assert.deepEqual(look(whole), ["done", "완료"]);
  assert.deepEqual(look(vm({ handoff: "resumed" }, "live", allCollected)), ["waiting-you", "나를 기다림"], "done waits for the student's confirmations");
});

test("a top need that is not the student's leaves the mascot waving", () => {
  const whole = vm(settled(), "live", allCollected);
  const budget: NeedView = { ...demoFixtures.needs.find(n => n.key === "draft")!, key: "budget", rank: 1, wait: null };
  assert.deepEqual(mascotPose({ ...whole, needs: [budget] }), { pose: "idle-wave", word: "완료" });
  reached.add("idle-wave");
  const waitingBudget: DemoFixtures = { ...allCollected, courses: allCollected.courses.map(c => c.id === "wr" ? { ...c, status: "awaiting-budget" } : c) };
  const partial = vm(settled(), "live", waitingBudget);
  assert.equal(partial.run.verdict, "부분 성공");
  assert.deepEqual(mascotPose({ ...partial, needs: [budget] }), { pose: "idle-wave", word: "부분 완료" });
});

test("all six poses are reachable and each has 256px art inside the bundle budget", () => {
  assert.deepEqual([...MASCOT_POSES].sort(), ["done", "idle-wave", "oops", "reading", "sleepy", "waiting-you"]);
  assert.deepEqual([...reached].sort(), [...MASCOT_POSES].sort(), "every pose appears in some model state");
  let bytes = 0;
  for (const pose of MASCOT_POSES) {
    const file = readFileSync(new URL(`../apps/web/src/core/mascot/${pose}.webp`, import.meta.url));
    assert.equal(file.toString("ascii", 0, 4) + file.toString("ascii", 8, 12), "RIFFWEBP", pose);
    // VP8X header: canvas width/height minus one, 24-bit little endian at 24 and 27.
    assert.equal(file.toString("ascii", 12, 16), "VP8X", pose + " carries alpha");
    assert.deepEqual([file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1], [256, 256], pose);
    bytes += file.length;
  }
  assert.ok(Math.ceil(bytes / 3) * 4 <= 150 * 1024, `six poses as data URLs stay under 150 KB (${bytes} B raw)`);
});
