// Option C 「크롬」 — 설정 · 브라우저 상태 (BA10). The browser agent's status card and timeline over the typed
// BrowserUiState (browser/status-model.ts). Live data comes only from the #833 login handoff (browser/handoff-status.ts);
// the other variants render from labelled fixtures until BA08/BA13 provide their feeds. Rules: waiting for login,
// waiting for budget and an uncertain outcome never get the completed treatment (only `completed` carries the ok tag and
// the word for done); in-app takeover is shown as an honest disabled control until BA13 mounts the takeover routes; no
// VNC, CDP or browser endpoint is ever linked. The pane sits in its own persistent host, like the workspace pane.
import type { BrowserTimelineEvent, BrowserUiState } from "../../browser/status-model.js";
import { sortBrowserTimeline } from "../../browser/status-model.js";
import { handoffStatus, type BrowserStatusFeed } from "../../browser/handoff-status.js";
import { loadLoginHandoff, type HandoffRead } from "../../live/login-handoff.js";
import { kstStamp } from "../../core/kst.js";
import { esc, statusTag } from "./kit.js";

const TAG: Record<BrowserUiState["kind"], string> = {
  running: statusTag("run", "진행 중"), waiting_auth: statusTag("need", "로그인 필요"), waiting_budget: statusTag("wait", "예산 대기"),
  uncertain: statusTag("wait", "결과 확인 필요"), completed: statusTag("ok", "완료"), failed: statusTag("fail", "실패"),
};
const WORD: Record<BrowserUiState["kind"], string> = {
  running: "진행 중", waiting_auth: "로그인 필요", waiting_budget: "예산 대기", uncertain: "결과 확인 필요", completed: "완료", failed: "실패",
};

const STYLE = `
#c-set-browser{display:contents}
.bs-pane .bs-row{display:flex;gap:8px;align-items:center;justify-content:space-between}
.bs-pane .bs-why{margin:6px 0 0}
.bs-pane .bs-take{margin-top:8px}
.bs-pane .bs-take[disabled]{opacity:.55;cursor:not-allowed}
.bs-pane .bs-mono{font-family:var(--font-mono,ui-monospace,monospace);font-size:.8rem}
.bs-pane .bs-tl{list-style:none;margin:10px 0 0;padding:0;border-top:1px solid var(--line,#d9dce3)}
.bs-pane .bs-tl li{display:flex;gap:8px;padding:6px 0;font-size:.85rem;border-bottom:1px dashed var(--line,#d9dce3)}
.bs-pane .bs-tl time{color:var(--muted,#6f7482);min-width:3.5em}
.bs-pane[data-state=uncertain],.bs-pane[data-state=waiting_budget]{border-style:dashed}
`;

const remaining = (deadline: string, nowMs: number): string => {
  const min = Math.ceil((Date.parse(deadline) - nowMs) / 60_000);
  return min > 0 ? `${min}분 남음` : "시간이 지났어요";
};

function body(s: BrowserUiState, deadline: string | null, nowMs: number): string {
  switch (s.kind) {
    case "running": return `<p class="t-cap muted bs-why">학교 사이트에서 이어서 진행하고 있어요.</p>`;
    case "waiting_auth": return `<p class="t-cap muted bs-why">학교 사이트에서 로그인을 마쳐 주세요. 마치면 이어서 진행해요.</p>
      ${deadline ? `<p class="t-cap muted bs-why bs-deadline">${esc(kstStamp(deadline))}까지 · <span class="bs-mono">${esc(remaining(deadline, nowMs))}</span></p>` : ""}
      <button class="btn btn-ghost btn-xs bs-take" type="button" disabled aria-describedby="c-bs-take-why">브라우저 넘겨받기</button>
      <p class="t-cap muted bs-why" id="c-bs-take-why">아직 앱에서 브라우저를 넘겨받을 수 없어요 · 학교 사이트에서 직접 로그인해 주세요.</p>`;
    case "waiting_budget": return `<p class="t-cap muted bs-why">오늘 사용 예산에 닿아 잠시 멈췄어요. 예산이 풀리면 이어서 진행해요.</p>`;
    case "uncertain": return `<p class="t-cap muted bs-why">마지막 단계의 결과를 아직 확인하지 못했어요. 다시 읽어 확인하기 전에는 끝난 것으로 보지 않아요.</p>`;
    case "completed": return `<p class="t-cap muted bs-why">학교 사이트에서 결과를 다시 읽어 확인했어요 · <span class="bs-mono">${esc(s.receiptId)}</span></p>`;
    case "failed": return `<p class="t-cap muted bs-why">${esc(s.reason)}</p>`;
  }
}

export function renderBrowserTimeline(events: readonly BrowserTimelineEvent[]): string {
  if (!events.length) return "";
  const time = (at: string) => Number.isNaN(Date.parse(at)) ? "" : kstStamp(at);
  return `<ol class="bs-tl" aria-label="브라우저 기록">${sortBrowserTimeline(events).map(e =>
    `<li data-state="${esc(e.state)}"><time datetime="${esc(e.at)}">${esc(time(e.at))}</time><span>${esc(e.summary)}</span><span class="t-cap muted">${esc(WORD[e.state])}</span></li>`).join("")}</ol>`;
}

export function renderBrowserCard(feed: BrowserStatusFeed, nowMs: number, preview = false): string {
  const s = feed.state;
  return `<div class="pane set-pane bs-pane" data-state="${s.kind}"><div class="bs-row"><h3 class="t-ui">${esc(s.label)}</h3>${TAG[s.kind]}</div>
    ${preview ? '<span class="tag dashed">미리보기 · 합성</span>' : ""}${body(s, feed.deadline, nowMs)}${renderBrowserTimeline(feed.timeline)}</div>`;
}

const AT = "2026-12-13T06:00:00.000Z";
/** One labelled synthetic fixture per BrowserUiState variant (preview mode and the Chromium proof). */
export const BROWSER_STATUS_FIXTURES: readonly BrowserStatusFeed[] = [
  { state: { kind: "running", taskId: "p-run", label: "공지 읽기" }, deadline: null, timeline: [] },
  { state: { kind: "waiting_auth", taskId: "p-auth", label: "학교 로그인 마치기", takeoverAvailable: false }, deadline: "2026-12-13T06:30:00.000Z",
    timeline: [{ eventId: "p-auth:opened", taskId: "p-auth", at: AT, state: "waiting_auth", summary: "학교 로그인이 필요해요" }] },
  { state: { kind: "waiting_budget", taskId: "p-budget", label: "강의 자료 읽기" }, deadline: null, timeline: [] },
  { state: { kind: "uncertain", taskId: "p-unc", label: "과제 페이지 확인", readbackRequired: true }, deadline: null, timeline: [] },
  { state: { kind: "completed", taskId: "p-done", label: "공지 읽기", receiptId: "receipt-synthetic-01" }, deadline: null, timeline: [] },
  { state: { kind: "failed", taskId: "p-fail", label: "강의 자료 읽기", reason: "학교 사이트가 응답하지 않았어요" }, deadline: null, timeline: [] },
];

export function mountBrowserStatus(host: HTMLElement, o: { live: boolean; fetcher?: typeof fetch; now?: () => number }) {
  const now = o.now ?? Date.now;
  if (!document.getElementById("c-bs-style")) {
    const style = document.createElement("style"); style.id = "c-bs-style"; style.textContent = STYLE; document.head.append(style);
  }
  const paint = (read: HandoffRead | "checking") => {
    if (!o.live) { host.innerHTML = BROWSER_STATUS_FIXTURES.map(f => renderBrowserCard(f, Date.parse(AT), true)).join(""); return; }
    if (read === "checking") { host.innerHTML = `<div class="pane set-pane bs-pane"><div class="bs-row"><h3 class="t-ui">브라우저</h3>${statusTag("run", "확인 중")}</div></div>`; return; }
    if (read.status === "unavailable") { host.innerHTML = `<div class="pane set-pane bs-pane"><div class="bs-row"><h3 class="t-ui">브라우저</h3><span class="tag line">볼 수 없음</span></div></div>`; return; }
    const feed = handoffStatus(read.handoff);
    host.innerHTML = feed ? renderBrowserCard(feed, now()) : "";
  };
  let shown = false;
  const refresh = () => {
    if (!o.live) return paint("checking");
    if (!shown) paint("checking"); // later reads replace the card in place, without a checking flash
    void loadLoginHandoff(o.fetcher).then(read => { shown = true; paint(read); });
  };
  refresh();
  // The lease changes from the connection panel (open, resume, cancel); re-read while this pane is on the page.
  const timer = o.live ? setInterval(() => { if (host.isConnected) refresh(); else clearInterval(timer); }, 30_000) : undefined;
  return { refresh, stop: () => { if (timer) clearInterval(timer); } };
}
