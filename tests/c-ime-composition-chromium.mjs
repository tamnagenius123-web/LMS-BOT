// DP04.22 · option C under Korean IME composition, in the built app at 1440 and 390.
// Run after `node apps/web/build.mjs` with: node tests/c-ime-composition-chromium.mjs
// Composition is real Chromium composition, driven over CDP: Input.imeSetComposition starts and updates it
// (compositionstart/update, and every keydown then carries isComposing), and Input.insertText commits it
// (compositionend). While a syllable is composing, Enter, Escape, Tab and the arrow keys must not submit, choose,
// dismiss or move anything; the committed text must be exact; the first key after commit acts as for Latin input.
// Covered:
// - the ⌘K palette;
// - the notes block editor, slash menu and AI prompt;
// - the ⌘J agent composer.
// Synthetic preview data only; nothing leaves the process.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const origin = "https://fixture.invalid";
const KEYS = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38 };

async function open(browser, width, hash) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  await ctx.route("**/*", r => new URL(r.request().url()).pathname === "/" ? r.fulfill({ contentType: "text/html;charset=utf-8", body: html }) : r.abort());
  const page = await ctx.newPage(); page.setDefaultTimeout(6000);
  await page.goto(`${origin}/?mode=preview&ui=c&onboarding=0${hash}`);
  await page.waitForSelector("#c-app");
  const cdp = await ctx.newCDPSession(page);
  const ime = {
    compose: text => cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }),
    commit: text => cdp.send("Input.insertText", { text }),
    async key(key) {
      for (const type of ["rawKeyDown", "keyUp"]) await cdp.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: KEYS[key] });
      await page.waitForTimeout(60);
    },
    composing: () => page.evaluate(() => window.__composing === true),
  };
  await page.evaluate(() => {
    addEventListener("compositionstart", () => { window.__composing = true; }, true);
    addEventListener("compositionend", () => { window.__composing = false; }, true);
  });
  return { ctx, page, ime };
}

async function palette(browser, width) {
  const { ctx, page, ime } = await open(browser, width, "#today");
  await page.keyboard.press("Control+k");
  const q = page.locator("#c-cmdk-q"); await q.waitFor();
  await ime.compose("보드");
  assert.equal(await ime.composing(), true);
  const sel0 = await q.getAttribute("aria-activedescendant");
  for (const key of ["ArrowDown", "ArrowUp", "Tab", "Escape", "Enter"]) {
    await ime.key(key);
    assert.equal(await page.locator("#c-cmdk").isHidden(), false, `palette: ${key} while composing must not close it`);
    assert.equal(new URL(page.url()).hash, "#today", `palette: ${key} while composing must not choose a row`);
    assert.equal(await q.getAttribute("aria-activedescendant"), sel0, `palette: ${key} while composing must not move the selection`);
  }
  await ime.commit("보드");
  assert.equal(await q.inputValue(), "보드", `palette: the committed text is exact (got ${JSON.stringify(await q.inputValue())}, focus ${await page.evaluate(() => document.activeElement?.id)})`);
  await ime.key("Enter");
  await page.waitForFunction(() => location.hash === "#board");
  await ctx.close();
}

async function notes(browser, width) {
  const { ctx, page, ime } = await open(browser, width, "#notes/memo1");
  const blocks = page.locator("#c-blocks .blk[data-b]");
  const editable = page.locator("#c-blocks .blk.p[data-b] .ed[contenteditable='true']").last();
  await editable.waitFor();
  await editable.click(); await page.keyboard.press("End");
  const before = await editable.innerText(), count = await blocks.count();
  // the block editor: Enter while composing neither splits the block nor drops the syllable
  await ime.compose("가나");
  await ime.key("Enter");
  assert.equal(await blocks.count(), count, "block: Enter while composing must not split the block");
  await ime.commit("가나");
  assert.equal(await editable.innerText(), before + "가나", "block: the committed text is exact, once");
  await ime.key("Enter");
  await page.waitForFunction(n => document.querySelectorAll("#c-blocks .blk[data-b]").length === n + 1, count);

  // the slash menu, opened from the new empty block: arrows, Enter and Escape while composing leave it as it is
  await page.keyboard.type("/");
  const menu = page.locator(".slash[role='listbox']"); await menu.waitFor();
  await ime.compose("제"); // typing filters the menu; the selection that counts is the one composition left
  const on0 = await menu.locator("button.on").getAttribute("data-t");
  for (const key of ["ArrowDown", "Enter", "Escape"]) {
    await ime.key(key);
    assert.equal(await menu.count(), 1, `slash: ${key} while composing must not pick or dismiss`);
    assert.equal(await menu.locator("button.on").getAttribute("data-t"), on0, `slash: ${key} while composing must not move the selection`);
  }
  await ime.commit("제");
  await ime.key("Escape");
  await page.waitForFunction(() => !document.querySelector(".slash[role='listbox']"));
  await ctx.close();
}

async function prompt(browser, width) {
  const { ctx, page, ime } = await open(browser, width, "#notes/memo1");
  const editable = page.locator("#c-blocks .blk.p[data-b] .ed[contenteditable='true']").last();
  await editable.waitFor(); await editable.click(); await page.keyboard.press("End"); await page.keyboard.press("Enter");
  await page.keyboard.press(" ");
  const ask = page.locator("#c-ai-in"); await ask.waitFor();
  await ask.fill("");
  const proposals = () => page.locator("#c-blocks .blk.ai:not([data-ask])").count();
  const n0 = await proposals();
  await ime.compose("요약");
  for (const key of ["Enter", "Escape"]) {
    await ime.key(key);
    assert.equal(await ask.count(), 1, `prompt: ${key} while composing must not close the prompt`);
    assert.equal(await proposals(), n0, `prompt: ${key} while composing must not send it`);
  }
  await ime.commit("요약");
  assert.equal(await ask.inputValue(), "요약", "prompt: the committed text is exact");
  await ime.key("Enter");
  await page.waitForFunction(n => document.querySelectorAll("#c-blocks .blk.ai:not([data-ask])").length > n, n0);
  await ctx.close();
}

async function composer(browser, width) {
  const { ctx, page, ime } = await open(browser, width, "#today");
  await page.keyboard.press("Control+j");
  const area = page.locator(".ap-compose textarea"); await area.waitFor({ state: "visible" });
  await area.focus();
  await ime.compose("질문");
  for (const key of ["Escape", "Tab"]) {
    await ime.key(key);
    assert.equal(await page.locator("#c-app.panel-open").count(), 1, `composer: ${key} while composing must not close the panel`);
    assert.equal(await area.evaluate(a => a === document.activeElement), true, `composer: ${key} while composing must not move focus`);
  }
  await ime.commit("질문");
  assert.equal(await area.inputValue(), "질문", "composer: the committed text is exact");
  await ctx.close();
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const failures = [];
try {
  for (const width of [1440, 390]) for (const [name, run] of Object.entries({ palette, notes, prompt, composer })) {
    try { await run(browser, width); console.log(`ok   ${name} @${width}`); }
    catch (error) { failures.push(`${name} @${width}: ${error.message.split("\n")[0]}`); console.log(`FAIL ${name} @${width}: ${error.message.split("\n")[0]}`); }
  }
} finally { await browser.close(); }
assert.deepEqual(failures, [], "every option C text entry holds still while a Hangul syllable is composing");
console.log("PASS DP04.22 option C under IME composition at 1440 and 390: palette, block editor, slash menu, AI prompt, agent composer");
