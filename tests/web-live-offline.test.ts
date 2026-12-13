// DP04.5 slice 2: offline in the live workspace. Going offline keeps every stored read on screen, marks the snapshot so
// every network-backed area says it is offline, never lets a read that failed for lack of network replace stored data,
// and reconnecting reads once (after a short settle), not once per event. Synthetic fixtures only.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { AREAS, buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { ConnectionHandle, LiveConnection, StudentConnectionView, StudentOverview } from "../apps/web/src/core/types.js";
import { bindLiveConnectivity, createLiveSource, RECONNECT_SETTLE_MS } from "../apps/web/src/live/source.js";
import type { ConnectionRead } from "../apps/web/src/student-connect.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const VERIFIED: StudentConnectionView = { state: "connected", loginId: "synthetic-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: "2026-2:CSE2010:01", name: "자료구조", schedule: "화 3-4", room: null }] };
const model = (overview: StudentOverview | null, connection: LiveConnection, patch: Partial<LiveModelInput> = {}) =>
  buildLiveViewModel({ overview, connection, now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });

function verifiedSource() {
  let reads = 0, answer: ConnectionRead = { kind: "view", view: VERIFIED };
  const source = createLiveSource({} as HTMLElement, async () => { reads++; return answer; },
    async () => ({ rows: [], unreadCourses: 0 }), async () => ({ status: "unavailable" }),
    async () => Response.json({ drafts: [], cursor: null }));
  return { source, reads: () => reads, answer: (next: ConnectionRead) => { answer = next; } };
}

test("going offline keeps every stored read and marks the snapshot offline; coming back clears the mark", async () => {
  const { source } = verifiedSource();
  source.overview(READY);
  await source.load();
  let changes = 0;
  source.subscribe(() => { changes++; });
  const before = source.snapshot();
  source.offline();
  const during = source.snapshot();
  assert.equal(during.offline, true);
  assert.equal(during.overview, before.overview, "the stored timetable stays");
  assert.equal(during.connection, before.connection, "the stored connection stays");
  assert.equal(changes, 1, "the screen is told once");
  source.offline();
  assert.equal(changes, 1, "a repeated offline event changes nothing");
  await source.online();
  assert.equal(source.snapshot().offline, undefined);
});

test("while offline a read that failed for lack of network never replaces stored data, and nothing is requested", async () => {
  const { source, reads, answer } = verifiedSource();
  source.overview(READY);
  await source.load();
  assert.equal(reads(), 1);
  source.offline();
  source.overview({ status: "unavailable" });
  assert.equal(source.snapshot().overview?.status, "ready", "an unreadable overview keeps the stored one");
  answer({ kind: "unavailable" });
  await source.load();
  source.resume();
  source.refresh();
  assert.equal(reads(), 1, "no connection read is sent while offline");
  assert.equal((source.snapshot().connection as StudentConnectionView).state, "connected");
});

test("reconnecting reads the connection, the section and the timetable once", async () => {
  const { source, reads } = verifiedSource();
  let reloads = 0, rereads = 0;
  source.attach({ reload: () => { reloads++; } } as unknown as ConnectionHandle, () => { rereads++; });
  source.overview(READY);
  await source.load();
  source.offline();
  await source.online();
  await source.online();
  assert.deepEqual({ reads: reads(), reloads, rereads }, { reads: 2, reloads: 1, rereads: 1 },
    "a second online without an offline in between reads nothing");
  assert.equal(source.snapshot().overview?.status, "ready", "the stored timetable stays until the new answer");
});

test("the browser binding coalesces flapping online events into one reconnect after the settle time", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const win = new EventTarget() as EventTarget & { navigator: { onLine: boolean } };
  win.navigator = { onLine: false };
  const calls: string[] = [];
  bindLiveConnectivity(win as unknown as Window, { offline: () => calls.push("offline"), online: async () => { calls.push("online"); } });
  assert.deepEqual(calls, ["offline"], "a page that starts offline says so at once");
  for (let i = 0; i < 5; i++) { win.dispatchEvent(new Event("online")); win.dispatchEvent(new Event("offline")); }
  win.dispatchEvent(new Event("online"));
  t.mock.timers.tick(RECONNECT_SETTLE_MS - 1);
  assert.equal(calls.filter(c => c === "online").length, 0, "nothing is read while the network flaps");
  t.mock.timers.tick(1);
  assert.equal(calls.filter(c => c === "online").length, 1);
  assert.equal(calls.at(-1), "online");
});

test("offline: network-backed areas say they are offline, local ones do not, and stored lists stay", () => {
  const online = model(READY, VERIFIED), offline = model(READY, VERIFIED, { offline: true });
  assert.deepEqual(offline.courses.map(c => c.name), ["자료구조"], "the stored timetable is still shown");
  for (const area of AREAS) {
    const reason = offline.availability[area].reason;
    if (area === "board" || area === "notes") {
      assert.deepEqual(offline.availability[area], online.availability[area], `${area} is this browser's own data`);
      continue;
    }
    assert.match(reason, /오프라인/, `${area}: «${reason}»`);
    if (online.availability[area].state === "ok") {
      assert.equal(offline.availability[area].state, "ok", `${area} keeps what it read`);
      assert.match(reason, /마지막으로 읽은/);
    }
  }
  assert.match(offline.run.summary, /^오프라인/);
});

test("offline before anything answered: nothing is loading forever and nothing claims the account is unconnected", () => {
  for (const connection of [null, "unavailable"] as const) {
    const m = model(null, connection, { offline: true });
    for (const area of AREAS) assert.notEqual(m.availability[area].state, "loading", `${area} with connection ${connection}`);
    assert.match(m.run.summary, /오프라인/);
    assert.doesNotMatch(m.run.summary + JSON.stringify(m.availability) + m.demoLabel, /계정을 연결하기 전|계정 연결 전/);
  }
});

test("while offline the calendar, inbox, study and proposal reads are not sent", async () => {
  const urls: string[] = [];
  let inboxReads = 0;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: VERIFIED }),
    async () => ({ rows: [], unreadCourses: 0 }), async () => ({ status: "unavailable" }),
    async url => { urls.push(String(url)); return Response.json({ drafts: [], cursor: null }); },
    async () => { inboxReads++; return { kind: "unavailable" }; });
  source.overview(READY);
  await source.load();
  const before = { urls: urls.length, inboxReads };
  source.offline();
  source.calendarPage?.("first");
  await source.pageStudy?.();
  await source.loadProposalProgress();
  await source.refreshLectureComparisons();
  await source.loadMoreInbox();
  assert.deepEqual({ urls: urls.length, inboxReads }, before);
});
