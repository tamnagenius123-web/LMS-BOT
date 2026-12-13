import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readAttendanceTable } from "../packages/core/src/plugins/attendance-status.js";
import { readAttendanceStatus } from "../packages/runtime/src/attendance-read.js";
import { BrowserDriver, type AgentBrowserRunner } from "../packages/runtime/src/browser-driver.js";

// U128 part 2/4: the 출결현황 table is read in the runtime browser (BA05) under the student's BA06 auth state, through a
// trusted runtime operation. The model allowlist is unchanged. Fakes only: no school site, no session, no login submit.
const fixture = readFileSync(new URL("./fixtures/ssu-observed/attendance-status-cells.html", import.meta.url), "utf8");
const part = (name: string) => {
  const match = new RegExp(`<section data-document="${name}">([\\s\\S]*?)</section>`).exec(fixture);
  assert.ok(match, name);
  return match[1]!;
};
const NOW = "2026-12-14T09:00:00+09:00";
const COURSE = "900001";
const TOOL = `https://canvas.ssu.ac.kr/courses/${COURSE}/external_tools/73`;

test("a server-side read cannot reach the table: the tool page and the launch document's mount carry no rows", () => {
  // Part 1 is the Canvas page a plain GET returns: the LTI 1.1 form and an empty iframe#tool_content.
  assert.deepEqual(readAttendanceTable(part("canvas-tool-page"), NOW), []);
  // Part 2 is the rendered LTI document. Its rows sit under the client mount div#root, which the app fills from the
  // LearningX JSON routes (register :104-106) after load; the same document before the app runs has an empty mount.
  const rendered = part("lecture-attendance-course-menu");
  assert.ok(readAttendanceTable(rendered, NOW).length > 0, "the rendered document holds the rows");
  assert.match(rendered, /^\s*<div id="root">/);
  assert.deepEqual(readAttendanceTable('<div id="root"></div>', NOW), []);
});

type Step = { success: boolean; data: unknown };
function fakeBrowser(steps: Record<string, Step>) {
  const seen: string[] = [];
  const run: AgentBrowserRunner = async args => {
    const key = args.filter(arg => arg !== "--").join(" ");
    seen.push(key);
    const step = steps[key] ?? steps[args[0]!] ?? { success: false, data: null };
    return { ...step, error: step.success ? null : "fake failure" };
  };
  return { driver: new BrowserDriver(run, ["https://canvas.ssu.ac.kr"], "/nonexistent"), seen };
}
const rendered = () => /<table class="xnlaltas-table">([\s\S]*?)<\/table>/.exec(part("lecture-attendance-course-menu"))![1]!;
const happy = (overrides: Record<string, Step> = {}) => fakeBrowser({
  open: { success: true, data: {} },
  "get url": { success: true, data: { url: TOOL } },
  frame: { success: true, data: {} },
  wait: { success: true, data: {} },
  "get html table.xnlaltas-table": { success: true, data: { html: rendered() } },
  ...overrides,
});

test("the tool page is opened, only the table is taken from the tool frame, and readAttendanceTable judges it", async () => {
  const { driver, seen } = happy();
  const read = await readAttendanceStatus(driver, COURSE, () => NOW);
  assert.ok(read.ok);
  assert.deepEqual(read.statuses, readAttendanceTable(part("lecture-attendance-course-menu"), NOW));
  assert.deepEqual(read.statuses.map(status => status.state), ["attended", "not-attended", "unconfirmed"]);
  assert.deepEqual(seen, [`open ${TOOL}`, "get url", "frame iframe#tool_content", "wait table.xnlaltas-table",
    "get html table.xnlaltas-table", "frame main"]);
  assert.ok(!seen.some(command => /fill|type|click|press|eval|submit/.test(command)), "nothing is typed, clicked or submitted");
});

test("a page that left the tool page is reauth_required, and nothing is submitted", async () => {
  for (const url of ["https://lms.ssu.ac.kr/login?type=xn-sso-dir-sso", "https://smartid.ssu.ac.kr/Symtra_sso/smln.asp",
    "https://canvas.ssu.ac.kr/login/canvas", `https://canvas.ssu.ac.kr/courses/${COURSE}`]) {
    const { driver, seen } = happy({ "get url": { success: true, data: { url } } });
    assert.deepEqual(await readAttendanceStatus(driver, COURSE, () => NOW), { ok: false, reason: "reauth_required" }, url);
    assert.deepEqual(seen, [`open ${TOOL}`, "get url"], "no frame is entered after a login hop");
  }
});

test("a missing frame or table is source_unavailable; a failed open is backend_failed; the main frame is restored", async () => {
  for (const [key, expected] of [["frame iframe#tool_content", "source_unavailable"], ["wait", "source_unavailable"],
    ["get html table.xnlaltas-table", "source_unavailable"], ["open", "backend_failed"], ["get url", "backend_failed"]] as const) {
    const { driver, seen } = happy({ [key]: { success: false, data: null } });
    assert.deepEqual(await readAttendanceStatus(driver, COURSE, () => NOW), { ok: false, reason: expected }, key);
    if (seen.includes("frame iframe#tool_content")) assert.equal(seen.at(-1), "frame main", key);
  }
  const empty = happy({ "get html table.xnlaltas-table": { success: true, data: { html: 42 } } });
  assert.deepEqual(await readAttendanceStatus(empty.driver, COURSE, () => NOW), { ok: false, reason: "source_unavailable" });
});

test("only a numeric Canvas course id is read; the read consumes the model's observation", async () => {
  const { driver, seen } = happy();
  await assert.rejects(readAttendanceStatus(driver, "../73", () => NOW), /invalid canvas course id/);
  assert.deepEqual(seen, []);
  assert.deepEqual(await driver.perform({ op: "read-body", observationId: "stale" }),
    { ok: false, code: "stale_ref", reason: "observe again: the observation was consumed by an effect or replaced" });
});
