import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

// Live (normal URL) surfaces that core, live/ and voice/ add inside option C 「크롬」 never got C's visual language: the
// 과제 초안 section sat flush against the 원문 보기 dialog's edge with frameless keys glued together. The e2e audit
// (tests/web-option-c-e2e-chromium.mjs, not in CI) measures the laid-out result; this pins the CSS it relies on, so a later
// edit that drops it fails in CI.
const dir = "apps/web/src/options/c/";
const sheets = [`${dir}style.css`, ...readdirSync(`${dir}css`).filter(f => f.endsWith(".css")).map(f => `${dir}css/${f}`)];
/** Every rule (selector + declarations) across option C's stylesheets, comments removed. */
const rules = sheets.flatMap(file => [...readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ file, selector: m[1]!.trim().replace(/\s+/g, " "), body: m[2]! })));
/** The selectors of a rule list, split at top-level commas (never inside :is() / :has()). */
function selectors(list: string): string[] {
  const out: string[] = []; let depth = 0, from = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(") depth++; else if (c === ")") depth--;
    else if (c === "," && depth === 0) { out.push(list.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, list.slice(from).trim()];
}
/** The declarations of every rule that lists `selector` exactly (later rules win, as in the cascade). */
function declared(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const r of rules) if (selectors(r.selector).includes(selector))
    for (const d of r.body.split(";")) { const at = d.indexOf(":"); if (at > 0) found[d.slice(0, at).trim()] = d.slice(at + 1).trim(); }
  return found;
}
const px = (value: string | undefined) => (value ?? "").split(/\s+/).map(v => v === "0" ? 0 : /^-?\d+(\.\d+)?px$/.test(v) ? parseFloat(v) : NaN);

const DRAFT = '#lms-source-dialog > section[aria-label="과제 초안"]';

test("원문 보기 · 과제 초안: the section takes the dialog's 20px inset, like the original above it (core's .lms-source__*)", () => {
  const box = declared(DRAFT);
  const [top, right = top, , left = right] = px(box.margin);
  assert.deepEqual([left, right], [20, 20], `margin: ${box.margin}`);
  assert.match(box["border-top"] ?? "", /var\(--line\)/, "a hairline parts the draft from the original");
});

test("원문 보기 · 과제 초안: its keys wrap in rows with an 8px gap (never glued) and each key has a visible frame", () => {
  const box = declared(DRAFT);
  assert.equal(box.display, "flex");
  assert.equal(box["flex-wrap"], "wrap");
  const [row, column = row] = px(box.gap);
  assert.ok(row! >= 8 && column! >= 8, `gap: ${box.gap}`);
  const key = declared(`${DRAFT} button`);
  assert.match(key["box-shadow"] ?? "", /inset 0 0 0 1px var\(--line\)/, "a ghost key keeps C's hairline ring");
  assert.ok(key.background && key.background !== "none", "a key has a face");
  assert.ok(parseFloat(key["min-height"] ?? "0") >= 36, "C's 36px key");
  const strong = declared(`${DRAFT} > :is(button:first-child, div + button)`);
  assert.equal(strong.background, "var(--ink)", "초안 만들기 and 저장 are the ink keys");
  assert.ok(rules.some(r => r.selector.startsWith(':root[data-theme="dark"]') && selectors(r.selector).some(s => s.endsWith(`${DRAFT} > :is(button:first-child, div + button)`))),
    "the ink keys turn light in the dark theme");
});

test("원문 보기 · 과제 초안: the draft is a card, its 근거 spans quotes of the original (no bullets), the rating C's chips", () => {
  const card = declared(`${DRAFT} > div:has(> h3)`);
  assert.match(card.border ?? "", /dashed/, "an agent draft is dashed until the student saves it (notes' .aib)");
  assert.ok(card.padding, "the card has room inside");
  const list = declared(`${DRAFT} > div > ul`);
  assert.equal(list["list-style"], "none");
  assert.match(declared(`${DRAFT} > div > ul > li`)["border-left"] ?? "", /var\(--ink\)/, "each span reads as a quote of the original");
  const rating = declared(`${DRAFT} > div:has(> button)`);
  assert.equal(rating.display, "flex");
  assert.ok(px(rating.gap)[0]! >= 6, `rating gap: ${rating.gap}`);
});

test("원문 보기 · 과제 초안: an empty status stays a live region (never display: none) and focus keeps the ink ring + lime halo", () => {
  const hidden = rules.filter(r => selectors(r.selector).some(s => s.startsWith(DRAFT) && /status|> p\b/.test(s)) && /display\s*:\s*none/.test(r.body))
    .map(r => r.selector);
  assert.deepEqual(hidden, []);
  const focus = declared(`${DRAFT} button:focus-visible`);
  assert.match(focus.outline ?? "", /2px solid var\(--ink\)/);
  assert.match(focus["box-shadow"] ?? "", /var\(--acc\)/);
});

// The audit found 62 controls still in browser dress on the live journey (native select arrows, the date widget, groove
// fieldsets) where the preview has none; they stay native controls and only take c's dress.
test("native selects on the live surfaces draw c's chevron (--chev, light and dark) instead of the UA arrow", () => {
  const app = readFileSync(`${dir}css/app.css`, "utf8");
  assert.equal((app.match(/--chev:\s*url\("data:image\/svg\+xml,/g) ?? []).length, 2, "a chevron token for each theme");
  const chevron = rules.filter(r => /select:not\(\[multiple\], \[size\]\)/.test(r.selector) && /appearance:\s*none/.test(r.body) && /background-image:\s*var\(--chev\)/.test(r.body));
  assert.equal(chevron.length, 1, "one rule dresses every live select");
  for (const host of [".acct-slot .student-live", ".rm-pane", ".c-rate-field", ".set-pane", 'section[aria-label="저장된 강의 자료"]'])
    assert.ok(chevron[0]!.selector.includes(host), `${host}'s select takes the chevron`);
  assert.match(declared(".rm-pane .rm-win :is(select, input)").border ?? "", /var\(--field-edge\)/, "오늘's 알림 시간 fields have c's rim");
});

test("account panel: no UA chrome — groups are c cards, the date field and the file key take c's dress, details lose the triangle", () => {
  const P = ".acct-slot .student-live";
  const group = declared(`${P} fieldset`);
  assert.match(group.border ?? "", /solid var\(--line\)/, "a fieldset is a hairline card, not a UA groove");
  assert.equal(declared(`${P} legend`).float, "left", "the legend sits inside the card as its label");
  assert.equal(declared(`${P} input[type="date"]`).appearance, "none");
  assert.match(declared(`${P} input[type="file"]::file-selector-button`)["box-shadow"] ?? "", /inset 0 0 0 1px var\(--line\)/, "the file key is c's ghost key");
  assert.equal(declared(`${P} summary::-webkit-details-marker`).display, "none");
  assert.match(declared(`${P} summary::before`).background ?? "", /var\(--chev\)/, "a summary carries c's chevron");
  assert.equal(declared(`${P} pre[data-recording-transcript]`)["font-family"], "var(--f-ui)", "a transcript reads in SUIT, not UA monospace");
});

test("account panel: course rows keep their key apart from the words, 과목 never breaks into 과/목, keys are c's 36px keys", () => {
  const P = ".acct-slot .student-live";
  assert.equal(declared(`${P} #live-course-list > ul`)["list-style"], "none");
  const row = declared(`${P} #live-course-list > ul > li`);
  assert.equal(row.display, "flex");
  assert.ok(px(row.gap).every(g => g >= 6), `row gap: ${row.gap}`);
  assert.equal(declared(`${P} .course-notes > label`)["white-space"], "nowrap");
  const key = declared(`${P} button`);
  assert.equal(key["min-height"], "36px");
  assert.equal(key["font-size"], "13px");
  const focus = declared(`${P} :is(button, input, select, textarea, summary):focus-visible`);
  assert.match(focus["box-shadow"] ?? "", /var\(--acc\)/, "the bevel never hides the lime focus halo");
});
