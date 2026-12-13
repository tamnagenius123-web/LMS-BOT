// Explicit browser E2E (BA05): node --import tsx tests/browser-driver-chromium.mjs
// Runs the pinned agent-browser binary against a local fixture server on 127.0.0.1 with the preinstalled Chromium
// (LMS_CHROMIUM_BIN, else the pinned Playwright Chromium). No school site, no network beyond loopback.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_BROWSER_PIN, BrowserDriver, agentBrowserRunner, pinnedAgentBrowserBinary }
  from "../packages/runtime/src/browser-driver.ts";
import { chromiumPath } from "./chromium-path.mjs";

const pages = {
  "/list": `<!doctype html><meta charset="utf-8"><title>공지 목록</title><h1>공지 목록</h1>
    <a href="/notice">기말고사 안내</a><button onclick="document.body.insertAdjacentHTML('beforeend','<p>펼친 본문</p>')">더 보기</button>`,
  "/notice": `<!doctype html><meta charset="utf-8"><title>기말고사 안내</title><h1>기말고사 안내</h1>
    <p>기말고사는 12월 18일 오후 2시입니다.</p><a href="/list">목록</a>`,
};
const server = createServer((req, res) => {
  const body = pages[new URL(req.url, "http://x").pathname];
  res.writeHead(body ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(body ?? "not found");
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const home = mkdtempSync(join(tmpdir(), "browser-driver-"));
const binary = pinnedAgentBrowserBinary();
assert.ok(binary && existsSync(binary), "the pinned agent-browser binary is installed by the lockfile");
const executablePath = chromiumPath();
const run = agentBrowserRunner({ binary, session: "ba05-" + process.pid, home, executablePath, timeoutMs: 60_000 });
const driver = new BrowserDriver(run, [origin], home);
try {
  assert.deepEqual(await driver.perform({ op: "eval", js: "document.cookie" }),
    { ok: false, code: "operation_not_allowed", reason: "browser operation is not in the driver allowlist: eval" });
  const blocked = await driver.perform({ op: "open", url: "https://example.com/" });
  assert.equal(blocked.code, "origin_not_allowed");

  assert.deepEqual(await driver.perform({ op: "open", url: origin + "/list" }), { ok: true, op: "open", origin });
  const list = await driver.perform({ op: "observe" });
  assert.ok(list.ok, JSON.stringify(list));
  const { observation } = list;
  assert.equal(observation.origin, origin);
  assert.equal(observation.title, "공지 목록");
  const link = observation.refs.find(r => r.role === "link" && r.name === "기말고사 안내");
  const button = observation.refs.find(r => r.role === "button" && r.name === "더 보기");
  assert.ok(link && button, JSON.stringify(observation.refs));
  assert.match(observation.semanticText, /link "기말고사 안내"/);

  assert.deepEqual(await driver.perform({ op: "activate", observationId: observation.observationId, ref: link.ref }),
    { ok: true, op: "activate" });
  const stale = await driver.perform({ op: "activate", observationId: observation.observationId, ref: button.ref });
  assert.equal(stale.code, "stale_ref", "a ref from before the navigation is refused");
  const notice = await driver.perform({ op: "observe" });
  assert.ok(notice.ok);
  assert.equal(notice.observation.title, "기말고사 안내");
  const body = await driver.perform({ op: "read-body", observationId: notice.observation.observationId });
  assert.ok(body.ok && body.text.includes("기말고사는 12월 18일 오후 2시입니다."), JSON.stringify(body));

  const shot = await driver.perform({ op: "screenshot-fallback" });
  assert.ok(shot.ok && shot.fallback === true && statSync(shot.path).size > 0, JSON.stringify(shot));
  console.log(`PASS BA05 ${AGENT_BROWSER_PIN.package}@${AGENT_BROWSER_PIN.version}: allowlist refusal, origin refusal, observe → activate → stale ref refused → observe → read body, explicit screenshot fallback`);
} finally {
  await driver.close();
  server.close();
  rmSync(home, { recursive: true, force: true });
}
