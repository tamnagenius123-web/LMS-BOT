// Explicit E2E: node --import tsx tests/student-overview-chromium.ts
// Requires LMS_E2E_HTML and LMS_CHROMIUM_BIN, a working sandboxed Chromium
// executable and openssl. Only an ephemeral HTTPS loopback site is opened.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import gateway from "../workers/gateway/src/index.js";
import { withStudentWeb } from "../workers/gateway/src/web-serving.js";
import { createStudentFixture, owner, tenantId } from "./student-overview-fixture.js";

const binary = process.env.LMS_CHROMIUM_BIN;
const htmlPath = process.env.LMS_E2E_HTML;
assert.ok(binary && htmlPath, "Set LMS_CHROMIUM_BIN and LMS_E2E_HTML");
const html = readFileSync(htmlPath, "utf8");
assert.match(html, /\/api\/student\/overview/, "The built app lacks the live-mode endpoint");
const dir = mkdtempSync(join(tmpdir(), "student-overview-chrome-"));
const f = await createStudentFixture();
const app = withStudentWeb(gateway, () => html);
let browser: ReturnType<typeof spawn> | undefined;
let server: ReturnType<typeof createServer> | undefined;
let socket: WebSocket | undefined;
try {
  const keyPath = join(dir, "key.pem"), certPath = join(dir, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
    "-keyout", keyPath, "-out", certPath], { stdio: "ignore" });
  const cert = readFileSync(certPath);
  const spki = createHash("sha256").update(new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" })).digest("base64");
  let origin = "";
  const statuses: number[] = [];
  server = createServer({ key: readFileSync(keyPath), cert }, (req, res) => {
    void (async () => {
      if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
      const url = new URL(req.url ?? "/", origin);
      if (url.origin !== origin) { res.writeHead(400).end(); return; }
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (Array.isArray(value)) for (const part of value) headers.append(name, part);
        else if (value !== undefined) headers.set(name, value);
      }
      const response = await app.fetch(new Request(url, { method: req.method, headers }), f.env);
      if (url.pathname === "/api/student/overview") statuses.push(response.status);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  origin = `https://127.0.0.1:${address.port}`;

  browser = spawn(binary, ["--headless", "--disable-background-networking", "--disable-component-update",
    "--no-first-run", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    `--ignore-certificate-errors-spki-list=${spki}`, `--user-data-dir=${dir}/chrome`, "about:blank"],
  { stdio: "ignore" });
  let launchError: Error | undefined;
  browser.on("error", error => { launchError = error; });
  let port = "";
  for (let i = 0; i < 100; i++) {
    if (launchError || browser.exitCode !== null) throw launchError ?? new Error("Chromium exited before DevTools became available");
    try { port = readFileSync(join(dir, "chrome", "DevToolsActivePort"), "utf8").split("\n")[0] ?? ""; } catch {}
    if (/^\d+$/.test(port)) break;
    await delay(100);
  }
  assert.match(port, /^\d+$/, "Chromium DevTools did not become available");
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
  const endpoint = new URL(tabs.find(t => t.type === "page")!.webSocketDebuggerUrl);
  assert.equal(endpoint.protocol, "ws:");
  assert.equal(endpoint.host, `127.0.0.1:${port}`);
  socket = new WebSocket(endpoint);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("DevTools connection timed out")), 3_000);
    socket!.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    socket!.addEventListener("error", () => { clearTimeout(timer); reject(new Error("DevTools connection failed")); }, { once: true });
  });
  let id = 0;
  async function cdp(method: string, params: object = {}): Promise<Record<string, unknown>> {
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const listener = (event: MessageEvent) => {
        const message = JSON.parse(String(event.data)) as { id?: number; error?: unknown; result?: Record<string, unknown> };
        if (message.id !== requestId) return;
        clearTimeout(timer);
        socket!.removeEventListener("message", listener);
        if (message.error) reject(new Error("DevTools call failed: " + method));
        else resolve(message.result ?? {});
      };
      const timer = setTimeout(() => {
        socket!.removeEventListener("message", listener); reject(new Error("DevTools timeout: " + method));
      }, 3_000);
      socket!.addEventListener("message", listener);
      socket!.send(JSON.stringify({ id: requestId, method, params }));
    });
  }
  async function waitForContent(needle: string): Promise<string> {
    for (let i = 0; i < 100; i++) {
      const r = await cdp("Runtime.evaluate", { expression: "document.querySelector('#live-course-list')?.textContent ?? ''", returnByValue: true });
      const value = (r.result as { value?: unknown } | undefined)?.value;
      if (typeof value === "string" && value.includes(needle)) return value;
      await delay(100);
    }
    throw new Error("Expected actual live-mode DOM state was never rendered");
  }
  await cdp("Page.navigate", { url: origin + "/?onboarding=0" });
  const denied = await waitForContent("학생 계정 연결이 필요해요");
  assert.ok(!denied.includes(f.names.owner) && !denied.includes(f.names.peer));
  assert.deepEqual(f.reads, []);
  assert.deepEqual(statuses, [401]);

  const set = await cdp("Network.setCookie", {
    url: origin + "/", name: "__Host-lms-session", value: f.ownerToken,
    path: "/", secure: true, httpOnly: true, sameSite: "Strict",
  });
  assert.equal(set.success, true, "Synthetic Secure cookie did not install");
  await cdp("Page.navigate", { url: origin + "/?onboarding=0" });
  const ready = await waitForContent(f.names.owner);
  assert.match(ready, /월 3-4.*FIXTURE-ROOM/s);
  assert.match(ready, /시간표 기준 2026-11-29 20:00 KST/);
  assert.ok(!ready.includes(f.names.peer));
  assert.deepEqual(f.reads, [[tenantId, owner]]);
  assert.deepEqual(statuses, [401, 200]);
  console.log("PASS actual Chromium → actual app HTML → gateway 401/200 → persisted synthetic owner timetable; no peer row");
} finally {
  socket?.close();
  if (browser && browser.exitCode === null && browser.signalCode === null && browser.pid) {
    const exited = once(browser, "exit");
    browser.kill("SIGTERM");
    try { await Promise.race([exited, delay(3_000)]); } finally {
      if (browser.exitCode === null && browser.signalCode === null) { browser.kill("SIGKILL"); await exited; }
    }
  }
  if (server) {
    const stopped = new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections();
    await stopped;
  }
  f.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
