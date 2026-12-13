// DP04.35 · No dead controls in option C live mode, part 1: Today, Courses, Calendar, Board and the command palette.
// Built app -> actual gateway (withStudentWeb) -> persisted synthetic collection; nothing leaves the process.
// Run after `node apps/web/build.mjs` with: node --import tsx tests/c-dead-controls-chromium.mjs
//   LMS_DEAD_CONTROLS_OUT=<file.json> writes the inventory (every control, how it answered).
//
// At 1440 and 390, every enabled, visible control on each surface (buttons, links, tabs, menu items, options,
// checkboxes, summaries, submits) is activated on a freshly loaded page and must answer in one of three ways:
//   request      a request to a gateway route (/api/…, /memory/…) that the page's own background reads, measured in an
//                idle window right before the click, do not explain;
//   view         the hash, the open overlays (dialogs, popovers, the palette), the active view, a tab's or the control's
//                own expanded/selected state, the scroll position or the page itself changes;
//   unavailable  new visible wording names why it cannot do that (아직 · 열리지 · 준비 · 할 수 없 · 없어요 · 못 · 연결 …).
// A control with none of these is dead. A control that changes the page in place without a request while the page then
// reads as saved (저장 · 확정 · 완료 · 추가했 · 보냈 · 등록, or a checkbox / pressed state flipping) is a tab-only save:
// its effect would be gone on reload and on another device (DP04.31). Both fail.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentLectureNoticesFixture } from "./student-lecture-notices-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html), origin = "https://fixture.invalid";
globalThis.fetch = async () => { throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });

const ONLY = process.env.LMS_DEAD_CONTROLS_ONLY?.split(",");
const SURFACES = [["today", "#v-today"], ["courses", "#v-courses"], ["calendar", "#v-calendar"], ["board", "#v-board"], ["palette", "#c-cmdk"]]
  .filter(([surface]) => !ONLY || ONLY.includes(surface));
const CONTROLS = "button, a[href], [role=button], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=switch], input[type=submit], input[type=button], input[type=checkbox], summary";
const UNAVAILABLE = /아직|열리지|준비|할 수 없|없어요|못 해요|못했|불가|연결.{0,12}필요|않아요|지원하지/;
const SAVED = /저장했|저장됨|확정했|확정됨|완료했|추가했|(?<!내)보냈|등록했|기록했/;

/** In-page: the surface's controls, in document order (the index is how a fresh page finds the same control again). */
const inventory = ([scopeSel, sel]) => {
  const scope = document.querySelector(scopeSel);
  if (!scope) return [];
  return [...scope.querySelectorAll(sel)].filter(el => el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })
    && !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.closest("[inert], [hidden]"))
    .map(el => ({ id: el.id || null, tag: el.tagName.toLowerCase(), role: el.getAttribute("role"), type: el.getAttribute("type"),
      label: (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 60),
      href: el.getAttribute("href"), target: el.getAttribute("target") }));
};
/** In-page: the control with this tag and label, the `nth` such one (lists re-render between loads, so an index alone
 *  would land on another control); marks it data-dc-target for the click. */
const pick = ([scopeSel, sel, id, tag, label, nth]) => {
  const scope = document.querySelector(scopeSel);
  document.querySelectorAll("[data-dc-target]").forEach(e => e.removeAttribute("data-dc-target"));
  const same = id ? [document.getElementById(id)].filter(Boolean) : scope ? [...scope.querySelectorAll(sel)].filter(e => e.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })
    && !e.disabled && e.getAttribute("aria-disabled") !== "true" && !e.closest("[inert], [hidden]") && e.tagName.toLowerCase() === tag
    && (e.getAttribute("aria-label") || e.textContent || e.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 60) === label) : [];
  const el = same[nth];
  if (!el) return null;
  el.setAttribute("data-dc-target", "");
  return { current: el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-pressed") === "true" || el.getAttribute("aria-current") === "true" || el.getAttribute("aria-current") === "page"
    || el.getAttribute("aria-current") === "date" };
};
/** In-page: what a click can change. */
const snapshot = ([scopeSel]) => {
  const scope = document.querySelector(scopeSel), el = document.querySelector("[data-dc-target]");
  const open = [...document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog], [popover], #c-cmdk, .sheet, .drawer")]
    .filter(e => e.checkVisibility?.() && !e.hidden).map(e => e.id || e.className || e.tagName).sort().join("|");
  const states = [...document.querySelectorAll("[aria-expanded], [aria-selected], [aria-pressed], [aria-checked], [aria-current], details")]
    .map(e => `${e.getAttribute("aria-expanded")}${e.getAttribute("aria-selected")}${e.getAttribute("aria-pressed")}${e.getAttribute("aria-checked")}${e.getAttribute("aria-current")}${e.open ?? ""}`).join("");
  const view = document.querySelector("section.view.on")?.id ?? null;
  // local view state that is not text: a zoom (transform), a tool mode (class), a collapsed pane (style)
  const scrolled = scope ? [...document.querySelectorAll("*")].filter(e => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map(e => `${Math.round(e.scrollTop)},${Math.round(e.scrollLeft)}`).join("|") : "";
  const look = scope ? [...scope.querySelectorAll("[style], [class]")].slice(0, 4000).map(e => `${e.getAttribute("class") ?? ""}${e.getAttribute("style") ?? ""}`).join("|") : "";
  const text = document.body.innerText;
  return { hash: location.hash, url: location.href, open, states, view, look, scrolled, scroll: Math.round(scrollY + (document.scrollingElement?.scrollTop ?? 0)), text,
    own: el ? `${el.getAttribute("aria-expanded")}${el.getAttribute("aria-pressed")}${el.getAttribute("aria-checked")}${el.checked ?? ""}` : null, found: !!el };
};

/** Controls that only act when their effect is not already in place: the test first moves away from it, so the click
 *  must visibly bring it back (fit the board after zooming in; bring today's line back after scrolling away). */
const AWAY = {
  "board|100%": page => page.locator('#v-board [data-z="1"]').click(),
  "calendar|오늘": page => page.evaluate(() => {
    for (const e of document.querySelectorAll("*")) if (e.scrollHeight > e.clientHeight + 20 || e.scrollWidth > e.clientWidth + 20) { e.scrollTop = e.scrollHeight; e.scrollLeft = e.scrollWidth; }
    scrollTo(0, document.documentElement.scrollHeight);
  }),
};
const results = [], failures = [];
try {
  // a fresh synthetic collection for every load: a control that signs out, disconnects or deletes must not change what
  // the next control's page shows
  let f = await studentLectureNoticesFixture({ notices: 2 });
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    let log = [];
    /** A fresh browser context per page (empty storage: a control that disconnects or signs out leaves local state that
     *  would change what the next control's page shows), served by the gateway over the current fixture. */
    const fresh = async () => {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
      await context.addCookies([{ name: "__Host-lms-session", value: "q".repeat(43), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
      await context.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        log.push({ at: Date.now(), method: request.method(), path: url.pathname });
        const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postData() }), f.env);
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
      const page = await context.newPage(); page.setDefaultTimeout(8000);
      return { context, page };
    };
    const open = async (page, surface) => {
      f = await studentLectureNoticesFixture({ notices: 2 });
      await page.goto(origin + `/?ui=c&drop=0&onboarding=0#${surface === "palette" ? "today" : surface}`);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await page.waitForTimeout(700);
      if (surface === "palette") { await page.keyboard.press("Control+k"); await page.waitForTimeout(500); }
    };
    for (const [surface, scope] of SURFACES) {
      const first = await fresh(), page = first.page;
      await open(page, surface);
      const controls = await page.evaluate(inventory, [scope, CONTROLS]);
      await first.context.close();
      assert.ok(controls.length > 0, `${surface} ${width}: no controls found under ${scope}`);
      for (let i = 0; i < controls.length; i++) {
        const c = controls[i], nth = controls.slice(0, i).filter(o => o.tag === c.tag && o.label === c.label).length, row = { width, surface, index: i, ...c };
        const { context, page } = await fresh();
        const errors = []; page.on("pageerror", e => errors.push(e.message));
        let popup = false; page.on("popup", () => { popup = true; }); page.on("download", () => { popup = true; row.download = true; });
        await open(page, surface);
        const away = AWAY[`${surface}|${c.label}`];
        if (away) { await away(page); await page.waitForTimeout(600); row.away = true; }
        const picked = await page.evaluate(pick, [scope, CONTROLS, c.id, c.tag, c.label, nth]);
        if (!picked) { row.outcome = "gone"; results.push(row); failures.push(row); await context.close(); continue; }
        const before = await page.evaluate(snapshot, [scope]);
        // background reads in an idle window right before the click do not count as the control's request
        const idleFrom = Date.now(); await page.waitForTimeout(800);
        const idle = new Set(log.filter(r => r.at >= idleFrom).map(r => `${r.method} ${r.path}`));
        const clickAt = Date.now();
        const target = page.locator("[data-dc-target]");
        await target.click({ timeout: 4000, noWaitAfter: true }).catch(e => { row.clickError = e.message.split("\n")[0]; });
        await page.waitForTimeout(900);
        const after = page.isClosed() ? null : await page.evaluate(snapshot, [scope]).catch(() => null);
        const requests = log.filter(r => r.at >= clickAt && /^\/(api|memory)\//.test(r.path) && (r.method !== "GET" || !idle.has(`${r.method} ${r.path}`)));
        const added = after ? after.text.split("\n").filter(line => line.trim() && !before.text.includes(line)).join(" / ") : "";
        row.requests = [...new Set(requests.map(r => `${r.method} ${r.path}`))];
        const viewChanged = popup || !after || after.url !== before.url || after.hash !== before.hash || after.open !== before.open || after.view !== before.view
          || after.states !== before.states || after.look !== before.look || after.scrolled !== before.scrolled || Math.abs(after.scroll - before.scroll) > 40;
        const stateFlip = !!after && after.own !== before.own && /true|false/.test(`${after.own}${before.own}`) && (c.type === "checkbox" || c.role === "checkbox" || c.role === "switch" || /pressed/.test(c.role ?? ""));
        row.added = added.slice(0, 160);
        if (row.requests.length) row.outcome = "request";
        else if ((SAVED.test(added) || stateFlip) && !viewChanged) row.outcome = "tab-only";
        else if (viewChanged) row.outcome = "view";
        else if (UNAVAILABLE.test(added)) row.outcome = "unavailable";
        else if (picked.current && !added) row.outcome = "current"; // the tab or date it names is the one already shown
        else if (added || (after && after.text !== before.text)) row.outcome = SAVED.test(added) ? "tab-only" : "local";
        else row.outcome = "dead";
        if (errors.length) row.errors = errors.slice(0, 2);
        results.push(row);
        if (row.outcome === "dead" || row.outcome === "tab-only" || row.errors) failures.push(row);
        await context.close();
      }
      console.log(`${surface} ${width}: ${controls.length} controls · ${results.filter(r => r.width === width && r.surface === surface).map(r => r.outcome).join(",")}`);
    }
    // FLOW (the board's own save): a sticky placed on the live board either reaches a gateway route or the board says it
    // is kept in this browser only; '저장됨' alone reads as saved everywhere (DP04.31's tab-only pattern, per device).
    if (!ONLY || ONLY.includes("board")) {
      const { context, page } = await fresh();
      await open(page, "board");
      const clickAt = Date.now();
      await page.locator("#v-board [data-wb-sticky]").first().click({ timeout: 4000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      const requests = [...new Set(log.filter(r => r.at >= clickAt && /^\/(api|memory)\//.test(r.path)).map(r => `${r.method} ${r.path}`))];
      const said = await page.evaluate(() => document.querySelector("#c-wb-sub")?.textContent ?? "");
      const row = { width, surface: "board", label: "스티키 붙이기", flow: true, requests, said,
        outcome: requests.length ? "request" : /이 브라우저/.test(said) ? "unavailable" : /저장/.test(said) ? "browser-only 저장됨" : "local" };
      results.push(row);
      if (row.outcome === "browser-only 저장됨") failures.push(row);
      await context.close();
    }
  }
} finally {
  await browser.close();
  if (process.env.LMS_DEAD_CONTROLS_OUT) await writeFile(process.env.LMS_DEAD_CONTROLS_OUT, JSON.stringify(results, null, 1));
}
const key = r => `${r.surface} ${r.width} «${r.label}» ${r.outcome}`;
for (const r of failures) console.log(`FAIL ${r.surface} ${r.width} #${r.index} «${r.label}» (${r.tag}${r.role ? "/" + r.role : ""}): ${r.outcome}${r.errors ? " errors=" + r.errors.join(" | ") : ""}${r.added ? " added=" + r.added : ""}${r.clickError ? " click=" + r.clickError : ""}`);
assert.deepEqual(failures.map(key), [], "every enabled control requests, opens a view or says why it cannot");
console.log(`PASS ${results.length} controls on Today, Courses, Calendar, Board and the palette at 1440 and 390: each requests through the gateway, opens a view or says why it is unavailable`);
