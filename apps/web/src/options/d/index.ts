// Option D 「놀이터」 — trial D (bright playful studio) ported onto the core contract: a light Pretendard work
// surface where the streetwear energy sits in four places only (the DANC-axis hero with a lime sticker on the
// count, Heejoy stickies whose weight shows who wrote them, the lime agent eye, the dark agents room).
// Reads ctx.model only, changes state only through ctx.actions, and tears every global listener down on unmount.
import css from "./style.css";
import type { AppContext, OptionUI } from "../../core/types.js";
import { createApp, type AppD, type Owner } from "./app.js";
import { initBoard } from "./board.js";
import { initCalendar } from "./calendar.js";
import { initCourses } from "./courses.js";
import { $, setRoot } from "./kit.js";
import { initNotes } from "./notes.js";
import { initSettings } from "./settings.js";
import { initShell, shellHTML } from "./shell.js";
import { initToday } from "./today.js";

let current: { app: AppD; off: () => void } | null = null;

/** The morning drop plays once per tab session (keyed by date); ?drop=1 always, ?drop=0 or a review state never.
 *  The normal URL never plays it: the drop is the synthetic story's 07:30 collection (DP03.2).
 *  DP03.3: never while core's first-run stage is up (core sets html[data-lms-onb] before the option mounts). Checked
 *  before ?drop=1 and before the day's key is spent, so the drop still plays once on a later mount. */
function shouldDrop(ctx: AppContext): boolean {
  if (document.documentElement.dataset.lmsOnb) return false;
  if (ctx.model.source === "live") return false;
  const q = new URLSearchParams(location.search);
  if (q.get("drop") === "1") return true;
  if (q.get("drop") === "0" || q.has("state")) return false;
  try {
    const key = "lms-bot.v1.d.drop", today = new Date().toISOString().slice(0, 10);
    if (sessionStorage.getItem(key) === today) return false;
    sessionStorage.setItem(key, today);
    return true;
  } catch { return false; }
}

export const optionD: OptionUI = {
  id: "d", name: "놀이터", css,
  // D's own 연결 entries (sidebar account row, the agent panel's 연결 row, ⌘K) call ctx.ui.openConnections(); on the
  // normal URL that is the 설정 view, where the real account panel lives
  connectionsEntry: true,
  mount(root: HTMLElement, ctx: AppContext) {
    const app = createApp(ctx);
    setRoot(root);
    root.innerHTML = shellHTML(ctx.model.source === "live");
    const shell = initShell(app);
    app.views = { today: initToday(app), board: initBoard(app), notes: initNotes(app), calendar: initCalendar(app), courses: initCourses(app), settings: initSettings(app) };
    const offModel = ctx.subscribe((m, c) => {
      const origin: Owner | null = app.origin;
      try { shell.change(m, c); } catch (e) { console.error(e); }
      for (const [key, mod] of Object.entries(app.views)) {
        try { mod?.change(m, c, origin === key); } catch (e) { console.error(e); }
      }
    });
    const offRoute = ctx.onRoute(r => shell.show(r.view, r.sub, false));
    shell.paint();
    shell.show(ctx.route.view, ctx.route.sub, true);
    requestAnimationFrame(shell.moveInd);
    void document.fonts?.ready.then(() => shell.moveInd());
    if (ctx.route.view === "today" && shouldDrop(ctx)) app.life.timeout(() => app.today.drop(false), 80);
    current = { app, off: () => { offModel(); offRoute(); } };
  },
  unmount() {
    if (!current) return;
    const { app, off } = current;
    off();
    app.life.dispose();
    for (const el of [$("#d-app")]) el?.getAnimations({ subtree: true }).forEach(a => { try { a.cancel(); } catch { /* gone */ } });
    delete document.body.dataset.view;
    document.documentElement.classList.remove("dropping", "theme-vt", "vt-back");
    current = null;
  },
};
