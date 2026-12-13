// After web build: LMS_E2E_HTML=apps/web/dist/index.html LMS_CHROMIUM_BIN=<Chromium> node --import tsx tests/recording-chromium.mjs
// Only synthetic committed media, local transport and local SQLite; no microphone or provider connection.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "../apps/web/node_modules/esbuild/lib/main.js";
import { transcribeRollingRecording } from "../packages/providers/src/rolling-transcription.ts";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.ts";
import { MAI_TRANSCRIBE_PROFILE, VERIFIED_SPEECH_PROFILES } from "../packages/providers/src/openrouter-speech.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.ts";

const binary = process.env.LMS_CHROMIUM_BIN;
const htmlPath = process.env.LMS_E2E_HTML;
assert.ok(binary && htmlPath, "Set LMS_CHROMIUM_BIN and LMS_E2E_HTML (the built app HTML)");
const appHtml = readFileSync(htmlPath, "utf8");
const bundle = await build({ entryPoints: [fileURLToPath(new URL("./recording-browser-fixture.ts", import.meta.url))],
  bundle: true, platform: "browser", format: "esm", write: false });
const dir = mkdtempSync(join(tmpdir(), "recording-chromium-"));
const db = nodeSqlitePort(join(dir, "receipts.sqlite"));
const tenantId = "recording-browser-fixture";
const meter = new SqlitePaidCounter(db.sql, tenantId, () => "2026-11-30");
const requests = [], chunks = [], serverErrors = [];
let browser, socket, origin = "";
const connection = { state: "connected", loginId: "synthetic-learner", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? "/", origin);
    assert.equal(url.origin, origin);
    res.setHeader("cache-control", "no-store");
    const json = value => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(value)); };
    if (url.pathname === "/app") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("content-security-policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'");
      res.end(appHtml);
    } else if (url.pathname === "/") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'");
      res.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Recording fixture</title></head><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>');
    } else if (url.pathname === "/fixture.js") {
      res.setHeader("content-type", "text/javascript"); res.end(bundle.outputFiles[0].contents);
    } else if (url.pathname === "/fixture/recording" && req.method === "POST") {
      let body = "";
      for await (const part of req) { body += part; assert.ok(body.length < 2_000); }
      const input = JSON.parse(body);
      assert.equal(input.recording.tenantId, tenantId);
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      const pending = { input, release, complete: false };
      requests.push(pending);
      const speech = guardedSpeechPort({ async transcribe(chunk) {
        chunks.push(chunk);
        await gate;
        return { chunk, text: `${input.recording.artifactId}:${chunk.index} <b>synthetic</b>`,
          words: [], accountedUSD: 0.00001, providerRequestId: `synthetic-${requests.length}-${chunk.index}` };
      } }, meter, VERIFIED_SPEECH_PROFILES);
      const result = await transcribeRollingRecording(input, speech, MAI_TRANSCRIBE_PROFILE, window => ({
        tenantId, recording: input.recording, index: window.index,
        offsetSeconds: window.offsetSeconds, durationSeconds: window.durationSeconds,
        audio: { tenantId, artifactId: `${input.recording.artifactId}/audio-${window.index}`, revisionId: "synthetic-audio-r1" },
      }));
      pending.complete = true;
      json(result);
    } else if (url.pathname === "/api/student/overview") json({ status: "ready", courses: [], updatedAt: null });
    else if (url.pathname === "/api/student/connection") json(connection);
    else if (url.pathname === "/api/student/disconnect" && req.method === "POST") json({ ...connection,
      state: "unconnected", loginId: null, credential: "absent" });
    else { res.statusCode = 404; json({ error: "synthetic route not configured" }); }
  })().catch(error => { serverErrors.push(error); if (!res.headersSent) res.writeHead(500); res.end(); });
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = spawn(binary, ["--headless", "--disable-background-networking", "--disable-component-update",
    "--no-first-run", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", `--user-data-dir=${join(dir, "chrome")}`, "about:blank"],
  { stdio: "ignore" });
  let launchError, port;
  browser.on("error", error => { launchError = error; });
  async function until(read, message) {
    for (let i = 0; i < 100; i++) { const value = await read(); if (value) return value; await delay(50); }
    throw new Error(message);
  }
  await until(() => {
    if (launchError || browser.exitCode !== null) throw launchError ?? new Error("Chromium exited before DevTools became available");
    try { port = readFileSync(join(dir, "chrome", "DevToolsActivePort"), "utf8").split("\n")[0]; } catch {}
    return /^\d+$/.test(port ?? "");
  }, "Chromium DevTools did not become available");
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const endpoint = new URL(tabs.find(tab => tab.type === "page").webSocketDebuggerUrl);
  assert.equal(endpoint.origin, `ws://127.0.0.1:${port}`);
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("DevTools connection timed out")), 3_000);
    socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("DevTools connection failed")); }, { once: true });
  });
  let id = 0;
  function cdp(method, params = {}) {
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const listener = event => {
        const message = JSON.parse(String(event.data));
        if (message.id !== requestId) return;
        clearTimeout(timer); socket.removeEventListener("message", listener);
        if (message.error) reject(new Error("DevTools call failed: " + method)); else resolve(message.result);
      };
      const timer = setTimeout(() => { socket.removeEventListener("message", listener); reject(new Error("DevTools timeout: " + method)); }, 3_000);
      socket.addEventListener("message", listener); socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }
  async function evaluate(expression) {
    const value = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!value.exceptionDetails, JSON.stringify(value.exceptionDetails));
    return value.result.value;
  }
  const panel = `document.querySelector('[aria-label="녹음 및 전사"]')`;
  const transcript = 'document.querySelector("[data-recording-transcript]")?.textContent ?? ""';
  const click = label => evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent === ${JSON.stringify(label)}).click()`);
  const state = () => evaluate("window.recordingFixture.state");
  const emit = (artifact, seconds) => evaluate(`window.recordingFixture.emit(${JSON.stringify(artifact)}, ${seconds})`);
  async function navigate() {
    await evaluate("window.recordingFixture = undefined");
    await cdp("Page.navigate", { url: origin + "/" });
    await until(() => evaluate(`!!window.recordingFixture && !!${panel}`), "Normal student mount did not render recording controls");
  }
  async function settle(index, finished) {
    requests[index].release();
    await until(async () => requests[index].complete && (await state()).finished === finished, "Synthetic transcription did not complete");
  }
  await cdp("Page.navigate", { url: origin + "/app?onboarding=0" });
  await until(() => evaluate(`!!${panel}`), "Actual built main entry did not mount recording controls");
  // Disconnected (no capture ports): only the entry controls are visible and actionable. They ask the server
  // whether recording is available; every other control is hidden and disabled until that check passes.
  const controls = () => evaluate(`Array.from(${panel}.querySelectorAll('button, input')).map(b =>
    {
      let shown = true;
      for (let n = b; n && n !== ${panel}; n = n.parentElement) if (n.hidden) shown = false;
      return { label: b.textContent || b.getAttribute('aria-label') || b.parentElement.textContent, shown, disabled: b.disabled };
    })`);
  const entry = ["녹음 파일 열기", "마이크 녹음 준비"];
  const disconnected = await controls();
  assert.deepEqual(disconnected.filter(c => c.shown).map(c => c.label).filter(l => !entry.includes(l)), []);
  assert.ok(disconnected.some(c => c.shown && !c.disabled && c.label === "녹음 파일 열기"));
  assert.deepEqual(disconnected.filter(c => !c.shown && !c.disabled), [], "hidden controls must be disabled");
  await click("녹음 파일 열기");
  await until(async () => (await evaluate(`${panel}.textContent`)).includes("녹음 및 전사 연결을 사용할 수 없습니다."),
    "Unavailable recording service was not reported");
  assert.deepEqual((await controls()).filter(c => !c.shown && !c.disabled), [], "hidden controls must stay disabled");
  assert.equal(await evaluate("typeof window.recordingFixture"), "undefined");
  assert.equal(requests.length, 0);
  await navigate();
  await click("녹음 시작");
  assert.equal((await state()).starts, 0, "Consent must precede capture");
  await click("녹음에 동의합니다"); await click("녹음 시작");
  await emit("normal", 70);
  await until(() => requests.length === 1, "Committed recording did not cross fetch transport");
  assert.equal(await evaluate(transcript), "", "Batch results must wait for completion");
  assert.match(await evaluate('document.querySelector("[data-recording-status]")?.textContent ?? ""'), /전사/);
  await settle(0, 1);
  await until(async () => (await evaluate(transcript)).includes("normal:2"), "Rolling fragments did not reach transcript");
  assert.deepEqual(chunks.map(chunk => [chunk.offsetSeconds, chunk.durationSeconds]), [[0, 30], [28, 30], [56, 14]]);
  assert.equal(await evaluate('document.querySelector("[data-recording-transcript]").children.length'), 0, "Transcript text must not become HTML");
  const initial = await evaluate(transcript);
  await emit("paused-late", 30);
  await until(() => requests.length === 2, "Second committed recording did not dispatch");
  await click("일시 중지");
  assert.equal((await state()).releases, 1);
  await settle(1, 2);
  assert.equal(await evaluate(transcript), initial, "Pause must fence late transcript results");
  await click("녹음 시작"); await emit("resumed", 30);
  await until(() => requests.length === 3, "Resume did not dispatch");
  await settle(2, 3);
  await until(async () => (await evaluate(transcript)).includes("resumed:0"), "Resume did not deliver transcript");
  const resumed = await evaluate(transcript);
  await emit("stopped-late", 30);
  await until(() => requests.length === 4, "Stop test did not dispatch");
  await click("녹음 중지"); await settle(3, 4);
  assert.equal(await evaluate(transcript), resumed, "Stop must fence late transcript results");
  assert.equal((await state()).releases, 2);
  await navigate();
  await click("녹음에 동의합니다"); await click("녹음 시작"); await emit("account-late", 30);
  await until(() => requests.length === 5, "Account-change test did not dispatch");
  await until(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent === '연결 해제')"), "Synthetic connection did not render");
  await click("연결 해제"); await settle(4, 1);
  assert.equal(await evaluate(transcript), "", "Account change must hide late transcripts");
  assert.equal((await state()).releases, 1);
  assert.equal(await evaluate(`Array.from(${panel}.querySelectorAll('button')).every(b => b.disabled)`), true);
  assert.deepEqual(serverErrors, []);
  const receipts = meter.receipts();
  assert.equal(receipts.length, 7, "Three normal windows plus four lifecycle windows retain seven receipts");
  assert.ok(receipts.every(receipt => receipt.status === "settled" && receipt.accountedUSD === 0.00001));
  assert.equal(db.sql.rows("SELECT used FROM paid_counter WHERE tenant=?", tenantId)[0].used, 0.00007);
  console.log("PASS Chromium: built main entry disconnected; public student mount → recording coordinator → loopback fetch → guarded rolling transcription → SQLite: consent, 3 windows, safe text, pause/resume, stop/account late-result fencing; 7 settled synthetic receipts retained");
} finally {
  for (const pending of requests) pending.release();
  socket?.close();
  if (browser && browser.exitCode === null && browser.signalCode === null && browser.pid) {
    const exited = once(browser, "exit"); browser.kill("SIGTERM");
    await Promise.race([exited, delay(3_000)]);
    if (browser.exitCode === null && browser.signalCode === null) { browser.kill("SIGKILL"); await exited; }
  }
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
