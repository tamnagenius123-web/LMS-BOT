// Option D's internal wiring: one object the view modules share. Data comes only from ctx.model and changes
// go only through ctx.actions. `act()` tags a change with the module that made it, so that module can skip
// re-rendering what it already animated (the student's own edit never repaints under the cursor).
import type { AppContext, Change, CourseView, NotePageView, Source, ViewId, ViewModel } from "../../core/types.js";
import { Life } from "./kit.js";

export type Owner = "today" | "board" | "notes" | "calendar" | "courses" | "settings" | "shell";
export interface ViewMod {
  /** First time the view is shown: build its DOM inside `host`. */
  mount(host: HTMLElement): void;
  /** Every time the route lands on this view (also sub-route changes). */
  show(sub: string | null, first: boolean): void;
  change(m: ViewModel, c: Change, mine: boolean): void;
  hide?(): void;
}

export interface AppD {
  ctx: AppContext;
  life: Life;
  view: ViewId | null;
  sub: string | null;
  origin: Owner | null;
  m(): ViewModel;
  /** The normal URL over the student's real data (DP03.2): every synthetic constant stays out of the screen. */
  live(): boolean;
  /** Never throws: an unknown id is the preview's first course (as before), and in live, or with no courses at all,
   *  a neutral '과목 모름' that names no real course. */
  course(id: string): CourseView;
  source(id: string): Source | undefined;
  page(id: string): NotePageView | undefined;
  /** Run an action and mark who made it, so that module's listener knows the change is its own. */
  act<T>(owner: Owner, fn: () => T): T;
  go(view: ViewId, sub?: string | null): void;
  // filled in by the shell and the views
  think(label: string, working: boolean): void;
  openSource(sourceId: string, span?: { start: number; end: number }): void;
  openTakeover(): void;
  openCmd(origin: HTMLElement | null, viaKey: boolean): void;
  togglePanel(force?: boolean): void;
  /** Puts the one mascot in the slot the current screen has (오늘's hero row or the top bar), following ctx.model.mascot. */
  placeMascot(): void;
  views: Partial<Record<ViewId, ViewMod>>;
  today: { resume(): void; drop(force: boolean): void; toggleRoom(): void };
  board: { agent(kind: "board-arrange" | "board-quiz"): void };
  notes: { ai(kind: "note-summary" | "note-continue" | "note-quiz"): void };
}

/** A course id as a route sub: real ids ('2026-2:CSE2010:01') carry ':' which core's router splits on, so the hash
 *  holds it percent-encoded and the courses view decodes it (story ids such as 'ec' are unchanged). */
export const courseSub = (id: string) => encodeURIComponent(id);
export function courseFromSub(sub: string | null): string | null {
  if (!sub) return null;
  try { return decodeURIComponent(sub); } catch { return sub; }
}

/** A course the screen cannot name: no swatch colour of its own, no schedule, nothing counted. */
function unknownCourse(id: string): CourseView {
  return { id, name: "과목 모름", swatch: "lemon", glyph: "·", schedule: "", room: "", status: "queued", statusWord: "모름", tone: "queue",
    newCount: null, stages: ["none", "none", "none", "none"], caption: "과목 정보 모름", collectedAt: "", resumedAt: null, next: "", due: "", cost: "$—", meetings: [] };
}

export function createApp(ctx: AppContext): AppD {
  const noop = () => undefined;
  const app: AppD = {
    ctx, life: new Life(), view: null, sub: null, origin: null,
    m: () => ctx.model,
    live: () => ctx.model.source === "live",
    course(id) {
      const vm = ctx.model;
      return vm.courses.find(x => x.id === id) ?? (vm.source === "preview" ? vm.courses[0] : undefined) ?? unknownCourse(id);
    },
    source: id => ctx.model.sources[id],
    page: id => ctx.model.notes.pages[id],
    act(owner, fn) {
      const prev = app.origin; app.origin = owner;
      try { return fn(); } finally { app.origin = prev; }
    },
    go: (view, sub = null) => ctx.go(view, sub),
    think: noop, openSource: sourceId => ctx.actions.openSource({ sourceId }), openTakeover: noop, openCmd: noop, togglePanel: noop, placeMascot: noop,
    views: {},
    today: { resume: noop, drop: noop, toggleRoom: noop },
    board: { agent: noop },
    notes: { ai: noop },
  };
  return app;
}
