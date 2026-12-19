// Option C 「크롬」 — 설정 · AI 모델 연결 (DP04.2): the student's own SSU gateway (BAZE) API key. Paid AI features run on
// that key, so its credits come from the student's own account. The key is typed once into a password field, sent,
// and never shown again: the pane shows only presence and status. Until the gateway key API lands (BK11) and core
// live reads it through live/ai-key.ts (pane-local state; settings is its only consumer).
import { esc, statusTag } from "./kit.js";
import { ACCOUNT_CHANGED_EVENT } from "../../live/account-signal.js";
import { SESSION_EXPIRED } from "../../live/session-expired.js";

import type { AiCredits, AiKeyState } from "../../live/ai-key.js";
export type { AiCredits, AiKeyState };

export const AI_NOT_READY: AiKeyState = { status: "not-ready", reason: "게이트웨이 키 연결 기능은 아직 준비 중이에요" };
/** Preview only: a synthetic connected key, marked as such on screen. */
export const AI_PREVIEW: AiKeyState = { status: "connected", models: ["deepseek-v4.1-flash", "glm-5.3-flash"], credits: { remaining: 3840, quota: 5000, renews: "2026-10-01" } };

const n = (x: number) => x.toLocaleString("ko-KR");
function meter(c: AiCredits): string {
  const pct = c.quota ? Math.round(Math.min(1, Math.max(0, c.remaining / c.quota)) * 100) : null;
  return `<div class="use lcd ai-cr"><div class="use-fig"><span class="lcd-num use-spent">${n(c.remaining)}</span><span class="use-cap">${c.quota ? `/ <span class="num">${n(c.quota)}</span> 크레딧` : "크레딧 · 한도 정보 없음"}</span></div>`
    + (pct !== null ? `<div class="use-meter" role="meter" aria-label="남은 크레딧" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="남은 크레딧 ${n(c.remaining)} / ${n(c.quota!)}"><span style="width:${pct}%"></span></div>` : "")
    + `</div><p class="t-cap muted use-why">${c.renews ? `${esc(c.renews)}에 다시 채워져요 · ` : ""}AI 호출 1회 ≈ 마스킹 5크레딧 + 토큰</p>`;
}
const form = (label: string, disabled: string | null, field = "게이트웨이 API 키") => `<form class="ai-form" data-ai-form>
  <label class="ai-lbl" for="c-ai-key">${esc(field)}</label>
  <div class="ai-row"><input id="c-ai-key" name="key" type="password" autocomplete="off" spellcheck="false" inputmode="text"${disabled ? " disabled" : ""} aria-describedby="c-ai-why">
  <button class="btn btn-xs" type="submit"${disabled ? " disabled" : ""}>${esc(label)}</button></div></form>`;

/** U112: what the last sent key did, said over the state the gateway names afterwards. */
export type AiKeyNote = { kind: "connected" | "replaced" } | { kind: "refused"; reason: string | null } | { kind: "unchecked" };
const kept = (s: AiKeyState): string | null =>
  s.status === "connected" || s.status === "budget_wait" ? "이전 키는 그대로 연결돼 있어요"
  : s.status === "unreachable" ? "이전 키는 그대로 등록돼 있어요"
  : s.status === "reauth_required" ? "이전 키는 게이트웨이에서 취소된 상태예요"
  : s.status === "none" ? "키는 등록되지 않았어요"
  : s.status === "no_answer" ? "지금 등록된 키도 확인하지 못했어요" : null;
function noteText(n: AiKeyNote, s: AiKeyState): string {
  if (n.kind === "connected") return "키를 연결했어요 · 값은 다시 표시하지 않아요";
  if (n.kind === "replaced") return "새 키로 바꿨어요 · 이전 키는 더 쓰지 않아요";
  const head = n.kind === "refused" ? n.reason ?? "게이트웨이가 새 키를 받지 않았어요" : "새 키를 확인하지 못했어요";
  const tail = kept(s);
  return tail ? `${head} · ${tail}` : head;
}

/** U112: settles a sent key. A connected answer stands; a refused or unanswered one re-reads the stored key (GET)
 *  rather than inferring it, because the gateway never touches a stored key when a new one fails. `hadKey`: a key
 *  was stored before this one was sent. */
export async function settleSend(sent: AiKeyState, reread: () => Promise<AiKeyState>, hadKey: boolean): Promise<{ state: AiKeyState; note: AiKeyNote | null }> {
  if (sent.status === "connected" || sent.status === "budget_wait") return { state: sent, note: { kind: hadKey ? "replaced" : "connected" } };
  if (sent.status === "invalid") return { state: await reread(), note: { kind: "refused", reason: sent.reason } };
  if (sent.status === "unreachable" || sent.status === "no_answer") return { state: await reread(), note: { kind: "unchecked" } };
  return { state: sent, note: null };
}

/** The pane's HTML for one state. `preview`: the synthetic story (tag dashed, nothing sent). `note`: what the last
 *  sent key did (U112). `rotating`: a connected key with the new-key field and 취소 under it. */
export function aiKeyHTML(s: AiKeyState, preview = false, note: AiKeyNote | null = null, rotating = false): string {
  const models = (m: string[]) => `<div class="ai-models"><span class="ai-lbl">사용 모델</span><span class="t-mono ai-m">${m.map(esc).join(" / ")}</span></div>`;
  const row = (tag: string) => `<div class="sess-row"><span class="grow">내 게이트웨이 키</span>${tag}</div>`;
  const why = (t: string) => `<p class="t-cap muted set-why" id="c-ai-why" role="status">${esc(note ? noteText(note, s) : rotating ? "새 키를 확인하기 전까지 지금 키를 그대로 써요" : t)}</p>`;
  const manage = rotating ? form("새 키 확인", null, "새 게이트웨이 API 키") + '<div class="ai-acts"><button class="btn btn-ghost btn-xs" type="button" data-ai="cancel">취소</button></div>'
    : `<div class="ai-acts"><button class="btn btn-ghost btn-xs" type="button" data-ai="plan">모델·사고 수준</button><button class="btn btn-ghost btn-xs" type="button" data-ai="rotate">키 바꾸기</button><button class="btn btn-ghost btn-xs" type="button" data-ai="disconnect">연결 끊기</button></div>`;
  const recheck = '<div class="ai-acts"><button class="btn btn-ghost btn-xs" type="button" data-ai="recheck">다시 확인</button></div>';
  let body: string;
  switch (s.status) {
    case "not-ready": body = row('<span class="tag line">준비 중</span>') + why(s.reason) + form("확인하고 연결", s.reason); break;
    case "checking": body = row(statusTag("run", "확인 중")) + why("게이트웨이에서 키 상태를 확인하고 있어요"); break;
    case "none": body = row('<span class="tag line">키 없음</span>') + why("키를 등록하기 전에는 AI 기능을 쓰지 않아요") + form("확인하고 연결", null); break;
    case "invalid": body = row(statusTag("fail", "키 확인 실패")) + why(s.reason ?? "게이트웨이가 이 키를 받지 않았어요 · 콘솔에서 키를 다시 확인해 주세요") + form("다시 확인", null); break;
    case "reauth_required": body = row(statusTag("need", "키 취소됨")) + why("게이트웨이에서 이 키가 취소됐어요 · 새 키를 등록해 주세요") + form("새 키 등록", null); break;
    case "session_expired": body = row(statusTag("need", "로그인 만료")) + why(`${SESSION_EXPIRED.headline} · 키는 보내지 않았어요. ${SESSION_EXPIRED.action}한 뒤 같은 키로 다시 연결해 주세요`)
      + form("다시 연결", null) + `<div class="ai-acts"><button class="btn btn-xs" type="button" data-ai="signin">${SESSION_EXPIRED.action}</button></div>`; break;
    case "unreachable": body = row('<span class="tag line">확인 못 함</span>') + why("게이트웨이에 연결하지 못했어요 · 등록한 키는 그대로예요") + recheck; break;
    case "no_answer": body = row('<span class="tag line">확인 못 함</span>') + why("서버가 답하지 않아 키가 등록됐는지 확인하지 못했어요") + form("확인하고 연결", null) + recheck; break;
    case "budget_wait": body = row(statusTag("need", "크레딧 소진")) + why("크레딧이 다 떨어져 AI 기능을 멈췄어요 · 다시 채워지면 이어서 써요") + models(s.models) + meter(s.credits) + manage; break;
    case "connected": body = row(statusTag("ok", "연결됨")) + why("키는 등록됐어요 · 값은 다시 표시하지 않아요") + models(s.models)
      + (s.credits ? meter(s.credits) : '<p class="t-cap muted set-why">남은 크레딧 모름</p>') + manage; break;
  }
  return `<section class="pane set-pane set-ai" aria-labelledby="c-set-ai-h"><div class="ai-h"><h3 class="t-ui" id="c-set-ai-h">AI 모델 연결</h3>${preview ? '<span class="tag dashed">미리보기 · 합성</span>' : '<span class="t-cap muted">숭실대 게이트웨이 키</span>'}</div>
    ${body}
    <p class="t-cap muted set-why">키는 학교 게이트웨이 콘솔(ssu.factchat.bot · 개발자 API 키)에서 발급해요 · 크레딧은 내 계정에서 차감돼요.</p></section>`;
}

/** Mounts the pane in a persistent host: a repaint never replaces it while the student is typing a key, the field is
 *  emptied the moment it is submitted, and the key is handed to `send` only (never logged). DP04.19: until the answer
 *  comes the key is held in this closure only; a refusal for an expired session puts it back in the field for the retry,
 *  any other answer drops it, and so does an account change (the field is emptied too). Never in storage.
 *  `act("signin")` opens the account's sign-in. */
export function mountAiKey(host: HTMLElement, o: { preview: boolean; send?: (key: string) => void; act?: (a: "disconnect" | "signin" | "recheck", from: HTMLElement) => void }) {
  let state: AiKeyState = o.preview ? AI_PREVIEW : AI_NOT_READY, rotating = false, unsent = "", note: AiKeyNote | null = null;
  // a state change never wipes a key the student is still typing (the field is emptied on submit, so it renders then)
  const typing = () => (host.querySelector<HTMLInputElement>("#c-ai-key")?.value ?? "") !== "";
  const render = () => {
    if (typing()) return;
    // U112: rotating keeps the connected key named (with the new-key field and 취소), never a "no key" pane
    host.innerHTML = aiKeyHTML(state, o.preview, note, rotating && (state.status === "connected" || state.status === "budget_wait"));
  };
  host.addEventListener("submit", e => {
    e.preventDefault();
    const f = host.querySelector<HTMLInputElement>("#c-ai-key"), key = f?.value.trim() ?? "";
    if (f) f.value = "";
    // DP04.36: an empty field names the empty field (and takes focus); "not ready" is only for a pane that cannot send
    const send = o.preview ? undefined : o.send;
    const why = o.preview ? "미리보기에서는 키를 보내지 않아요" : !send ? "게이트웨이 키 연결 기능은 아직 준비 중이에요" : !key ? "게이트웨이 API 키를 붙여넣어 주세요." : null;
    if (why !== null || !send) { const w = host.querySelector("#c-ai-why"); if (w) w.textContent = why; if (send) f?.focus(); return; }
    rotating = false; unsent = key; send(key);
  });
  host.addEventListener("click", e => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-ai]") : null; if (!b) return;
    if (b.dataset.ai === "rotate") { rotating = true; note = null; render(); host.querySelector<HTMLInputElement>("#c-ai-key")?.focus(); }
    // The model and reasoning level per task tier are chosen in the start gate's plan step (start-gate.ts, ?setup=1).
    else if (b.dataset.ai === "plan") {
      if (o.preview) { const w = host.querySelector("#c-ai-why"); if (w) w.textContent = "미리보기에서는 모델을 바꾸지 않아요"; }
      else { const u = new URL(location.href); u.searchParams.set("setup", "1"); location.assign(u); }
    }
    else if (b.dataset.ai === "cancel") { rotating = false; render(); host.querySelector<HTMLElement>('[data-ai="rotate"]')?.focus(); }
    else if (o.preview || !o.act) { const w = host.querySelector("#c-ai-why"); if (w) w.textContent = "미리보기에서는 연결을 끊지 않아요"; }
    else o.act(b.dataset.ai === "signin" ? "signin" : b.dataset.ai === "recheck" ? "recheck" : "disconnect", b);
  });
  host.ownerDocument.addEventListener(ACCOUNT_CHANGED_EVENT, () => {
    unsent = "";
    const field = host.querySelector<HTMLInputElement>("#c-ai-key");
    if (field) field.value = "";
    render();
  });
  render();
  return { set(next: AiKeyState, said: AiKeyNote | null = null) {
    state = next; note = said; render();
    if (next.status === "checking") return;
    const field = host.querySelector<HTMLInputElement>("#c-ai-key");
    if (next.status === "session_expired" && field && unsent) field.value = unsent;
    unsent = "";
  }, render,
  /** A key was stored before the one being sent (U112: a success then says it replaced that key). */
  hasKey: () => ["connected", "budget_wait", "reauth_required", "unreachable"].includes(state.status) };
}
