// DP04.36: no dead controls in option C live mode, part 2 (DP04.35 covers Today, Courses, Calendar, Board and the
// palette). Over the built live app (DP04.8's mountLiveApp on DP04.6's `full` scenario, plus this file's synthetic
// study pages, runs, AI key and Google Workspace answers), every enabled control inside the Notes view (with SK06.1's
// next-study slot) and the 설정 view (the account panel: connection, timetable, course notes, memory, recording and
// transcription; the AI key, Google Workspace, run history and screen panes) is activated on a fresh load, one at a
// time, at 1440 and 390. Each must show one of three outcomes:
//   request — a gateway request starts (any same-origin request: mountLiveApp aborts every other origin),
//   view    — the URL changes, a dialog, file chooser or disclosure opens, focus moves, or the visible view changes,
//   says    — and when the only change is text, it must not claim a save that only lives in this tab: a control whose
//             new wording says 저장 while its effect stays in localStorage and no write reached the gateway fails.
// Text inputs are fields, not controls: their submit buttons are what is activated. Preview mode is out of scope.
//   node apps/web/build.mjs && node tests/c-dead-controls-2-chromium.mjs
// DEAD_CONTROLS_INVENTORY=1 prints every activation and its outcome; DEAD_CONTROLS_ONLY=settings/set runs one view/state.
// Synthetic data only; nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dead-controls-2.invalid";
const [A, B] = FULL_COURSES.map(c => c.id);
const DAY = "2026-09-15";

const draft = (id, courseKey, weekKey) => ({ draft: { artifactId: `test-study/${id}`, revisionId: "1" }, title: `${id} 복습`, overview: "합성 개요",
  courseKey, weekKey, state: "draft", observedAt: "2026-09-14T00:00:00.000Z", publication: null, units: [], violations: [] });
const attempt = o => ({ taskType: "study-page", day: DAY, outcome: "success", failureCause: null, reason: null, route: "generation",
  model: "fixture/model", settledUSD: 0.02, durationMs: 1200, ...o });
const RUNS = { day: DAY, today: { day: DAY, settledUSD: 0.02, heldUSD: 0, unknownCostAttempts: 0, totalUSD: 0.02, reconciliation: "reconciled", issues: [] },
  runs: [{ taskType: "study-page", outcome: "success", attempts: [attempt({})] }] };
/** One material pasted earlier through core's 자료 추가 dialog (core keeps it in this browser and says so). */
const MATERIAL = { id: "0123456789abcdef0123456789abcdef", created: Date.parse("2026-09-14T00:00:00Z"),
  material: { course: "테스트 과목 A", title: "테스트 과목 A 공지", kind: "notice", body: "테스트 과목 A 공지\n2026년 9월 30일까지 과제를 제출하세요.\n1단원 복습: 합성 본문", sourceDate: "" } };
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];

/** The surfaces' own answers on top of the `full` scenario. `variant` "set" has a key and Google connected; "unset" has
 *  neither; "material" is "unset" with one pasted material already in this browser, opened as its notes page. */
function answers(variant) {
  const connected = variant === "set";
  return (method, path, body) => {
    if (path === "/api/student/study-drafts") return [200, { drafts: [draft("A-W38", A, "2026-W38"), draft("B-W37", B, "2026-W37")], cursor: null }];
    if (path === "/api/student/runs") return [200, RUNS];
    if (path === "/api/student/course-notes") { // one saved lecture note per course, so the list, open, edit and save controls show
      const note = { noteId: "b".repeat(64), title: "1주차 강의 노트", revisionId: "c".repeat(64) };
      if (body?.action === "list") return [200, { context: "d".repeat(64), cursor: null, notes: [note] }];
      if (body?.action === "read") return [200, { note: { ...note, courseId: body.courseId, body: "합성 노트 본문" } }];
      return [200, { note: { ...note, courseId: body?.courseId, title: body?.title ?? note.title, body: body?.body ?? "", revisionId: "e".repeat(64) } }];
    }
    if (path === "/api/student/ai-key" && method === "GET") return [200, connected ? { status: "connected", models: ["fixture/model"], credits: null } : { status: "none" }];
    if (path === "/api/student/ai-key") return [200, { status: "connected", models: ["fixture/model"], credits: null }];
    if (path === "/api/student/ai-key/disconnect") return [200, { status: "none" }];
    if (path === "/api/student/workspace-proof") return [200, { status: "ok", operations: OPS.map(operation => connected
      ? { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }
      : { operation, status: "missing", reason: "not_connected", recordedAt: null, remoteId: null }) }];
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: [{ threadId: "t1", subject: "합성 메일", date: "2026-09-14T00:00:00.000Z", sender: "Prof. Test" }] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [{ folderId: "f1", name: "합성 폴더" }] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [] }];
    if (path.startsWith("/api/student/workspace")) return [200, { status: "ok" }];
    return null;
  };
}

/** Enabled, visible controls inside the view section, in document order, with a key that survives a reload. */
const ENUMERATE = view => {
  const sel = "button, a[href], summary, select, input[type=checkbox], input[type=radio], input[type=file], [role=button], [role=tab], [role=switch], [role=menuitem], [role=checkbox], [role=radio]";
  const root = document.getElementById(`v-${view}`);
  const seen = new Map();
  return [...root.querySelectorAll(sel)].filter(e => {
    if (e.matches("input[type=file]")) return !e.disabled && !e.closest("details:not([open]) > :not(summary)"); // usually hidden behind its label button
    // checkVisibility: a control inside a closed <details> is not visible to the student (its box can still measure)
    return e.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) && !e.disabled && e.getAttribute("aria-disabled") !== "true" && !e.closest("[inert]");
  }).map(e => {
    const region = e.closest("section[aria-labelledby], section[aria-label], [role=region], [role=group][aria-label], aside[aria-label], details, form[aria-label]");
    const regionName = region ? (region.getAttribute("aria-label") || document.getElementById(region.getAttribute("aria-labelledby") ?? "")?.textContent
      || region.querySelector("summary")?.textContent || "") : "";
    const name = (e.getAttribute("aria-label") || (e.tagName === "SELECT" ? e.getAttribute("name") || e.id : e.textContent) || e.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 60);
    const base = `${e.tagName.toLowerCase()}${e.type && e.tagName === "INPUT" ? ":" + e.type : ""} 「${name}」 in 「${regionName.replace(/\s+/g, " ").trim().slice(0, 30)}」`;
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    return n > 1 ? `${base} #${n}` : base;
  });
};

/** What the student can perceive, plus what the tab stored. */
const SNAPSHOT = view => {
  const root = document.getElementById(`v-${view}`);
  const attrs = [...document.querySelectorAll("[aria-expanded], details, dialog, [aria-pressed], [aria-checked], [aria-selected], [hidden]")]
    .map(e => `${e.getAttribute("aria-expanded")}|${e.open ?? ""}|${e.getAttribute("aria-pressed")}|${e.getAttribute("aria-checked")}|${e.getAttribute("aria-selected")}|${e.hidden}`).join(",");
  const store = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); store[k] = localStorage.getItem(k); } } catch { /* blocked */ }
  const values = [...document.querySelectorAll("select, input[type=checkbox], input[type=radio]")].map(e => e.type === "checkbox" || e.type === "radio" ? e.checked : e.value).join(",");
  return { url: location.href, text: document.body.innerText, view: root?.innerText ?? "", attrs, values, theme: document.documentElement.getAttribute("data-theme") + "|" + document.documentElement.className,
    focus: document.activeElement ? document.activeElement.outerHTML.slice(0, 120) : "", dialogs: document.querySelectorAll("dialog[open], [role=dialog]:not([hidden]), [aria-modal=true]").length, store };
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

async function load(width, view, variant) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, reducedMotion: "reduce", serviceWorkers: "block",
    permissions: [] });
  const net = await mountLiveApp(context, { html, origin, answer: answers(variant) });
  const page = await context.newPage(); page.setDefaultTimeout(8_000);
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  // a native confirm() is the control's own question: it is answered yes, so what the control does is still observed
  const asked = []; page.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); });
  await page.clock.setFixedTime(new Date("2026-09-15T00:40:00Z"));
  if (variant === "material") await page.addInitScript(([key, record]) => { try { localStorage.setItem(key, record); } catch { /* blocked */ } },
    [`lms-bot.v1.live.record.${MATERIAL.id}`, JSON.stringify(MATERIAL)]);
  await page.goto(`${origin}/?ui=c&onboarding=0#${view}${variant === "material" ? `/mat-${MATERIAL.id}` : ""}`);
  await page.locator(`#v-${view}`).waitFor();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
  return { context, page, net, errors, asked };
}

const CONTROL = "button, a[href], summary, select, input[type=checkbox], input[type=radio], input[type=file], [role=button], [role=tab], [role=switch], [role=menuitem], [role=checkbox], [role=radio]";
/** The element ENUMERATE listed as `key` (same filter, same order). */
async function handleOf(page, view, key) {
  const keys = await page.evaluate(ENUMERATE, view);
  const index = keys.indexOf(key);
  if (index < 0) return null;
  return (await page.evaluateHandle(([v, i, sel]) => [...document.getElementById(`v-${v}`).querySelectorAll(sel)].filter(e => {
    if (e.matches("input[type=file]")) return !e.disabled && !e.closest("details:not([open]) > :not(summary)");
    return e.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) && !e.disabled && e.getAttribute("aria-disabled") !== "true" && !e.closest("[inert]");
  })[i], [view, index, CONTROL])).asElement();
}

/** Uses the control the way a student would; returns a reason when it cannot be used here, else null. */
async function perform(page, handle) {
  const tag = await handle.evaluate(e => e.tagName === "INPUT" ? `input:${e.type}` : e.tagName.toLowerCase());
  if (tag === "select") {
    const other = await handle.evaluate(e => [...e.options].find(o => !o.selected && !o.disabled)?.value ?? null);
    if (other === null) return "a select with one option";
    await handle.selectOption(other, { timeout: 2_000 }).catch(() => handle.evaluate((e, v) => {
      e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
    }, other));
  } else if (tag === "input:file") {
    return "a file input (opens the system picker through its label)";
  } else if (await handle.evaluate(e => e.hasAttribute("data-c-hold"))) {
    // a hold-to-confirm key (notes.ts holdKeys): its hint already says to hold, so it is held as the student would
    await handle.scrollIntoViewIfNeeded().catch(() => {});
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down(); await page.waitForTimeout(1_200); await page.mouse.up();
  } else {
    await handle.scrollIntoViewIfNeeded().catch(() => {});
    await handle.click({ timeout: 3_000 }).catch(async () => handle.evaluate(e => e.click()));
  }
  return null;
}
const settle = async page => { await page.waitForTimeout(700); await page.waitForLoadState("networkidle").catch(() => {}); };

/** Fills a form's empty required fields with synthetic values, as a student would before sending it again. */
const FILL = submit => {
  for (const f of submit.form.querySelectorAll("input, textarea, select")) {
    if (f.checkValidity()) continue;
    if (f.type === "checkbox" || f.type === "radio") f.checked = true;
    else if (f.tagName === "SELECT") f.selectedIndex = [...f.options].findIndex(o => !o.disabled && o.value);
    else f.value = f.type === "email" ? "prof.test@example.edu" : f.type === "url" ? "https://example.edu/x" : "합성 입력";
    f.dispatchEvent(new Event("input", { bubbles: true })); f.dispatchEvent(new Event("change", { bubbles: true }));
  }
};

/** On a fresh load, uses each control in `path` but the last as setup, then activates the last and returns its outcome
 *  plus the controls that only appeared because of it. */
async function activate(width, view, variant, path) {
  const { context, page, net, errors, asked } = await load(width, view, variant);
  const key = path.at(-1);
  try {
    for (const step of path.slice(0, -1)) {
      const h = await handleOf(page, view, step);
      if (!h) return { key, outcome: "gone", detail: `setup step ${step} is not there` };
      await perform(page, h); await settle(page);
    }
    const keysBefore = await page.evaluate(ENUMERATE, view);
    const handle = await handleOf(page, view, key);
    if (!handle) return { key, outcome: "gone", detail: "not present on a fresh load" };
    // a submit whose form has an empty required field: the browser itself names the field instead of sending
    const invalid = await handle.evaluate(e => e.type === "submit" && !!e.form && !e.form.checkValidity());
    const before = await page.evaluate(SNAPSHOT, view);
    const callsBefore = net.calls.length, askedBefore = asked.length;
    let chooser = false; page.once("filechooser", () => { chooser = true; });
    let navigated = false; page.once("framenavigated", f => { if (f === page.mainFrame()) navigated = true; });
    const unusable = await perform(page, handle);
    if (unusable) return { key, outcome: "view", detail: unusable };
    await settle(page);
    const requests = net.calls.slice(callsBefore); // every same-origin call is the gateway (mountLiveApp aborts the rest)
    if (navigated) return { key, outcome: "view", detail: "the page navigated", requests };
    if (invalid && !requests.length) {
      // then filled in and sent again: the filled form must reach the gateway or say why it cannot
      const sent = net.calls.length, shown = await page.evaluate(SNAPSHOT, view);
      await handle.evaluate(FILL);
      await perform(page, handle); await settle(page);
      const again = net.calls.slice(sent), filled = await page.evaluate(SNAPSHOT, view);
      if (again.length) return { key, outcome: "request", detail: `empty: the browser names the required field; filled: ${again.join(", ")}`, requests: again };
      if (filled.text !== shown.text) return { key, outcome: "says", detail: `empty: the browser names the required field; filled: ${filled.text.split("\n").filter(l => !shown.text.includes(l)).join(" / ").slice(0, 120)}` };
      return { key, outcome: "dead", detail: "empty: the browser names the required field; filled: nothing observable" };
    }
    const after = await page.evaluate(SNAPSHOT, view);
    const appeared = (await page.evaluate(ENUMERATE, view)).filter(k => !keysBefore.includes(k));
    const storeChanged = JSON.stringify(after.store) !== JSON.stringify(before.store);
    const writes = requests.filter(c => !c.startsWith("GET "));
    const newText = after.text.split("\n").filter(l => !before.text.includes(l)).join(" / ").slice(0, 160);
    const r = (outcome, detail) => ({ key, outcome, detail, requests, appeared });
    if (storeChanged && !writes.length && /저장(했|됐|되었|완료)/.test(newText)) return r("tab-only", `claims a save with only a local change: ${newText}`);
    if (requests.length) return r("request", requests.join(", "));
    if (asked.length > askedBefore) return r("view", `asked 「${asked.at(-1)}」, then: ${newText || (after.url !== before.url ? after.url.slice(origin.length) : "no visible change")}`);
    if (chooser) return r("view", "a file chooser opened");
    if (after.url !== before.url) return r("view", `→ ${after.url.slice(origin.length)}`);
    if (after.dialogs !== before.dialogs) return r("view", "a dialog opened");
    if (after.attrs !== before.attrs) return r("view", `a disclosure or state toggled${newText ? `: ${newText}` : ""}`);
    if (after.text !== before.text) return r("says", newText || "the visible text changed");
    if (after.values !== before.values || after.theme !== before.theme) return r("view", storeChanged ? "a preference changed and was kept" : "a value changed");
    if (after.focus !== before.focus) return r("view", "focus moved");
    return { ...r("dead", storeChanged ? "only localStorage changed" : "nothing observable"), errors: [...errors] };
  } finally { await context.close(); }
}

const VIEWS = [["notes", "set"], ["notes", "material"], ["settings", "set"], ["settings", "unset"]];
const findings = [], inventory = [];
try {
  for (const width of [1440, 390]) {
    // The AI key's 확인하고 연결 with an empty field names the empty field, not a feature that is "not ready yet".
    const k = await load(width, "settings", "unset");
    const pane = k.page.getByRole("region", { name: "AI 모델 연결" });
    const sent = k.net.calls.length;
    await pane.getByRole("button", { name: "확인하고 연결" }).click();
    await pane.getByText("게이트웨이 API 키를 붙여넣어 주세요.").waitFor();
    assert.doesNotMatch(await pane.innerText(), /준비 중이에요/, `${width}: an empty key is not reported as a feature not ready`);
    assert.equal(await k.page.evaluate(() => document.activeElement?.id), "c-ai-key", `${width}: focus goes to the empty key field`);
    assert.deepEqual(k.net.calls.slice(sent), [], `${width}: an empty key sends nothing`);
    await k.context.close();

    // U106: 노트 저장 with a title of only spaces passes the browser's required check, so the pane itself names the empty
    // title and puts focus on it; nothing is sent.
    const n = await load(width, "settings", "set");
    const notes = n.page.getByRole("region", { name: "강의 노트", exact: true });
    await notes.getByRole("combobox", { name: "과목" }).selectOption({ index: 1 }); await settle(n.page);
    await notes.getByRole("button", { name: "새 노트" }).click();
    const title = notes.getByLabel("노트 제목");
    await title.fill("   "); await notes.getByLabel("노트 본문").fill("합성 본문: 실습은 102호");
    const noteCalls = n.net.calls.length;
    await notes.getByRole("button", { name: "노트 저장" }).click();
    await notes.getByText("노트 제목을 입력해 주세요.").waitFor({ timeout: 3000 });
    assert.equal(await title.evaluate(t => t === document.activeElement), true, `${width}: focus goes to the empty note title`);
    assert.deepEqual(n.net.calls.slice(noteCalls), [], `${width}: a spaces-only title sends nothing`);
    assert.equal(await notes.getByLabel("노트 본문").inputValue(), "합성 본문: 실습은 102호", `${width}: the body is kept`);
    await n.context.close();

    for (const [view, variant] of VIEWS.filter(([v, x]) => !process.env.DEAD_CONTROLS_ONLY || process.env.DEAD_CONTROLS_ONLY === `${v}/${x}`)) {
      const first = await load(width, view, variant);
      const keys = await first.page.evaluate(ENUMERATE, view);
      await first.context.close();
      assert.ok(keys.length > 0, `${view}/${variant} @${width}: controls enumerated`);
      // breadth first, three levels: each control on the page, then each control that only appeared because of one, and so on
      const queue = keys.map(k => [k]), tried = new Set(keys);
      while (queue.length) {
        const path = queue.shift();
        const r = await activate(width, view, variant, path);
        const label = path.join(" → ");
        inventory.push({ width, view, variant, ...r, key: label });
        if (process.env.DEAD_CONTROLS_INVENTORY) console.log(`${width}\t${view}/${variant}\t${r.outcome}\t${label}\t${r.detail}`);
        if (r.outcome === "dead" || r.outcome === "tab-only" || r.outcome === "gone") findings.push(`${width} ${view}/${variant}: ${label} — ${r.outcome} (${r.detail})`);
        if (path.length < 3) for (const k of r.appeared ?? []) if (!tried.has(k)) { tried.add(k); queue.push([...path, k]); }
      }
    }
  }
} finally { await browser.close(); }

assert.deepEqual(findings, [], `dead controls:\n${findings.join("\n")}`);
const counts = inventory.reduce((a, r) => ({ ...a, [r.outcome]: (a[r.outcome] ?? 0) + 1 }), {});
console.log(`PASS: option C live Notes and 설정 have no dead controls at 1440 and 390 (${inventory.length} activations: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}).`);
