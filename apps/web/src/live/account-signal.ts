// DP04.19 cross-tab account signal. Tabs of one browser share the session cookie, so when one tab reads a different
// account (another student signed in, 연결 해제, the session ended) every other open tab is showing someone else's data.
// A tab whose read names an account other than the one it last read announces an opaque epoch on a same-origin
// BroadcastChannel (a localStorage key where it is missing). The message carries no student identifier, token or
// tenant id, nothing but a counter. A tab that hears it, or regains focus (a change made in another browser), reads the
// connection quietly and compares it with its own last read locally; only a different account makes it call
// onOtherAccount, which drops everything before reading again (source.refresh), so no frame shows the other account.
import type { ConnectionRead } from "../student-connect.js";

export const ACCOUNT_CHANNEL = "lms-account";
export const ACCOUNT_STORAGE_KEY = "lms:account-epoch";
/** The event every part of the page hears when the account under it changed (DP04.19: unsent input is dropped). */
export const ACCOUNT_CHANGED_EVENT = "lms-account-changed";

/** What identifies the account a read speaks for, kept in this tab only; null when the read says nothing about it. */
export function accountFingerprint(read: ConnectionRead): string | null {
  if (read.kind === "unavailable") return null;
  if (read.kind !== "view") return read.kind;
  return `${read.view.state}:${read.view.loginId ?? ""}`;
}

export interface AccountSignal {
  /** Wraps the connection loader: a read that names a different account than this tab's last one is announced. */
  watch(load: () => Promise<ConnectionRead>): () => Promise<ConnectionRead>;
}

/** `check` reads the connection without touching the screen; `onOtherAccount` runs when it names a different account. */
export function bindAccountSignal(win: Window, check: () => Promise<ConnectionRead>, onOtherAccount: () => void): AccountSignal {
  let mine: string | null = null, epoch = 0, checking: Promise<void> | null = null;
  const recheck = () => {
    if (mine === null || checking) return;
    checking = check().then(read => {
      const now = accountFingerprint(read);
      if (now !== null && mine !== null && now !== mine) { mine = null; onOtherAccount(); }
    }, () => undefined).finally(() => { checking = null; });
  };
  let channel: BroadcastChannel | null = null;
  const Channel = (win as Window & { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
  try { channel = typeof Channel === "function" ? new Channel(ACCOUNT_CHANNEL) : null; } catch { channel = null; }
  if (channel) channel.onmessage = () => recheck();
  else win.addEventListener("storage", event => { if (event.key === ACCOUNT_STORAGE_KEY) recheck(); });
  win.addEventListener("focus", () => recheck());
  const announce = () => {
    epoch++;
    if (channel) { channel.postMessage(epoch); return; }
    try { win.localStorage.setItem(ACCOUNT_STORAGE_KEY, `${epoch}.${Math.random().toString(36).slice(2)}`); } catch { /* storage blocked: tabs stay independent */ }
  };
  return {
    watch: load => async () => {
      const read = await load();
      const fingerprint = accountFingerprint(read);
      if (fingerprint !== null && fingerprint !== mine) { mine = fingerprint; announce(); }
      return read;
    },
  };
}
