// Option A's internal wiring: one object the view modules share. Data comes only from ctx.model and
// changes go only through ctx.actions; `act()` tags a change with the module that made it, so that module
// can skip re-rendering what it already animated.
import type { AppContext, Change, CourseView, NotePageView, Source, Target, ViewId, ViewModel } from "../../core/types.js";
import { esc, icon, Life, toast } from "./kit.js";

export type Owner = "today" | "board" | "notes" | "calendar" | "gantt" | "shell";
export interface ViewModule { onShow(sub: string | null): void; onChange(m: ViewModel, c: Change): void; dispose?(): void }

export interface AppA {
  ctx: AppContext;
  life: Life;
  view: ViewId | null;
  origin: Owner | null;
  m(): ViewModel;
  course(id: string): CourseView;
  source(id: string): Source;
  page(id: string): NotePageView | undefined;
  /** Run an action and mark who made it (listeners from that module skip their redraw). */
  act<T>(owner: Owner, fn: () => T): T;
  go(target: string): void;
  follow(target: Target, origin?: HTMLElement | null): void;
  logs: { time: string; text: string }[];
  log(text: string): void;
  // filled in by the modules
  today: { openTakeover(origin: HTMLElement | null): void; morningDrop(): void; toggleFleet(on?: boolean): void } & ViewModule;
  board: { arrange(): Promise<void>; quizDrop(): Promise<void> } & ViewModule;
  notes: ViewModule;
  calendar: ViewModule;
  courses: ViewModule;
  gantt: { mount(host: HTMLElement, opt: { title: string }): void; sync(full: boolean): void; unmount(host: HTMLElement): void };
  shell: { openCmd(prefill?: string, origin?: HTMLElement | null, viaKey?: boolean): void; openPanel(on?: boolean): void };
  /** The one mascot: `place()` moves it to the slot this screen uses (views call it after re-rendering a slot). */
  mascot: { place(): void };
}

export function createApp(ctx: AppContext): AppA {
  const app = {
    ctx, life: new Life(), view: null, origin: null, logs: [],
    m: () => ctx.model,
    course(id: string) { const c = ctx.model.courses.find(x => x.id === id); if (!c) throw new Error("course " + id); return c; },
    source(id: string) { const s = ctx.model.sources[id]; if (!s) throw new Error("source " + id); return s; },
    page: (id: string) => ctx.model.notes.pages[id],
    act<T>(owner: Owner, fn: () => T): T {
      const prev = app.origin; app.origin = owner;
      try { return fn(); } finally { app.origin = prev; }
    },
    go(target: string) {
      const [v, sub] = target.split(":");
      ctx.go((["today", "board", "notes", "calendar", "courses"].includes(v ?? "") ? v : "today") as ViewId, sub ?? null);
    },
    follow(t: Target, origin: HTMLElement | null = null) {
      if (t.kind === "view") app.go(t.view + (t.sub ? ":" + t.sub : ""));
      else if (t.kind === "handoff") app.today.openTakeover(origin);
      else toast(`${icon("link")}${esc(t.label)}`);
    },
    log(text: string) { app.logs.unshift({ time: ctx.model.clock.time, text }); },
  } as unknown as AppA;
  return app;
}
