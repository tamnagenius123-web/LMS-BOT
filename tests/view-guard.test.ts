// DP04.20: option C's view guard (apps/web/src/options/c/view-guard.ts) over a minimal DOM double. A view that throws while
// it builds or renders gets its own Korean state with 다시 그리기, logs one line naming it (never the error), hears no
// model changes until redrawn, and the other views are untouched. The Chromium side is tests/dp04-20-containment-chromium.mjs.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import type { ViewMod } from "../apps/web/src/options/c/app.js";
import type { Change, ViewId, ViewModel } from "../apps/web/src/core/types.js";
import { guardViews } from "../apps/web/src/options/c/view-guard.js";

class El {
  children: El[] = []; textContent = ""; className = ""; type = ""; dataset: Record<string, string> = {};
  attrs: Record<string, string> = {}; listeners: Record<string, (() => void)[]> = {}; focused = false;
  constructor(public tagName: string, public id = "") {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(type: string, fn: () => void) { (this.listeners[type] ??= []).push(fn); }
  append(...els: El[]) { this.children.push(...els); }
  replaceChildren(...els: El[]) { this.children = els; }
  querySelector() { return this.all().find(e => e.tagName === "BUTTON") ?? null; }
  focus() { this.focused = true; }
  all(): El[] { return this.children.flatMap(c => [c, ...c.all()]); }
  text(): string { return [this.textContent, ...this.children.map(c => c.text())].join(" ").trim(); }
  button(): El | undefined { return this.all().find(e => e.tagName === "BUTTON"); }
}
const IDS: ViewId[] = ["today", "board", "notes", "calendar", "courses", "settings"];
let sections: Record<string, El>, logged: unknown[][];
const realError = console.error;
beforeEach(() => {
  sections = Object.fromEntries(IDS.map(id => ["v-" + id, new El("SECTION", "v-" + id)]));
  (globalThis as { document?: unknown }).document = {
    getElementById: (id: string) => sections[id] ?? null,
    createElement: (tag: string) => new El(tag.toUpperCase()),
  };
  logged = []; console.error = (...args: unknown[]) => { logged.push(args); };
});
afterEach(() => { console.error = realError; delete (globalThis as { document?: unknown }).document; });

const vm = {} as ViewModel, change: Change = { scopes: ["calendar"], source: "sync" };
const FAILED = "이 화면을 그리지 못했어요";
/** A view that records its calls and throws (with a raw-looking message) while `broken.on` is set. */
function probe(broken = { on: false }) {
  const calls: string[] = [];
  const boom = (what: string) => { calls.push(what); if (broken.on) throw new Error("raw body LEAK-app:tenant-9f2"); };
  const mod: ViewMod = { show: (s, first) => boom(`show ${s} ${first}`), onChange: () => boom("change"), hide: () => boom("hide") };
  return { calls, broken, mod };
}
const all = (over: Partial<Record<ViewId, () => ViewMod>>) =>
  Object.fromEntries(IDS.map(id => [id, over[id] ?? (() => probe().mod)])) as Record<ViewId, () => ViewMod>;

test("a view that throws while rendering shows its own state with 다시 그리기 and logs one named line, not the error", () => {
  const cal = probe({ on: true }), today = probe();
  const views = guardViews(all({ calendar: () => cal.mod, today: () => today.mod }), () => vm);
  views.calendar!.show("week", true);
  for (let i = 0; i < 5; i++) views.calendar!.onChange(vm, change);
  assert.match(sections["v-calendar"]!.text(), new RegExp(FAILED));
  assert.equal(sections["v-calendar"]!.button()?.textContent, "다시 그리기");
  assert.deepEqual(logged, [["option C: calendar view failed to render"]], "one line, the view's name only");
  assert.deepEqual(cal.calls, ["show week true"], "no model change reaches a broken view");
  views.today!.show(null, true); views.today!.onChange(vm, change);
  assert.deepEqual(today.calls, ["show null true", "change"], "the other views keep working");
  assert.equal(sections["v-today"]!.text(), "");
});

test("다시 그리기 redraws the same view object once it renders again, and the state goes away", () => {
  const cal = probe({ on: true });
  const views = guardViews(all({ calendar: () => cal.mod }), () => vm);
  views.calendar!.show("month", true);
  cal.broken.on = false;
  sections["v-calendar"]!.button()!.listeners.click![0]!();
  assert.equal(sections["v-calendar"]!.text().includes(FAILED), false);
  assert.deepEqual(cal.calls, ["show month true", "show month true", "change"]);
  views.calendar!.onChange(vm, change);
  assert.equal(cal.calls.at(-1), "change", "model changes reach it again");
});

test("a redraw that still throws keeps the state and logs nothing more", () => {
  const cal = probe({ on: true });
  const views = guardViews(all({ calendar: () => cal.mod }), () => vm);
  views.calendar!.show(null, true);
  sections["v-calendar"]!.button()!.listeners.click![0]!();
  assert.match(sections["v-calendar"]!.text(), new RegExp(FAILED));
  assert.equal(logged.length, 1);
});

test("a view whose build throws is contained at mount and built again on 다시 그리기", () => {
  let builds = 0, fail = true;
  const cal = probe();
  const views = guardViews(all({ calendar: () => { builds++; if (fail) throw new Error("raw"); return cal.mod; } }), () => vm);
  assert.match(sections["v-calendar"]!.text(), new RegExp(FAILED));
  views.calendar!.show(null, true);
  views.calendar!.onChange(vm, change);
  assert.deepEqual(cal.calls, []);
  fail = false;
  sections["v-calendar"]!.button()!.listeners.click![0]!();
  assert.equal(builds, 2);
  assert.deepEqual(cal.calls, ["show null true", "change"]);
});

test("a hidden view that breaks is not shown when redrawn, only brought up to date", () => {
  const cal = probe();
  const views = guardViews(all({ calendar: () => cal.mod }), () => vm);
  views.calendar!.show(null, true); views.calendar!.hide!();
  cal.broken.on = true; views.calendar!.onChange(vm, change); cal.broken.on = false;
  sections["v-calendar"]!.button()!.listeners.click![0]!();
  assert.deepEqual(cal.calls, ["show null true", "hide", "change", "change"]);
});
