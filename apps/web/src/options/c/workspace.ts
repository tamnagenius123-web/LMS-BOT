// Option C 「크롬」 — 설정 · Google Workspace (GW06.2). The student's Google connection and the four proof operations
// (Drive upload, Gmail thread read, professor draft, Calendar event), each shown as 준비 안 됨 · 실행 가능 · 실행 중 ·
// 완료 (with the Google id the gateway recorded) · 실패 (with the reason). State is pane-local (live/workspace.ts is
// the thin client); the pane sits in its own persistent host, so a settings repaint never wipes what is being typed.
// Gmail is draft-only: the gateway has no send path, and the pane says so.
import { kstDate } from "../../core/kst.js";
import { OPERATIONS, type WorkspaceOperation, type WorkspaceOperationStatus } from "../../../../../packages/contracts/src/workspace-proof-status.js";
import {
  ACCOUNT_UNCONFIRMED, DraftRequestKeys, disconnectWorkspace, readAttempt, type AttemptIdentity, listCollectedEvents, pickFolders, pickRecordings, pickThreads, readWorkspace, runProof, workspaceNotice,
  type CollectedEvent, type DriveFolderChoice, type GmailThreadSummary, type Picked, type ProofKind, type RecordingChoice, type WorkspaceRead,
} from "../../live/workspace.js";
// U133: a different Google account was connected after a disconnect; its pane starts with its own runs only.
const ACCOUNT_CHANGED = "다른 Google 계정이 연결됐어요. 이전 계정의 실행 기록은 이 연결에 표시하지 않아요.";
import type { GmailMessageSource } from "../../../../../packages/contracts/src/gmail-context.js";
import { esc, statusTag } from "./kit.js";

type Phase = "blocked" | "ready" | "running" | "done" | "failed";
interface Op { phase: Phase; text: string; remoteId: string | null }
type Source = Pick<GmailMessageSource, "messageId" | "sourceHash" | "senderAddress" | "subject" | "fromSelf">;
/** The gateway's bound on a draft's cited sources (student-workspace.ts draftRequest). */
const MAX_CITED = 20;

/** U85: who a professor draft from this thread answers, and which mails it cites. The newest mail Gmail did not label
 *  SENT is the one replied to; an unknown sender (no label data) is never taken for the professor. The citations are
 *  the newest MAX_CITED mails, with the replied-to mail swapped in for the oldest of them when it is older. */
export function draftAddressing(messages: readonly Source[]): { replyTo: Source | null; cited: { messageId: string; sourceHash: string }[] } {
  let replyTo: Source | null = null;
  for (const m of messages) if (m.fromSelf === false) replyTo = m;
  let recent = messages.slice(-MAX_CITED);
  if (replyTo && !recent.includes(replyTo)) recent = [replyTo, ...recent.slice(1)];
  return { replyTo, cited: recent.map(m => ({ messageId: m.messageId, sourceHash: m.sourceHash })) };
}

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

// U66: what the last Calendar export found in Google. An older receipt only says an event was written once; after the
// student deletes it in Google that receipt is still there, so the pane words this run's answer instead.
function exported(value: Record<string, unknown>): Op {
  const remoteId = typeof value.remoteEventId === "string" ? value.remoteEventId : null;
  // U82: a date nobody confirmed is not written; retrying would not change that, confirming it in the calendar does
  if (value.action === "proposal")
    return { phase: "ready", text: "아직 확정하지 않은 일정이라 넣지 않았어요. 캘린더에서 확정하면 넣을 수 있어요.", remoteId: null };
  if (value.present !== true) return { phase: "failed", text: "Google 캘린더에 넣지 못했어요. 캘린더를 확인한 뒤 다시 시도해 주세요.", remoteId: null };
  const text = value.action === "unchanged" ? "이미 Google 캘린더에 있어요. 다시 넣지 않았어요."
    : value.action === "create" ? "Google 캘린더에 넣었어요." : "Google 캘린더에 다시 넣었어요.";
  return { phase: "done", text, remoteId };
}

function fromServer(s: WorkspaceOperationStatus): Op {
  if (s.status === "verified") return { phase: "done", text: REASON.receipt!, remoteId: s.remoteId };
  const ready = s.reason === "no_receipt" || (s.status === "synthetic");
  return { phase: ready ? "ready" : "blocked", text: REASON[s.reason] ?? "", remoteId: null };
}

/** U80: what a status re-read shows for one operation. `held` is this pane's own answer for its last attempt (a failure,
 *  an unknown outcome the attempt read confirmed, or U66's Calendar export answer). The latest receipt may be an
 *  earlier attempt's, so `held` outranks it. A held failure keeps its reason until the next run; a held done gives way
 *  to a lost connection (blocked). */
export function mergeOp(server: Op, held: Op | null): Op {
  return held && (held.phase === "failed" || server.phase !== "blocked") ? held : server;
}
const FOUND = "응답은 못 받았지만, 이번 요청이 Google에 반영된 것을 확인했어요.";

export function mountWorkspace(host: HTMLElement, o: { live: boolean; fetcher?: typeof fetch }) {
  let read: WorkspaceRead | "checking" | "preview" = o.live ? "checking" : "preview";
  let ops = blank(), thread: { threadId: string; messages: Source[]; draft: ReturnType<typeof draftAddressing> } | null = null;
  let events: CollectedEvent[] | null | undefined, notice = o.live ? workspaceNotice(location.hash) : "";
  const values: Record<string, string> = {};
  const draftKeys = new DraftRequestKeys(); // U67: a retried draft keeps its request key, so Gmail holds one draft
  // Picker lists, read once per connection (and again on 새로고침); never cached beyond this pane.
  let threads: Picked<GmailThreadSummary> | undefined, folders: Picked<DriveFolderChoice> | undefined;
  let recordings: Picked<RecordingChoice> | undefined, confirmed = false;
  // U80 (was U66's exportSaid): this pane's answer for each operation's last attempt; it outranks an older receipt
  let held: Partial<Record<WorkspaceOperation, Op>> = {};
  // U65: a list Google refused for a revoked grant marked the connection reauth_required; re-read it once so the pane
  // offers Google 다시 연결 (the read then says reauth_required, so this does not repeat).
  const seen = <T,>(r: Picked<T>): Picked<T> => { if (r.status === "failed" && r.reauth && !reauth()) void refresh(); return r; };
  const loadPickers = () => {
    threads = folders = recordings = undefined;
    void pickThreads(o.fetcher).then(r => { threads = seen(r); render(); });
    void pickFolders(false, o.fetcher).then(r => { folders = seen(r); render(); });
    void pickRecordings(o.fetcher).then(r => { recordings = seen(r); render(); });
  };
  const connected = () => typeof read === "object" && read.status === "ready"
    && read.value.operations.some(s => ["receipt", "no_receipt", "scope_not_granted", "reauth_required"].includes(s.reason));
  const configured = () => typeof read === "object" && read.status === "ready"
    && read.value.operations.some(s => s.reason !== "oauth_app_not_configured");
  const revoked = () => typeof read === "object" && read.status === "ready" && read.value.operations.every(s => s.status === "revoked");
  // Google no longer honours the grant (revoked on Google's side, or the refresh failed): reconnecting is the way back.
  const reauth = () => typeof read === "object" && read.status === "ready" && read.value.operations.some(s => s.reason === "reauth_required");
  // U133: what the gateway says of the connected Google account: a different one than before, or none it can name.
  const account = () => typeof read === "object" && read.status === "ready" ? read.value.account : undefined;
  const unconfirmed = () => account() === "unconfirmed";
  // The control the student last used, so a repaint (or a control disabled while it runs) does not drop focus to <body>.
  // `parked`: focus sits on the heading only because that control was disabled or gone, so it is not a new choice.
  let focusKey: string | null = null, parked = false;
  // U104 (WCAG 4.1.3, ARIA22): the pane's section and its one live region are made once, before any text; render()
  // repaints only the view inside it, so a result is announced by a status node that already existed.
  host.innerHTML = '<section class="pane set-pane set-ws" aria-labelledby="c-set-ws-h"><div class="ws-view"></div>'
    + '<p class="lms-sr" role="status" aria-live="polite" aria-atomic="true"></p></section>';
  const view = host.querySelector<HTMLElement>(".ws-view")!, live = host.querySelector<HTMLElement>('[role="status"]')!;
  let lastRun: WorkspaceOperation | null = null, primed = false;
  const said = { op: "", notice: "", why: "" };
  /** Sets the live region only when the latest run's result, the callback notice or the connection sentence changed. */
  function announce(why: string) {
    const op = lastRun ? `${LABEL[lastRun]} · ${ops[lastRun].text}` : "";
    const next = op !== said.op ? op : notice !== said.notice ? notice : why !== said.why ? why : "";
    Object.assign(said, { op, notice, why });
    // until the first status read settles, only the callback notice (the answer the student came back for) is said;
    // the pane's starting sentence is shown, not announced over it
    if (next && (primed || next === notice)) live.textContent = next;
    if (typeof read === "object") primed = true;
  }
  const keyOf = (el: Element | null): string | null => {
    if (!el || !host.contains(el)) return null;
    if (el instanceof HTMLElement && el.dataset.wsAct) return `[data-ws-act="${el.dataset.wsAct}"]`;
    const form = el.closest<HTMLFormElement>("form[data-ws-form]");
    if (el instanceof HTMLButtonElement && form) return `form[data-ws-form="${form.dataset.wsForm}"] button[type="submit"]`;
    return el.id ? `#${el.id}` : el instanceof HTMLAnchorElement ? `a[href="${el.getAttribute("href")}"]` : null;
  };

  // labels name their control by id (not by wrapping), so a select's accessible name is its label, not its option text
  const field = (name: string, label: string, attrs = "") => `<div class="ws-f"><label for="ws-${name}">${esc(label)}</label>`
    + `<input id="ws-${name}" name="${name}" value="${esc(values[name] ?? "")}" autocomplete="off" spellcheck="false" ${attrs}></div>`;
  function inputs(op: WorkspaceOperation): string {
    const run = (label: string) => `<button class="btn btn-xs" type="submit"${ops[op].phase === "running" ? " disabled" : ""}>${esc(label)}</button>`;
    const form = (body: string) => `<form class="ws-form" data-ws-form="${op}">${body}</form>`;
    const listed = <T,>(list: Picked<T> | undefined, empty: string, ok: (items: T[]) => string, retryAct = "") =>
      list === undefined ? '<p class="t-cap muted set-why">목록을 불러오는 중이에요.</p>'
        : list.status === "failed" ? `<p class="t-cap muted set-why">${esc(list.reason)}</p>`
          + (list.retry && retryAct ? `<button class="btn btn-ghost btn-xs" type="button" data-ws-act="${retryAct}">목록 다시 불러오기</button>` : "")
        : !list.items.length ? `<p class="t-cap muted set-why">${esc(empty)}</p>` : ok(list.items);
    const select = (name: string, label: string, options: [string, string][]) => `<div class="ws-f"><label for="ws-${name}">${esc(label)}</label>`
      + `<select id="ws-${name}" name="${name}" required>${options.map(([v, l]) => `<option value="${esc(v)}"${values[name] === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
    // U87: the KST calendar day of a mail or recording instant, not its UTC day
    const day = (iso: string | null) => iso ? kstDate(iso) : "날짜 모름";
    switch (op) {
      case "driveUpload": {
        if (folders?.status === "ok" && !folders.items.length)
          return '<p class="t-cap muted set-why">이 앱이 만든 Drive 폴더가 아직 없어요.</p><button class="btn btn-ghost btn-xs" type="button" data-ws-act="create-folder">앱 폴더 만들기</button>';
        if (folders?.status !== "ok") return listed(folders, "", () => "", "reload-drive");
        const folderList = folders.items;
        return listed(recordings, "저장된 녹음이 아직 없어요.", items => form(
          select("folderId", "Drive 폴더 (이 앱이 만든 폴더만)", folderList.map(f => [f.folderId, f.name]))
          + select("revisionId", "녹음", items.map(r => [r.revisionId, `${day(r.recordedAt)}${r.seconds ? ` · ${Math.round(r.seconds)}초` : ""} · ${r.revisionId.slice(0, 8)}`]))
          + run("Drive에 올리기")), "reload-drive");
      }
      case "gmailRead": return listed(threads, "받은편지함에 스레드가 없어요.", items => form(select("threadId", "Gmail 스레드 (제목 · 날짜 · 보낸 사람만 보여요)",
        items.map(t => [t.threadId, `${day(t.date)} · ${t.sender || "보낸 사람 모름"} · ${t.subject || "(제목 없음)"}`])) + run("이 스레드 읽기")))
        + (threads?.status === "failed" && !threads.retry ? "" : '<button class="btn btn-ghost btn-xs" type="button" data-ws-act="reload-threads">목록 새로고침</button>');
      case "professorDraft":
        if (!thread) return '<p class="t-cap muted set-why">먼저 스레드를 읽으면 그 메일을 근거로 초안을 만들 수 있어요.</p>';
        return form(field("to", "받는 사람", 'type="email" required') + field("subject", "제목", 'required maxlength="200"')
          + `<div class="ws-f"><label for="ws-body">본문</label><textarea id="ws-body" name="body" rows="4" required maxlength="20000">${esc(values.body ?? "")}</textarea></div>`
          + (thread.draft.replyTo ? "" : '<p class="t-cap muted set-why">이 스레드에는 교수님이 보낸 메일이 없어요 · 받는 사람을 직접 입력해 주세요.</p>')
          + `<p class="t-cap muted set-why">근거: ${thread.messages.length > thread.draft.cited.length
            ? `읽은 메일 ${thread.messages.length}통 중 최근 ${thread.draft.cited.length}통` : `읽은 메일 ${thread.messages.length}통`} · 초안만 만들고 보내지 않아요.</p>` + run("초안 만들기"));
      case "calendarCreate": {
        if (events === undefined) return '<p class="t-cap muted set-why">내 캘린더 일정을 불러오는 중이에요.</p>';
        if (events === null) return '<p class="t-cap muted set-why">내 캘린더 일정을 불러오지 못했어요.</p>'
          + '<button class="btn btn-ghost btn-xs" type="button" data-ws-act="reload-events">목록 다시 불러오기</button>';
        if (!events.length) return '<p class="t-cap muted set-why">아직 수집된 일정이 없어요.</p>';
        const chosen = events.find(e => e.eventKey === values.eventKey) ?? events[0]!;
        // the exact event is shown before the write, and the student confirms it explicitly
        return form(select("eventKey", "수집된 일정", events.map(e => [e.eventKey, e.label]))
          + `<p class="t-cap set-why ws-preview">넣을 일정 · ${esc(chosen.label)}</p>`
          + `<label class="ws-check"><input type="checkbox" name="confirm" value="yes" required${confirmed ? " checked" : ""}> 이 일정을 내 Google 캘린더에 넣는 것을 확인했어요</label>`
          + run("확인하고 캘린더에 넣기"));
      }
    }
  }
  const tag = (p: Phase) => p === "done" ? statusTag("ok", "완료") : p === "running" ? statusTag("run", "실행 중")
    : p === "failed" ? statusTag("fail", "실패") : p === "ready" ? '<span class="tag line">실행 가능</span>' : '<span class="tag line">준비 안 됨</span>';

  function render() {
    const conn = read === "preview" ? '<span class="tag dashed">미리보기 · 합성</span>'
      : read === "checking" ? statusTag("run", "확인 중")
      : read.status === "forbidden" ? '<span class="tag line">권한 없음</span>'
      : read.status !== "ready" ? '<span class="tag line">확인 못 함</span>'
      : !configured() ? '<span class="tag line">사용 불가</span>' : revoked() ? statusTag("need", "권한 철회됨")
      : reauth() || unconfirmed() ? statusTag("need", "다시 연결 필요")
      : connected() ? statusTag("ok", "연결됨") : '<span class="tag line">연결 안 됨</span>';
    const why = read === "preview" ? "미리보기는 합성 데이터예요. 실제 Google 계정에 닿지 않아요."
      : read === "checking" ? "Google 연결 상태를 확인하고 있어요."
      : read.status === "signed-out" ? "학생 계정에 로그인하면 Google을 연결할 수 있어요."
      : read.status === "forbidden" ? "이 계정으로는 Google 연결을 확인할 수 없어요. 학생 계정으로 다시 로그인해 주세요."
      : read.status === "unreadable" ? "지금은 Google 연결 상태를 확인할 수 없어요."
      : !configured() ? "Google 연동 앱이 아직 설정되지 않았어요. 설정되면 여기서 연결할 수 있어요."
      : unconfirmed() ? ACCOUNT_UNCONFIRMED
      : reauth() ? "Google에서 연결 권한이 끊겼어요. 다시 연결하면 이어서 쓸 수 있어요."
      : connected() ? "Drive · Gmail 초안 · Calendar를 내 Google 계정으로 실행해요." : "연결하면 Google 동의 화면으로 이동했다가 돌아와요.";
    const disconnect = '<button class="btn btn-ghost btn-xs" type="button" data-ws-act="disconnect">Google 연결 해제</button>';
    // retry only where it can work: an unreadable status can be read again; a forbidden or signed-out one cannot
    const act = typeof read === "object" && read.status === "unreadable" ? '<button class="btn btn-ghost btn-xs" type="button" data-ws-act="recheck">다시 확인</button>'
      : typeof read !== "object" || read.status !== "ready" || !configured() ? ""
      : reauth() || unconfirmed() ? '<a class="btn btn-xs" href="/api/student/workspace/connect">Google 다시 연결</a>' + disconnect
      // U95: an operation whose scope is not granted (declined at consent, or Google said the token lacks it) is fixed by
      // reconnecting with that permission
      : connected() ? (read.value.operations.some(s => s.reason === "scope_not_granted")
        ? '<a class="btn btn-xs" href="/api/student/workspace/connect">Google 다시 연결</a>' : "") + disconnect
      : '<a class="btn btn-xs" href="/api/student/workspace/connect">Google 계정 연결</a>';
    const show = read === "preview" || (typeof read === "object" && read.status === "ready");
    const rows = show ? OPERATIONS.map(op => {
      const s = read === "preview" ? { phase: "done" as Phase, text: "합성 데모예요.", remoteId: null } : ops[op];
      return `<fieldset class="ws-op" data-op="${op}"><legend class="t-ui">${esc(LABEL[op])}</legend>`
        + `<div class="sess-row"><span class="grow ws-why">${esc(s.text)}</span>${tag(s.phase)}</div>`
        + (s.remoteId ? `<p class="t-cap muted set-why">Google ID · <span class="t-mono">${esc(s.remoteId)}</span></p>` : "")
        + (read !== "preview" && connected() && s.phase !== "blocked" ? inputs(op) : "") + "</fieldset>";
    }).join("") : "";
    const active = document.activeElement;
    if (host.contains(active) && !(parked && active?.id === "c-set-ws-h")) focusKey = keyOf(active) ?? focusKey;
    // restore only focus this repaint took away; never steal it from somewhere the student moved to
    const restore = focusKey !== null && (host.contains(active) || !active || active === document.body);
    view.innerHTML = `<div class="ws-h"><h3 class="t-ui" id="c-set-ws-h" tabindex="-1">Google Workspace 연결</h3>${conn}</div>`
      + (notice ? `<p class="t-cap set-why ws-notice">${esc(notice)}</p>` : "")
      + (account() === "changed" ? `<p class="t-cap set-why ws-notice">${esc(ACCOUNT_CHANGED)}</p>` : "")
      + `<p class="t-cap muted set-why">${esc(why)}</p>${act}${rows}`
      + `<p class="t-cap muted set-why">Gmail은 초안까지만 만들어요 · 이 앱은 메일을 보내지 않아요.</p>`;
    announce(read === "preview" ? "" : why);
    if (!restore) return;
    const target = host.querySelector<HTMLElement>(focusKey!);
    parked = !target || (target as HTMLButtonElement).disabled;
    (parked ? host.querySelector<HTMLElement>("#c-set-ws-h") : target)?.focus();
  }

  async function refresh() {
    if (!o.live) { render(); return; }
    const next = await readWorkspace(o.fetcher);
    read = next;
    ops = next.status === "ready" ? Object.fromEntries(next.value.operations.map(s =>
      [s.operation, mergeOp(fromServer(s), held[s.operation] ?? null)])) as Record<WorkspaceOperation, Op> : blank();
    if (connected() && events === undefined) void listCollectedEvents(o.fetcher).then(list => { events = list; render(); });
    if (connected() && threads === undefined && folders === undefined && recordings === undefined) loadPickers();
    if (!connected()) threads = folders = recordings = undefined;
    render();
  }

  host.addEventListener("submit", e => {
    const form = e.target instanceof HTMLFormElement ? e.target : null, op = form?.dataset.wsForm as WorkspaceOperation | undefined;
    if (!form || !op || !OPERATIONS.includes(op)) return;
    e.preventDefault();
    focusKey = keyOf((e as SubmitEvent).submitter) ?? focusKey;
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    Object.assign(values, data);
    const draft = op === "professorDraft" ? { to: [data.to], subject: data.subject, body: data.body, threadId: thread!.threadId,
      citedSources: thread!.draft.cited } : null;
    const requestKey = draft ? draftKeys.keyFor(draft) : null;
    const body = op === "driveUpload" ? { revisionId: data.revisionId, folderId: data.folderId }
      : op === "gmailRead" ? { threadId: data.threadId }
      : draft ? { ...draft, requestKey: requestKey! }
      : { eventKey: data.eventKey };
    if (op === "calendarCreate") confirmed = false;
    delete held[op];
    const identity: AttemptIdentity | null = op === "professorDraft" ? { operation: op, requestKey: requestKey! }
      : op === "driveUpload" ? { operation: op, revisionId: data.revisionId!, folderId: data.folderId! }
      : op === "calendarCreate" ? { operation: op, eventKey: data.eventKey! } : null;
    ops[op] = { phase: "running", text: "Google에서 실행하고 있어요.", remoteId: null };
    lastRun = op;
    render();
    void runProof(KIND[op], body, o.fetcher).then(result => {
      if (draft) draftKeys.settle(result);
      if (result.status === "failed") {
        const mine: Op = ops[op] = held[op] = { phase: "failed", text: result.reason, remoteId: null }; render();
        // U80: an unknown outcome is done only if the server holds THIS attempt's result, never on an older receipt
        if (result.unknown && identity) void readAttempt(identity, o.fetcher).then(found => {
          if (found.status === "found" && held[op] === mine) // still this attempt's answer (no newer run replaced it)
            held[op] = { phase: "done", text: FOUND, remoteId: found.remoteId };
          return refresh();
        });
        // U65: a revoked grant marked the connection, re-read it
        else if (result.unknown || result.reauth) void refresh();
        return;
      }
      if (op === "calendarCreate") held[op] = exported(result.value);
      if (op === "gmailRead") {
        const messages = (result.value.messages as Source[] | undefined) ?? [];
        thread = { threadId: String(result.value.threadId), messages, draft: draftAddressing(messages) };
        // U85: answer the professor's newest mail; with no such mail 받는 사람 stays empty and the form says why
        const reply = thread.draft.replyTo, subject = (reply ?? messages.at(-1))?.subject;
        values.to = reply?.senderAddress ?? "";
        if (subject !== undefined) values.subject = /^re:/i.test(subject) ? subject : "Re: " + subject;
      }
      void refresh();
    });
  });
  host.addEventListener("change", e => {
    const t = e.target;
    if (t instanceof HTMLSelectElement && t.name) { values[t.name] = t.value; if (t.name === "eventKey") { confirmed = false; render(); } }
    if (t instanceof HTMLInputElement && t.name === "confirm") confirmed = t.checked;
  });
  host.addEventListener("click", e => {
    const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("[data-ws-act]") : null;
    if (!b) return;
    focusKey = keyOf(b);
    b.disabled = true;
    const act = b.dataset.wsAct;
    if (act === "reload-threads") { threads = undefined; render(); void pickThreads(o.fetcher).then(r => { threads = seen(r); render(); }); return; }
    if (act === "create-folder") { void pickFolders(true, o.fetcher).then(r => { folders = seen(r); render(); }); return; }
    if (act === "reload-drive") {
      folders = recordings = undefined; render();
      void pickFolders(false, o.fetcher).then(r => { folders = seen(r); render(); });
      void pickRecordings(o.fetcher).then(r => { recordings = seen(r); render(); });
      return;
    }
    if (act === "reload-events") { events = undefined; render(); void listCollectedEvents(o.fetcher).then(list => { events = list; render(); }); return; }
    if (act === "recheck") { read = "checking"; render(); void refresh(); return; }
    void disconnectWorkspace(o.fetcher).then(ok => {
      // a disconnect that was not confirmed keeps what the server still reports; the student can try again
      notice = ok ? "" : "연결 해제를 확인하지 못했어요. 다시 시도해 주세요.";
      if (ok) { thread = null; held = {}; }
      return refresh();
    });
  });
  render();
  return { refresh };
}
