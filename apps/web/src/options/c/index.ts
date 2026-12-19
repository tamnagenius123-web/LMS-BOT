// Option C 「크롬」 — trial C (Y2K chrome: silver panes, LCD numerals, pixel tags, one lime accent) ported onto the
// core contract. Reads ctx.model only, changes state only through ctx.actions, and tears every listener, timer
// and node it added down on unmount.
import css from "./style.css";
import type { AppContext, OptionUI } from "../../core/types.js";
import { createApp, type AppC } from "./app.js";
import { initBoard } from "./board.js";
import { initCalendar } from "./calendar.js";
import { initCourses } from "./courses.js";
import { installOverlayHistory, afterOverlayPops } from "../../core/back.js";
import { guardComposition } from "./ime.js";
import { closest, must, setRoot } from "./kit.js";
import { initNotes } from "./notes.js";
import { initOverlays } from "./overlays.js";
import { mountAccountRows } from "./account-rows.js";
import { initSettings } from "./settings.js";
import { initShell, shellHTML } from "./shell.js";
import { runStartGate } from "./start-gate.js";
import { initToday } from "./today.js";
import { initTodayLive } from "./today-live.js";
import { guardViews } from "./view-guard.js";

let current: { app: AppC; off: () => void; unguard: () => void; unhistory: () => void; root: HTMLElement } | null = null;

export const optionC: OptionUI = {
  id: "c", name: "크롬", css,
  // 연결 lives in c's own chrome (sidebar account row, ⌘J panel header, ⌘K), so core docks main's floating button away.
  connectionsEntry: true,
  mount(root: HTMLElement, ctx: AppContext) {
    const live = ctx.model.source === "live";
    // first, before any option C listener exists: composing keys (IME) never reach option C's handlers
    const unguard = guardComposition(window);
    const unhistory = installOverlayHistory(window); // overlays take history entries: Back closes the topmost (back.ts)
    root.innerHTML = shellHTML(live);
    setRoot(root);
    if (new URLSearchParams(location.search).get("full") === "1") document.documentElement.classList.add("full"); // full-page capture mode (trial ?full=1)
    const app = createApp(ctx, must("#c-toasts"));
    const overlays = initOverlays(app);
    const shell = initShell(app);
    // live 오늘 is its own module (the summary the real sources support, plus the account panel); preview keeps the story
    // DP04.20: a view that throws stays in its own section (view-guard.ts); the shell and the other views keep working
    app.views = guardViews({ today: () => live ? initTodayLive(app) : initToday(app), board: () => initBoard(app), notes: () => initNotes(app),
      calendar: () => initCalendar(app), courses: () => initCourses(app), settings: () => initSettings(app) }, () => ctx.model);

    // shared hooks: 연결 entries open main's Connections dialog (live: core goes to 설정, where the real account panel
    // is, so an open ⌘J panel steps aside); every 원문 line opens core's 원문 보기 with the span marked
    root.addEventListener("click", e => {
      if (closest(e, "[data-c-conn]")) {
        e.preventDefault();
        if (live && app.overlays.panel.isOpen()) app.overlays.panel.toggle(false);
        afterOverlayPops(() => ctx.ui.openConnections()); return;
      }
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
      // U74: a minute tick repaints only what follows the clock; dialogs, the sidebar and focus stay as they are
      const tick = c.scopes.length > 0 && c.scopes.every(s => s === "clock");
      if (tick) shell.paintClock(); else { shell.paint(); overlays.onChange(); }
      for (const v of Object.values(app.views)) { try { v.onChange(m, c); } catch (err) { console.error(err); } }
    });
    shell.paint();
    if (live) mountAccountRows(app); // the account panel's 내 시간표 rows wear c's state tags (account-rows.ts)
    shell.show(ctx.route.view, ctx.route.sub, true);
    requestAnimationFrame(shell.moveInd);
    // Google account → own AI key → model plan; finished, the school account (4th step) opens in 설정's account panel
    if (live) void runStartGate(document).then(how => { if (how === "done" && current?.app === app) afterOverlayPops(() => ctx.ui.openConnections()); });
    current = { app, off, unguard, unhistory, root };
  },
  unmount() {
    if (!current) return;
    const { app, off, unguard, unhistory, root } = current;
    off(); unguard(); unhistory();
    for (const v of Object.values(app.views)) { try { v.dispose?.(); } catch (err) { console.error(err); } }
    app.life.dispose(); // parks the account panel before the option's nodes go (core parked it already on a switch)
    root.getAnimations({ subtree: true }).forEach(a => { try { a.cancel(); } catch { /* gone */ } });
    document.querySelector(".c-gate")?.remove();
    document.documentElement.classList.remove("full", "c-vt-theme");
    document.title = "LMS-BOT";
    root.replaceChildren();
    current = null;
  },
};
