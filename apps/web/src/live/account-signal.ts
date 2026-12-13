// DP04.19 cross-tab account signal. Tabs of one browser share the session cookie, so when one tab sees a different
// account (another student signed in, 연결 해제, the session ended) every other open tab is showing someone else's data.
// Each tab announces a fingerprint of the account it last read; a tab that hears a different one re-reads everything
// (source.refresh clears first, so nothing of the earlier account stays on screen). Same-origin only (BroadcastChannel,
// or a localStorage key where it is missing); the fingerprint is a hash, never the login id, a token or a tenant id.
import type { ConnectionRead } from "../student-connect.js";

export const ACCOUNT_CHANNEL = "lms-account";
export const ACCOUNT_STORAGE_KEY = "lms:account-signal";

/** What identifies the account a read speaks for, or null when the read says nothing about it (network failure). */
export function accountFingerprint(read: ConnectionRead): string | null {
  if (read.kind === "unavailable") return null;
  if (read.kind !== "view") return read.kind;
  return `${read.view.state}:${fnv1a(read.view.loginId ?? "")}`;
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}

export interface AccountSignal {
  /** Wraps the connection loader: every read that names an account is announced to the other tabs. */
  watch(load: () => Promise<ConnectionRead>): () => Promise<ConnectionRead>;
}

/** onOtherAccount runs when another tab read an account different from the one this tab last read. */
export function bindAccountSignal(win: Window, onOtherAccount: () => void): AccountSignal {
  let mine: string | null = null;
  const hear = (heard: unknown) => {
    if (typeof heard !== "string" || mine === null || heard === mine) return;
    mine = null; // this tab's own next read sets it again; until then a repeat of the same signal is not acted on twice
    onOtherAccount();
  };
  let channel: BroadcastChannel | null = null;
  const Channel = (win as Window & { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
  try { channel = typeof Channel === "function" ? new Channel(ACCOUNT_CHANNEL) : null; } catch { channel = null; }
  if (channel) channel.onmessage = event => hear(event.data);
  else win.addEventListener("storage", event => { if (event.key === ACCOUNT_STORAGE_KEY) hear(event.newValue?.split("|")[0]); });
  const announce = (fingerprint: string) => {
    if (channel) { channel.postMessage(fingerprint); return; }
    try { win.localStorage.setItem(ACCOUNT_STORAGE_KEY, `${fingerprint}|${Date.now()}`); } catch { /* storage blocked: tabs stay independent */ }
  };
  return {
    watch: load => async () => {
      const read = await load();
      const fingerprint = accountFingerprint(read);
      if (fingerprint !== null) {
        const changed = fingerprint !== mine;
        mine = fingerprint;
        if (changed) announce(fingerprint);
      }
      return read;
    },
  };
}
