// DP04.5 slice 7: live-model honesty. A reason never says a feature is 「연결 전」 (not built) for a path the backend
// serves and the live source reads (the stored inbox, date candidates from bodies, the proposal record); while the
// student has not connected or finished the school login, it says what they do; once the data answered, the summary
// and task line stop saying it cannot be read. Synthetic fixtures only.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { LiveConnection, StudentConnectionView, StudentOverview } from "../apps/web/src/core/types.js";
import type { StudentInbox } from "../packages/contracts/src/student-inbox.js";

const NOW = new Date("2026-12-02T02:00:00Z");
const COURSE = "2026-2/SYNTHETIC/01";
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({ state: "connected", loginId: "synthetic",
  credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null },
  updatedAt: null, ...patch });
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [{ id: COURSE, name: "과목 A", schedule: "월 3-4", room: null }] };
const INBOX: StudentInbox = { roundId: "round-1", sequence: 1, baseline: true, cursor: null, courses: [{ courseKey: COURSE, state: "known",
  items: [{ kind: "notice", title: "공지", modifiedAt: "2026-12-02T01:00:00Z", artifactId: "student/synthetic/raw/a", revisionId: "rev1", classification: null }] }] };
// The live boot always passes an inbox key (it has a loader); null = not read yet.
const model = (overview: StudentOverview | null, connection: LiveConnection, patch: Partial<LiveModelInput> = {}) =>
  buildLiveViewModel({ overview, connection, now: NOW, state: liveInitialState(), analyses: new Map(), inbox: null, ...patch });

const PHASES: [string, StudentOverview | null, LiveConnection, RegExp][] = [
  ["signed-out", { status: "sign_in_required" }, view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } }), /학생 계정을 연결하면/],
  ["rejected", null, view({ state: "failed", verification: { status: "rejected", reason: null } }), /학교 로그인을 마치면/],
  ["needs-user", null, view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null } }), /학교 로그인을 마치면/],
  ["reauth", { status: "reauth_required" }, view(), /학교 로그인을 마치면/],
  ["unverified", null, view({ verification: { status: "unavailable", reason: null } }), /학교 로그인이 확인되면/],
  ["server-unavailable", null, "unavailable", /확인하지 못해/],
];

for (const [phase, overview, connection, says] of PHASES) {
  test(`${phase}: inbox, date candidates and proposals say what the student does, never that the server path is missing`, () => {
    const m = model(overview, connection);
    for (const area of ["inbox", "deadlines", "agent"] as const) {
      const { reason } = m.availability[area];
      assert.doesNotMatch(reason, /연결 전|서버 기능/, `${area}: «${reason}»`);
      assert.match(reason, says, `${area}: «${reason}»`);
    }
    assert.match(m.availability.inbox.reason, /새 항목은 0이 아니라 모름/);
  });
}

test("verified: the run's task line and summary stop saying notices cannot be read once the stored inbox answered", () => {
  const m = model(READY, view(), { inbox: { kind: "ready", value: INBOX } });
  assert.equal(m.availability.inbox.state, "ok");
  assert.doesNotMatch(m.run.task, /연결되면/, m.run.task);
  assert.doesNotMatch(m.run.summary, /읽어 오지 못해/, m.run.summary);
  assert.match(m.run.summary, /새 항목 수는 모름/, "new-item counts are still unknown without a measured diff");
  const loading = model(READY, view());
  assert.match(loading.run.summary, /공지·과제를 확인하고 있어요/, loading.run.summary);
});

test("verified: the calendar reason follows the date-candidate read instead of claiming deadlines are not built", () => {
  const reading = model(READY, view(), { courseDates: { state: "loading" } });
  assert.doesNotMatch(reading.availability.calendar.reason, /마감은 아직 연결 전/);
  assert.match(reading.availability.calendar.reason, /날짜 후보를 읽고 있어요/);
  const failed = model(READY, view(), { courseDates: { state: "unavailable" } });
  assert.match(failed.availability.calendar.reason, /날짜 후보를 읽지 못했어요/);
});

test("verified: the proposal record distinguishes 'could not read' from 'generation not ready'", () => {
  const unread = model(READY, view());
  assert.doesNotMatch(unread.availability.agent.reason, /연결 전/);
  assert.match(unread.availability.agent.reason, /확인할 수 없어요/);
  const notReady = model(READY, view(), { proposalProgress: { generationReady: false, count: 0, completed: 0, total: 0 } });
  assert.doesNotMatch(notReady.availability.agent.reason, /연결 전/);
  assert.match(notReady.availability.agent.reason, /준비 전/);
});
