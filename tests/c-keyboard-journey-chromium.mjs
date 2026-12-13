// DP04.12: option C's keyboard-only and screen-reader journey over the built student app (run after
// `node apps/web/build.mjs`; local Chromium, not in CI):
//   node --import tsx tests/c-keyboard-journey-chromium.mjs
// Preview (the synthetic story) and live (scripts/check-scenarios.mjs 'full': every student endpoint answers with
// clearly-test data) at 1440 and 390 in light, plus 1440 dark (?theme=dark) and 1440 prefers-reduced-motion.
// Every view (오늘 · 보드 · 노트 · 캘린더 · 과목 · 설정) is walked with Tab alone:
//   reach      every stop is on screen, never inside [inert] or [aria-hidden=true]; the walk leaves the page (no trap)
//   ring       every stop shows a focus ring (outline or box-shadow)
//   names      Playwright's ARIA snapshot has no unnamed control or landmark, and names say it in Korean
// and the transitions keyboard users hit:
//   nav        Enter on each 주 메뉴/탭 link changes the view and focus stays on the page, never <body>
//   dialogs    the agent panel, the palette and the account dialog give focus back to their opener on Esc
//   popover    a calendar event opened with Enter takes focus; Esc gives it back to the event
//   flows      the takeover sheet (preview ?state=auth) and the re-auth dialog (live 'reauth') opened from the needs
//              band take focus, keep Tab inside and return it to #c-n-go on Esc; an inbox body dialog returns to
//              본문 열기; a course page lands on its heading and its back link lands on that course's card
//   refresh    a live refresh keeps focus on the same control on every live view (3 controls each) and does not
//              re-create the calendar's status lines (a screen reader would announce them again)
// A miss owned by another lane prints `PENDING <lane>: …` and does not fail the run (scripts/check-scenarios.mjs).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { SCENARIOS } from "../apps/web/scripts/check-scenarios.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-journey.invalid";
const VIEWS = ["today", "board", "notes", "calendar", "courses", "settings"];
/** Live pages whose focus a refresh must keep: every view, a course's own page and the study drafts. */
const REFRESH = ["today", "board", "notes", "notes/study", "calendar", "courses", "courses/2026-2%2FTST1001%2F01", "settings"];
const CONFIGS = [
  { mode: "preview", width: 1440 }, { mode: "preview", width: 390 },
  { mode: "live", width: 1440 }, { mode: "live", width: 390 },
  { mode: "live", width: 1440, theme: "dark" }, { mode: "live", width: 1440, reduced: true },
];
/** Findings another lane owns: [lane, test]. */
const PENDING = [
  // options/c/shell.ts (single writer: DP04.17): the <main> name and the collapsed #board sidebar's brand and nav links
  ["shell.ts owner (DP04.17)", f => /UNNAMED main/.test(f) || /^board .*UNNAMED (link|button)/.test(f)],
  ["DP04.17 board", f => /^board refresh/.test(f)],
];
const owner = f => PENDING.find(([, t]) => t(f))?.[0];

async function open(browser, cfg, hash, scenario = "full", extra = "") {
  const ctx = await browser.newContext({ viewport: { width: cfg.width, height: cfg.width > 500 ? 900 : 800 }, deviceScaleFactor: 1,
    reducedMotion: cfg.reduced ? "reduce" : "no-preference" });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.clock.setFixedTime(new Date("2026-09-15T01:17:00Z"));
  const s = SCENARIOS[scenario], own = s.make?.() ?? {};
  await page.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin) return route.abort();
    if (u.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    let body = null; try { body = route.request().postDataJSON(); } catch { /* not JSON */ }
    const [status, json] = own.api?.(route.request().method(), u.pathname, body, u.searchParams)
      ?? (u.pathname === "/api/student/connection" ? s.connection : u.pathname === "/api/student/overview" ? s.overview : s.other);
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(json) });
  });
  const q = `ui=c&drop=0&onboarding=0${cfg.mode === "preview" ? "&mode=preview" : ""}${cfg.theme ? "&theme=" + cfg.theme : ""}${extra}`;
  await page.goto(`${origin}/?${q}#${hash}`);
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}
const where = page => page.evaluate(() => {
  const a = document.activeElement;
  if (!a || a === document.body) return "BODY";
  return a.tagName.toLowerCase() + (a.id ? "#" + a.id : "") + " «" + (a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 30) + "»";
});

/** Tab walk + ARIA snapshot of one view: findings as strings. */
async function audit(page, view) {
  const out = [];
  const snap = await page.locator("body").ariaSnapshot();
  for (const line of snap.split("\n")) {
    const m = /^\s*- (button|link|tab|textbox|checkbox|combobox|slider|menuitem|switch|radio|navigation|main|complementary|region|dialog|gridcell|searchbox|spinbutton)\b(?: "([^"]*)")?/.exec(line);
    if (!m) continue;
    const [, role, name] = m;
    if (!name) out.push(`${view} UNNAMED ${role}`);
    else if (!/[가-힣]/.test(name) && !/^[\d\s/:.\-–·()%$₩+]+$/.test(name)) out.push(`${view} NON-KO ${role} "${name.slice(0, 40)}"`);
  }
  await page.evaluate(() => { document.activeElement instanceof HTMLElement && document.activeElement.blur(); scrollTo(0, 0); });
  const seen = []; let left = false;
  for (let i = 0; i < 260; i++) {
    await page.keyboard.press("Tab");
    const d = await page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return null;
      if (a.__journeyStop) return { again: true }; // the same element again: the walk wrapped around
      a.__journeyStop = true;
      const r = a.getBoundingClientRect(), cs = getComputedStyle(a);
      return { key: a.tagName + "#" + a.id + "." + a.className + "|" + (a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 30),
        visible: r.width > 0 && r.height > 0 && cs.visibility !== "hidden",
        ring: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (!!cs.boxShadow && cs.boxShadow !== "none"),
        inert: !!a.closest("[inert]"), hidden: !!a.closest("[aria-hidden=true]") };
    });
    if (!d) { left = true; break; } // focus left the document after the last stop: no trap
    if (d.again) { left = true; break; }
    seen.push(d.key);
    if (!d.visible) out.push(`${view} INVISIBLE stop ${d.key}`);
    if (!d.ring) out.push(`${view} NO RING ${d.key}`);
    if (d.inert || d.hidden) out.push(`${view} STOP IN ${d.inert ? "inert" : "aria-hidden"} ${d.key}`);
  }
  if (!left) out.push(`${view} TRAP: 260 stops without leaving the page`);
  return { out, stops: seen.length };
}

const browser = await chromium.launch({ headless: true });
let failed = 0;
try {
  for (const cfg of CONFIGS) {
    const label = `${cfg.mode} ${cfg.width}${cfg.theme ? " " + cfg.theme : ""}${cfg.reduced ? " reduced" : ""}`;
    const findings = [], stops = [];
    for (const view of VIEWS) {
      const { ctx, page, errors } = await open(browser, cfg, view);
      try {
        const a = await audit(page, view); findings.push(...a.out); stops.push(`${view}:${a.stops}`);
        findings.push(...errors.map(e => `${view} pageerror ${e.slice(0, 80)}`));
      } finally { await ctx.close(); }
    }
    // transitions (once per config, starting on 오늘)
    const { ctx, page, errors } = await open(browser, cfg, "today");
    try {
      const navSel = cfg.width > 760 ? ".side .nav" : ".tabbar";
      for (const v of [...VIEWS.slice(1), "today"]) {
        await page.locator(`${navSel} a[href="#${v}"]`).first().focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction(h => location.hash.startsWith(h), "#" + v);
        await page.waitForTimeout(400);
        if ((await where(page)) === "BODY") findings.push(`nav→${v}: focus on <body>`);
      }
      for (const [name, sel] of [["agent panel", "#c-think"], ["palette", "#c-top-search"], ["account", "#c-acct"]]) {
        const o = page.locator(sel).first();
        if (!(await o.isVisible())) continue;
        await o.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(450);
        await page.keyboard.press("Escape"); await page.waitForTimeout(450);
        if (!(await page.evaluate(s => document.activeElement === document.querySelector(s), sel))) findings.push(`${name}: Esc did not return focus to its opener (${await where(page)})`);
        if (cfg.mode === "live" && name === "account") await page.evaluate(() => { location.hash = "#today"; });
      }
      if (cfg.mode === "preview") {
        await page.evaluate(() => { location.hash = "#calendar/week"; });
        const ev = page.locator("#v-calendar .event[data-ev]").first();
        await ev.waitFor();
        await ev.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
        if (!(await page.evaluate(() => !!document.activeElement?.closest(".ev-pop")))) findings.push(`calendar popover: Enter did not move focus into it (${await where(page)})`);
        await page.keyboard.press("Escape"); await page.waitForTimeout(200);
        if (!(await page.evaluate(() => document.activeElement?.matches(".event[data-ev]") && !document.querySelector(".ev-pop")))) findings.push(`calendar popover: Esc did not close it and return to the event (${await where(page)})`);
      }
      if (cfg.mode === "live") {
        // live refresh: on every view, the focused control keeps focus (the account panel is core's: PENDING above)
        for (const hash of REFRESH) {
          await page.evaluate(h => { location.hash = h; }, "#" + hash); await page.waitForTimeout(900);
          const view = hash.split("/")[0];
          for (const n of [0, 3, 8]) {
            const was = await page.evaluate(([v, n]) => {
              const els = [...document.querySelectorAll(`#v-${v} :is(button, a[href], input, select, textarea, [tabindex="0"])`)]
                .filter(e => e.getBoundingClientRect().width > 0 && !e.closest("[inert], #c-set-slot, .lms-account") && !e.disabled);
              const e = els[n]; if (!e) return null;
              e.focus(); window.__was = e.tagName + "|" + (e.id || "") + "|" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40);
              return window.__was;
            }, [view, n]);
            if (!was) continue;
            await page.evaluate(() => document.dispatchEvent(new Event("student-proposal-finished"))); await page.waitForTimeout(1000);
            const now = await page.evaluate(() => { const e = document.activeElement; return !e || e === document.body ? "BODY"
              : e.tagName + "|" + (e.id || "") + "|" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40); });
            if (now !== was) findings.push(`${hash} refresh: focus moved ${was.split("|")[2].slice(0, 24)} → ${now === "BODY" ? "<body>" : now.split("|")[2].slice(0, 24)}`);
          }
        }
        // live refresh: 캘린더's month tab keeps focus; the status lines are not re-created
        await page.evaluate(() => { location.hash = "#calendar/month"; }); await page.waitForTimeout(900);
        await page.focus("#c-cal-tab-month");
        await page.evaluate(() => { window.__status = [...document.querySelectorAll("#v-calendar [role=status]")]; });
        await page.evaluate(() => document.dispatchEvent(new Event("student-proposal-finished"))); await page.waitForTimeout(1200);
        if ((await where(page)) === "BODY" || !(await page.evaluate(() => document.activeElement?.id === "c-cal-tab-month"))) findings.push(`calendar refresh: focus left the month tab (${await where(page)})`);
        const gone = await page.evaluate(() => window.__status.filter(e => !e.isConnected).map(e => e.textContent.trim().slice(0, 30)));
        if (gone.length) findings.push(`calendar refresh: status lines re-created (${gone.join(" | ")})`);
      }
      if (cfg.mode === "live") {
        // course page: Enter on a card lands on its heading; the back link lands on that card again
        await page.evaluate(() => { location.hash = "#courses"; }); await page.waitForTimeout(800);
        const card = page.locator("#v-courses .cgrid .ccard[data-c]").first();
        const id = await card.getAttribute("data-c");
        await card.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
        if (!(await page.evaluate(() => document.activeElement?.id === "c-course-h"))) findings.push(`course page: focus not on its heading (${await where(page)})`);
        await page.locator("#v-courses :is(a, button)", { hasText: "과목 전체" }).first().focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
        if (!(await page.evaluate(i => document.activeElement?.matches(`.ccard[data-c="${CSS.escape(i)}"]`), id))) findings.push(`course page back: focus not on the course's card (${await where(page)})`);
        // an inbox body opens in a dialog that takes focus; Esc returns to 본문 열기
        await page.evaluate(() => { location.hash = "#today"; }); await page.waitForTimeout(800);
        const body = page.locator("#v-today button", { hasText: "본문 열기" }).first();
        if (await body.isVisible()) {
          await body.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
          if (!(await page.evaluate(() => !!document.activeElement?.closest("dialog, [role=dialog]")))) findings.push(`inbox body: focus not in its dialog (${await where(page)})`);
          await page.keyboard.press("Escape"); await page.waitForTimeout(500);
          if ((await where(page)) !== (await body.evaluate(b => b.tagName.toLowerCase() + (b.id ? "#" + b.id : "") + " «" + (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 30) + "»"))) findings.push(`inbox body: Esc did not return to 본문 열기 (${await where(page)})`);
        }
      }
      findings.push(...errors.map(e => `transitions pageerror ${e.slice(0, 80)}`));
    } finally { await ctx.close(); }
    {
      const flow = cfg.mode === "preview" ? { scen: "full", extra: "&state=auth", name: "takeover sheet" } : { scen: "reauth", extra: "", name: "re-auth dialog" };
      const o = await open(browser, cfg, "today", flow.scen, flow.extra);
      try {
        const go = o.page.locator("#c-n-go");
        if (await go.isVisible()) {
          await go.focus(); await o.page.keyboard.press("Enter"); await o.page.waitForTimeout(700);
          const inDialog = () => o.page.evaluate(() => !!document.activeElement?.closest("dialog[open], [role=dialog]"));
          if (!(await inDialog())) findings.push(`${flow.name}: focus not inside it (${await where(o.page)})`);
          for (let i = 0; i < 15; i++) await o.page.keyboard.press("Tab");
          if (!(await inDialog())) findings.push(`${flow.name}: Tab left the modal (${await where(o.page)})`);
          await o.page.keyboard.press("Escape"); await o.page.waitForTimeout(700);
          if (!(await o.page.evaluate(() => document.activeElement?.id === "c-n-go"))) findings.push(`${flow.name}: Esc did not return to its opener (${await where(o.page)})`);
        } else findings.push(`${flow.name}: the needs band has no #c-n-go`);
        findings.push(...o.errors.map(e => `${flow.name} pageerror ${e.slice(0, 80)}`));
      } finally { await o.ctx.close(); }
    }
    const mine = [...new Set(findings)].filter(f => !owner(f)), pending = [...new Set(findings)].filter(owner);
    for (const f of pending) console.log(`  PENDING ${owner(f)}: ${label} ${f}`);
    if (mine.length) { failed++; console.log(`FAIL ${label} (${stops.join(" ")})`); for (const f of mine) console.log("  " + f); }
    else console.log(`PASS ${label} (${stops.join(" ")})`);
  }
} finally { await browser.close(); }
assert.equal(failed, 0, `${failed} configuration(s) failed`);
