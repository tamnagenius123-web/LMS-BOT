import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, LIVE_CAPABILITIES, livePhase } from "../apps/web/src/core/live-model.js";
import { gateView } from "../apps/web/src/core/onboarding/flow.js";
import type { StudentOverview } from "../apps/web/src/core/types.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import { describeConnection, loadStudentConnection, parseConnectionView, type StudentConnectionView } from "../apps/web/src/student-connect.js";
import type { CollectionFault } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

const COURSE = "2026-2:SYNTHETIC:01";
/** The panel names round courses by the timetable (DP04.5). */
const named = (key: string) => key === COURSE ? "저장된 과목" : undefined;
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: COURSE, name: "저장된 과목", schedule: "월 3-4", room: null },
] };
const SUCCESS: StudentCollectionResult = {
  roundId: "stored-round", sequence: 1,
  snapshotRef: { tenantId: "app:synthetic", artifactId: "student/synthetic/collection/stored-round", revisionId: "1" },
  status: "collected", courses: [{ courseKey: COURSE, status: "collected" }],
};
const WAITING: StudentCollectionResult = {
  ...SUCCESS, status: "awaiting-auth", courses: [{ courseKey: COURSE, status: "awaiting-auth", fault: "reauth_required" }],
};
function connection(collection: Record<string, unknown>): StudentConnectionView {
  return { state: "connected", loginId: "synthetic-student", credential: "sealed",
    verification: { status: "verified", reason: null }, updatedAt: null, collection } as StudentConnectionView;
}
function blocked(fault: CollectionFault, result?: StudentCollectionResult): StudentConnectionView {
  return connection({ status: "blocked", reason: null, fault, ...(result ? { result } : {}) });
}
function model(view: StudentConnectionView, overview: StudentOverview | null = READY) {
  return buildLiveViewModel({ connection: view, overview, now: new Date("2026-12-02T01:00:00Z"), state: liveInitialState(), analyses: new Map() });
}

test("connection wire preserves every known latest-attempt fault, including a retained success without a reason", () => {
  const faults: CollectionFault[] = ["reauth_required", "source_unavailable", "request_budget_exhausted", "invalid_output", "conflicting_target", "page_limit_reached"];
  for (const fault of faults) {
    for (const result of [undefined, SUCCESS]) {
      const value = blocked(fault, result);
      assert.deepEqual(parseConnectionView(JSON.parse(JSON.stringify(value))), value, fault);
    }
  }
});

test("unknown or malformed faults and faults on a non-blocked attempt fail closed in the actual connection reader", async () => {
  for (const fault of ["future_fault", "", null, 1, {}, [], true, undefined]) {
    assert.equal(parseConnectionView(connection({ status: "blocked", reason: null, fault })), null);
  }
  for (const status of ["committed", "not_started"]) {
    const wire = connection({ status, reason: null, fault: "reauth_required" });
    assert.equal(parseConnectionView(wire), null);
    const fetcher = (async () => Response.json(wire)) as typeof fetch;
    assert.deepEqual(await loadStudentConnection(fetcher), { kind: "unavailable" });
  }
});

test("latest reauth failure keeps the stored timetable and historical receipt while asking for school login", () => {
  for (const result of [undefined, SUCCESS]) {
    const view = blocked("reauth_required", result), vm = model(view), panel = describeConnection(view, "session", named);
    assert.equal(livePhase({ connection: view, overview: READY }), "verified", "the app session still reads its stored timetable");
    assert.deepEqual(vm.courses.map(course => course.id), [COURSE]);
    assert.equal(vm.availability.courses.state, "ok");
    assert.equal(vm.run.session.state, "expired");
    assert.equal(vm.needs[0]?.key, "account");
    assert.deepEqual(vm.needs[0]?.target, { kind: "connect" });
    assert.match(vm.needs[0]?.title ?? "", /학교 로그인을 다시 확인/);
    assert.equal(vm.mascot.pose, "waiting-you");
    assert.match(panel.headline, /학교 로그인 확인/);
    assert.ok(vm.run.summary.startsWith(panel.headline.replace(/\.$/, "")));
    assert.deepEqual(panel.actions.map(action => action.id), ["retry", "handoff", "reload", "disconnect"]);
    assert.doesNotMatch(JSON.stringify(panel), /reauth_required/);
    if (result) {
      assert.equal(vm.run.ratio, "이전 1/1");
      assert.equal(vm.run.round?.retained, true);
      assert.match(vm.courses[0]!.caption, /이전 수집 결과/);
      assert.ok(panel.lines.includes("아래는 이전에 저장된 수집 결과예요."));
      assert.ok(panel.lines.some(line => line.startsWith("저장된 과목: 수집 완료")));
    }
    assert.equal(model(view, null).run.session.state, "expired", "a known school expiry survives an in-flight overview read");
  }
});

test("a later non-auth failure takes priority over a historical login failure without asserting school-session validity", () => {
  const view = blocked("source_unavailable", WAITING), vm = model(view), panel = describeConnection(view, "session", named);
  assert.equal(vm.run.session.state, "unknown");
  assert.equal(vm.needs[0]?.key, "retry");
  assert.match(vm.needs[0]?.why ?? "", /학교 자료에 접근하지 못했어요/);
  assert.equal(vm.run.round?.retained, true);
  assert.match(vm.courses[0]!.caption, /이전 수집 결과/);
  assert.match(panel.headline, /수집을 마치지 못했어요/);
  assert.deepEqual(panel.actions.map(action => action.id), ["collect", "disconnect"]);
  assert.ok(panel.lines.includes("아래는 이전에 저장된 수집 결과예요."));
  for (const fault of ["source_unavailable", "request_budget_exhausted", "invalid_output", "conflicting_target", "page_limit_reached"] as const) {
    assert.equal(model(blocked(fault, SUCCESS)).run.session.state, "unknown", fault);
  }
});

test("the existing student connection gate opens its school-login form for a latest reauth failure", () => {
  const previousAuthGate = gateView("verified", connection({ status: "blocked", reason: null, result: WAITING }), READY, LIVE_CAPABILITIES);
  for (const result of [undefined, SUCCESS, WAITING]) {
    const view = blocked("reauth_required", result), vm = model(view);
    const gate = gateView(livePhase({ connection: view, overview: READY }), view, READY, LIVE_CAPABILITIES);
    assert.deepEqual(vm.needs[0]?.target, { kind: "connect" });
    assert.deepEqual(gate, previousAuthGate, "the need reaches the existing reauthentication form, including after a successful receipt");
    assert.equal(gate.next, "form");
    assert.equal(gate.form, true);
    assert.equal(gate.primary, null, "no collection action replaces reauthentication");
    assert.equal(gate.canLand, "button", "returning to the timetable is explicit, never an automatic successful landing");
    assert.deepEqual(gate.steps.map(step => step.state), ["fail", "done", "todo"]);
    assert.match(gate.steps[1]!.note, /1과목/);
    assert.match(gate.lines.map(line => line.text).join(" "), /저절로 시작되지는 않아요/);
  }
  const reconnected = connection({ status: "not_started", reason: null });
  const freshGate = gateView("verified", reconnected, READY, LIVE_CAPABILITIES);
  assert.equal(freshGate.form, false, "the new verified response clears the prior login form state");
  assert.equal(freshGate.primary?.action, "first-read", "a new read still needs the student's own click");
});

test("the gate uses the latest known fault over historical reauth guidance and shows no internal code", () => {
  const view = blocked("invalid_output", WAITING), vm = model(view);
  const gate = gateView("verified", view, READY, LIVE_CAPABILITIES);
  assert.equal(vm.needs[0]?.key, "retry");
  assert.equal(gate.form, false);
  assert.equal(gate.title, "읽기가 막혔어요");
  assert.ok(gate.lines.some(line => line.text === "학교 자료를 확인하지 못했어요"));
  assert.match(gate.lines.map(line => line.text).join(" "), /이전에 저장된 결과는 그대로/);
  assert.doesNotMatch(JSON.stringify(gate), /invalid_output|reauth_required/);
  assert.notEqual(gate.primary?.action, "first-read");
});

test("normal live source carries a collection reauth read into the model and clears it only on a fresh server answer", async () => {
  let wire = connection({ status: "committed", reason: null, result: SUCCESS });
  const requests: { url: string; method: string | undefined; credentials: RequestCredentials | undefined }[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(input), method: init?.method, credentials: init?.credentials });
    return Response.json(wire);
  }) as typeof fetch;
  const source = createLiveSource({} as HTMLElement, () => loadStudentConnection(fetcher));
  source.overview(READY);
  const readModel = () => buildLiveViewModel({ ...source.snapshot(), now: new Date("2026-12-02T01:00:00Z"), state: liveInitialState(), analyses: new Map() });
  await source.load();
  assert.equal(readModel().run.session.state, "valid");
  wire = blocked("reauth_required", SUCCESS);
  await source.load();
  assert.equal(readModel().run.session.state, "expired");
  assert.deepEqual(source.snapshot().overview, READY);
  assert.equal(readModel().run.ratio, "이전 1/1");
  wire = blocked("source_unavailable", SUCCESS);
  await source.load();
  assert.equal(readModel().run.session.state, "unknown", "a generic failure is no login probe");
  wire = connection({ status: "not_started", reason: null });
  await source.load();
  assert.equal(readModel().run.session.state, "valid", "a fresh verified reconnection has no old collection fault");
  assert.match(readModel().needs[0]?.title ?? "", /수집을 시작/);
  wire = connection({ status: "committed", reason: null, result: { ...SUCCESS, roundId: "new-round", sequence: 2 } });
  await source.load();
  assert.equal(readModel().run.session.state, "valid");
  assert.equal(readModel().run.phase, "complete");
  assert.equal(readModel().run.ratio, "1/1");
  assert.deepEqual(readModel().needs, []);
  assert.deepEqual(requests, Array(5).fill({ url: "/api/student/connection", method: "GET", credentials: "same-origin" }), "rendering and reloads never reconnect or collect automatically");
});
