// Option C 「크롬」 — 오늘 · 출석·마감 알림 (U33a, F3-R14): the student's in-service reminders and the windows that
// schedule them. With no window set, the pane says no reminder is scheduled (the spec gives no default). A row reminds;
// it never acts: an attended item has no row, an unconfirmed one names its status as not confirmed. A row is recorded as
// shown when painted and as acknowledged by 확인했어요. An expired session shows the shared DP04.27 block and keeps the
// window edits in memory for the same button. Live only, in its own host, built once per Today build.
// U83: with 오늘 left open, the pane lists again when the route's nextOpensAt comes (one timer, re-armed by every list,
// at most RELIST_CEILING_MS away) and when the tab is shown again (at most once per VISIBLE_RELIST_MS); never polls.
// U138: the wait is timed by the server's clock (the answer's asOf), never the device's, and a timer re-list that finds
// the same nextOpensAt backs off (30 s, doubling), so a clock minutes off can neither storm nor show a reminder late.
// After 확인했어요, focus lands on the row's 확인함, or on the pane heading when the row is gone.
// U116: 알림 시간 is saved on the setting it was edited from. Another device's newer save is never overwritten unseen:
// the refused save shows the stored windows with a sentence, keeps the student's draft, and 저장 then re-applies it on
// the new setting (저장된 시간으로 바꾸기 takes the stored ones instead). An untouched draft follows every read.
import type { ReminderReceipt, ReminderWindow } from "../../../../../packages/contracts/src/attendance-reminder.js";
import { draftAfterConflict, draftAfterRead, markReminder, readReminders, type ReminderRead, type WindowsDraft } from "../../live/attendance-reminders.js";
import { bindSignIn, EXPIRED_HTML } from "../../live/session-expired.js";
import { esc, statusTag } from "./kit.js";

const STYLE = `
.rm-pane{margin:0 0 16px;padding:12px 16px;overflow-wrap:anywhere;word-break:keep-all}
.rm-pane .rm-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px}
.rm-pane .rm-head h2{margin:0;flex:0 0 auto;max-width:100%}
.rm-pane .rm-head span{flex:1 1 12em;min-width:0}
.rm-pane ul{list-style:none;margin:8px 0 0;padding:0}
.rm-pane .rm-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 0;border-bottom:1px dashed var(--line,#d9dce3)}
.rm-pane .rm-row .grow{flex:1 1 240px;min-width:0}
.rm-pane .rm-win{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin-top:8px}
.rm-pane label{display:flex;flex-direction:column;gap:2px;font-size:.85rem}
.rm-pane button,.rm-pane select,.rm-pane input{min-height:44px}
.rm-pane input{width:7em}
.rm-pane .rm-changed{margin:8px 0;padding:8px 12px;border:1px solid var(--line,#d9dce3);border-radius:8px}
.rm-pane .rm-changed p{margin:0 0 6px}
`;

const KIND = { attendance: "출석", deadline: "마감" } as const;
/** The latest the next list may wait: new calendar events and windows set elsewhere reach an always-open tab this often. */
export const RELIST_CEILING_MS = 6 * 60 * 60_000;
const RELIST_FLOOR_MS = 1_000, RELIST_SLACK_MS = 1_000, VISIBLE_RELIST_MS = 30_000, RELIST_BACKOFF_MS = 30_000;
const DAY = ["일", "월", "화", "수", "목", "금", "토"];
const lead = (minutes: number) => minutes % 1440 === 0 ? `${minutes / 1440}일 전` : minutes % 60 === 0 ? `${minutes / 60}시간 전` : `${minutes}분 전`;
function due(r: ReminderReceipt["reminder"]): string {
  const [date = "", time = ""] = r.dueAt.split("T");
  const d = new Date(date + "T00:00:00Z");
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DAY[d.getUTCDay()]})${r.dueTimeStated ? " " + time.slice(0, 5) : " · 시간 미기재"} 마감`;
}

/** The row's words. An attendance reminder names the observed state; unconfirmed is never worded as attended or absent. */
export function reminderWords(r: ReminderReceipt["reminder"], courseName: (key: string) => string): string {
  const what = r.kind === "deadline" ? "마감 알림"
    : r.attendanceState === "not-attended" ? "출석 알림 · 결석으로 표시되어 있어요" : "출석 알림 · 출석 미확인 (출석 표시를 확인하지 못했어요)";
  return `${what} · ${courseName(r.courseKey)} · ${due(r)} · ${lead(r.leadMinutes)} 알림`;
}

export function mountAttendanceReminders(host: HTMLElement, o: { courseName: (key: string) => string; fetcher?: typeof fetch }) {
  if (!document.getElementById("c-rm-style")) {
    const style = document.createElement("style"); style.id = "c-rm-style"; style.textContent = STYLE; document.head.append(style);
  }
  const fetcher = o.fetcher ?? fetch;
  let draft: WindowsDraft | null = null, conflict: ReminderWindow[] | null = null, expired = false;
  let read: Exclude<ReminderRead, { status: "changed" }> | "checking" = "checking";
  host.innerHTML = `<section class="pane rm-pane" aria-labelledby="c-rm-h"><div class="rm-head"><h2 class="t-ui" id="c-rm-h" tabindex="-1">출석·마감 알림</h2>
    <span class="t-cap muted">알림만 보여 줘요 · 출석 처리는 하지 않아요</span></div><div data-rm-body></div><div data-rm-expired></div>
    <div data-rm-windows></div></section>`;
  const body = host.querySelector<HTMLElement>("[data-rm-body]")!, windowsHost = host.querySelector<HTMLElement>("[data-rm-windows]")!;
  const expiredHost = host.querySelector<HTMLElement>("[data-rm-expired]")!;
  bindSignIn(expiredHost);

  const paintExpired = () => { expiredHost.innerHTML = expired ? EXPIRED_HTML : ""; };
  function paintBody() {
    if (read === "checking") { body.innerHTML = `<p class="t-cap" role="status">${statusTag("run", "확인 중")}</p>`; return; }
    if (read.status !== "ready") { body.innerHTML = read.status === "expired" ? "" : `<p class="t-cap muted">지금은 알림을 확인할 수 없어요.</p>`; return; }
    if (!read.setting.windows.length) { body.innerHTML = `<p class="t-cap" data-rm-none>알림 시간을 정하지 않아 예약된 알림이 없어요. 아래에서 알림 시간을 정해 주세요.</p>`; return; }
    if (!read.receipts.length) { body.innerHTML = `<p class="t-cap muted" data-rm-empty>지금 알릴 것이 없어요.</p>`; return; }
    body.innerHTML = `<ul aria-label="알림">${read.receipts.map(r => `<li class="rm-row" data-rm-key="${esc(r.reminder.key)}">
      <span class="grow">${esc(reminderWords(r.reminder, o.courseName))}</span>${r.acknowledgedAt
        ? statusTag("ok", "확인함").replace("<span ", `<span tabindex="-1" role="status" data-rm-acked `) : `<button type="button" class="btn btn-sm" data-rm-ack="${esc(r.reminder.key)}">확인했어요</button>`}</li>`).join("")}</ul>`;
  }
  // DP04.38: an attendance window is stored, but the service has no attendance-mark read yet (U33's live read), so no
  // attendance reminder can be scheduled. Say so instead of leaving the window looking like it works; never infer
  // attendance from anything else (progress, a submitted item).
  function paintAttendanceNote() {
    if (read === "checking" || read.status !== "ready") return;
    const ready = read;
    if (!ready.setting.windows.some(w => w.kind === "attendance") || ready.receipts.some(r => r.reminder.kind === "attendance")) return;
    body.insertAdjacentHTML("beforeend", `<p class="t-cap muted" data-rm-attendance>출석 알림은 아직 확인할 수 없어요. 출석 표시를 읽어 오는 기능이 아직 없어서 출석 알림 시간은 저장만 돼요.</p>`);
  }
  function paintWindows() {
    const ready = read !== "checking" && read.status === "ready";
    if (!ready && !draft) { windowsHost.innerHTML = ""; return; }
    if (!draft && read !== "checking" && read.status === "ready") draft = draftAfterRead(null, read.setting);
    const list = draft?.windows ?? [];
    const words = (ws: readonly ReminderWindow[]) => ws.length ? ws.map(w => `${KIND[w.kind]} ${lead(w.leadMinutes)}`).join(", ") : "없음";
    windowsHost.innerHTML = `<h3 class="t-ui">알림 시간</h3>${conflict ? `<div class="rm-changed" role="alert">
      <p class="t-ui">다른 기기에서 알림 시간이 바뀌었어요. 아래 바꾼 내용은 아직 저장되지 않았어요.</p>
      <p class="t-cap" data-rm-stored>지금 저장된 시간: ${esc(words(conflict))}</p>
      <p class="t-cap muted">저장을 누르면 아래 내용으로 바뀌어요.</p>
      <button type="button" class="btn btn-ghost btn-sm" data-rm-adopt>저장된 시간으로 바꾸기</button></div>` : ""}${list.length ? `<ul aria-label="알림 시간">${list.map((w, i) =>
      `<li class="rm-row"><span class="grow">${KIND[w.kind]} ${lead(w.leadMinutes)}</span><button type="button" class="btn btn-ghost btn-sm" data-rm-drop="${i}" aria-label="${KIND[w.kind]} ${lead(w.leadMinutes)} 빼기">빼기</button></li>`).join("")}</ul>`
      : `<p class="t-cap muted">정한 알림 시간이 없어요.</p>`}
      <div class="rm-win"><label>종류<select data-rm-kind><option value="deadline">마감</option><option value="attendance">출석</option></select></label>
      <label>몇 시간 전<input type="number" inputmode="numeric" min="1" max="720" step="1" data-rm-hours></label>
      <button type="button" class="btn btn-ghost" data-rm-add>추가</button><button type="button" class="btn" data-rm-save>저장</button></div>
      <p class="t-cap muted" role="status" data-rm-note></p>`;
  }
  const paint = () => { paintBody(); paintAttendanceNote(); paintExpired(); paintWindows(); };
  const note = (text: string) => { const n = windowsHost.querySelector<HTMLElement>("[data-rm-note]"); if (n) n.textContent = text; };

  // U83: one timer for the next opening; every list re-arms it, page hide and a detached host stop it.
  let timer: ReturnType<typeof setTimeout> | undefined, listedAt = -Infinity;
  const stop = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  let disposed = false;
  const dispose = () => {
    disposed = true; stop(); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("pagehide", stop);
  };
  // The owner disposes on unmount; a host detached any other way stops at its next wake, with no read.
  const detached = () => { if (!disposed && !host.isConnected) dispose(); return disposed; };
  // The opening the running timer waits for, whether the last list came from that timer, and the current backoff.
  let armedFor: string | null = null, fromTimer = false, backoff = 0;
  function arm(nextOpensAt: string | null, opensInMs: number | null) {
    stop();
    // The timer fired for this opening and the server still names it: wait longer each time instead of re-listing.
    backoff = fromTimer && nextOpensAt !== null && nextOpensAt === armedFor ? Math.max(RELIST_BACKOFF_MS, backoff * 2) : 0;
    fromTimer = false; armedFor = nextOpensAt;
    const wait = opensInMs === null ? RELIST_CEILING_MS : Math.max(opensInMs + RELIST_SLACK_MS, backoff);
    timer = setTimeout(() => { timer = undefined; fromTimer = true; if (!detached()) void load({ action: "list" }); },
      Math.min(RELIST_CEILING_MS, Math.max(RELIST_FLOOR_MS, wait)));
  }
  function onVisible() {
    if (detached() || document.visibilityState !== "visible" || Date.now() - listedAt < VISIBLE_RELIST_MS) return;
    void load({ action: "list" });
  }
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", stop);

  async function load(command: Parameters<typeof readReminders>[0]) {
    listedAt = Date.now();
    const next = await readReminders(command, fetcher);
    if (detached()) return next.status;
    if (next.status === "ready") arm(next.nextOpensAt, next.opensInMs);
    expired = next.status === "expired";
    if (next.status === "ready") {
      read = next;
      // A save applied: the draft is the stored setting again. A read: an untouched draft follows it.
      if (command.action === "set-windows") { draft = null; conflict = null; }
      draft = draftAfterRead(draft, next.setting);
    } else if (next.status === "changed") {
      // U116: another device saved first. Show what is stored, keep the student's draft on the new base.
      if (read !== "checking" && read.status === "ready") read = { ...read, setting: next.setting };
      conflict = [...next.setting.windows];
      draft = draftAfterConflict(draft ?? draftAfterRead(null, next.setting), next.setting);
    } else if (read === "checking" || command.action === "list") read = next;
    paint();
    if (next.status !== "ready") return next.status;
    for (const r of next.receipts) if (!r.shownAt) void markReminder({ action: "shown", key: r.reminder.key }, fetcher);
    return "ready";
  }

  host.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("button") : null;
    if (!target) return;
    if (target.dataset.rmAck) {
      const key = target.dataset.rmAck;
      target.setAttribute("disabled", "");
      void markReminder({ action: "acknowledge", key }, fetcher).then(result => {
        expired = result === "expired";
        if (typeof result === "object" && read !== "checking" && read.status === "ready") {
          read = { ...read, receipts: read.receipts.map(r => r.reminder.key === key ? result : r) };
        }
        paintBody(); paintAttendanceNote(); paintExpired();
        if (result === "unavailable") body.insertAdjacentHTML("beforeend", `<p class="t-cap muted" role="status">확인을 저장하지 못했어요. 다시 눌러 주세요.</p>`);
        // U83: the same row keeps focus (its 확인했어요 again after a failure, else its 확인함); a row a re-list removed
        // hands focus to the pane heading, never to <body>.
        const row = host.querySelector<HTMLElement>(`[data-rm-key="${CSS.escape(key)}"]`);
        (row?.querySelector<HTMLElement>("[data-rm-ack], [data-rm-acked]") ?? host.querySelector<HTMLElement>("#c-rm-h"))?.focus();
      });
      return;
    }
    if (target.dataset.rmDrop !== undefined && draft) {
      draft = { ...draft, windows: draft.windows.filter((_, i) => i !== Number(target.dataset.rmDrop)), edited: true };
      paintWindows(); windowsHost.querySelector<HTMLElement>("[data-rm-add]")?.focus(); return;
    }
    if (target.hasAttribute("data-rm-adopt") && conflict && draft) {
      draft = { windows: [...conflict], base: draft.base, edited: false }; conflict = null;
      paintWindows(); note("저장된 알림 시간으로 바꿨어요."); windowsHost.querySelector<HTMLElement>("[data-rm-add]")?.focus(); return;
    }
    if (target.hasAttribute("data-rm-add") && draft) {
      const kind = windowsHost.querySelector<HTMLSelectElement>("[data-rm-kind]")!.value as ReminderWindow["kind"];
      const hours = Number(windowsHost.querySelector<HTMLInputElement>("[data-rm-hours]")!.value);
      if (!Number.isInteger(hours) || hours < 1 || hours > 720) { note("1부터 720 사이의 시간을 넣어 주세요."); return; }
      if (draft.windows.length >= 8) { note("알림 시간은 8개까지 정할 수 있어요."); return; }
      if (!draft.windows.some(w => w.kind === kind && w.leadMinutes === hours * 60))
        draft = { ...draft, windows: [...draft.windows, { kind, leadMinutes: hours * 60 }], edited: true };
      paintWindows(); note("추가했어요. 저장을 눌러야 적용돼요."); windowsHost.querySelector<HTMLElement>("[data-rm-save]")?.focus();
      return;
    }
    if (target.hasAttribute("data-rm-save") && draft) {
      target.setAttribute("disabled", "");
      void load({ action: "set-windows", base: draft.base, windows: draft.windows }).then(status => {
        if (status === "ready") note("알림 시간을 저장했어요.");
        else if (status === "changed") windowsHost.querySelector<HTMLElement>("[data-rm-adopt]")?.focus();
        else if (status === "unavailable") note("저장하지 못했어요. 다시 눌러 주세요.");
        windowsHost.querySelector<HTMLElement>("[data-rm-save]")?.removeAttribute("disabled");
      });
    }
  });

  paint();
  void load({ action: "list" });
  return { refresh: () => void load({ action: "list" }), dispose };
}
