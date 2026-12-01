// Option A 「드롭」 — trial A (streetwear drop) ported onto the core contract: a calm SaaS work surface with
// one daily loud moment (the morning drop), sticker tags and handwritten stickies. Reads ctx.model only,
// changes state only through ctx.actions, and tears every global listener down on unmount.
import css from "./style.css";
import type { AppContext, OptionUI } from "../../core/types.js";
import { createApp, type AppA } from "./app.js";
import { initBoard } from "./board.js";
import { initCalendar } from "./calendar.js";
import { initGantt } from "./gantt.js";
import { setRoot } from "./kit.js";
import { initNotes } from "./notes.js";
import { initSettings } from "./settings.js";
import { initShell, shellHTML } from "./shell.js";
import { initToday } from "./today.js";

let current: { app: AppA; off: () => void } | null = null;

function shouldDrop(): boolean {
  // DP03.3: no curtain while core's first-run stage is up (core sets this before the option mounts); checked before
  // drop=1 and before the day's key is spent, so the drop still plays once the stage has closed
  if (document.documentElement.dataset.lmsOnb) return false;
  const q = new URLSearchParams(location.search);
  if (q.get("drop") === "1") return true;
  if (q.get("drop") === "0" || q.has("state")) return false;
  // Once per tab session (keyed by date, so a tab left open replays it the next day); a blocked sessionStorage skips the drop.
  try {
    const key = "lms-bot.v1.a.drop", today = new Date().toISOString().slice(0, 10);
    if (sessionStorage.getItem(key) === today) return false;
    sessionStorage.setItem(key, today);
    return true;
  } catch { return false; }
}

export const optionA: OptionUI = {
  id: "a", name: "드롭", css,
  // 연결 lives in this option's own chrome (sidebar account, agent panel, 과목 header, ⌘K), so core hides its floating button.
  connectionsEntry: true,
  mount(root: HTMLElement, ctx: AppContext) {
    const app = createApp(ctx);
    const wrap = document.createElement("div"); wrap.id = "app-a";
    root.append(wrap); setRoot(wrap);
    wrap.innerHTML = shellHTML(app);
    initGantt(app);
    const shell = initShell(app);
    initToday(app); initBoard(app); initNotes(app); initCalendar(app); initSettings(app);
    const offModel = ctx.subscribe((m, c) => {
      shell.onChange();
      if (c.scopes.includes("plan") && app.origin !== "gantt") app.gantt.sync(true);
      for (const mod of [app.today, app.board, app.notes, app.calendar, app.courses, app.settings]) {
        try { mod.onChange(m, c); } catch (e) { console.error(e); }
      }
    });
    shell.paintChrome();
    shell.show(ctx.route.view, ctx.route.sub, true);
    requestAnimationFrame(shell.moveInd);
    if (ctx.route.view === "today" && shouldDrop()) app.life.timeout(() => app.today.morningDrop(), 60);
    current = { app, off: offModel };
  },
  unmount() {
    if (!current) return;
    const { app, off } = current;
    off();
    app.account.release();
    app.today.dispose?.();
    app.life.dispose();
    document.getAnimations().forEach(a => { try { a.cancel(); } catch { /* gone */ } });
    current = null;
  },
};
