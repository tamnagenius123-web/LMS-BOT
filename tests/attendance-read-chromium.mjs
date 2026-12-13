// Explicit browser E2E (U128 part 2/4): node --import tsx tests/attendance-read-chromium.mjs
// Runs the pinned agent-browser binary against a loopback fixture server with the preinstalled Chromium
// (LMS_CHROMIUM_BIN or /opt/pw-browsers/chromium). No school site, no session, no network beyond loopback.
// The tool frame builds its table in script after load, as the observed LTI document does, so only a rendering read
// can see the rows.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAttendanceStatus } from "../packages/runtime/src/attendance-read.ts";
import { BrowserDriver, agentBrowserRunner, pinnedAgentBrowserBinary } from "../packages/runtime/src/browser-driver.ts";

const row = (week, lesson, cell) => `<tr><td class="xnlaltas-table-column-week_position">${week}</td>`
  + `<td class="xnlaltas-table-column-lesson_position">${lesson}</td><td class="xnlaltas-table-column-attendance_status">${cell}</td></tr>`;
const rows = row(1, 1, '<span class="xnlaltas-table-column-attendance_status-inner attendance">출석</span>')
  + row(1, 2, '<span class="xnlaltas-table-column-attendance_status-inner absent">결석</span>') + row(1, 3, "");
const pages = {
  "/courses/900001/external_tools/73": `<!doctype html><meta charset="utf-8"><title>출결현황</title>
    <form id="tool_form" action="/lti" method="post" target="tool_content"></form>
    <iframe id="tool_content" name="tool_content" src="/lti"></iframe><p>progress 100%</p>`,
  "/lti": `<!doctype html><meta charset="utf-8"><div id="root"></div><script>setTimeout(() => {
    document.getElementById("root").innerHTML = '<table class="xnlaltas-table"><thead><tr><th>주차</th></tr></thead><tbody>${rows}</tbody></table>';
  }, 400);</script>`,
  "/courses/900003/external_tools/73": `<!doctype html><meta charset="utf-8"><iframe id="tool_content" src="/empty"></iframe>`,
  "/empty": `<!doctype html><meta charset="utf-8"><div id="root"></div>`,
  "/login": `<!doctype html><meta charset="utf-8"><form name="LoginInfo"><input id="userid"><input id="pwd" type="password"></form>`,
};
const posted = [];
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (req.method !== "GET") posted.push(path);
  if (path === "/courses/900002/external_tools/73") return res.writeHead(302, { location: "/login" }).end();
  const body = pages[path];
  res.writeHead(body ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(body ?? "not found");
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const home = mkdtempSync(join(tmpdir(), "attendance-read-"));
const binary = pinnedAgentBrowserBinary();
assert.ok(binary && existsSync(binary), "the pinned agent-browser binary is installed by the lockfile");
const run = agentBrowserRunner({ binary, session: "u128-" + process.pid, home,
  executablePath: process.env.LMS_CHROMIUM_BIN ?? "/opt/pw-browsers/chromium", timeoutMs: 60_000 });
const driver = new BrowserDriver(run, [origin], home);
const now = () => "2026-12-14T09:00:00+09:00";
try {
  const read = await readAttendanceStatus(driver, "900001", now, origin);
  assert.ok(read.ok, JSON.stringify(read));
  assert.deepEqual(read.statuses.map(s => [s.evidence.week, s.evidence.lesson, s.state]),
    [["1", "1", "attended"], ["1", "2", "not-attended"], ["1", "3", "unconfirmed"]]);
  assert.ok(!JSON.stringify(read).includes("progress"), "nothing outside the table is returned");
  console.log("ok rendered table read:", JSON.stringify(read.statuses.map(s => s.state)));

  assert.deepEqual(await readAttendanceStatus(driver, "900002", now, origin), { ok: false, reason: "reauth_required" });
  console.log("ok login hop: reauth_required");
  assert.deepEqual(await readAttendanceStatus(driver, "900003", now, origin), { ok: false, reason: "source_unavailable" });
  console.log("ok no table: source_unavailable");
  assert.deepEqual(posted, [], "nothing was submitted");
  console.log("ok nothing submitted");
} finally {
  await driver.close();
  server.close();
  rmSync(home, { recursive: true, force: true });
}
