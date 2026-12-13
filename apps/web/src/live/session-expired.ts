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
export const OWN_KEY_REFUSED = "내 게이트웨이 키가 거부되었거나 취소됐어요. 키 설정에서 새 키를 등록한 뒤 다시 요청해 주세요.";

export async function isOwnKeyRefused(response: Response): Promise<boolean> {
  if (response.status !== 424) return false;
  const body = await response.clone().json().catch(() => null) as { code?: unknown } | null;
  return body?.code === "ai_key_refused";
}

/** The refusal line and its 키 설정 열기 link (#settings); a dialog it sits in closes when the link is followed. */
export function ownKeyRefusedNodes(doc: Document): (string | HTMLElement)[] {
  const settings = doc.createElement("a");
  settings.href = "#settings"; settings.textContent = "키 설정 열기";
  settings.addEventListener("click", () => settings.closest("dialog")?.close());
  return [OWN_KEY_REFUSED, " ", settings];
}
