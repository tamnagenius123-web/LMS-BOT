// Explicit browser E2E (BA09): node --import tsx tests/browser-takeover-chromium.mjs
// Full takeover transition with the real pinned agent-browser and Chromium on a 127.0.0.1 fixture only, synthetic login:
// bot observes → beginTakeover (admission closed, driver drained, lease granted and attached to the #833 lease) → the
// "human" logs in through the lease-checked relay → returnControl (input revoked, fresh observation, positive probe,
// BA06 state captured, final observation) → lease resumed, old epoch dead, new epoch admitted. No school site; this does
// not prove an SSU takeover (that waits on BA11 evidence).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AUTH_STATE_FORMAT } from "../packages/contracts/src/browser-auth-state.ts";
import { AGENT_BROWSER_PIN, BrowserDriver, agentBrowserRunner, pinnedAgentBrowserBinary } from "../packages/runtime/src/browser-driver.ts";
import { RuntimeTakeoverControl } from "../packages/runtime/src/browser-takeover-control.ts";
import { BrowserAuthStateStore } from "../packages/vault/src/browser-auth-state.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { beginTakeover, returnControl } from "../workers/gateway/src/browser-takeover.ts";
import { chromiumPath } from "./chromium-path.mjs";

const COOKIE = "SYNTHETIC-NOT-A-REAL-COOKIE";
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/login") return res.writeHead(200, { "content-type": "text/html", "set-cookie": `synthetic_session=${COOKIE}; Path=/; HttpOnly` })
    .end(`<!doctype html><title>login</title><h1>signed in</h1>`);
  const has = (req.headers.cookie ?? "").includes(`synthetic_session=${COOKIE}`);
  res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>check</title><h1>session ${has ? "valid" : "missing"}</h1>`);
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const home = mkdtempSync(join(tmpdir(), "ba09-e2e-"));
const binary = pinnedAgentBrowserBinary();
assert.ok(binary && existsSync(binary));
const run = agentBrowserRunner({ binary, session: `ba09${process.pid}`, home, executablePath: chromiumPath(), timeoutMs: 60_000 });
const driver = new BrowserDriver(run, [origin], home);
const driverRevision = `${AGENT_BROWSER_PIN.package}@${AGENT_BROWSER_PIN.version}`;
const slot = { tenantId: "tenant-e2e", userId: "student-e2e", service: "canvas", credentialId: "cred-e2e" };
const store = new BrowserAuthStateStore(nodeSqlitePort().sql, { keyVersion: "e2e", masterKey: () => new Uint8Array(32).fill(4) },
  { fingerprint: () => "fp-synthetic" }, () => new Date().toISOString());
// The probe reads the check page through the driver: a positive service probe, never "the page loaded".
const probe = async () => {
  await driver.perform({ op: "open", url: origin + "/check" });
  const seen = await driver.perform({ op: "observe" });
  return seen.ok && /session valid/.test(seen.observation.semanticText) ? "passed" : "failed";
};
const control = new RuntimeTakeoverControl({ driver, epoch: 1, scratchRoot: home, allowedOrigins: [origin], drainTimeoutMs: 30_000,
  now: Date.now, probe, auth: { store, slot, expectedFingerprint: "fp-synthetic", format: AUTH_STATE_FORMAT, driverRevision, ttlMs: 3_600_000 } });
const now = Date.now();
const handoff = { handoffId: "h-e2e", owner: { kind: "session", tenantId: slot.tenantId, userId: slot.userId }, reason: "needs_user_action",
  detail: "synthetic", openedAt: new Date(now).toISOString(), deadline: new Date(now + 1_800_000).toISOString(), state: "open", closedAt: null, attachment: null };
const auth = { tenantId: slot.tenantId, userId: slot.userId };
const scope = { ...auth, taskId: "task-e2e", service: "canvas" };
try {
  assert.ok((await control.botPerform(1, { op: "open", url: origin + "/check" })).ok);
  assert.equal(await probe(), "failed", "the bot is not signed in");
  const granted = await beginTakeover({ auth, handoff, scope, browserInstanceId: "browser-e2e", botEpoch: 1, requestId: "req-e2e",
    leaseId: "lease-e2e", nowMs: Date.now() }, control);
  assert.equal(granted.phase, "human_control", JSON.stringify(granted));
  assert.equal((await control.botPerform(1, { op: "observe" })).ok, false, "the bot is shut out during human control");
  // The human logs in through the relay; an event under another lease id is dropped.
  assert.equal(await control.relay("lease-other", () => driver.exclusive(r => r(["open", "--", origin + "/login"]))), null);
  const typed = await control.relay("lease-e2e", () => driver.exclusive(r => r(["open", "--", origin + "/login"])));
  assert.ok(typed?.success, "the granted human reaches the browser");
  const back = await returnControl({ auth, session: granted, nowMs: Date.now() }, control);
  assert.equal(back.phase, "resumed", JSON.stringify(back));
  assert.equal(back.handoff.state, "resumed");
  assert.equal(back.authState, "committed");
  assert.equal(store.restore(slot, { format: AUTH_STATE_FORMAT, driverRevision }).status, "restored");
  control.reopenAdmission(back.botEpoch);
  assert.equal((await control.botPerform(1, { op: "observe" })).ok, false, "the pre-takeover epoch is dead");
  assert.equal((await control.botPerform(back.botEpoch, { op: "observe" })).ok, true);
  console.log(`PASS BA09 ${driverRevision}: drain → lease → human login via relay → revoke → probe passed → BA06 state committed → lease resumed, epoch ${back.botEpoch}; loopback only`);
} finally {
  await driver.close(); server.close(); rmSync(home, { recursive: true, force: true });
}
