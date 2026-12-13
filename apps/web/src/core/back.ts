// DP04.26 · overlays and the browser's Back/Forward, shared by every option and by core's own dialogs. Views are hash
// entries (core go()); an overlay that covers the page takes one history entry of its own: same URL, no hashchange,
// marked in history.state (core reads no history.state, and its replaceState calls keep the mark). So:
// - Back closes the topmost overlay, keeping the view; the overlay's own close returns focus to its opener.
// - An overlay closed from its UI (Esc, scrim, a control) pops its entry, so no dead Back step is left behind. Work
//   that navigates afterwards runs once that pop has landed (`then`, afterOverlayPops); otherwise the pending Back
//   would undo the navigation.
// - Forward onto a dismissed overlay's entry steps straight back: a closed overlay is never reopened with stale content.
// - After a reload the overlay is gone, so its entry is stepped over the same way.
// Usage: installOverlayHistory(window) once while the UI is mounted; an overlay calls overlayOpened(closeWithoutHistory)
// when it opens and overlayClosed(id, then?) when its own UI closes it. Used today by option C (palette, agent sheet,
// hand-off sheet, event popover, 수집함 sheet).
const KEY = "cOverlay";
interface Entry { id: number; close: () => void }
const stack: Entry[] = [];
let seq = 0, pops = 0, installed = 0;
const after: (() => void)[] = [];
const stateId = (s: unknown): number => {
  const v = typeof s === "object" && s !== null ? (s as Record<string, unknown>)[KEY] : undefined;
  return typeof v === "number" ? v : 0;
};

function onPop(e: PopStateEvent) {
  if (pops > 0) { pops--; if (!pops) for (const fn of after.splice(0)) fn(); return; }
  const at = stateId(e.state);
  // Back: every overlay opened after the entry we landed on closes, topmost first
  while (stack.length && stack[stack.length - 1]!.id > at) stack.pop()!.close();
  // Forward (or a reload's leftover) onto an overlay that is no longer open: step back over it
  if (at && !stack.some(x => x.id === at)) { pops++; history.back(); }
}

/** Starts listening; returns the remover. Called once when option C mounts. */
export function installOverlayHistory(target: Window): () => void {
  target.addEventListener("popstate", onPop);
  installed++;
  // a reload keeps history.state but not the overlay: leave the leftover entry
  if (stateId(history.state)) { pops++; history.back(); }
  return () => { target.removeEventListener("popstate", onPop); installed = Math.max(0, installed - 1); stack.length = 0; pops = 0; after.length = 0; };
}

/** An overlay opened: takes a history entry. `close` closes it without touching history (Back already did). Without
 *  installOverlayHistory (an option that does not take part) nothing is pushed and the id is 0. */
export function overlayOpened(close: () => void): number {
  if (!installed) return 0;
  const id = ++seq;
  history.pushState({ ...(typeof history.state === "object" && history.state ? history.state : {}), [KEY]: id }, "");
  stack.push({ id, close });
  return id;
}

/** The overlay `id` was closed from its own UI: its entry is popped, then `then` runs (e.g. a navigation). */
export function overlayClosed(id: number, then?: () => void): void {
  const i = stack.findIndex(x => x.id === id);
  if (i < 0) { then?.(); return; }
  stack.splice(i, 1);
  if (stateId(history.state) !== id) { then?.(); return; } // not the current entry (already stepped away): nothing to pop
  if (then) after.push(then);
  pops++; history.back();
}

/** U117: how many overlays hold history entries now (open ones plus pops still landing). A view that must correct its
 *  own address waits for 0: changing the URL under an open overlay would close it and rewrite the overlay's entry. */
export const overlayDepth = (): number => stack.length + pops;

/** Runs `fn` once every pending pop has landed (at once when none is pending). */
export function afterOverlayPops(fn: () => void): void { if (pops) after.push(fn); else fn(); }

/** DP04.17: a core <dialog> takes part. `opened()` right after showModal(): the entry is pushed once any pending pop
 *  has landed (a dialog opened by closing another). Esc, the scrim or a close button pop it again through the
 *  dialog's close event; `close(then)` closes from code and runs `then` (a navigation) after the pop has landed. */
export function dialogHistory(d: HTMLDialogElement): { opened(): void; close(then?: () => void): void } {
  let id = 0, quiet = false;
  d.addEventListener("close", () => {
    const was = id; id = 0;
    if (quiet) { quiet = false; return; }
    if (was) overlayClosed(was);
  });
  return {
    opened: () => afterOverlayPops(() => {
      if (d.open && !id) id = overlayOpened(() => { quiet = true; id = 0; d.close(); });
    }),
    close(then) {
      const was = id; id = 0;
      if (d.open) { quiet = true; d.close(); }
      if (was) overlayClosed(was, then); else then?.();
    },
  };
}
