// Option A's internal wiring: one object the view modules share. Data comes only from ctx.model and
// changes go only through ctx.actions; `act()` tags a change with the module that made it, so that module
// can skip re-rendering what it already animated.
import type { AppContext, Area, Change, CourseView, NotePageView, Source, Target, ViewId, ViewModel } from "../../core/types.js";
import { esc, icon, Life, toast } from "./kit.js";

export type Owner = "today" | "board" | "notes" | "calendar" | "gantt" | "shell";
export interface ViewModule { onShow(sub: string | null): void; onChange(m: ViewModel, c: Change): void; dispose?(): void }

export interface AppA {
  ctx: AppContext;
  life: Life;
  view: ViewId | null;
  origin: Owner | null;
  m(): ViewModel;
  /** The normal URL (DP03.2): real data only; every area without a real source draws `reason(area)` instead. */
  live(): boolean;
  /** The area's availability reason when it is not plain 'ok' with nothing to add ('' otherwise). */
  reason(area: Area): string;
  /** Never throws: an id the model does not know (an old board card, an empty timetable) gets a neutral '모름' course. */
  course(id: string): CourseView;
  /** Never throws: an unknown id gets an empty source that says the original is not here. */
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
  settings: ViewModule;
  /** The one account panel (ctx.ui.accountSlot): `claim` moves it into `el`, `release` parks it (settings, live 오늘). */
  account: { claim(el: HTMLElement): void; release(): void };
  gantt: { mount(host: HTMLElement, opt: { title: string }): void; sync(full: boolean): void; unmount(host: HTMLElement): void };
  shell: { openCmd(prefill?: string, origin?: HTMLElement | null, viaKey?: boolean): void; openPanel(on?: boolean): void };
  /** The one mascot: `place()` moves it to the slot this screen uses (views call it after re-rendering a slot). */
  mascot: { place(): void };
}

const VIEWS: readonly ViewId[] = ["today", "board", "notes", "calendar", "courses", "settings"];

/** Stand-ins for ids the model does not carry: they say 모름 and never borrow another course's or source's data. */
function unknownCourse(id: string): CourseView {
  return { id, name: "과목 정보 없음", swatch: "sky", glyph: "·", schedule: "", room: "", status: "queued", statusWord: "모름", tone: "queue",
    newCount: null, stages: ["none", "none", "none", "none"], caption: "과목 정보 없음 · 모름", detail: "과목 정보 없음", collectedAt: "", resumedAt: null,
    next: "", due: "", cost: "$—", meetings: [] };
}
function unknownSource(id: string): Source {
  return { id, kind: "notice", courseId: null, title: "원문 없음", label: "원문을 찾을 수 없어요", chip: "원문 없음", body: "", highlight: null, timecode: null, note: null };
}

export function createApp(ctx: AppContext): AppA {
  let park: (() => void) | null = null, holder: HTMLElement | null = null;
  const app = {
    ctx, life: new Life(), view: null, origin: null, logs: [],
    m: () => ctx.model,
    live: () => ctx.model.source === "live",
    reason(area: Area) { const a = ctx.model.availability[area]; return a.state === "ok" && !a.reason ? "" : a.reason; },
    course(id: string) { return ctx.model.courses.find(x => x.id === id) ?? unknownCourse(id); },
    source(id: string) { return ctx.model.sources[id] ?? unknownSource(id); },
    page: (id: string) => ctx.model.notes.pages[id],
    act<T>(owner: Owner, fn: () => T): T {
      const prev = app.origin; app.origin = owner;
      try { return fn(); } finally { app.origin = prev; }
    },
    go(target: string) {
      const [v, sub] = target.split(":");
      ctx.go((VIEWS.includes(v as ViewId) ? v : "today") as ViewId, sub || null);
    },
    follow(t: Target, origin: HTMLElement | null = null) {
      if (t.kind === "view") app.go(t.view + (t.sub ? ":" + t.sub : ""));
      else if (t.kind === "handoff") app.today.openTakeover(origin);
      else if (t.kind === "connect") ctx.ui.openConnect(origin ?? undefined);
      else toast(`${icon("link")}${esc(t.label)}`);
    },
    log(text: string) { app.logs.unshift({ time: ctx.model.clock.time, text }); },
    account: {
      // Only the latest slot holds the panel (core makes an older park a no-op); never re-claim the slot it is already in.
      claim(el: HTMLElement) {
        if (holder === el && park && el.querySelector(":scope > .lms-account:not([hidden])")) return;
        park?.(); holder = el; park = ctx.ui.accountSlot(el);
      },
      release() { park?.(); park = null; holder = null; },
    },
  } as unknown as AppA;
  return app;
}
