import assert from "node:assert/strict";
import test from "node:test";
import type { ViewModel } from "../apps/web/src/core/types.js";
import { boardAgent, noteAgentHtml, HOLD_HINT, trayCaption, trayHtml, traySubtitle } from "../apps/web/src/options/c/live-state.js";

type Av = { state: "ok" | "empty" | "loading" | "unavailable"; reason: string };
const vm = (o: { inbox?: Av; agent?: Av; inboxRead?: ViewModel["inboxRead"]; inboxItems?: ViewModel["inbox"] } = {}) => ({
  source: "live",
  availability: { inbox: o.inbox ?? { state: "ok", reason: "마지막 수집에서 추가되거나 바뀐 원문이에요." },
    agent: o.agent ?? { state: "unavailable", reason: "에이전트 제안과 하위 작업이 아직 연결 전이에요" } },
  inbox: o.inboxItems ?? [], inboxRead: o.inboxRead ?? { label: "새 소식 1건", count: 1, more: false, pending: false }, courses: [],
}) as unknown as ViewModel;

test("board agent follows vm.availability.agent: no '연결 전' toast when the agent is ok, and only the real quiz route is offered", () => {
  const off = boardAgent(vm());
  assert.equal(off.quiz, false);
  assert.equal(off.tidy, "에이전트 제안과 하위 작업이 아직 연결 전이에요");
  const on = boardAgent(vm({ agent: { state: "ok", reason: "저장한 원문으로 제안을 요청할 수 있어요." } }));
  assert.equal(on.quiz, true);
  assert.doesNotMatch(on.tidy, /에이전트 제안과 하위 작업이 아직 연결 전/);
  assert.match(on.tidy, /노트로 퀴즈/, "an ok agent points at the quiz the board can really ask for");
});

test("the board tray names its state: loading, unavailable and empty show core's reason without the empty list chrome", () => {
  const loading = trayHtml(vm({ inbox: { state: "loading", reason: "최근 수집한 공지·과제를 확인하고 있어요." } }));
  assert.match(loading, /data-state="loading"/); assert.match(loading, /role="status"/); assert.match(loading, /확인하고 있어요/);
  assert.doesNotMatch(loading, /role="tablist"/);
  const down = trayHtml(vm({ inbox: { state: "unavailable", reason: "학생 계정 연결과 조회 권한을 다시 확인해 주세요." } }));
  assert.match(down, /data-state="unavailable"/); assert.match(down, /권한을 다시 확인/);
  const empty = trayHtml(vm({ inbox: { state: "empty", reason: "마지막 수집에서 추가되거나 바뀐 원문이에요." } }));
  assert.match(empty, /data-state="empty"/); assert.doesNotMatch(empty, /0건/);
  const ok = trayHtml(vm({ inboxRead: { label: "첫 수집 · 2건 확인 · 전체 모름", count: null, more: true, pending: false } }));
  assert.match(ok, /class="lms-inbox-read"/); assert.match(ok, /data-student-inbox-next/, "a partial read keeps its explicit 더 보기");
  assert.match(ok, /data-state="partial"/);
  assert.equal(trayCaption(vm({ inboxRead: { label: "첫 수집 · 2건 확인 · 전체 모름", count: null, more: true, pending: false } })), "첫 수집 · 2건 확인 · 전체 모름");
});

test("live notes never offer a fake AI block: an ok agent links to the real note-summary proposal, otherwise the honest reason", () => {
  const off = noteAgentHtml(vm());
  assert.match(off, /아직 연결 전/); assert.doesNotMatch(off, /href=/);
  const on = noteAgentHtml(vm({ agent: { state: "ok", reason: "저장한 원문으로 제안을 요청할 수 있어요." } }));
  assert.match(on, /href="#settings"/); assert.match(on, /요약 제안/);
  assert.match(HOLD_HINT, /Space|Enter/); assert.match(HOLD_HINT, /초안/);
});

test("tray text is escaped", () => {
  const html = trayHtml(vm({ inbox: { state: "unavailable", reason: "<img src=x onerror=1>" } }));
  assert.doesNotMatch(html, /<img/);
});

// DP04.8: the 수집함 subtitle follows core's inbox read and never asks to open bodies that are not there.
test("the tray subtitle asks to open bodies only when the inbox shows items; otherwise it is dropped", () => {
  const item = { id: "x" } as unknown as ViewModel["inbox"][number];
  assert.equal(traySubtitle(vm({ inboxItems: [item] })), "최근 수집한 원문이에요 · 본문을 열어 확인해 주세요");
  for (const inbox of [{ state: "empty", reason: "마지막 수집에서 추가되거나 바뀐 공지·과제가 없어요." },
    { state: "unavailable", reason: "최근 수집한 공지·과제를 읽지 못했어요. 잠시 후 다시 확인해 주세요." },
    { state: "loading", reason: "최근 수집한 공지·과제를 확인하고 있어요." },
    { state: "ok", reason: "마지막 수집에서 추가되거나 바뀐 원문이에요." }] as const) {
    assert.equal(traySubtitle(vm({ inbox, inboxItems: [] })), "", `${inbox.state} with no items: no subtitle (the list states the reason)`);
  }
});
