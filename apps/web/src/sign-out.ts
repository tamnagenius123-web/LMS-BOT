// DP04.32: sign out on a shared computer (POST /api/student/sign-out, workers/gateway/src/student-sign-out.ts).
// 로그아웃 ends this browser's session on the server; 모든 기기에서 로그아웃 ends every session of the account. Neither
// removes the school connection or saved data (연결 해제 does the first). After the server answers, this browser
// forgets everything it kept for the student: every lms-bot.v1. key in localStorage and sessionStorage, and the open
// tabs are told through the DP04.19 account channel (they re-read, find no account and drop what they show). The page
// then empties itself and is replaced by "/", so the next visitor starts at the first-run stage and Back cannot return
// to a page holding the previous student's data (guardRestoredPages reloads a page the back-forward cache restores after a
// sign-out while it was hidden; DP04.53 narrowed it from every restore, per docs/design/ui/v3/LIVE.md §6).
import { ACCOUNT_CHANGED_EVENT, ACCOUNT_CHANNEL, ACCOUNT_STORAGE_KEY } from "./live/account-signal.js";

export const SIGN_OUT_PREFIX = "lms-bot.v1.";
export type SignOutScope = "this" | "all";
/** signed_out: the server ended it. unconfirmed: this browser no longer holds it, the server did not confirm. */
export type SignOutResult = "signed_out" | "unconfirmed" | "failed";

export async function requestSignOut(fetcher: typeof fetch, scope: SignOutScope): Promise<SignOutResult> {
  try {
    const response = await fetcher("/api/student/sign-out", { method: "POST", credentials: "same-origin", cache: "no-store",
      redirect: "error", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ scope }) });
    return response.status === 200 ? "signed_out" : response.status === 503 ? "unconfirmed" : "failed";
  } catch { return "failed"; }
}

/** Removes every key this app keeps in the browser and tells the other tabs the account changed. */
export function forgetThisBrowser(win: Window): void {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const store = win[name], keys: string[] = [];
      for (let i = 0; i < store.length; i++) { const key = store.key(i); if (key?.startsWith(SIGN_OUT_PREFIX)) keys.push(key); }
      for (const key of keys) store.removeItem(key);
    } catch { /* storage blocked: nothing kept there */ }
  }
  const Channel = (win as Window & { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
  try { if (typeof Channel === "function") { const channel = new Channel(ACCOUNT_CHANNEL); channel.postMessage(Date.now()); channel.close(); } }
  catch { /* no channel */ }
  try { win.localStorage.setItem(ACCOUNT_STORAGE_KEY, `signed-out.${Date.now()}`); } catch { /* the storage fallback is best effort */ }
  win.document.dispatchEvent(new Event(ACCOUNT_CHANGED_EVENT));
}

/** Empties the page before it is replaced, so no cached copy of it holds the student's data. */
export function leaveSignedOut(win: Window): void {
  win.document.body.replaceChildren();
  win.location.replace("/");
}

/** The account signal this browser last wrote (forgetThisBrowser writes a fresh one on every sign-out); undefined when
 *  storage cannot be read. */
function accountEpoch(win: Window): string | null | undefined {
  try { return win.localStorage.getItem(ACCOUNT_STORAGE_KEY); } catch { return undefined; }
}

/** A page the back-forward cache restores after this browser signed out (in any tab) while it was hidden may hold the
 *  previous student's data: load it again instead of showing it. Any other restore is left to the page's own pageshow
 *  handling (docs/design/ui/v3/LIVE.md §6: re-read the connection), which keeps a parked unsaved draft. When the signal
 *  cannot be read, it reloads (fail closed). */
export function guardRestoredPages(win: Window): void {
  let hidden = accountEpoch(win);
  win.addEventListener("pagehide", () => { hidden = accountEpoch(win); });
  win.addEventListener("pageshow", event => {
    if (!(event as PageTransitionEvent).persisted) return;
    const now = accountEpoch(win);
    if (now === undefined || hidden === undefined || now !== hidden) win.location.reload();
  });
}

/** The account area's sign-out group; `show` follows whether this browser holds a session. */
export function mountSignOut(doc: Document, fetcher: typeof fetch = (...args) => fetch(...args)) {
  const group = doc.createElement("div");
  group.className = "live-signout"; group.setAttribute("role", "group"); group.setAttribute("aria-label", "로그아웃");
  const note = doc.createElement("p");
  note.textContent = "공용 컴퓨터라면 다 쓴 뒤 로그아웃하세요. 학교 연결과 저장된 자료는 그대로 남아요.";
  const status = doc.createElement("p"); status.setAttribute("role", "status");
  const row = doc.createElement("div"); row.className = "live-actions";
  const button = (label: string, scope: SignOutScope) => {
    const node = doc.createElement("button"); node.type = "button"; node.textContent = label; node.dataset.signOut = scope;
    node.addEventListener("click", () => void run(scope)); return node;
  };
  const buttons = [button("로그아웃", "this"), button("모든 기기에서 로그아웃", "all")];
  row.append(...buttons); group.append(note, row, status); group.hidden = true;
  // A document without a window (a detached or test document) has no history to guard and nothing to sign out of.
  if (doc.defaultView) guardRestoredPages(doc.defaultView);
  let busy = false;
  async function run(scope: SignOutScope) {
    const win = doc.defaultView;
    if (busy || !win) return;
    busy = true; for (const b of buttons) b.disabled = true;
    status.textContent = "로그아웃하고 있어요.";
    const result = await requestSignOut(fetcher, scope);
    if (result === "failed") {
      status.textContent = "로그아웃하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.";
      busy = false; for (const b of buttons) b.disabled = false; return;
    }
    forgetThisBrowser(win);
    if (result === "signed_out") { leaveSignedOut(win); return; }
    status.textContent = "이 브라우저의 로그인은 지웠어요. 서버가 세션 종료를 확인하지 못했어요.";
    const home = doc.createElement("button"); home.type = "button"; home.textContent = "처음 화면으로";
    home.addEventListener("click", () => leaveSignedOut(win));
    row.replaceChildren(home); home.focus();
  }
  return { el: group, show(hasSession: boolean) { if (!busy) group.hidden = !hasSession; } };
}
