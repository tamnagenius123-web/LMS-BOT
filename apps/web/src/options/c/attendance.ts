// Option C 「크롬」 — 출석 자동화 (U34.1, F3-R11): the per-course opt-in in 설정 and the opt-in and attempt history on a
// course's own page. Nowhere else: never 오늘, onboarding or headline copy. The switch records the student's consent only;
// attendance runs only once the browser runtime is connected, and the wording says so. A 401 on a switch the student
// pressed is DP04.27's expired block; the pending change keeps its request id, so pressing it again after signing in is
// the same request. Live only: the preview has no opt-ins.
import { kstDate } from "../../core/kst.js";
import type { AttendanceAttempt, AttendanceAutomationCourse, AttendanceOptIn } from "../../../../../packages/contracts/src/attendance.js";
import { changeOptIn, loadAttendance, standing, type AttendanceRead } from "../../live/attendance-automation.js";
import { bindSignIn, EXPIRED_HTML } from "../../live/session-expired.js";
import { esc, statusTag } from "./kit.js";

const STYLE = `
#c-set-attend{display:contents}
.at-pane .at-rows{list-style:none;margin:10px 0 0;padding:0;border-top:1px solid var(--line,#d9dce3)}
.at-pane .at-row{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;padding:8px 0;border-bottom:1px dashed var(--line,#d9dce3)}
.at-pane .at-row .grow{flex:1 1 12rem;min-width:0;overflow-wrap:anywhere}
.at-pane .at-state{flex-basis:100%;margin:0;font-size:.85rem}
.at-switch{min-width:44px;min-height:28px;border-radius:999px;border:1px solid var(--line,#d9dce3);background:transparent;padding:0 10px;cursor:pointer}
.at-switch[aria-checked="true"]{background:var(--ok-bg,#e5f4ea);border-color:var(--ok,#2f7d4f)}
.at-switch[aria-disabled="true"]{opacity:.55;cursor:not-allowed}
.at-switch:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.cp-attend .at-hist{list-style:none;margin:6px 0 0;padding:0;font-size:.85rem}
.cp-attend .at-hist li{padding:2px 0;overflow-wrap:anywhere}
`;
export const RUNTIME_NOTE = "켜 두면 브라우저 런타임이 연결된 뒤에만 이 과목의 온라인 출석을 진행해요. 연결 전에는 아무것도 하지 않아요.";
const STOP_NOTE = "'출석' 표시가 예상과 다르거나 확실하지 않으면 멈추고 먼저 물어봐요. 끄면 바로 철회돼요.";
const MESSAGES = { "signed-out": "로그인하면 출석 자동화 설정을 볼 수 있어요.", forbidden: "이 계정은 출석 자동화를 설정할 수 없어요.",
  unavailable: "지금은 출석 자동화 설정을 확인할 수 없어요." };
const STATES: Record<AttendanceAttempt["state"], string> = { planned: "준비됨", dispatched: "진행함 · 결과 확인 전", unknown: "결과 모름", reconciled: "확인됨" };
// U87: the KST calendar day of the server's UTC instant
const day = (iso: string) => esc(kstDate(iso));

function style() {
  if (document.getElementById("c-at-style")) return;
  const tag = document.createElement("style"); tag.id = "c-at-style"; tag.textContent = STYLE; document.head.append(tag);
}

/** The opt-in's state in words: on with its version and end, revoked, ended, or never granted. */
export function optInWords(value: AttendanceOptIn | null, eligible: boolean, now = Date.now()): string {
  if (!eligible) return "학기 끝을 알 수 없는 과목이라 켤 수 없어요";
  if (!value) return "꺼짐 · 아직 켠 적 없어요";
  if (standing(value, now)) return `켜짐 · 버전 ${value.version} · ${day(value.expiresAt)}까지`;
  if (value.revokedAt !== null) return `꺼짐 · 버전 ${value.version}에서 철회했어요 (${day(value.revokedAt)})`;
  return `꺼짐 · 기간이 끝났어요 (${day(value.expiresAt)})`;
}

const attemptLine = (a: AttendanceAttempt) => `<li>${esc(a.item.week)}주차 ${esc(a.item.lesson)}차시 · ${STATES[a.state]}${
  a.postAction ? ` · 표시 ${esc(a.postAction.marker ?? "없음")}` : ""} · 동의 버전 ${a.optInVersion}</li>`;

function row(c: AttendanceAutomationCourse): string {
  const on = standing(c.optIn), name = c.name ?? "시간표에 없는 과목";
  return `<li class="at-row" data-at-course="${esc(c.courseId)}"><span class="grow">${esc(name)}</span>
    <button class="at-switch" type="button" role="switch" aria-checked="${on}" aria-label="${esc(name)} 출석 자동화"
      aria-describedby="c-at-note"${c.eligible || on ? "" : ' aria-disabled="true"'} data-at-switch>${on ? "켬" : "끔"}</button>
    <p class="t-cap muted at-state">${optInWords(c.optIn, c.eligible)} · 시도 기록 ${c.attempts.length}건</p></li>`;
}

const pane = (state: string, tag: string, body: string) => `<section class="pane set-pane at-pane" aria-labelledby="c-at-h">
  <div class="sess-row" data-at-state="${state}"><h3 class="t-ui grow" id="c-at-h">출석 자동화</h3>${tag}</div>
  <p class="t-cap muted set-why" id="c-at-note">${RUNTIME_NOTE} ${STOP_NOTE}</p>${body}<div class="at-msg" aria-live="polite"></div></section>`;

export function mountAttendanceSettings(host: HTMLElement, o: { live: boolean; fetcher?: typeof fetch }) {
  style();
  bindSignIn(host);
  let courses: AttendanceAutomationCourse[] = [];
  // One change in flight at a time; an expired one stays here with its request id until it is pressed again.
  let pending: { action: "grant" | "revoke"; courseId: string; requestId: string } | null = null, busy = false;
  const message = (html: string) => { const box = host.querySelector(".at-msg"); if (box) box.innerHTML = html; };
  const paint = (read: AttendanceRead | "checking") => {
    if (read === "checking") { host.innerHTML = pane("checking", statusTag("run", "확인 중"), ""); return; }
    if (read.status !== "ready") { host.innerHTML = pane(read.status, '<span class="tag line">볼 수 없음</span>', `<p class="t-cap muted set-why">${MESSAGES[read.status]}</p>`); return; }
    courses = read.courses;
    host.innerHTML = pane("ready", '<span class="t-cap muted">과목마다 한 번 · 이번 학기</span>', courses.length
      ? `<ul class="at-rows">${courses.map(row).join("")}</ul>` : '<p class="t-cap muted set-why">시간표에 과목이 아직 없어요.</p>');
  };
  const refresh = (focusCourse?: string) => {
    if (!o.live) { host.innerHTML = ""; return; }
    if (!host.querySelector(".at-pane")) paint("checking");
    return loadAttendance(o.fetcher).then(read => {
      paint(read);
      if (focusCourse) host.querySelector<HTMLElement>(`[data-at-course="${CSS.escape(focusCourse)}"] [data-at-switch]`)?.focus();
    });
  };
  host.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-at-switch]") : null;
    const courseId = button?.closest<HTMLElement>("[data-at-course]")?.dataset.atCourse;
    if (!button || !courseId || busy || button.getAttribute("aria-disabled") === "true") return;
    const action = button.getAttribute("aria-checked") === "true" ? "revoke" : "grant";
    if (!pending || pending.courseId !== courseId || pending.action !== action) pending = { action, courseId, requestId: crypto.randomUUID() };
    const sent = pending;
    busy = true; button.setAttribute("aria-busy", "true"); message("");
    void changeOptIn(sent.action, sent.courseId, sent.requestId, o.fetcher).then(async result => {
      busy = false; button.removeAttribute("aria-busy");
      if (result.status === "expired") { message(EXPIRED_HTML); return; }
      pending = null;
      if (result.status === "ready") { await refresh(courseId); message(`<p class="t-cap">${sent.action === "grant" ? "켰어요" : "철회했어요"}</p>`); return; }
      message(`<p class="t-cap">${result.status === "not-allowed" ? "이 과목은 지금 켤 수 없어요. 시간표와 학기를 확인해 주세요."
        : result.status === "forbidden" ? MESSAGES.forbidden : "지금은 바꾸지 못했어요. 잠시 뒤 다시 눌러 주세요."}</p>`);
    });
  });
  void refresh();
  return { refresh: () => void refresh() };
}

/** A course page's read-only section: this course's opt-in state and its attempt history, with the way to 설정. */
export function mountCourseAttendance(host: HTMLElement, courseId: string, o: { fetcher?: typeof fetch } = {}) {
  style();
  host.innerHTML = `<h3 id="c-cp-attend-h">출석 자동화</h3><p class="t-cap muted">확인 중</p>`;
  void loadAttendance(o.fetcher).then(read => {
    if (!host.isConnected) return;
    const c = read.status === "ready" ? read.courses.find(x => x.courseId === courseId) : undefined;
    const state = read.status !== "ready" ? MESSAGES[read.status] : c ? optInWords(c.optIn, c.eligible) : "이 과목의 출석 자동화 기록이 없어요";
    host.innerHTML = `<h3 id="c-cp-attend-h">출석 자동화</h3><p class="t-cap">${state}</p>
      <p class="t-cap muted">${RUNTIME_NOTE}</p>
      <h4 class="t-label">출석 시도 기록</h4>${c?.attempts.length ? `<ol class="at-hist">${c.attempts.map(attemptLine).join("")}</ol>`
        : '<p class="t-cap muted">아직 출석 시도 기록이 없어요.</p>'}
      <a class="btn-link" href="#settings">설정에서 바꾸기</a>`;
  });
}
