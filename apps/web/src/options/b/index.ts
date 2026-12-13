// Option B 「스튜디오」 — trial B (dark graphite studio, one lime) ported onto the core contract. Reads ctx.model
// only, changes state only through ctx.actions, and on unmount removes every listener, timer, frame, animation
// and document-level attribute it added (Life). Morning drop: ?drop=1, or once per tab per day (sessionStorage).
import css from "./style.css";
import type { AppContext, OptionUI } from "../../core/types.js";
import { createApp, isLive, type AppB } from "./app.js";
import { initBoard } from "./board.js";
import { initCalendar } from "./calendar.js";
import { initCourses } from "./courses.js";
import { Life, setKit } from "./kit.js";
import { initNotes } from "./notes.js";
import { initSettings } from "./settings.js";
import { initShell, shellHTML } from "./shell.js";
import { initToday } from "./today.js";

let current: { app: AppB; wrap: HTMLElement } | null = null;

function shouldDrop(): boolean {
  // DP03.3: no curtain while core's first-run stage is up (core sets this before the option mounts); checked before
  // drop=1 and before the day's key is spent, so the drop still plays once the stage has closed
  if (document.documentElement.dataset.lmsOnb) return false;
  if (document.documentElement.dataset.source === "live") return false; // the drop replays the synthetic run's reveal
  const q = new URLSearchParams(location.search);
  if (q.get("drop") === "1") return true;
  if (q.get("drop") === "0" || q.has("state")) return false;
  try {
    const key = "lms-bot.v1.b.drop", today = new Date().toISOString().slice(0, 10);
    if (sessionStorage.getItem(key) === today) return false;
    sessionStorage.setItem(key, today);
    return true;
  } catch { return false; }
}

export const optionB: OptionUI = {
  id: "b", name: "스튜디오", css,
  // the sidebar account row, the agent panel and ⌘K each open core's 연결 dialog, so the floating button is hidden
  connectionsEntry: true,
  mount(root: HTMLElement, ctx: AppContext) {
    const life = new Life(), wrap = document.createElement("div");
    wrap.className = "b-root"; root.append(wrap);
    setKit(wrap, life);
    wrap.innerHTML = shellHTML(isLive(ctx.model));
    const app = createApp(ctx, wrap, life);
    const shell = initShell(app);
    const today = initToday(app);
    app.mods = { today, board: initBoard(app), notes: initNotes(app), calendar: initCalendar(app), courses: initCourses(app), settings: initSettings(app) };
    life.add(ctx.subscribe((m, c) => {
      shell.paint();
      for (const mod of Object.values(app.mods)) { try { mod.onChange(m, c); } catch (e) { console.error(e); } }
    }));
    shell.paint();
    app.view = ctx.route.view;
    shell.show(ctx.route.view, ctx.route.sub, true);
    life.frame(() => shell.moveNavInd());
    document.fonts?.ready.then(() => { if (life.alive) shell.moveNavInd(); }, () => undefined);
    if (ctx.route.view === "today") {
      if (ctx.model.review === "auth") life.timeout(() => today.handoffEntrance(), 40);
      else if (shouldDrop()) life.timeout(() => today.morningDrop(), 40);
    }
    current = { app, wrap };
  },
  unmount() {
    if (!current) return;
    const { app, wrap } = current;
    for (const mod of Object.values(app.mods)) { try { mod.dispose?.(); } catch { /* already gone */ } }
    app.account.release(); // core parks it before a switch too; this keeps unmount self-contained
    wrap.getAnimations({ subtree: true }).forEach(a => { try { a.cancel(); } catch { /* gone */ } });
    app.life.dispose();
    delete document.documentElement.dataset.view;
    wrap.remove();
    current = null;
  },
};
