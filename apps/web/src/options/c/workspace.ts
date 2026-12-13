// Option C 「크롬」 — 설정 · Google Workspace (GW06.2). The student's Google connection and the four proof operations
// (Drive upload, Gmail thread read, professor draft, Calendar event), each shown as 준비 안 됨 · 실행 가능 · 실행 중 ·
// 완료 (with the Google id the gateway recorded) · 실패 (with the reason). State is pane-local (live/workspace.ts is
// the thin client); the pane sits in its own persistent host, so a settings repaint never wipes what is being typed.
// Gmail is draft-only: the gateway has no send path, and the pane says so.
import { OPERATIONS, type WorkspaceOperation, type WorkspaceOperationStatus } from "../../../../../packages/contracts/src/workspace-proof-status.js";
import {
  disconnectWorkspace, listCollectedEvents, readWorkspace, runProof, workspaceNotice,
  type CollectedEvent, type ProofKind, type WorkspaceRead,
} from "../../live/workspace.js";
import { esc, statusTag } from "./kit.js";

type Phase = "blocked" | "ready" | "running" | "done" | "failed";
interface Op { phase: Phase; text: string; remoteId: string | null }
interface Source { messageId: string; sourceHash: string; senderAddress: string; subject: string }

const LABEL: Record<WorkspaceOperation, string> = {
  driveUpload: "Drive 업로드", gmailRead: "Gmail 스레드 읽기", professorDraft: "교수님 메일 초안", calendarCreate: "Calendar 일정",
};
const KIND: Record<WorkspaceOperation, ProofKind> = {
  driveUpload: "drive-upload", gmailRead: "gmail-read", professorDraft: "professor-draft", calendarCreate: "calendar-event",
};
const REASON: Record<string, string> = {
  oauth_app_not_configured: "Google 연동 앱이 아직 설정되지 않았어요.", not_connected: "Google 계정을 먼저 연결해 주세요.",
  revoked: "연결 권한을 철회했어요.", reauth_required: "Google 연결을 다시 해야 해요.",
  scope_not_granted: "이 작업 권한을 허용하지 않았어요.", no_receipt: "실행할 수 있어요. 아직 실행한 기록은 없어요.",
  synthetic_run: "합성 데모로만 실행했어요.", receipt: "Google에서 받은 실행 기록이 있어요.",
};
const blank = (): Record<WorkspaceOperation, Op> =>
  Object.fromEntries(OPERATIONS.map(o => [o, { phase: "blocked", text: "", remoteId: null }])) as Record<WorkspaceOperation, Op>;

function fromServer(s: WorkspaceOperationStatus): Op {
  if (s.status === "verified") return { phase: "done", text: REASON.receipt!, remoteId: s.remoteId };
  const ready = s.reason === "no_receipt" || (s.status === "synthetic");
  return { phase: ready ? "ready" : "blocked", text: REASON[s.reason] ?? "", remoteId: null };
}

export function mountWorkspace(host: HTMLElement, o: { live: boolean; fetcher?: typeof fetch }) {
  let read: WorkspaceRead | "checking" | "preview" = o.live ? "checking" : "preview";
  let ops = blank(), thread: { threadId: string; messages: Source[] } | null = null;
  let events: CollectedEvent[] | null | undefined, notice = o.live ? workspaceNotice(location.hash) : "";
  const values: Record<string, string> = {};
  const connected = () => typeof read === "object" && read.status === "ready"
    && read.value.operations.some(s => ["receipt", "no_receipt", "scope_not_granted", "reauth_required"].includes(s.reason));
  const configured = () => typeof read === "object" && read.status === "ready"
    && read.value.operations.some(s => s.reason !== "oauth_app_not_configured");
  const revoked = () => typeof read === "object" && read.status === "ready" && read.value.operations.every(s => s.status === "revoked");

  const field = (name: string, label: string, attrs = "") => `<label class="ws-f"><span>${esc(label)}</span>`
    + `<input name="${name}" value="${esc(values[name] ?? "")}" autocomplete="off" spellcheck="false" ${attrs}></label>`;
  function inputs(op: WorkspaceOperation): string {
    const run = (label: string) => `<button class="btn btn-xs" type="submit"${ops[op].phase === "running" ? " disabled" : ""}>${esc(label)}</button>`;
    const form = (body: string) => `<form class="ws-form" data-ws-form="${op}">${body}</form>`;
    switch (op) {
      case "driveUpload": return form(field("folderId", "Drive 폴더 ID", 'required pattern="[A-Za-z0-9_-]{1,128}"')
        + field("revisionId", "녹음 리비전 (64자)", 'required pattern="[0-9a-f]{64}"') + run("Drive에 올리기"));
      case "gmailRead": return form(field("threadId", "Gmail 스레드 ID", 'required pattern="[A-Za-z0-9_-]{1,128}"') + run("이 스레드 읽기"));
      case "professorDraft":
        if (!thread) return '<p class="t-cap muted set-why">먼저 스레드를 읽으면 그 메일을 근거로 초안을 만들 수 있어요.</p>';
        return form(field("to", "받는 사람", 'type="email" required') + field("subject", "제목", 'required maxlength="200"')
          + `<label class="ws-f"><span>본문</span><textarea name="body" rows="4" required maxlength="20000">${esc(values.body ?? "")}</textarea></label>`
          + `<p class="t-cap muted set-why">근거: 읽은 메일 ${thread.messages.length}통 · 초안만 만들고 보내지 않아요.</p>` + run("초안 만들기"));
      case "calendarCreate":
        if (events === undefined) return '<p class="t-cap muted set-why">내 캘린더 일정을 불러오는 중이에요.</p>';
        if (events === null) return '<p class="t-cap muted set-why">내 캘린더 일정을 불러오지 못했어요.</p>';
        if (!events.length) return '<p class="t-cap muted set-why">아직 수집된 일정이 없어요.</p>';
        return form(`<label class="ws-f"><span>일정</span><select name="eventKey">${events.map(e =>
          `<option value="${esc(e.eventKey)}"${values.eventKey === e.eventKey ? " selected" : ""}>${esc(e.label)}</option>`).join("")}</select></label>`
          + run("Google 캘린더에 넣기"));
    }
  }
  const tag = (p: Phase) => p === "done" ? statusTag("ok", "완료") : p === "running" ? statusTag("run", "실행 중")
    : p === "failed" ? statusTag("fail", "실패") : p === "ready" ? '<span class="tag line">실행 가능</span>' : '<span class="tag line">준비 안 됨</span>';

  function render() {
    const conn = read === "preview" ? '<span class="tag dashed">미리보기 · 합성</span>'
      : read === "checking" ? statusTag("run", "확인 중")
      : read.status !== "ready" ? '<span class="tag line">확인 못 함</span>'
      : !configured() ? '<span class="tag line">사용 불가</span>' : revoked() ? statusTag("need", "권한 철회됨")
      : connected() ? statusTag("ok", "연결됨") : '<span class="tag line">연결 안 됨</span>';
    const why = read === "preview" ? "미리보기는 합성 데이터예요. 실제 Google 계정에 닿지 않아요."
      : read === "checking" ? "Google 연결 상태를 확인하고 있어요."
      : read.status === "signed-out" ? "학생 계정에 로그인하면 Google을 연결할 수 있어요."
      : read.status === "unreadable" ? "지금은 Google 연결 상태를 확인할 수 없어요."
      : !configured() ? "Google 연동 앱이 아직 설정되지 않았어요. 설정되면 여기서 연결할 수 있어요."
      : connected() ? "Drive · Gmail 초안 · Calendar를 내 Google 계정으로 실행해요." : "연결하면 Google 동의 화면으로 이동했다가 돌아와요.";
    const act = typeof read !== "object" || read.status !== "ready" || !configured() ? ""
      : connected() ? '<button class="btn btn-ghost btn-xs" type="button" data-ws-act="disconnect">Google 연결 해제</button>'
      : '<a class="btn btn-xs" href="/api/student/workspace/connect">Google 계정 연결</a>';
    const show = read === "preview" || (typeof read === "object" && read.status === "ready");
    const rows = show ? OPERATIONS.map(op => {
      const s = read === "preview" ? { phase: "done" as Phase, text: "합성 데모예요.", remoteId: null } : ops[op];
      return `<fieldset class="ws-op" data-op="${op}"><legend class="t-ui">${esc(LABEL[op])}</legend>`
        + `<div class="sess-row"><span class="grow ws-why" role="status">${esc(s.text)}</span>${tag(s.phase)}</div>`
        + (s.remoteId ? `<p class="t-cap muted set-why">Google ID · <span class="t-mono">${esc(s.remoteId)}</span></p>` : "")
        + (read !== "preview" && connected() && s.phase !== "blocked" ? inputs(op) : "") + "</fieldset>";
    }).join("") : "";
    host.innerHTML = `<section class="pane set-pane set-ws" aria-labelledby="c-set-ws-h">`
      + `<div class="ws-h"><h3 class="t-ui" id="c-set-ws-h">Google Workspace</h3>${conn}</div>`
      + (notice ? `<p class="t-cap set-why ws-notice" role="status">${esc(notice)}</p>` : "")
      + `<p class="t-cap muted set-why">${esc(why)}</p>${act}${rows}`
      + `<p class="t-cap muted set-why">Gmail은 초안까지만 만들어요 · 이 앱은 메일을 보내지 않아요.</p></section>`;
  }

  async function refresh() {
    if (!o.live) { render(); return; }
    const next = await readWorkspace(o.fetcher);
    read = next;
    const local = ops;
    ops = next.status === "ready" ? Object.fromEntries(next.value.operations.map(s => {
      const prev = local[s.operation], server = fromServer(s);
      // a failure stays visible until the next run; the server's record wins otherwise
      return [s.operation, prev.phase === "failed" && server.phase !== "done" ? prev : server];
    })) as Record<WorkspaceOperation, Op> : blank();
    if (connected() && events === undefined) void listCollectedEvents(o.fetcher).then(list => { events = list; render(); });
    render();
  }

  host.addEventListener("submit", e => {
    const form = e.target instanceof HTMLFormElement ? e.target : null, op = form?.dataset.wsForm as WorkspaceOperation | undefined;
    if (!form || !op || !OPERATIONS.includes(op)) return;
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    Object.assign(values, data);
    const body = op === "driveUpload" ? { revisionId: data.revisionId, folderId: data.folderId }
      : op === "gmailRead" ? { threadId: data.threadId }
      : op === "professorDraft" ? { to: [data.to], subject: data.subject, body: data.body, threadId: thread!.threadId,
        citedSources: thread!.messages.map(m => ({ messageId: m.messageId, sourceHash: m.sourceHash })) }
      : { eventKey: data.eventKey };
    ops[op] = { phase: "running", text: "Google에서 실행하고 있어요.", remoteId: null };
    render();
    void runProof(KIND[op], body, o.fetcher).then(result => {
      if (result.status === "failed") { ops[op] = { phase: "failed", text: result.reason, remoteId: null }; render(); return; }
      if (op === "gmailRead") {
        const messages = (result.value.messages as Source[] | undefined) ?? [];
        thread = { threadId: String(result.value.threadId), messages };
        const last = messages.at(-1);
        if (last) { values.to = last.senderAddress; values.subject = /^re:/i.test(last.subject) ? last.subject : "Re: " + last.subject; }
      }
      void refresh();
    });
  });
  host.addEventListener("click", e => {
    const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("[data-ws-act=disconnect]") : null;
    if (!b) return;
    b.disabled = true; thread = null;
    void disconnectWorkspace(o.fetcher).then(() => refresh());
  });
  render();
  return { refresh };
}
