// Explicit browser E2E (BA06): node --import tsx tests/browser-auth-state-chromium.mjs
// Synthetic round trip through the real pinned agent-browser and the encrypted vault store, on a 127.0.0.1 fixture only:
// browser A gets a synthetic cookie and localStorage → export → commit (sealed in SQLite) → restore → import into a fresh
// browser B → the fixture sees the cookie and the stored value. No school site; this does NOT prove any SSU restore
// (the required-state matrix is blank until BA11), only that the bridge and the store carry state faithfully.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AUTH_STATE_FORMAT } from "../packages/contracts/src/browser-auth-state.ts";
import { exportAuthState, importAuthState } from "../packages/runtime/src/browser-auth-bridge.ts";
import { AGENT_BROWSER_PIN, BrowserDriver, agentBrowserRunner, pinnedAgentBrowserBinary } from "../packages/runtime/src/browser-driver.ts";
import { BrowserAuthStateStore } from "../packages/vault/src/browser-auth-state.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { chromiumPath } from "./chromium-path.mjs";

const COOKIE = "SYNTHETIC-NOT-A-REAL-COOKIE";
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/login") return res.writeHead(200, { "content-type": "text/html", "set-cookie": `synthetic_session=${COOKIE}; Path=/; HttpOnly` })
    .end(`<!doctype html><title>login</title><script>localStorage.setItem("synthetic_key","SYNTHETIC-LOCAL")</script><p>signed in</p>`);
  const has = (req.headers.cookie ?? "").includes(`synthetic_session=${COOKIE}`);
  res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>check</title><h1>cookie ${has ? "present" : "absent"}</h1>
    <h2 id="ls"></h2><script>document.getElementById("ls").textContent = "storage " + (localStorage.getItem("synthetic_key") === "SYNTHETIC-LOCAL" ? "present" : "absent")</script>`);
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const home = mkdtempSync(join(tmpdir(), "ba06-e2e-"));
const binary = pinnedAgentBrowserBinary();
assert.ok(binary && existsSync(binary));
const executablePath = chromiumPath();
const browser = name => new BrowserDriver(agentBrowserRunner({ binary, session: `${name}${process.pid}`, home: join(home, name),
  executablePath, timeoutMs: 60_000 }), [origin], home);
const a = browser("ba06a"), b = browser("ba06b");
const store = new BrowserAuthStateStore(nodeSqlitePort().sql, { keyVersion: "e2e", masterKey: () => new Uint8Array(32).fill(3) },
  { fingerprint: () => "fp-synthetic" }, () => new Date().toISOString());
const slot = { tenantId: "tenant-e2e", userId: "student-e2e", service: "canvas", credentialId: "cred-e2e" };
const heading = async driver => {
  const seen = await driver.perform({ op: "observe" });
  assert.ok(seen.ok, JSON.stringify(seen));
  return seen.observation.semanticText;
};
try {
  assert.ok((await a.perform({ op: "open", url: origin + "/login" })).ok);
  const exported = await exportAuthState(a, home, [origin]);
  assert.ok(exported.ok, JSON.stringify(exported.ok ? "" : exported));
  assert.deepEqual(readdirSync(home).filter(n => n.startsWith("auth-state-")), [], "no plaintext export left behind");
  const committed = store.commit(slot, { expectedFingerprint: "fp-synthetic", previousAuthRevision: null, state: exported.state,
    format: AUTH_STATE_FORMAT, driverRevision: `${AGENT_BROWSER_PIN.package}@${AGENT_BROWSER_PIN.version}`,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
  assert.equal(committed.status, "committed");

  assert.ok((await b.perform({ op: "open", url: origin + "/check" })).ok);
  assert.match(await heading(b), /cookie absent/, "browser B starts without the state");
  const restored = store.restore(slot, { format: AUTH_STATE_FORMAT, driverRevision: `${AGENT_BROWSER_PIN.package}@${AGENT_BROWSER_PIN.version}` });
  assert.equal(restored.status, "restored");
  const imported = await importAuthState(b, restored.state, home, [origin]);
  assert.deepEqual(imported, { ok: true, skippedOrigins: [] });
  assert.ok((await b.perform({ op: "open", url: origin + "/check" })).ok);
  const text = await heading(b);
  assert.match(text, /cookie present/);
  assert.match(text, /storage present/);
  console.log(`PASS BA06 ${AGENT_BROWSER_PIN.package}@${AGENT_BROWSER_PIN.version}: synthetic auth state A → export → sealed commit → restore → import → B presents cookie and storage on loopback; scratch removed`);
} finally {
  await a.close(); await b.close(); server.close(); rmSync(home, { recursive: true, force: true });
}
