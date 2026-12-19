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

const STUDY = ".lms-study-drafts";
const TRACE = `${STUDY} :is([data-study-block], [data-study-check], [data-study-quiz], [data-study-marker-item]) > button`;

test("복습 노트: its Korean labels read in SUIT (never a mono face), 원문 보기 is a provenance line, not a key per paragraph", () => {
  const mono = rules.filter(r => r.selector.includes(STUDY) && /font-family:\s*(var\(--f-num\)|var\(--f-tag\)|monospace)/.test(r.body)).map(r => r.selector);
  assert.deepEqual(mono, [], "no study-draft text in the mono or pixel face");
  assert.equal(declared(`${STUDY} small`)["font-family"], "var(--f-ui)", "who said it: SUIT over core's system monospace");
  assert.equal(declared(`${STUDY} > section > p:first-of-type`)["font-family"], "var(--f-ui)", "course · week · status: SUIT");
  assert.equal(declared(`${STUDY} button`).border, "0", "core's 1px currentColor frame gives way to c's ring");
  const trace = declared(TRACE);
  assert.equal(trace["border-left"], "2px solid var(--ink)", "the ink rule of c's provenance line");
  assert.equal(trace["box-shadow"], "none");
  assert.match(trace["text-decoration"] ?? "", /underline/);
  assert.match(declared(`${STUDY} button:focus-visible`)["box-shadow"] ?? "", /var\(--acc\)/, "the ring never hides the lime focus halo");
});

test("복습 노트: a disclosure carries c's chevron, an empty 교재 위치 list leaves no blank band", () => {
  assert.equal(declared(`${STUDY} summary::-webkit-details-marker`).display, "none");
  assert.match(declared(`${STUDY} summary::before`).background ?? "", /var\(--chev\)/);
  assert.equal(declared(`${STUDY} details[open] > summary::before`).transform, "none");
  assert.equal(declared(`${STUDY} .lms-offline-map > ul:empty`).display, "none");
  assert.equal(declared(`${STUDY} .lms-offline-map > ul`)["list-style"], "none");
});

test("결과 평가: the thumbs are c's drawn icon (kit I.thumb), never colour emoji outside the design's faces", () => {
  const source = readFileSync(`${dir}rating.ts`, "utf8");
  assert.doesNotMatch(source, /\p{Extended_Pictographic}/u, "no emoji glyph in the rating keys");
  assert.match(source, /thumb\("up", "도움이 됐어요", I\.thumb\)/);
  assert.match(source, /thumb\("down", "아쉬워요", I\.thumb\)/);
  assert.match(declared('.c-rate-thumb[data-rate-thumb="down"] svg').transform ?? "", /rotate\(180deg\)/, "아쉬워요 is the same thumb turned over");
  assert.equal(declared('.c-rate-thumb[aria-pressed="true"] path').fill, "var(--acc)", "pressed fills lime inside the ink line");
  assert.match(declared('.c-rate-thumb[aria-pressed="true"]').outline ?? "", /transparent/, "forced colours still see the pressed key");
});

test("복습 노트: the note cards, ratings and slides share one column; 다음에 공부할 것 lists numbered candidate cards", () => {
  const column = declared("#c-npage > .lms-study-drafts");
  assert.equal(column["max-width"], "none", "core's 68ch inset no longer narrows the cards against the ratings under them");
  assert.equal(declared(".c-next-study > .next-study")["max-width"], "720px", "next-study lines up with .npage's 720px column");
  const list = declared(".c-next-study .next-study-list");
  assert.equal(list["list-style"], "none");
  assert.equal(declared(".c-next-study .next-study-list > li::before").content, "counter(next-study)", "the order stays visible as a numeral");
  assert.match(declared(".c-next-study .next-study-list > li").border ?? "", /var\(--line\)/, "each candidate is a card");
});

test("오늘: live's longer words wrap at a space — LCD captions stay in their cell, the ≤760px summary wraps part by part", () => {
  const cap = declared(".tday-live .lcd-row .cap");
  assert.equal(cap["white-space"], "normal", "a caption wraps inside its 150px cell instead of running into the next");
  assert.equal(cap["overflow-wrap"], "normal", "and only at a space, never mid-word");
  assert.ok(readFileSync(`${dir}style.css`, "utf8").replace(/\r\n/g, "\n").includes("@media (max-width: 760px) {\n  .tday-live .strip-sum {"), "the summary rule is a ≤760px rule");
  assert.equal(declared(".tday-live .strip-sum")["flex-wrap"], "wrap", "its parts wrap into rows");
  assert.equal(declared(".tday-live .strip-sum > *")["overflow-wrap"], "normal", "never a column of single syllables");
});

test("the 자료 추가 keys draw a plus the design's faces carry (U+FF0B fell to a system CJK face beside SUIT)", () => {
  for (const file of [`${dir}shell.ts`, "apps/web/src/core/dialogs.ts"])
    assert.doesNotMatch(readFileSync(file, "utf8"), /\uFF0B/, `${file}: no fullwidth plus`);
});

test("캘린더: a 제안's note and keys hang under their own event; 저장된 강의's 과목 label never breaks into 과/목", () => {
  const decide = declared(".lms-ac-decide");
  assert.equal(decide.display, "flex", "the keys sit side by side");
  assert.match(decide["border-left"] ?? "", /^2px solid var\(--line-strong\)$/, "a rule ties the row to the event above it");
  assert.equal(declared(".lms-ac-note").margin, "0", "the note is a quiet line, not a paragraph floating between rows");
  const label = declared('section[aria-label="저장된 강의 자료"] label');
  assert.equal(label["white-space"], "nowrap");
  assert.equal(label["overflow-wrap"], "normal");
});

// The start gate (start-gate.ts) opens option C on the real server. Walked at 1440 on a local server it drew a doubled
// ring inside the key field, lime keys whose bevel hid the lime focus halo, the UA arrow on the model picker, a colour
// emoji lock, 나중에 in the pixel face, 11.5px chips, and a card that replayed its entrance on every level or model picked.
const GATE = `${dir}start-gate.ts`;

test("start gate: focus is one ink ring + the lime halo — on the key field (never doubled inside it), the keys and the picker", () => {
  const field = declared(".c-gate__field:focus-within");
  assert.match(field.outline ?? "", /^2px solid var\(--ink\)$/);
  assert.match(field["box-shadow"] ?? "", /0 0 0 5px var\(--acc\)$/);
  const input = declared(".c-gate__field input:focus-visible");
  assert.deepEqual([input.outline, input["box-shadow"]], ["none", "none"], "the input draws no second ring inside the field's");
  const keys = declared(".c-gate :is(a, button, select):focus-visible");
  assert.match(keys.outline ?? "", /^2px solid var\(--ink\)$/);
  assert.equal(keys["box-shadow"], "0 0 0 5px var(--acc)", "금고에 봉인 / Google's bevel never hides the halo");
  for (const s of [".c-gate__field:focus-within", ".c-gate :is(a, button, select):focus-visible"])
    assert.equal(declared(`:root[data-theme="dark"] ${s}`)["outline-color"], "var(--acc)", `${s}: the lime ring on dark`);
});

test("start gate: the model picker takes c's chevron, 나중에 reads in SUIT, the task chips are ≥12px, a short step sits centred", () => {
  const chevron = rules.find(r => /select:not\(\[multiple\], \[size\]\)/.test(r.selector) && /background-image:\s*var\(--chev\)/.test(r.body));
  assert.ok(chevron?.selector.includes(".c-gate__pick"), "the gate's select is one of the live selects with c's chevron");
  assert.equal(px(declared(".c-gate__pick select").padding)[1], 30, "room for the chevron at the right");
  assert.match(declared(".c-gate__later").font ?? "", /var\(--f-ui\)$/, "a Korean word in the reading face, not the pixel tag face");
  assert.ok(parseFloat(declared(".c-gate__tasks .chip")["font-size"] ?? "0") >= 12);
  assert.equal(declared(".c-gate__body")["justify-content"], "center", "the one-key Google step leaves no 140px hole under it");
});

test("start gate: the lock is c's drawn icon (no colour emoji); a level or model pick keeps the card and the focus", () => {
  const source = readFileSync(GATE, "utf8");
  assert.doesNotMatch(source, /\p{Extended_Pictographic}/u, "no emoji glyph in the gate");
  assert.match(source, /<span class="lock" aria-hidden="true">\$\{I\.lock\}<\/span>/);
  assert.match(declared(".c-gate__field .lock svg").width ?? "", /^1[2-6]px$/);
  assert.match(source, /paint\(`\[data-tier="\$\{tier\}"\]\[data-level="\$\{lv\.dataset\.level\}"\]`\)/, "a level pick refocuses that level");
  assert.match(source, /paint\(`select\[data-model="\$\{tier\}"\]`\)/, "a model pick refocuses that picker");
  assert.match(source, /dataset\.step === step\) card\.innerHTML = inner;/, "a repaint within a step keeps the card, so its entrance plays once per step");
});
