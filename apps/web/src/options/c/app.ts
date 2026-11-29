// Option C 「크롬」 — the per-mount app object every view module shares. It wraps the core AppContext
// (read the model, change state through ctx.actions only) with the trial's shell services: toasts, the
// lifecycle that tears global listeners down on unmount, and handles to the overlays.
import type { AppContext, Change, ViewId, ViewModel } from "../../core/types.js";
import { createToaster, Life, type Toaster } from "./kit.js";

export interface ViewMod {
  /** Called when the view becomes visible (first = the first show since mount). */
  show(sub: string | null, first: boolean): void;
  onChange(m: ViewModel, c: Change): void;
  dispose?(): void;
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
}

export function createApp(ctx: AppContext, toastHost: HTMLElement): AppC {
  const life = new Life();
  const toaster = createToaster(toastHost, life);
  const app: AppC = {
    ctx, life, toaster, toast: toaster.toast, view: ctx.route.view, logs: [], views: {}, cmds: {},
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
