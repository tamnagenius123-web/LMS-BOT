// Option C 「크롬」 — trial C (Y2K chrome: silver panes, LCD numerals, pixel tags, one lime accent) ported onto the
// core contract. Reads ctx.model only, changes state only through ctx.actions, and tears every listener, timer
// and node it added down on unmount.
import css from "./style.css";
import type { AppContext, OptionUI } from "../../core/types.js";
import { createApp, type AppC } from "./app.js";
import { initBoard } from "./board.js";
import { initCalendar } from "./calendar.js";
import { initCourses } from "./courses.js";
import { closest, must, setRoot } from "./kit.js";
import { initNotes } from "./notes.js";
import { initOverlays } from "./overlays.js";
import { initShell, shellHTML } from "./shell.js";
import { initToday } from "./today.js";

let current: { app: AppC; off: () => void; root: HTMLElement } | null = null;

export const optionC: OptionUI = {
  id: "c", name: "크롬", css,
  // 연결 lives in c's own chrome (sidebar account row, ⌘J panel header, ⌘K), so core docks main's floating button away.
  connectionsEntry: true,
  mount(root: HTMLElement, ctx: AppContext) {
    root.innerHTML = shellHTML();
    setRoot(root);
    if (new URLSearchParams(location.search).get("full") === "1") document.documentElement.classList.add("full"); // full-page capture mode (trial ?full=1)
    const app = createApp(ctx, must("#c-toasts"));
    const overlays = initOverlays(app);
    const shell = initShell(app);
    app.views = { today: initToday(app), board: initBoard(app), notes: initNotes(app), calendar: initCalendar(app), courses: initCourses(app) };

    // shared hooks: 연결 entries open main's Connections dialog; every 원문 line opens core's 원문 보기 with the span marked
    root.addEventListener("click", e => {
      if (closest(e, "[data-c-conn]")) { e.preventDefault(); ctx.ui.openConnections(); return; }
      const src = closest(e, "[data-src]");
      if (src) { e.preventDefault(); ctx.actions.openSource({ sourceId: src.dataset.src ?? "" }); return; }
      const ms = closest(e, "[data-mat-src]");
      if (ms) {
        e.preventDefault();
        const s = ms.dataset.s ? Number(ms.dataset.s) : undefined, en = ms.dataset.e ? Number(ms.dataset.e) : undefined;
        ctx.actions.openSource(s !== undefined && en !== undefined ? { materialId: ms.dataset.matSrc ?? "", start: s, end: en } : { materialId: ms.dataset.matSrc ?? "" });
        return;
      }
      const mo = closest(e, "[data-mat-open]"); if (mo) { ctx.actions.materials.open(mo.dataset.matOpen ?? ""); return; }
      if (closest(e, "[data-mat-add]")) { ctx.actions.materials.openAdd(); return; }
      if (closest(e, "[data-mat-lib]")) ctx.actions.materials.open("");
    });

    const off = ctx.subscribe((m, c) => {
      shell.paint();
      overlays.onChange();
      for (const v of Object.values(app.views)) { try { v.onChange(m, c); } catch (err) { console.error(err); } }
    });
    shell.paint();
    shell.show(ctx.route.view, ctx.route.sub, true);
    requestAnimationFrame(shell.moveInd);
    current = { app, off, root };
  },
  unmount() {
    if (!current) return;
    const { app, off, root } = current;
    off();
    for (const v of Object.values(app.views)) { try { v.dispose?.(); } catch (err) { console.error(err); } }
    app.life.dispose();
    root.getAnimations({ subtree: true }).forEach(a => { try { a.cancel(); } catch { /* gone */ } });
    document.documentElement.classList.remove("full", "c-vt-theme");
    document.title = "LMS-BOT";
    root.replaceChildren();
    current = null;
  },
};
