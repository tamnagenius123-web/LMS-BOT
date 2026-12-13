// Built-app UI acceptance with synthetic API responses. No school or model calls.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const origin = "https://inbox.synthetic.invalid", courseKey = "2099-1/SYNTHETIC/01";
const body = "시험 예시는 시험 공지와 다릅니다. 🔔 긴급 확인.";
function evidence(text, start = body.indexOf(text)) { return { start, end: start + text.length, text }; }
const exam = evidence("시험", body.lastIndexOf("시험"));
const classification = { categories: [{ kind: "exam", evidence: exam }],
  urgency: { level: "explicit_urgent", evidence: [evidence("긴급 확인")] } };
const pin = { artifactId: "raw/synthetic/exam", revisionId: "revision-01" };
const item = { ...pin, title: "시험 일정", kind: "notice", modifiedAt: "2099-01-01T01:00:00Z", classification };
// U59: the same notice as Canvas sends it, HTML with a script, event attributes and a link. Its evidence spans are
// judged on the stored HTML; the dialog shows the text projection and marks the same words.
const htmlBody = "<p>시험 예시는 <b>시험</b> 공지와 다릅니다.</p><p onclick=\"steal()\">🔔 " +
  "<a href=\"https://lms.synthetic.invalid/notice\" onclick=\"steal()\">긴급 확인</a>.</p><script>steal()</script>";
const shown = "시험 예시는 시험 공지와 다릅니다.\n\n🔔 긴급 확인.";
const htmlSpan = (text, start) => ({ start, end: start + text.length, text });
const htmlExam = htmlSpan("시험", htmlBody.indexOf("<b>시험") + 3), htmlUrgent = htmlSpan("긴급 확인", htmlBody.indexOf("긴급 확인"));
const htmlPin = { artifactId: "raw/synthetic/html", revisionId: "revision-01" };
const htmlItem = { ...htmlPin, title: "HTML 공지", kind: "notice", modifiedAt: "2099-01-01T02:00:00Z",
  classification: { categories: [{ kind: "exam", evidence: htmlExam }], urgency: { level: "explicit_urgent", evidence: [htmlUrgent] } } };
// U91: a notice whose body is only a poster image was not judged; the row says to read it in the LMS.
const posterItem = { artifactId: "raw/synthetic/poster", revisionId: "revision-01", title: "중간고사 포스터", kind: "notice",
  modifiedAt: "2099-01-01T03:00:00Z", classification: null, unreadable: "image" };
const posterBody = '<p><img src="https://lms.synthetic.invalid/files/9/preview" alt="중간고사는 2099년 3월 10일"></p>';
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const option of ["a", "b", "c", "d"]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
    try {
      let outcome = "authorized", external = 0;
      const reads = [];
      await ctx.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) { external++; return route.abort(); }
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "synthetic",
          credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", updatedAt: null,
          courses: [{ id: courseKey, name: "합성 과목", schedule: "월 1교시", room: null }] } });
        if (url.pathname === "/api/student/inbox") return route.fulfill({ json: { roundId: "round-1", sequence: 1, cursor: null, baseline: false,
          courses: [{ courseKey, state: "known", items: [item, htmlItem, { ...item, title: "분류 없는 과제", kind: "assignment", artifactId: "raw/other", classification: null },
            posterItem] }] } });
        if (url.pathname === "/api/student/course-notices" && req.postDataJSON()?.action === "read") {
          reads.push(req.postDataJSON());
          if (req.postDataJSON().artifactId === htmlPin.artifactId) return route.fulfill({ json: { ...htmlPin, title: htmlItem.title, body: htmlBody } });
          if (req.postDataJSON().artifactId === posterItem.artifactId) return route.fulfill({ json: { artifactId: posterItem.artifactId,
            revisionId: posterItem.revisionId, title: posterItem.title, body: posterBody, sourceUrl: "https://lms.synthetic.invalid/poster", attachmentCount: 0 } });
          if (outcome === "denied") return route.fulfill({ status: 403, json: { status: "forbidden" } });
          return route.fulfill({ json: { ...pin, title: item.title, body: outcome === "stale" ? "새 본문" : body } });
        }
        return route.fulfill({ status: 503, json: { status: "unavailable" } });
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(10_000);
      await page.goto(origin + "/?ui=" + option + "&onboarding=0#today");
      const inbox = page.locator("[data-lms-region=inbox]:visible");
      const entry = inbox.locator("article").filter({ hasText: item.title });
      await inbox.getByText("분류 모름", { exact: true }).waitFor();
      assert.equal(reads.length, 0);
      const dialog = page.getByRole("dialog", { name: "원문 보기", exact: true });
      const original = dialog.locator(".lms-source__text");
      for (const [label, expected] of [["시험", exam], ["긴급 명시", evidence("긴급 확인")]]) {
        await entry.getByRole("button", { name: label, exact: true }).click();
        const mark = original.locator("mark");
        await mark.waitFor();
        assert.equal(await mark.textContent(), expected.text);
        assert.equal(await mark.evaluate(node => node.previousSibling.textContent.length), expected.start);
        assert.equal(await original.textContent(), body);
        await dialog.getByRole("button", { name: "닫기", exact: true }).click();
      }
      for (const [mode, message] of [["stale", "분류 근거가 현재 원문과 일치하지 않아요."], ["denied", "조회 권한을 다시 확인해 주세요."]]) {
        outcome = mode;
        await entry.getByRole("button", { name: "시험", exact: true }).click();
        await dialog.getByText(message, { exact: false }).waitFor();
        assert.equal(await original.locator("mark").count(), 0);
        assert.ok(!(await original.textContent()).includes(exam.text));
        await dialog.getByRole("button", { name: "닫기", exact: true }).click();
      }
      assert.equal(reads.length, 4);
      for (const { requestId, ...intent } of reads) {
        assert.ok(requestId);
        assert.deepEqual(intent, { action: "read", courseKey, ...pin });
      }
      const htmlEntry = inbox.locator("article").filter({ hasText: htmlItem.title });
      const offset = mark => mark.evaluate(node => {
        const range = document.createRange(); range.setStart(node.closest(".lms-source__text"), 0); range.setEndBefore(node);
        return range.toString().length;
      });
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        for (const [label, words, at] of [["시험", "시험", shown.lastIndexOf("시험")], ["긴급 명시", "긴급 확인", shown.indexOf("긴급 확인")]]) {
          await htmlEntry.getByRole("button", { name: label, exact: true }).click();
          const mark = original.locator("mark");
          await mark.waitFor();
          assert.equal(await mark.textContent(), words);
          assert.equal(await offset(mark), at, "the span judged on the stored HTML marks the same words");
          assert.equal(await original.textContent(), shown);
          assert.equal(await original.locator("script, [onclick], b, p").count(), 0, "no markup or handler survives");
          assert.deepEqual(await original.getByRole("link", { name: "긴급 확인", exact: true }).evaluate(a => [a.href, a.target, a.rel]),
            ["https://lms.synthetic.invalid/notice", "_blank", "noopener noreferrer"]);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "fits " + width + "px");
          if (option === "c") await page.screenshot({ path: (process.env.U59_SHOTS ?? "/tmp") + `/dialog-html-${width}-${label === "시험" ? "exam" : "urgent"}.png` });
          await dialog.getByRole("button", { name: "닫기", exact: true }).click();
        }
        const poster = inbox.locator("article").filter({ hasText: posterItem.title });
        await poster.getByText("본문이 이미지로만 되어 있어요 · LMS에서 확인해 주세요", { exact: true }).waitFor();
        assert.doesNotMatch(await poster.textContent(), /분류 모름/, "an image-only notice is not shown as unclassified text");
        assert.equal(await poster.locator("[data-inbox-evidence]").count(), 0, "no judgment is offered for it");
        const box = await poster.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5, `the image-only row fits ${width}px`);
        if (option === "c") await poster.screenshot({ path: (process.env.U59_SHOTS ?? "/tmp") + `/u91-poster-${width}.png` });
        await poster.getByRole("button", { name: "본문 열기", exact: true }).click();
        await original.getByText("본문이 이미지로만 되어 있어요 · LMS에서 확인해 주세요", { exact: true }).waitFor();
        assert.doesNotMatch(await dialog.textContent(), /본문이 비어 있어요|2099년 3월 10일/, "never empty, and the alt text is not shown as body");
        assert.equal(await dialog.getByRole("link", { name: "LMS에서 원문 열기 ↗", exact: true }).count(), 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the dialog fits " + width + "px");
        if (option === "c") { await page.waitForTimeout(600); await page.screenshot({ path: (process.env.U59_SHOTS ?? "/tmp") + `/u91-dialog-${width}.png` }); }
        await dialog.getByRole("button", { name: "닫기", exact: true }).click();
      }
      assert.equal(external, 0);
      console.log(option + ": exact category and urgency spans, null label, stale and denied original; HTML original read as text with spans marked at 390 and 1440; image-only row and dialog worded at 390 and 1440");
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); }
