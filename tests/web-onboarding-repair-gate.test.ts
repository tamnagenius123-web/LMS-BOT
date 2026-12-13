// DP03.3 repair round 1 — the gate (R2, R10, R12, R14, R15, R17): the trust block (facts verified in workers/gateway
// and packages/vault), plain wording, a first read that did not go through, committed with no stored round, the dock
// following the gate, and the live source reading everything again when 04 opens. The browser half is
// dp033/rep1/rep1-probe.mjs 'gate', 'sheet', 'blocked', 'collect503', 'stale', 'legacy', 'keyboard'.
import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CAPABILITIES } from "../apps/web/src/core/live-model.js";
import { gateView, type GateView } from "../apps/web/src/core/onboarding/flow.js";
import { gateDockWords } from "../apps/web/src/core/onboarding/gate.js";
import { firstReadAfter } from "../apps/web/src/core/onboarding/gate-sheet.js";
import type { ConnectionHandle, StudentConnectionView, StudentOverview } from "../apps/web/src/core/types.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

const COURSES = [{ id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule: "월 1-2", room: null }];
const ROUND = { roundId: "test-round", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "test/round", revisionId: "1" }, status: "collected",
  courses: COURSES.map(c => ({ courseKey: c.id, status: "collected" as const })) } as StudentCollectionResult;
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const UNCONNECTED = view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
const READY: StudentOverview = { status: "ready", courses: COURSES, updatedAt: null };
const textOf = (v: GateView) => [v.title, v.word, v.primary?.label ?? "", v.exit?.label ?? "", ...v.lines.map(l => l.text), ...v.steps.flatMap(s => [s.label, s.note])].join("\n");

// ---------- R2 · R12: the gate's trust block, plain wording ----------
test("R2: before a password is typed the gate says who runs the site and what happens to the password — facts only", () => {
  const forms = [
    gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES),
    gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES,
      { submission: { pending: false, answer: { state: "failed", verification: { status: "rejected", reason: null } } }, requested: false }),
    gateView("rejected", view({ state: "failed", verification: { status: "rejected", reason: null } }), null, LIVE_CAPABILITIES),
    gateView("reauth", view(), { status: "reauth_required" }, LIVE_CAPABILITIES),
  ];
  for (const v of forms) {
    const trust = v.lines.filter(l => l.trust);
    assert.equal(trust.length, 1, `${v.title}: one trust block`);
    const t = trust[0]!.text;
    assert.match(t, /대회 출품작/, "who runs it (README.md:3)");
    assert.match(t, /숭실대 공식 서비스가 아니에요/);
    assert.match(t, /이 사이트 서버/, "where the password goes (student-connect.ts POST /api/student/connect, same origin)");
    assert.match(t, /암호화/, "sealed = AES-256-GCM envelope (packages/vault/src/credentials.ts)");
    assert.match(t, /확인되지 않으면 아무것도 저장하지 않아요/, "gateway student-connection.ts: no secret for an unverified attempt");
    assert.match(t, /다시 나오지 않아요/, "never in a readback (durable/student-connection.ts)");
    assert.match(t, /설정 · 학생 계정/, "where 연결 해제 lives (the needs' own meta words)");
    assert.match(t, /연결 해제/);
    assert.equal(trust[0]!.aux, false);
  }
  const all = forms.map(textOf).join("\n");
  assert.doesNotMatch(all, /봉인/, "jargon");
  const verified = gateView("verified", view(), { status: "awaiting_collection" }, LIVE_CAPABILITIES);
  assert.equal(verified.lines.filter(l => l.trust).length, 0, "no password asked: no trust block");
});

test("R12: '서버 기능이 연결되면 시작해요' is gone; what is not ready says 준비 중 (r3 D6: no time word)", () => {
  const v = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES);
  assert.doesNotMatch(textOf(v), /서버 기능이 연결되면/);
  assert.match(textOf(v), /^첫 읽기로 보이는 것 · 내 시간표\(과목·요일·교시\) · 공지 본문 · 마감 날짜 후보\(확인 전\)$/m);
  assert.doesNotMatch(textOf(v), /^준비 중/m, "DP04.42: nothing in the first read is left 준비 중");
  assert.doesNotMatch(textOf(v), /^준비 중[^\n]*공지/m);
  assert.doesNotMatch(textOf(v), /곧 지원해요/);
});

test("R15 (source): refresh() reads the connection, the section and the timetable again", async () => {
  let reads = 0;
  const source = createLiveSource({} as HTMLElement, async () => { reads++; return { kind: "view", view: view() }; });
  const reloaded: string[] = [];
  const handle = { reload: () => reloaded.push("section") } as unknown as ConnectionHandle;
  source.attach(handle, () => reloaded.push("timetable"));
  await source.load();
  assert.equal(reads, 1);
  source.refresh();
  assert.equal(source.snapshot().connection, null, "cleared at once: the gate says 확인하고 있어요, never the stale state");
  await new Promise(r => setTimeout(r, 0));
  assert.equal(reads, 2);
  assert.deepEqual(reloaded, ["section", "timetable"]);
  assert.notEqual(source.snapshot().connection, null);
});

// ---------- R14 · R17 · R10: the gate's words ----------
test("R14: a first read that did not go through says so, and [첫 읽기 시작] is offered again (each retry is a click)", () => {
  assert.equal(firstReadAfter("answering", "verified", true), "missed", "answered, and the server still says not_started");
  assert.equal(firstReadAfter("answering", "verified", false), "idle");
  assert.equal(firstReadAfter("answering", "signed-out", true), "idle", "no session: the gate follows the phase");
  assert.equal(firstReadAfter("missed", "verified", true), "missed", "it stays said until the next click");
  const v = gateView("verified", view(), { status: "awaiting_collection" }, LIVE_CAPABILITIES, { submission: null, requested: false, missed: true });
  assert.match(v.title, /시작되지 않았어요/);
  assert.deepEqual(v.primary, { action: "first-read", label: "첫 읽기 시작" });
  assert.ok(v.lines.some(l => l.text.includes("누르면 첫 읽기를 요청해요")), "what the click does, before it");
  assert.ok(v.lines.some(l => /아직 아무것도 가져오지 않았어요/.test(l.text)));
  assert.notEqual(v.word, "작업 중");
  assert.notEqual(v.canLand, "auto");
});

test("R17: committed with no stored round — the earlier result cannot be confirmed; never 완료, done or 작업 중", () => {
  for (const o of [READY, { status: "awaiting_collection" } as StudentOverview, null]) for (const requested of [false, true]) {
    const v = gateView("verified", view({ collection: { status: "committed", reason: null } }), o, LIVE_CAPABILITIES, { submission: null, requested });
    const at = `${o?.status ?? "null"} requested=${requested}`;
    assert.match(v.title, /확인할 수 없어요/, at);
    assert.ok(v.lines.some(l => /다시 수집/.test(l.text) && /아래/.test(l.text)), at + ": 다시 수집 is the section's, below");
    assert.notEqual(v.pose, "done", at); assert.notEqual(v.word, "완료", at); assert.notEqual(v.word, "작업 중", at);
    assert.notEqual(v.canLand, "auto", at);
  }
  const backed = gateView("verified", view({ collection: { status: "committed", reason: null, result: ROUND } }), READY, LIVE_CAPABILITIES);
  assert.equal(backed.title, "내 시간표를 찾았어요", "a receipt-backed round is the found timetable (landing A)");
});

test("R10: the gate's dock follows the gate — its title and one line — once an answer changed it", () => {
  const blocked = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES,
    { submission: { pending: false, answer: { state: "unconnected", verification: { status: "unavailable", reason: "x" } } }, requested: false });
  const w = gateDockWords(blocked, "live");
  assert.equal(w.title, blocked.title);
  assert.equal(w.desc, blocked.lines.find(l => !l.aux && !l.trust)!.text);
  const entry = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES);
  const e = gateDockWords(entry, "live");
  assert.equal(e.title, "학교 계정 연결", "on the way in (no attempt answered yet) the dock frames the step");
  assert.match(e.desc, /예시는 여기까지예요/, "and says the examples end here");
  const checking = gateView("checking", null, null, LIVE_CAPABILITIES);
  assert.equal(gateDockWords(checking, "live").title, checking.title, "any answer-driven view: the dock says what the gate says");
});
