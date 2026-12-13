// DP04.2: option C's shell reads the agent, the daily usage and the student account only from the live model, so the
// top-bar pill, the ⌘J panel, ⌘K and 설정 never contradict core (an agent that core reports ready is never '연결 전',
// a usage figure core does not have is never drawn, a needs_user_action login never gets a button that does nothing).
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import type { LiveConnection, StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { liveAskRows } from "../apps/web/src/options/c/overlays.js";
import { accountState, agentNow, agentState, usageHTML } from "../apps/web/src/options/c/shell.js";
import type { StudentUsage } from "../packages/contracts/src/student-usage.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "synthetic-student-a", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null, ...patch,
});
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [{ id: "2026-2:TST1001:01", name: "테스트 과목 A", schedule: "화 3-4", room: null }] };
const live = (overview: StudentOverview | null, connection: LiveConnection, patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview, connection, now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
const ready = (patch: Partial<LiveModelInput> = {}) => live(READY, view(), patch);
const generating = { proposalProgress: { generationReady: true, count: 0, completed: 0, total: 0 } };
const usage = (value: Partial<StudentUsage>): Partial<LiveModelInput> => ({ usage: { status: "ready", value: {
  day: "2026-09-15", metered: true, spentUSD: 0.01025, heldUSD: 0.2, capUSD: 3, capSource: "explicit", capReached: false,
  byRoute: { generation: 0.01025 }, ...value } } });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("the agent state follows core: ready generation is never called 연결 전", () => {
  const on = ready(generating);
  assert.equal(on.availability.agent.state, "ok");
  assert.deepEqual(agentState(on), { tone: "ok", word: "제안 요청 가능", reason: "저장한 원문으로 제안을 요청할 수 있어요." });
  assert.doesNotMatch(agentNow(on).label, /연결 전/);
  assert.equal(agentNow(on).working, false);

  const off = ready();
  assert.equal(agentState(off).tone, "unavailable");
  assert.equal(agentState(off).reason, off.availability.agent.reason);
  assert.match(agentNow(off).label, /연결 전/);

  // tasks were read but generation is off: core says 준비 전, and so does every C surface (never 연결 전)
  const notReady = ready({ proposalProgress: { generationReady: false, count: 0, completed: 0, total: 0 } });
  assert.equal(agentState(notReady).word, "준비 전");
  assert.match(agentNow(notReady).label, /준비 전/);

  const checking = live(null, null);
  assert.equal(agentState(checking).tone, "checking");
  assert.equal(agentNow(checking).working, true);
});

test("live ⌘K asks go to real paths only when core says they work, otherwise they are disabled with core's reason", () => {
  const off = liveAskRows(ready());
  assert.deepEqual(off.map(r => r.id), ["quiz", "note-summary", "study"]);
  for (const r of off.filter(x => x.id !== "study")) {
    assert.equal(r.enabled, false);
    assert.equal(r.sub, ready().availability.agent.reason);
  }
  const on = liveAskRows(ready(generating));
  assert.ok(on.find(r => r.id === "quiz")?.enabled);
  assert.ok(on.find(r => r.id === "note-summary")?.enabled);
  // no timetable: the proposal paths start from a course, so they say why instead of opening an empty picker
  const noCourses = liveAskRows(live({ status: "awaiting_collection" } as StudentOverview, view({ collection: { status: "not_started", reason: null } }), generating));
  assert.equal(noCourses.find(r => r.id === "quiz")?.enabled, false);
  assert.doesNotMatch(noCourses.find(r => r.id === "quiz")?.sub ?? "", /^$/);
  // the study draft page is real (empty or not) once core can read it; unreadable → disabled with core's reason
  const study = ready().availability.study;
  assert.equal(off.find(r => r.id === "study")?.enabled, study.state !== "unavailable");
});

test("the usage meter draws only figures core has: spent against a configured cap, in the LCD", () => {
  const html = usageHTML(ready(usage({})));
  assert.match(html, /role="meter"/);
  assert.match(html, /aria-valuenow="0"/); // 0.01025 of 3.00 rounds to 0 %
  assert.match(html, /aria-valuetext="정산 US\$0\.01025 · 예약 US\$0\.20 · 일일 한도 US\$3\.00 \(설정된 한도\)"/);
  assert.match(text(html), /남음 US\$2\.79/); // the cap minus settled and reserved
  assert.match(text(html), /텍스트 생성 US\$0\.01025/);
  assert.match(text(html), /예약 US\$0\.20/); // core's reason line keeps the reserved amount beside the meter

  const half = usageHTML(ready(usage({ spentUSD: 1.5, byRoute: { generation: 1, transcription: 0.5 } })));
  assert.match(half, /aria-valuenow="50"/);

  // BK04.1: the enforced cap always shows with its source, and a refusal at the cap says so with the refill day
  const capped = usageHTML(ready(usage({ capUSD: 5, capSource: "default", capReached: true, spentUSD: 4.6 })));
  assert.match(text(capped), /\/ US\$5\.00 기본 한도/);
  assert.match(capped, /<p class="use-stop" role="status">일일 한도에 닿아 유료 호출이 멈췄어요 · 한도는 2026-09-16 0시\(한국 시간\)에 다시 채워져요<\/p>/);
  assert.doesNotMatch(usageHTML(ready(usage({}))), /use-stop/);
});

test("usage without a reading says so and never shows a dollar figure or a zero", () => {
  const free = usageHTML(ready({ usage: { status: "ready", value: { day: "2026-09-15", metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5,
    capSource: "default", capReached: false, byRoute: {} } } }));
  assert.match(text(free), /유료 호출 없음 일일 한도 US\$5\.00 기본 한도/);
  assert.doesNotMatch(free, /role="meter"|남음|US\$0/);
  for (const status of ["unavailable", "forbidden", "signed-out"] as const) {
    const out = usageHTML(ready({ usage: { status } }));
    assert.doesNotMatch(out, /role="meter"|US\$|\b0\b/);
    assert.match(text(out), /모름/);
  }
  assert.match(text(usageHTML(ready({ usage: { status: "loading" } }))), /확인 중/);
});

test("the preview keeps its synthetic meter, marked as the story's", () => {
  const vm = { source: "preview", usage: demoFixtures.usage, availability: { usage: { state: "ok", reason: "" } } } as unknown as ViewModel;
  const html = usageHTML(vm);
  assert.match(html, /role="meter"/);
  assert.match(html, /aria-valuenow="64"/);
  assert.match(text(html), /전사 US\$2\.10/);
});

test("the account state names every connection outcome and offers a button only where one works", () => {
  const signedOut = accountState(live(null, view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } })));
  assert.equal(signedOut.tone, "need"); assert.equal(signedOut.action, "connect");

  const rejected = accountState(live(null, view({ verification: { status: "rejected", reason: "학교 로그인 거부" } })));
  assert.equal(rejected.tone, "need"); assert.equal(rejected.action, "connect");
  assert.match(rejected.guide, /학교 로그인 거부/); // the server's reason, verbatim

  const user = accountState(live(null, view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null } })));
  assert.equal(user.tone, "need");
  assert.equal(user.action, null); // no backend hand-off yet (#833): guidance, never a fake button
  assert.match(user.guide, /직접/);
  assert.match(user.guide, /아직/);

  const reauth = accountState(live({ status: "reauth_required" } as StudentOverview, view()));
  assert.equal(reauth.word, "다시 인증 필요"); assert.equal(reauth.action, "connect");

  const ok = accountState(ready());
  assert.equal(ok.tone, "ok"); assert.equal(ok.action, null);

  assert.equal(accountState(live(null, null)).tone, "checking");
  assert.equal(accountState(live(null, "unavailable")).tone, "unknown");
});

test("the reserved (not yet settled) amount is its own meter segment and label, only when core reports it", () => {
  // spent 1.50 + reserved 0.30 of a 3.00 cap: settled 50 %, reserved 10 %, 남음 counts both
  const html = usageHTML(ready(usage({ spentUSD: 1.5, heldUSD: 0.3, byRoute: { generation: 1.5 } })));
  assert.match(html, /<span class="held" style="width:10%"><\/span>/);
  assert.match(text(html), /예약 US\$0\.30/);
  assert.match(text(html), /남음 US\$1\.20/);
  assert.match(html, /aria-valuetext="정산 US\$1\.50 · 예약 US\$0\.30 · 일일 한도 US\$3\.00 \(설정된 한도\)"/);
  // absent fields (the preview story, or a model without them): nothing for it — no zero, no guess
  const vm = { source: "preview", usage: demoFixtures.usage, availability: { usage: { state: "ok", reason: "" } } } as unknown as ViewModel;
  assert.doesNotMatch(usageHTML(vm), /class="held"|예약/);
});
