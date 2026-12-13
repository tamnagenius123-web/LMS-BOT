import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { PortableAuthState } from "../packages/contracts/src/browser-auth-state.js";
import { exportAuthState, importAuthState } from "../packages/runtime/src/browser-auth-bridge.js";
import { BrowserDriver, type AgentBrowserRunner } from "../packages/runtime/src/browser-driver.js";

// BA06 runtime bridge with an injected runner that behaves like `agent-browser state save|load <path>`. Synthetic state only.
const ALLOWED = "http://127.0.0.1:8080";
const exported: PortableAuthState = {
  cookies: [
    { name: "synthetic_session", value: "SYNTHETIC-A", domain: "127.0.0.1", path: "/", expires: -1, size: 30, httpOnly: true, secure: false, session: true },
    { name: "synthetic_other", value: "SYNTHETIC-B", domain: ".elsewhere.test", path: "/", expires: -1, size: 30, httpOnly: false, secure: false, session: true },
  ],
  origins: [
    { origin: ALLOWED, localStorage: [{ name: "k", value: "SYNTHETIC-L" }], sessionStorage: [] },
    { origin: "https://elsewhere.test", localStorage: [{ name: "k", value: "SYNTHETIC-X" }], sessionStorage: [] },
  ],
};

function fakeBrowser(saved: unknown = exported) {
  const seen: { args: readonly string[]; file?: string; content?: string }[] = [];
  const run: AgentBrowserRunner = async args => {
    const entry: (typeof seen)[number] = { args };
    seen.push(entry);
    if (args[0] === "state" && args[1] === "save") { entry.file = args[3]; writeFileSync(args[3]!, JSON.stringify(saved)); return { success: true, data: { path: args[3] }, error: null }; }
    if (args[0] === "state" && args[1] === "load") { entry.file = args[3]; entry.content = readFileSync(args[3]!, "utf8");
      return { success: true, data: { loaded: true, skippedOrigins: [] }, error: null }; }
    if (args[0] === "snapshot") return { success: true, data: { snapshot: "- heading", refs: { e1: { role: "heading", name: "x" } }, origin: ALLOWED }, error: null };
    return { success: true, data: {}, error: null };
  };
  const scratch = mkdtempSync(join(tmpdir(), "ba06-bridge-"));
  return { run, seen, scratch, driver: new BrowserDriver(run, [ALLOWED], scratch) };
}

test("export keeps only state for the driver's allowed origins and deletes the scratch file", async () => {
  const { driver, seen, scratch } = fakeBrowser();
  const r = await exportAuthState(driver, scratch, [ALLOWED]);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.state.cookies.map(c => c.name), ["synthetic_session"]);
  assert.deepEqual(r.state.origins.map(o => o.origin), [ALLOWED]);
  const file = seen.find(s => s.args[1] === "save")!.file!;
  assert.deepEqual(seen.find(s => s.args[1] === "save")!.args.slice(0, 3), ["state", "save", "--"]);
  assert.equal(existsSync(file), false, "the plaintext export never outlives the call");
});

test("an export in an unknown format is refused without echoing its contents", async () => {
  const { driver, scratch } = fakeBrowser({ ...exported, indexedDB: [{ v: "SYNTHETIC-I" }] });
  const r = await exportAuthState(driver, scratch, [ALLOWED]);
  assert.deepEqual(r, { ok: false, reason: "format_changed" });
});

test("import writes only allowed-origin state, deletes the file, and reports skipped origins", async () => {
  const { driver, seen, scratch } = fakeBrowser();
  const r = await importAuthState(driver, exported, scratch, [ALLOWED]);
  assert.deepEqual(r, { ok: true, skippedOrigins: [] });
  const load = seen.find(s => s.args[1] === "load")!;
  const written = JSON.parse(load.content!) as PortableAuthState;
  assert.deepEqual(written.cookies.map(c => c.name), ["synthetic_session"]);
  assert.deepEqual(written.origins.map(o => o.origin), [ALLOWED]);
  assert.equal(existsSync(load.file!), false);
});

test("a state operation consumes the current observation: the next action must observe again", async () => {
  const { driver, scratch } = fakeBrowser();
  const seen = await driver.perform({ op: "observe" });
  assert.ok(seen.ok && seen.op === "observe");
  await importAuthState(driver, exported, scratch, [ALLOWED]);
  const stale = await driver.perform({ op: "activate", observationId: seen.observation.observationId, ref: "e1" });
  assert.equal(stale.ok === false && stale.code, "stale_ref");
});
