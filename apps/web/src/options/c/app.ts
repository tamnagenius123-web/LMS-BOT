// Option C 「크롬」 — the per-mount app object every view module shares. It wraps the core AppContext
// (read the model, change state through ctx.actions only) with the trial's shell services: toasts, the
// lifecycle that tears global listeners down on unmount, and handles to the overlays.
import type { AppContext, Change, ViewId, ViewModel } from "../../core/types.js";
import { createToaster, Life, type Toaster } from "./kit.js";

export interface ViewMod {
  /** Called when the view becomes visible (first = the first show since mount). */
  show(sub: string | null, first: boolean): void;
  /** Called when the student leaves the view (a view that holds the account panel parks it here). */
  hide?(): void;
  onChange(m: ViewModel, c: Change): void;
  dispose?(): void;
}
/** The one account panel (ctx.ui.accountSlot): settings always shows it, live 오늘 too. Each holder is a persistent
 *  element that no innerHTML ever replaces, so the panel is moved (never re-mounted) and keeps its focus and input. */
export interface AccountPortal {
  /** Moves the panel into `el` (a no-op when it already holds it there). */
  show(el: HTMLElement): void;
  /** Parks it back outside the option (a no-op unless `el` is given and holds it, or no element is given). */
  hide(el?: HTMLElement): void;
}
export interface Overlays {
  cmdk: { open(o?: { from?: HTMLElement | null; q?: string }): void; close(): void; isOpen(): boolean };
  panel: { toggle(force?: boolean, mode?: "agent" | "conn"): void; isOpen(): boolean; refresh(): void };
  takeover: { open(): void; close(paused: boolean): void; isOpen(): boolean; sync(): void };
}
export interface AppC {
  ctx: AppContext;
  life: Life;
  toaster: Toaster;
  toast: Toaster["toast"];
  /** The visible view; set by the shell. */
  view: ViewId;
  /** Ephemeral UI log lines shown above the model's activity in the ⌘J panel (not persisted). */
  logs: { time: string; text: string }[];
  m(): ViewModel;
  log(text: string): void;
  views: Partial<Record<ViewId, ViewMod>>;
  overlays: Overlays;
  /** Commands the board registers for ⌘K and the selection bar. */
  cmds: Partial<Record<"addSticky" | "tidy", () => void>>;
  account: AccountPortal;
  /** model.source === "live": the normal URL over the student's real data (fixed for the page's life). */
  live(): boolean;
}

function createPortal(ctx: AppContext): AccountPortal {
  let park: (() => void) | null = null, holder: HTMLElement | null = null;
  return {
    show(el) {
      // core may have parked it meanwhile (an option switch, a slot that left the page): then slot it again
      if (holder === el && park && el.querySelector(":scope > .lms-account:not([hidden])")) return;
      park?.();
      park = ctx.ui.accountSlot(el); holder = el;
    },
    hide(el) {
      if (el && el !== holder) return;
      park?.(); park = null; holder = null;
    },
  };
}

export function createApp(ctx: AppContext, toastHost: HTMLElement): AppC {
  const life = new Life();
  const toaster = createToaster(toastHost, life);
  const account = createPortal(ctx);
  life.add(() => account.hide());
  const app: AppC = {
    ctx, life, toaster, toast: toaster.toast, view: ctx.route.view, logs: [], views: {}, cmds: {}, account,
    live: () => ctx.model.source === "live",
    m: () => ctx.model,
    log(text) { app.logs.unshift({ time: ctx.model.clock.time, text }); app.logs.splice(12); if (app.overlays.panel.isOpen()) app.overlays.panel.refresh(); },
    overlays: {
      cmdk: { open() { /* set by overlays.ts */ }, close() { /* set by overlays.ts */ }, isOpen: () => false },
      panel: { toggle() { /* set by overlays.ts */ }, isOpen: () => false, refresh() { /* set by overlays.ts */ } },
      takeover: { open() { /* set by overlays.ts */ }, close() { /* set by overlays.ts */ }, isOpen: () => false, sync() { /* set by overlays.ts */ } },
    },
  };
  return app;
}
