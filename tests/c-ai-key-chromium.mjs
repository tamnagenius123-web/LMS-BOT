// DP04.2: option C 설정 · AI 모델 연결 over the student gateway-key routes (synthetic, same-origin). The key is typed
// once, sent as the only body field, emptied from the field, and never present in the page afterwards. Build first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-ai-key.invalid", KEY = "synthetic-test-key-0000";
const connected = { status: "connected", models: ["deepseek-v4.1-flash", "glm-5.3-flash"], credits: { remaining: 3840, quota: 5000, renews: "2026-10-01" } };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(8000);
      let state = { status: "none" }; const posts = [];
      await page.route("**/*", route => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
          verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
        if (url.pathname === "/api/student/ai-key" && req.method() === "GET") return route.fulfill({ json: state });
        if (url.pathname === "/api/student/ai-key") { posts.push(req.postDataJSON()); state = connected; return route.fulfill({ json: state }); }
        if (url.pathname === "/api/student/ai-key/disconnect") { state = { status: "none" }; return route.fulfill({ json: state }); }
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin + "/?ui=c&onboarding=0#settings");
      const pane = page.locator(".set-ai");
      const field = pane.getByLabel("게이트웨이 API 키");
      await field.waitFor();
      assert.equal(await field.getAttribute("type"), "password");
      await field.fill(KEY);
      await pane.getByRole("button", { name: "확인하고 연결" }).click();
      await pane.getByText("연결됨").waitFor();
      assert.deepEqual(posts, [{ key: KEY }]);
      assert.equal(await pane.locator("[role=meter]").getAttribute("aria-valuenow"), "77");
      const dom = await page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll("input")].map(i => i.value).join(""));
      assert.ok(!dom.includes(KEY), "the key never stays in the page");
      await pane.getByRole("button", { name: "연결 끊기" }).click();
      await pane.getByLabel("게이트웨이 API 키").waitFor();
      assert.match(await pane.innerText(), /키 없음/);
    } finally { await ctx.close(); }
  }

  // U112: the pane always says what is connected. Each scenario scripts the POST answer and the stored key the GET
  // re-read returns afterwards (the gateway never touches a stored key on a refused or unanswered new key).
  const scenario = async (width, { stored, post, after = () => stored, title }, steps) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(8000);
      const seen = { gets: 0, posts: 0, view: stored };
      await page.route("**/*", route => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
          verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
        if (url.pathname === "/api/student/ai-key" && req.method() === "GET") {
          seen.gets++; const v = seen.view;
          return v === 503 ? route.fulfill({ status: 503, json: { status: "unavailable" } }) : route.fulfill({ json: v });
        }
        if (url.pathname === "/api/student/ai-key") {
          seen.posts++; seen.view = after();
          return post === 503 ? route.fulfill({ status: 503, json: { status: "unavailable" } }) : route.fulfill({ json: post });
        }
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin + "/?ui=c&onboarding=0#settings");
      const pane = page.locator(".set-ai");
      await pane.locator("#c-ai-why").waitFor();
      await steps(page, pane, seen);
      const dom = await page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll("input")].map(i => i.value).join(""));
      assert.ok(!dom.includes(KEY), `${width} ${title}: the key never stays in the page`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} ${title}: no horizontal scroll`);
    } finally { await ctx.close(); }
  };
  const why = pane => pane.locator("#c-ai-why");
  const rotate = async pane => {
    await pane.getByRole("button", { name: "키 바꾸기" }).click();
    const t = await pane.innerText();
    assert.match(t, /연결됨/, "while rotating the connected key is still named");
    assert.doesNotMatch(t, /키 없음/);
    assert.match(await why(pane).innerText(), /새 키를 확인하기 전까지 지금 키를 그대로 써요/);
  };
  const submit = async (pane, label) => { await pane.getByLabel("게이트웨이 API 키").fill(KEY); await pane.getByRole("button", { name: label }).click(); };
  for (const width of [1440, 390]) {
    await scenario(width, { stored: connected, title: "rotate then cancel" }, async (page, pane) => {
      await rotate(pane);
      await pane.getByLabel("새 게이트웨이 API 키").waitFor();
      await pane.getByRole("button", { name: "취소" }).click();
      await pane.getByRole("button", { name: "키 바꾸기" }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-ai")), "rotate", "취소 returns focus to 키 바꾸기");
      assert.equal(await pane.getByLabel("게이트웨이 API 키").count(), 0);
    });
    await scenario(width, { stored: connected, post: { status: "invalid", reason: null }, title: "rotate refused" }, async (page, pane, seen) => {
      await rotate(pane); await submit(pane, "새 키 확인");
      await why(pane).filter({ hasText: "게이트웨이가 새 키를 받지 않았어요" }).waitFor();
      assert.match(await why(pane).innerText(), /이전 키는 그대로 연결돼 있어요/);
      assert.match(await pane.innerText(), /연결됨/);
      assert.equal(seen.posts, 1); assert.ok(seen.gets >= 2, "the stored key is re-read after the answer");
    });
    await scenario(width, { stored: connected, post: connected, title: "rotate replaced" }, async (page, pane) => {
      await rotate(pane); await submit(pane, "새 키 확인");
      await why(pane).filter({ hasText: "새 키로 바꿨어요 · 이전 키는 더 쓰지 않아요" }).waitFor();
    });
    await scenario(width, { stored: { status: "none" }, post: { status: "unreachable" }, title: "first key unanswered" }, async (page, pane, seen) => {
      await submit(pane, "확인하고 연결");
      await why(pane).filter({ hasText: "키는 등록되지 않았어요" }).waitFor();
      const t = await pane.innerText();
      assert.doesNotMatch(t, /그대로/, "kept only when a key is known");
      assert.match(t, /키 없음/);
      await pane.getByLabel("게이트웨이 API 키").waitFor();
      assert.ok(seen.gets >= 2);
    });
    await scenario(width, { stored: 503, title: "no answer then recheck" }, async (page, pane, seen) => {
      await why(pane).filter({ hasText: "키가 등록됐는지 확인하지 못했어요" }).waitFor();
      assert.doesNotMatch(await pane.innerText(), /그대로/);
      await pane.getByLabel("게이트웨이 API 키").waitFor();
      seen.view = connected;
      await pane.getByRole("button", { name: "다시 확인" }).click();
      await pane.getByText("연결됨").waitFor();
    });
  }
  console.log("PASS: option C settings registers the gateway key once, never keeps it in the page, disconnects, and always names the connected key through rotate, cancel, refusal and no answer (1440, 390).");
} finally { await browser.close(); }
