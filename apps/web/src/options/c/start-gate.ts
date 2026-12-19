// Option C's start gate (owner 2026-12-19): before the first-run story, a live visit sets up the agent in three steps —
//   1. Google 계정으로 계속하기 (the app account is the Google account: /api/auth/google/start, read back from /api/auth/me)
//   2. the student's own SSU gateway key, sealed in their vault (live/ai-key.ts; the field empties before the send)
//   3. the model and reasoning level per task tier, chosen from the models the key may use (live/model-plan.ts)
// Each step reads its state back from the server, so a reload resumes where the student is. The school account and the
// first read stay in core's onboarding gate, which follows this one. 나중에 closes the gate for this tab only.
import type { ReasoningEffort } from "../../../../../packages/contracts/src/model.js";
import type { StudentModelPlan, StudentModelPlanView } from "../../../../../packages/contracts/src/student-model-plan.js";
import { MASCOT_ART } from "../../core/mascot/art.js";
import type { MascotPose } from "../../core/types.js";
import { readAiKey, sendAiKey, type AiKeyState } from "../../live/ai-key.js";
import { readModelPlan, saveModelPlan } from "../../live/model-plan.js";
import { esc, I } from "./kit.js";

type Me = { status: "signed_out"; googleSignIn: boolean }
  | { status: "signed_in"; provider: "google" | "school"; email: string | null; name: string | null; googleSignIn: boolean };
type Step = "google" | "key" | "plan";

const TIERS = ["low", "medium", "high"] as const;
const TIER_LABEL = { low: "가벼운 일", medium: "보통 일", high: "깊은 일" } as const;
const LEVEL_LABEL: Record<ReasoningEffort, string> = { low: "낮음", medium: "보통", high: "높음" };
const TASK_LABEL: Record<string, string> = {
  "daily-chat": "대화", "route-choice": "경로 판단", "notice-extract": "공지 판독", "study-outline": "학습 개요",
  "study-unit": "학습 단원", "study-final": "학습 마무리", "paper-translate": "논문 번역", "figure-explain": "그림 해설",
  "summary-notes": "요약 노트", "exam-prep": "시험 대비", "form-draft": "과제 초안", "notebook-answer": "노트북 답변",
};
const GOOGLE_ERR: Record<string, string> = {
  denied: "Google 로그인을 취소했어요. 다시 눌러 주세요.",
  failed: "Google이 로그인을 확인해 주지 않았어요. 다시 시도해 주세요.",
  unavailable: "이 서버에는 Google 로그인이 아직 설정되지 않았어요.",
};
const LATER = "lms.c.start-gate.later";

async function readMe(): Promise<Me | null> {
  try {
    const r = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const v = await r.json() as Me;
    return v && (v.status === "signed_in" || v.status === "signed_out") ? v : null;
  } catch { return null; }
}
const keyReady = (k: AiKeyState) => k.status === "connected" || k.status === "budget_wait";
const usd = (n: number) => n < 1 ? n.toFixed(2).replace(/0$/, "") : String(n);

/** Opens the gate when the live account still needs a step. Resolves "done" when the student finished it (the school
 *  account is next), "later" when they closed it, "none" when nothing was needed. */
export async function runStartGate(doc: Document): Promise<"done" | "later" | "none"> {
  const params = new URLSearchParams(location.search);
  const forced = params.get("setup") === "1";
  if (!forced && sessionStorage.getItem(LATER) === "1") return "none";
  const googleError = params.get("google");
  if (googleError) { params.delete("google"); history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : "") + location.hash); }

  let me = await readMe();
  if (!me) return "none"; // no auth route on this server: the gate has nothing to ask
  let key: AiKeyState = me.status === "signed_in" ? await readAiKey() : { status: "none" };
  let plan = me.status === "signed_in" && keyReady(key) ? await readModelPlan() : null;
  const stepOf = (): Step | null => me!.status !== "signed_in" ? "google" : !keyReady(key) ? "key"
    : plan?.kind === "view" && plan.view.source === "student" && !forced ? null : "plan";
  if (!stepOf()) return "none";

  const root = doc.createElement("div");
  root.className = "c-gate"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-labelledby", "c-gate-title");
  doc.body.append(root);
  let draft: StudentModelPlan | null = null, note = googleError ? GOOGLE_ERR[googleError] ?? GOOGLE_ERR.failed! : "", busy = false;

  return new Promise(resolve => {
    const close = (how: "done" | "later") => { root.classList.add("out"); setTimeout(() => root.remove(), 220); resolve(how); };
    const rail = (now: Step) => (["google", "key", "plan"] as const).map((s, i) => {
      const order = ["google", "key", "plan"].indexOf(now), state = i < order ? "done" : i === order ? "now" : "next";
      return `<li class="${state}"><span class="n">${state === "done" ? "✓" : i + 1}</span>${["Google 계정", "AI 키 봉인", "모델·사고 수준"][i]}</li>`;
    }).join("") + `<li class="next"><span class="n">4</span>숭실대 계정</li>`;
    const mascot = (pose: MascotPose) => `<img class="c-gate__mascot" src="${MASCOT_ART[pose]}" alt="" width="96" height="96">`;
    const who = () => me?.status === "signed_in" ? `<p class="c-gate__who"><span class="tag">${me.provider === "google" ? "GOOGLE" : "SSU"}</span>${esc(me.email ?? me.name ?? "로그인됨")}</p>` : "";

    function body(step: Step): string {
      if (step === "google") return `${mascot("idle-wave")}
        <h2 id="c-gate-title">LMS-BOT과 시작해요</h2>
        <p class="c-gate__lead">Google 계정이 이 앱의 계정이 돼요. 어느 기기에서 로그인해도 같은 금고와 같은 기록으로 이어져요.</p>
        ${me?.googleSignIn ? `<a class="c-gate__google" href="/api/auth/google/start"><span class="g" aria-hidden="true">G</span>Google 계정으로 계속하기</a>`
          : `<p class="c-gate__note">이 서버에는 Google 로그인이 설정되지 않았어요 · 숭실대 계정으로 바로 시작할 수 있어요</p>`}`;
      if (step === "key") return `${mascot("waiting-you")}${who()}
        <h2 id="c-gate-title">에이전트가 쓸 AI 키</h2>
        <p class="c-gate__lead">숭실대 API Gateway 키를 넣어 주세요. 키는 이 계정의 금고(vault)에 봉인되고, 화면·로그·브라우저에는 다시 나오지 않아요.</p>
        <form class="c-gate__vault" autocomplete="off">
          <label for="c-gate-key">Gateway API 키</label>
          <div class="c-gate__field"><span class="lock" aria-hidden="true">${I.lock}</span><input id="c-gate-key" type="password" autocomplete="off" spellcheck="false" autocapitalize="off" inputmode="text" required minlength="8" placeholder="sk-…"></div>
          <button class="c-gate__go" type="submit" ${busy ? "disabled" : ""}>${busy ? "확인하는 중…" : "금고에 봉인"}</button>
          <p class="c-gate__fine">크레딧 조회(무료)로 키를 확인한 뒤에만 저장해요 · 키는 이 요청 한 번에만 실려 가요</p>
        </form>`;
      const v = plan?.kind === "view" ? plan.view : null;
      if (!v) return `${mascot("oops")}<h2 id="c-gate-title">모델 목록을 읽지 못했어요</h2><p class="c-gate__lead">잠시 뒤 다시 열어 주세요.</p>`;
      const p = draft ?? v.plan;
      const rows = TIERS.map(tier => {
        const c = p[tier], opt = v.options.find(o => o.modelId === c.modelId);
        const options = v.options.map(o => `<option value="${esc(o.modelId)}" ${o.modelId === c.modelId ? "selected" : ""}>${esc(o.modelId)} · $${usd(o.inputUsdPerMillion)}/$${usd(o.outputUsdPerMillion)}${o.reasoning ? "" : " · 사고 없음"}</option>`).join("");
        const levels = (["low", "medium", "high"] as const).map(l => `<button type="button" role="radio" aria-checked="${c.reasoning === l}" data-tier="${tier}" data-level="${l}" ${opt?.reasoning === false ? "disabled" : ""}>${LEVEL_LABEL[l]}</button>`).join("");
        return `<div class="c-gate__tier" data-tier-row="${tier}">
          <div class="c-gate__tierhead"><b>${TIER_LABEL[tier]}</b><span class="c-gate__tasks">${v.tasks[tier].map(t => `<span class="chip">${esc(TASK_LABEL[t] ?? t)}</span>`).join("")}</span></div>
          <div class="c-gate__pick"><select data-model="${tier}" aria-label="${TIER_LABEL[tier]} 모델">${options}</select>
          <div class="c-gate__levels" role="radiogroup" aria-label="${TIER_LABEL[tier]} 사고 수준">${levels}</div></div>
          <p class="c-gate__fine">${opt ? `입력 $${usd(opt.inputUsdPerMillion)} · 출력 $${usd(opt.outputUsdPerMillion)} / 100만 토큰${opt.intelligenceIndex !== null ? ` · 지능 지수 ${opt.intelligenceIndex}` : ""}` : ""}${c.reasoning ? ` · reasoning_effort "${c.reasoning}"` : " · 사고 수준 없이 보내요"}</p>
        </div>`;
      }).join("");
      return `${mascot("reading")}${who()}
        <h2 id="c-gate-title">어떤 모델이 어떤 일을 할까요</h2>
        <p class="c-gate__lead">일의 무게마다 모델과 사고 수준을 골라 주세요. 고른 값이 그대로 요청에 실려요.${v.availability === "key" ? " 목록은 이 키가 쓸 수 있는 모델이에요." : " 키의 모델 목록을 읽지 못해 가격표 전체를 보여 드려요."}</p>
        <form class="c-gate__plan">${rows}<button class="c-gate__go" type="submit" ${busy ? "disabled" : ""}>${busy ? "저장하는 중…" : "이 구성으로 가동"}</button></form>`;
    }

    /** `keep`: the control the student just used (a level, a model), focused again in the new paint. */
    function paint(keep?: string): void {
      const step = stepOf();
      if (!step) { close("done"); return; }
      const inner = `<ol class="c-gate__rail" aria-label="시작 단계">${rail(step)}</ol>
        <div class="c-gate__body" data-step="${step}">${body(step)}${note ? `<p class="c-gate__err" role="alert">${esc(note)}</p>` : ""}</div>
        <button class="c-gate__later" type="button" data-later>나중에</button>`;
      // a repaint within a step keeps the card: its entrance plays when a step opens, not on every level or model picked
      const card = root.querySelector<HTMLElement>(".c-gate__card");
      if (card?.querySelector<HTMLElement>(".c-gate__body")?.dataset.step === step) card.innerHTML = inner;
      else root.innerHTML = `<div class="c-gate__card">${inner}</div>`;
      ((keep ? root.querySelector<HTMLElement>(keep) : null) ?? root.querySelector<HTMLElement>("input, select, .c-gate__google")
        ?? root.querySelector<HTMLElement>("[data-later]"))?.focus();
    }

    root.addEventListener("click", e => {
      const t = e.target as HTMLElement;
      if (t.closest("[data-later]")) { sessionStorage.setItem(LATER, "1"); close("later"); return; }
      const lv = t.closest<HTMLButtonElement>("[data-level]");
      if (lv && plan?.kind === "view") {
        const tier = lv.dataset.tier as (typeof TIERS)[number];
        const base = draft ?? plan.view.plan;
        draft = { ...base, [tier]: { ...base[tier], reasoning: lv.dataset.level as ReasoningEffort } };
        paint(`[data-tier="${tier}"][data-level="${lv.dataset.level}"]`);
      }
    });
    root.addEventListener("change", e => {
      const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("[data-model]");
      if (!sel || plan?.kind !== "view") return;
      const tier = sel.dataset.model as (typeof TIERS)[number], view: StudentModelPlanView = plan.view;
      const opt = view.options.find(o => o.modelId === sel.value), base = draft ?? view.plan;
      if (!opt) return;
      draft = { ...base, [tier]: { modelId: opt.modelId, reasoning: opt.reasoning ? base[tier].reasoning ?? "medium" : null } };
      paint(`select[data-model="${tier}"]`);
    });
    root.addEventListener("submit", async e => {
      e.preventDefault();
      if (busy) return;
      const step = stepOf();
      if (step === "key") {
        const input = root.querySelector<HTMLInputElement>("#c-gate-key"), value = input?.value.trim() ?? "";
        if (input) input.value = ""; // the key leaves the page once, in this request body
        if (value.length < 8) { note = "키는 공백 없이 8자 이상이에요."; paint(); return; }
        busy = true; note = ""; paint();
        key = await sendAiKey(value);
        busy = false;
        note = keyReady(key) ? "" : key.status === "invalid" ? "게이트웨이가 이 키를 받지 않았어요. 키를 확인해 주세요."
          : key.status === "session_expired" ? "로그인이 끝났어요. 다시 로그인해 주세요." : "게이트웨이에 닿지 못했어요. 잠시 뒤 다시 시도해 주세요.";
        if (keyReady(key)) plan = await readModelPlan();
        paint(); return;
      }
      if (step === "plan" && plan?.kind === "view") {
        busy = true; note = ""; paint();
        const saved = await saveModelPlan(draft ?? plan.view.plan);
        busy = false;
        if (saved.kind === "view") { plan = saved; draft = null; close("done"); return; }
        note = saved.kind === "refused" ? "이 키로는 고른 모델을 쓸 수 없어요." : "저장하지 못했어요. 다시 시도해 주세요.";
        paint();
      }
    });
    root.addEventListener("keydown", e => { if (e.key === "Escape") { sessionStorage.setItem(LATER, "1"); close("later"); } });
    // A Google sign-in finished in this tab: read the account again on return (bfcache restores skip the boot).
    addEventListener("pageshow", async ev => { if ((ev as PageTransitionEvent).persisted) { me = await readMe() ?? me; paint(); } }, { once: true });
    paint();
  });
}
