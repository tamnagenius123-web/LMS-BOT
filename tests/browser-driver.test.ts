import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_BROWSER_PIN, BrowserDriver, pinnedAgentBrowserBinary, type AgentBrowserRunner }
  from "../packages/runtime/src/browser-driver.js";

// BA05 with a fake backend: the allowlist, origin, fresh-ref and serialization rules are the driver's own, so they
// are checked without a browser. tests/browser-driver-chromium.mjs runs the same flow on the real pinned binary.
const ORIGIN = "https://lms.fixture.invalid";
function fakeBackend(pages: Record<string, { refs: Record<string, { role: string; name: string }>; text: string }>) {
  const calls: string[][] = [];
  let url = "", active = 0, maxActive = 0;
  const run: AgentBrowserRunner = async args => {
    calls.push([...args]);
    active++; maxActive = Math.max(maxActive, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    const [command, ...rest] = args;
    if (command === "open") { url = rest[1]!; return { success: true, data: { url }, error: null }; }
    const page = pages[new URL(url).pathname];
    if (command === "snapshot") return { success: true, data: { origin: url, refs: page!.refs,
      snapshot: Object.entries(page!.refs).map(([ref, r]) => `- ${r.role} "${r.name}" [ref=${ref}]`).join("\n") }, error: null };
    if (command === "get" && rest[0] === "title") return { success: true, data: { title: "fixture" }, error: null };
    if (command === "get" && rest[0] === "text") return { success: true, data: { text: page!.text }, error: null };
    if (command === "click") { url = ORIGIN + "/notice"; return { success: true, data: { clicked: rest[1] }, error: null }; }
    return { success: true, data: {}, error: null };
  };
  return { run, calls, maxActive: () => maxActive };
}
const pages = {
  "/list": { refs: { e1: { role: "link", name: "기말고사 안내" }, e2: { role: "button", name: "더 보기" } }, text: "공지 목록" },
  "/notice": { refs: { e1: { role: "link", name: "목록" } }, text: "기말고사는 12월 18일입니다." },
};

test("operations outside the typed allowlist are refused with a typed reason and never reach the backend", async () => {
  const backend = fakeBackend(pages);
  const driver = new BrowserDriver(backend.run, [ORIGIN], "/tmp");
  for (const op of ["eval", "type", "fill", "upload", "cookies", "network", "chat", "sh -c id", "", "__proto__"]) {
    const result = await driver.perform({ op, js: "document.cookie" });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "operation_not_allowed", op);
  }
  for (const value of [null, "observe", ["observe"], { js: "1" }])
    assert.deepEqual((await driver.perform(value)).ok, false);
  // Allowed names still take exactly their own fields.
  const extra = await driver.perform({ op: "observe", selector: "body" });
  assert.equal(!extra.ok && extra.code, "invalid_operation");
  const wait = await driver.perform({ op: "wait", ms: 60_000 });
  assert.equal(!wait.ok && wait.code, "invalid_operation");
  assert.deepEqual(backend.calls, []);
});

test("open accepts only configured origins without credentials", async () => {
  const backend = fakeBackend(pages);
  const driver = new BrowserDriver(backend.run, [ORIGIN], "/tmp");
  for (const url of ["https://evil.invalid/list", "http://lms.fixture.invalid/list", "https://user:pw@lms.fixture.invalid/list",
    "javascript:alert(1)", "file:///etc/passwd", "not a url"]) {
    const result = await driver.perform({ op: "open", url });
    assert.equal(result.ok, false, url);
  }
  assert.deepEqual(backend.calls, []);
  assert.deepEqual(await driver.perform({ op: "open", url: ORIGIN + "/list?student=1" }), { ok: true, op: "open", origin: ORIGIN });
  assert.deepEqual(backend.calls[0], ["open", "--", ORIGIN + "/list?student=1"]);
});

test("observations are structured and origin-only; refs are fresh only until the next effect or navigation", async () => {
  const backend = fakeBackend(pages);
  const driver = new BrowserDriver(backend.run, [ORIGIN], "/tmp");
  await driver.perform({ op: "open", url: ORIGIN + "/list" });
  const first = await driver.perform({ op: "observe" });
  assert.ok(first.ok && first.op === "observe");
  const observation = first.observation;
  assert.equal(observation.origin, ORIGIN, "no path or query is kept");
  assert.deepEqual(observation.refs, [{ ref: "e1", role: "link", name: "기말고사 안내" }, { ref: "e2", role: "button", name: "더 보기" }]);
  assert.equal(observation.omittedContent, false);
  // A ref not in the observation is refused.
  const unknown = await driver.perform({ op: "activate", observationId: observation.observationId, ref: "e9" });
  assert.equal(!unknown.ok && unknown.code, "stale_ref");
  // The activation navigates; the same observation's refs are stale afterwards.
  assert.deepEqual(await driver.perform({ op: "activate", observationId: observation.observationId, ref: "e1" }), { ok: true, op: "activate" });
  assert.deepEqual(backend.calls.at(-1), ["click", "--", "@e1"]);
  for (const stale of [{ op: "activate", observationId: observation.observationId, ref: "e1" },
    { op: "read-body", observationId: observation.observationId },
    { op: "scroll", observationId: observation.observationId, direction: "down" }]) {
    const result = await driver.perform(stale);
    assert.equal(!result.ok && result.code, "stale_ref", stale.op);
  }
  const second = await driver.perform({ op: "observe" });
  assert.ok(second.ok && second.op === "observe");
  assert.notEqual(second.observation.observationId, observation.observationId);
  assert.equal(second.observation.sequence, observation.sequence + 1);
  const body = await driver.perform({ op: "read-body", observationId: second.observation.observationId });
  assert.deepEqual(body, { ok: true, op: "read-body", text: "기말고사는 12월 18일입니다.", omittedContent: false });
  // Opening again also consumes the observation.
  await driver.perform({ op: "open", url: ORIGIN + "/list" });
  const afterOpen = await driver.perform({ op: "read-body", observationId: second.observation.observationId });
  assert.equal(!afterOpen.ok && afterOpen.code, "stale_ref");
});

test("a page outside the configured origins is not observed, long text is clipped and marked, effects run one at a time", async () => {
  const outside = new BrowserDriver(async args => args[0] === "snapshot"
    ? { success: true, data: { origin: "https://elsewhere.invalid/x", refs: {}, snapshot: "" }, error: null }
    : { success: true, data: {}, error: null }, [ORIGIN], "/tmp");
  const left = await outside.perform({ op: "observe" });
  assert.equal(!left.ok && left.code, "origin_not_allowed");

  const long = fakeBackend({ "/list": { refs: { e1: { role: "link", name: "x" } }, text: "가".repeat(20_000) } });
  const driver = new BrowserDriver(long.run, [ORIGIN], "/tmp");
  await driver.perform({ op: "open", url: ORIGIN + "/list" });
  const seen = await driver.perform({ op: "observe" });
  assert.ok(seen.ok && seen.op === "observe");
  const body = await driver.perform({ op: "read-body", observationId: seen.observation.observationId });
  assert.ok(body.ok && body.op === "read-body");
  assert.equal(body.omittedContent, true);
  assert.ok(new TextEncoder().encode(body.text).length <= 24_000);
  assert.ok(!body.text.includes("�"));

  await Promise.all([driver.perform({ op: "wait", ms: 10 }), driver.perform({ op: "observe" }),
    driver.perform({ op: "screenshot-fallback" }), driver.perform({ op: "wait", ms: 10 })]);
  assert.equal(long.maxActive(), 1, "the backend never runs two operations at once");
  const shot = await driver.perform({ op: "screenshot-fallback" });
  assert.ok(shot.ok && shot.op === "screenshot-fallback" && shot.fallback === true && shot.path.startsWith("/tmp/fallback-"));
});

test("the backend is pinned by version and integrity and resolves from the lockfile install", () => {
  assert.equal(AGENT_BROWSER_PIN.version, "0.45.0");
  assert.match(AGENT_BROWSER_PIN.integrity, /^sha512-/);
  const binary = pinnedAgentBrowserBinary();
  assert.ok(binary && binary.endsWith("/bin/agent-browser"), String(binary));
  assert.ok(binary.includes(`${AGENT_BROWSER_PIN.nativePackage.replace("/", "+")}@${AGENT_BROWSER_PIN.version}`));
});
