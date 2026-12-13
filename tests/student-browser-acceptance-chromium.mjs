// Explicit loopback-only regression for the manual acceptance dashboard.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const script = fileURLToPath(new URL("../scripts/run-student-browser-acceptance.mjs", import.meta.url));
const version = "70c29faa-98d6-4071-96ad-a5f2947ed487";
const stages = ["authenticate", "first_collection", "timetable", "notice_body", "note_save", "note_reopen"];
const canary = { login: "synthetic-private-login", password: "synthetic-private-password",
  note: "synthetic-private-note", cookie: "synthetic-private-cookie" };
const dir = await mkdtemp(join(tmpdir(), "student-browser-acceptance-"));
const server = createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8",
    "set-cookie": "test_session=" + canary.cookie + "; HttpOnly; SameSite=Strict; Path=/" });
  res.end('<link rel="icon" href="data:,"><label>Login<input></label><label>Password<input type="password"></label><label>Note<textarea></textarea></label>');
});
let browser;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const gateway = "http://127.0.0.1:" + server.address().port;
  const dashboard = join(dir, "dashboard.html");
  execFileSync(process.execPath, [script, "--gateway", gateway, "--version", version, "--dashboard", dashboard, "--no-open"]);
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

  for (const [name, expected] of [
    ["success", stages.map(() => "passed")],
    ["failure", ["passed", "failed", "pending", "pending", "pending", "pending"]],
    ["stopped", ["passed", "passed", "stopped", "pending", "pending", "pending"]],
  ]) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    try {
      const requests = [], errors = [];
      await context.route("**/*", route => {
        const req = route.request(), url = new URL(req.url());
        if (url.protocol === "file:" && url.href === pathToFileURL(dashboard).href) return route.continue();
        requests.push({ method: req.method(), url: req.url() });
        if (req.method() === "GET" && url.href === gateway + "/") return route.continue();
        return route.abort();
      });
      const page = await context.newPage();
      page.on("pageerror", e => errors.push(e.name));
      await page.goto(pathToFileURL(dashboard).href);
      assert.equal(requests.length, 0, "the dashboard must wait for the operator to open the student site");
      await page.getByText("로컬 카나리", { exact: false }).first().waitFor();
      const [site] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "학생 화면 열기" }).click()]);
      await site.waitForURL(gateway + "/");
      assert.equal(await site.evaluate(() => window.opener === null), true);
      await site.getByLabel("Login", { exact: true }).fill(canary.login);
      await site.getByLabel("Password", { exact: true }).fill(canary.password);
      await site.getByLabel("Note", { exact: true }).fill(canary.note);
      await site.close();
      if (name === "failure") {
        // An operator correction invalidates downstream observations.
        for (const stage of stages) await page.locator("#stage-" + stage).selectOption("passed");
      }
      for (const [i, status] of expected.entries()) {
        if (status !== "pending") await page.locator("#stage-" + stages[i]).selectOption(status);
      }
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "결과 저장" }).click()]);
      assert.equal(download.suggestedFilename(), "student-browser-acceptance-canary.json");
      const output = join(dir, name + ".json");
      await download.saveAs(output);
      const raw = await readFile(output, "utf8");
      for (const marker of Object.values(canary)) assert.ok(!raw.includes(marker));
      const report = JSON.parse(raw);
      assert.deepEqual(Object.keys(report).sort(), ["deploymentVersion", "stages"]);
      assert.equal(report.deploymentVersion, version);
      assert.deepEqual(report.stages.map(s => s.stage), stages);
      assert.deepEqual(report.stages.map(s => s.status), expected);
      for (const row of report.stages) {
        assert.deepEqual(Object.keys(row).sort(), ["stage", "status", "time"]);
        if (row.status === "pending") assert.equal(row.time, null);
        else assert.equal(new Date(row.time).toISOString(), row.time);
      }
      assert.deepEqual(requests, [{ method: "GET", url: gateway + "/" }]);
      assert.deepEqual(errors, []);
      console.log("PASS local canary " + name);
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  if (server.listening) await new Promise(resolve => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
}
