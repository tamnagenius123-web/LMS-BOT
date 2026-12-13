import { kstTime } from "../core/kst.js";
// DP04.19 / DP04.27: the one state for a student action the server refused because the app session ended under it (a
// 401 on a POST the student pressed). Every action shows the same block in its own place: the wording names the expiry,
// 다시 로그인 opens the account's sign-in (core's connection gate, through SIGN_IN_EVENT), never a generic error. The
// action keeps the student's unsent input in memory only and offers it back; a retry reuses the same request id.
export const SESSION_EXPIRED = { headline: "로그인이 만료되었어요", action: "다시 로그인",
  kept: "입력한 내용은 그대로 두었어요. 다시 로그인한 뒤 같은 버튼을 눌러 주세요." } as const;

/** Dispatched on the document by 다시 로그인; live/boot.ts opens the sign-in (ctx.ui.openConnect) from the button. */
export const SIGN_IN_EVENT = "lms-sign-in";

export const isSessionExpired = (response: Pick<Response, "status">) => response.status === 401;

export function requestSignIn(from: HTMLElement): void {
  from.ownerDocument.dispatchEvent(new CustomEvent(SIGN_IN_EVENT, { detail: { from } }));
}

/** The shared expired block, as a node (for surfaces that build DOM). */
export function expiredBlock(doc: Document): HTMLElement {
  const box = doc.createElement("div"), line = doc.createElement("p"), button = doc.createElement("button");
  box.className = "lms-expired"; box.setAttribute("role", "status");
  line.textContent = `${SESSION_EXPIRED.headline} · ${SESSION_EXPIRED.kept}`;
  button.type = "button"; button.textContent = SESSION_EXPIRED.action;
  button.addEventListener("click", () => requestSignIn(button));
  box.append(line, button);
  return box;
}

/** The same block as markup (for surfaces that render HTML strings); its button carries data-lms-sign-in, which
 *  bindSignIn turns into requestSignIn. */
export const EXPIRED_HTML = `<div class="lms-expired" role="status"><p>${SESSION_EXPIRED.headline} · ${SESSION_EXPIRED.kept}</p>`
  + `<button type="button" data-lms-sign-in>${SESSION_EXPIRED.action}</button></div>`;

/** One delegated listener per host for EXPIRED_HTML's button. */
export function bindSignIn(host: HTMLElement): void {
  host.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-lms-sign-in]") : null;
    if (button) requestSignIn(button);
  });
}

// DP04.27: a generation the gateway refused because of the student's own AI key (424 {code:"ai_key_refused"}): the
// key's problem, never a retry, with the key settings one step away. Shared by every generating action.
// BK11.1: the reason says which: a revoked key or used-up credits (424, no retry until the key or its credits change),
// or a bounded wait (429 {code:"ai_generation_wait"}): the gateway's rate limit, or another generation of this account
// (another tab) holding the paid reservation. None of them was charged, so a later try is a new request.
export const OWN_KEY_REFUSED = "내 게이트웨이 키가 거부되었거나 취소됐어요. 키 설정에서 새 키를 등록한 뒤 다시 요청해 주세요.";
export type OwnKeyStop = { reason: "reauth_required" | "credits_exhausted" | "key_missing" }
  | { reason: "rate_limited" | "busy_elsewhere"; retryAfterSeconds: number };
const OWN_KEY_LINE: Readonly<Record<OwnKeyStop["reason"], string>> = {
  reauth_required: OWN_KEY_REFUSED,
  credits_exhausted: "내 게이트웨이 키의 크레딧을 다 썼어요. 숭실대 게이트웨이에서 크레딧을 확인하거나 키 설정에서 다른 키를 등록해 주세요. 이번 요청은 청구되지 않았어요.",
  // U113: no key saved (and nothing else funds the request); refused before any call.
  key_missing: "AI 키가 아직 등록되지 않았어요. 키 설정에서 숭실대 게이트웨이 키를 등록하면 만들 수 있어요. 이번 요청은 보내지 않았어요.",
  rate_limited: "AI 게이트웨이가 요청이 많아 잠시 막았어요. 이번 요청은 청구되지 않았어요.",
  busy_elsewhere: "다른 탭이나 기기에서 AI 생성이 진행 중이에요. 이번 요청은 보내지 않았어요.",
};

/** The own-key outcome of a generation response, or null when the response is something else. */
export async function ownKeyStop(response: Response): Promise<OwnKeyStop | null> {
  if (response.status !== 424 && response.status !== 429) return null;
  const body = await response.clone().json().catch(() => null) as { code?: unknown; reason?: unknown; retryAfterSeconds?: unknown } | null;
  if (response.status === 424) return body?.code !== "ai_key_refused" ? null
    : { reason: body.reason === "credits_exhausted" || body.reason === "key_missing" ? body.reason : "reauth_required" };
  const wait = body?.retryAfterSeconds;
  return body?.code === "ai_generation_wait" && (body.reason === "rate_limited" || body.reason === "busy_elsewhere")
    && typeof wait === "number" && Number.isInteger(wait) && wait > 0 && wait <= 300 ? { reason: body.reason, retryAfterSeconds: wait } : null;
}

/** The stop's line. A refused key or used-up credits carry the 키 설정 열기 link (#settings; a dialog it sits in closes
 *  when it is followed) and keep `retry` off. A wait holds `retry` off for its seconds, then says so and gives it back
 *  (unless the line was replaced meanwhile). */
export function ownKeyRefusedNodes(doc: Document, stop: OwnKeyStop = { reason: "reauth_required" },
  retry?: HTMLButtonElement): (string | HTMLElement)[] {
  if (retry) retry.disabled = true;
  if ("retryAfterSeconds" in stop) {
    const when = doc.createElement("span");
    when.textContent = `${stop.retryAfterSeconds}초 뒤에 다시 시도할 수 있어요.`;
    doc.defaultView?.setTimeout(() => {
      if (!when.isConnected) return;
      when.textContent = "이제 다시 시도할 수 있어요 (새 요청).";
      if (retry) retry.disabled = false;
    }, stop.retryAfterSeconds * 1000);
    return [OWN_KEY_LINE[stop.reason], " ", when];
  }
  const settings = doc.createElement("a");
  settings.href = "#settings"; settings.textContent = "키 설정 열기";
  settings.addEventListener("click", () => settings.closest("dialog")?.close());
  return [OWN_KEY_LINE[stop.reason], " ", settings];
}

// U113: a generation refused at the daily cap before anything was sent (429 {code:"daily_cap_reached", resetsAt}).
// resetsAt is the instant the gateway's paid counter starts its next day; the line says it in KST and keeps `retry`
// off, since nothing changes before then. Shared by every generating action (U122 applies it beyond drafts).
export type DailyCapStop = { resetsAt: string };
export async function dailyCapStop(response: Response): Promise<DailyCapStop | null> {
  if (response.status !== 429) return null;
  const body = await response.clone().json().catch(() => null) as { code?: unknown; resetsAt?: unknown } | null;
  const at = body?.resetsAt;
  return body?.code === "daily_cap_reached" && typeof at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(at)
    && !Number.isNaN(Date.parse(at)) ? { resetsAt: at } : null;
}
export function dailyCapNodes(doc: Document, stop: DailyCapStop, retry?: HTMLButtonElement): (string | HTMLElement)[] {
  if (retry) retry.disabled = true;
  return [`오늘 쓸 수 있는 AI 사용 한도에 닿았어요. 이번 요청은 보내지 않아 요금이 없어요 · 한도는 ${kstTime(stop.resetsAt)}에 다시 채워져요.`];
}
