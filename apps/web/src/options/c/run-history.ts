// Option C 「크롬」 — 설정 · 실행 기록 (TF01.1): the signed-in student's own runs from GET /api/student/runs, grouped by
// logical run. A retry that succeeded keeps its failed attempt and that attempt's cost; an unknown cost reads 비용 모름
// (with the reserve still held for it, TF01.2), never US$0. Today's total is settled plus still-held only when the server reconciled it, otherwise the pane says it
// could not and why. Live only: the preview has no runs to show. Its own persistent host, like the browser-status pane.
import { loadRunHistory, type RunHistoryRead } from "../../live/run-history.js";
import { currency } from "../../live/usage.js";
import type { RunHistory } from "../../../../../packages/vault/src/run-history.js";
import { esc, statusTag } from "./kit.js";

const STYLE = `
#c-set-runs{display:contents}
.rh-pane .rh-total{margin:6px 0 0;font-variant-numeric:tabular-nums}
.rh-pane .rh-runs{list-style:none;margin:10px 0 0;padding:0;border-top:1px solid var(--line,#d9dce3)}
.rh-pane .rh-run{padding:8px 0;border-bottom:1px dashed var(--line,#d9dce3)}
.rh-pane .rh-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.rh-pane .rh-head .grow{flex:1 1 auto;min-width:0}
.rh-pane .rh-att{list-style:none;margin:4px 0 0;padding:0 0 0 10px;font-size:.85rem;overflow-wrap:anywhere}
.rh-pane .rh-att li{padding:2px 0;font-variant-numeric:tabular-nums}
`;

const TASKS: Record<string, string> = {
  "assignment-draft": "과제 초안", "agent-proposal": "에이전트 제안", "study-page": "학습 페이지", "lecture-media": "강의 미디어",
};
const ISSUES: Record<RunHistory["today"]["issues"][number], string> = {
  settled_mismatch: "정산 기록과 사용량 장부가 달라요",
  unknown_cost_not_held: "결과를 모르는 시도의 비용이 예약으로 잡혀 있지 않아요",
};
const MESSAGES = { "signed-out": "로그인하면 내 실행 기록을 볼 수 있어요.", forbidden: "이 계정은 실행 기록을 조회할 수 없어요.",
  unavailable: "지금은 실행 기록을 확인할 수 없어요." };

const pane = (state: string, tag: string, body: string) =>
  `<section class="pane set-pane rh-pane" aria-labelledby="c-rh-h"><div class="sess-row" data-rh-state="${state}"><h3 class="t-ui grow" id="c-rh-h">실행 기록</h3>${tag}</div>${body}</section>`;

function total(t: RunHistory["today"]): string {
  if (t.totalUSD === null) return `<p class="t-cap rh-total">${statusTag("need", "오늘 합계를 맞추지 못했어요")}</p>
    <p class="t-cap muted set-why">정산 ${currency(t.settledUSD)} · 예약 ${currency(t.heldUSD)} · ${t.issues.map(i => esc(ISSUES[i])).join(" · ")}</p>`;
  return `<p class="t-cap rh-total">오늘 합계 ${currency(t.totalUSD)}${t.heldUSD > 0 ? ` = 정산 ${currency(t.settledUSD)} + 예약 ${currency(t.heldUSD)}` : ""}</p>`;
}

export function runHistoryHTML(h: RunHistory): string {
  const runs = h.runs.map(run => {
    const tag = run.outcome === "success" ? statusTag("ok", "완료") : statusTag("fail", "실패");
    // TF01.2: an unknown cost shows the reserve still held for it; once the ledger settles it, the settled cost.
    const cost = (a: RunHistory["runs"][number]["attempts"][number]) => a.settledUSD !== null ? currency(a.settledUSD)
      : a.heldUSD > 0 ? `비용 모름 · 예약 ${currency(a.heldUSD)}` : "비용 모름";
    const attempts = run.attempts.map(a => `<li>${esc(a.day)} · ${a.outcome === "success" ? "완료" : "실패"}${a.reason ? " · " + esc(a.reason) : ""} · ${
      cost(a)}</li>`).join("");
    // TF01.3: a run a collection round started on its own says so; the student's own requests carry no label.
    const trigger = run.trigger === "collection" ? ' <span class="t-cap muted">수집 후 자동</span>' : "";
    return `<li class="rh-run"><div class="rh-head"><span class="grow">${esc(TASKS[run.taskType] ?? run.taskType)}${trigger}</span>${tag}${
      run.attempts.length > 1 ? `<span class="t-cap muted">시도 ${run.attempts.length}회</span>` : ""}</div><ol class="rh-att">${attempts}</ol></li>`;
  }).join("");
  return pane("ready", `<span class="t-cap muted">최근 7일 · 한국 시간</span>`, total(h.today)
    + (runs ? `<ol class="rh-runs" aria-label="최근 실행">${runs}</ol>` : `<p class="t-cap muted set-why">아직 기록된 실행이 없어요.</p>`));
}

export function mountRunHistory(host: HTMLElement, o: { live: boolean; fetcher?: typeof fetch }) {
  if (!document.getElementById("c-rh-style")) {
    const style = document.createElement("style"); style.id = "c-rh-style"; style.textContent = STYLE; document.head.append(style);
  }
  const paint = (read: RunHistoryRead | "checking") => {
    if (read === "checking") { host.innerHTML = pane("checking", statusTag("run", "확인 중"), ""); return; }
    if (read.status !== "ready") { host.innerHTML = pane(read.status, '<span class="tag line">볼 수 없음</span>', `<p class="t-cap muted set-why">${MESSAGES[read.status]}</p>`); return; }
    host.innerHTML = runHistoryHTML(read.value);
  };
  let shown = false;
  const refresh = () => {
    if (!o.live) { host.innerHTML = ""; return; }
    if (!shown) paint("checking"); // later reads replace the list in place, without a checking flash
    void loadRunHistory(o.fetcher).then(read => { shown = true; paint(read); });
  };
  refresh();
  return { refresh };
}
