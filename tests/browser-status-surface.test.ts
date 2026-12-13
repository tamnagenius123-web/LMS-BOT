import assert from "node:assert/strict";
import test from "node:test";
import type { HandoffView } from "../packages/contracts/src/login-handoff.js";
import { handoffStatus } from "../apps/web/src/browser/handoff-status.js";
import type { BrowserUiState } from "../apps/web/src/browser/status-model.js";
import { BROWSER_STATUS_FIXTURES, renderBrowserCard, renderBrowserTimeline } from "../apps/web/src/options/c/browser-status.js";

// BA10 — browser status surface: live feed from the #833 handoff only; every BrowserUiState variant rendered from fixtures.
const T0 = Date.parse("2026-12-13T15:00:00.000Z");
const view = (o: Partial<HandoffView> = {}): HandoffView => ({ state: "open", handoffId: "h-1", reason: "needs_user_action",
  detail: "school asks for MFA", openedAt: new Date(T0).toISOString(), deadline: new Date(T0 + 30 * 60_000).toISOString(), browserAttached: false, ...o });

test("the handoff maps to typed browser states; waiting and resumed are never completed", () => {
  assert.equal(handoffStatus(view({ state: "none", handoffId: null })), null, "no handoff, no card");
  const open = handoffStatus(view())!;
  assert.deepEqual(open.state, { kind: "waiting_auth", taskId: "h-1", label: "학교 로그인 마치기", takeoverAvailable: false });
  assert.equal(open.deadline, view().deadline);
  assert.equal(handoffStatus(view({ state: "resumed" }))!.state.kind, "running", "resumed continues the work; completion needs a task receipt");
  assert.deepEqual(handoffStatus(view({ state: "expired" }))!.state, { kind: "failed", taskId: "h-1", label: "학교 로그인 마치기",
    reason: "인계 시간이 지났어요 · 다시 시작해 주세요" });
  assert.equal(handoffStatus(view({ state: "cancelled" }))!.state.kind, "failed");
  for (const state of ["open", "resumed", "expired", "cancelled"] as const)
    assert.notEqual(handoffStatus(view({ state }))!.state.kind, "completed");
});

test("every BrowserUiState variant renders, and only completed carries the completed treatment", () => {
  const kinds = BROWSER_STATUS_FIXTURES.map(f => f.state.kind).sort();
  assert.deepEqual(kinds, ["completed", "failed", "running", "uncertain", "waiting_auth", "waiting_budget"]);
  for (const f of BROWSER_STATUS_FIXTURES) {
    const html = renderBrowserCard(f, T0);
    assert.match(html, new RegExp(`data-state="${f.state.kind}"`));
    const looksDone = /class="tag ok"/.test(html) || /완료/.test(html);
    assert.equal(looksDone, f.state.kind === "completed", `${f.state.kind} ${looksDone ? "must not" : "must"} look complete`);
  }
});

test("takeover is an honest disabled affordance, never a working-looking button", () => {
  const html = renderBrowserCard({ state: { kind: "waiting_auth", taskId: "h", label: "학교 로그인 마치기", takeoverAvailable: false },
    deadline: new Date(T0 + 10 * 60_000).toISOString(), timeline: [] }, T0);
  assert.match(html, /<button[^>]*disabled[^>]*>/);
  assert.match(html, /아직 앱에서 브라우저를 넘겨받을 수 없어요/);
  assert.match(html, /10분 남음/);
  assert.match(html, /12\/14\(월\) 00:10까지/, "the same absolute KST deadline the connection panel shows");
  assert.doesNotMatch(html, /<a [^>]*href/, "no link to a VNC or browser endpoint");
});

test("uncertain says a readback is needed; budget says it is waiting; failure shows the reason verbatim and escaped", () => {
  const card = (state: BrowserUiState) => renderBrowserCard({ state, deadline: null, timeline: [] }, T0);
  assert.match(card({ kind: "uncertain", taskId: "t", label: "x", readbackRequired: true }), /결과 확인 필요/);
  assert.match(card({ kind: "waiting_budget", taskId: "t", label: "x" }), /예산/);
  assert.match(card({ kind: "failed", taskId: "t", label: "x", reason: "<b>bad</b>" }), /&lt;b&gt;bad&lt;\/b&gt;/);
});

test("the timeline renders in stable chronological order", () => {
  const html = renderBrowserTimeline([
    { eventId: "b", taskId: "t", at: "2026-12-13T15:05:00.000Z", state: "running", summary: "이어서 진행" },
    { eventId: "a", taskId: "t", at: "2026-12-13T15:00:00.000Z", state: "waiting_auth", summary: "학교 로그인 필요" },
  ]);
  assert.ok(html.indexOf("학교 로그인 필요") < html.indexOf("이어서 진행"));
  assert.match(html, /<time datetime="2026-12-13T15:00:00.000Z">12\/14\(월\) 00:00<\/time>/, "times are shown in Seoul time (UTC+9)");
});
