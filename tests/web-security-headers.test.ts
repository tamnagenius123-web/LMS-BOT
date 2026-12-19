import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { withStudentWeb } from "../workers/gateway/src/web-serving.js";

// DP04.24: the app document is served under a production policy. Inline scripts are allowed by the sha256 of their
// exact text, computed from the served HTML once per revision; nothing else may run, frame the page or leave the origin.
const origin = "https://gateway.example";
const APP = "boot();window.__lms=1;", MODULE = "import.meta;", INERT = "optionB();";
const html = (app = APP) => `<!doctype html><html><head><style>body{margin:0}</style>`
  + `<script type="application/json" id="demo-readback">{"not":"code"}</script></head><body>`
  + `<script>${app}</script><script type="module">${MODULE}</script>`
  + `<script type="text/x-lms-option" data-option="b">${INERT}</script></body></html>`;
const sha = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
const hex = (text: string) => createHash("sha256").update(text).digest("hex");
const policy = (response: Response) => {
  const value = response.headers.get("content-security-policy");
  assert.ok(value, "a Content-Security-Policy header");
  return new Map(value.split(";").map(part => part.trim()).filter(Boolean).map(part => {
    const [name, ...sources] = part.split(/\s+/); return [name!, sources] as const;
  }));
};

function assertProductionHeaders(response: Response, app = APP) {
  const csp = policy(response);
  assert.deepEqual([...csp.get("script-src")!].sort(), [sha(app), sha(MODULE), sha(INERT)].sort());
  assert.ok(!csp.get("script-src")!.some(source => /unsafe|strict-dynamic|blob:|data:|\*/.test(source)));
  assert.deepEqual(csp.get("default-src"), ["'none'"]);
  assert.deepEqual(csp.get("connect-src"), ["'self'"]);
  assert.deepEqual(csp.get("font-src"), ["data:", "https://cdn.jsdelivr.net"]);
  assert.deepEqual(csp.get("frame-ancestors"), ["'none'"]);
  assert.deepEqual(csp.get("object-src"), ["'none'"]);
  assert.deepEqual(csp.get("base-uri"), ["'none'"]);
  assert.deepEqual(csp.get("form-action"), ["'self'"]);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  const permissions = response.headers.get("permissions-policy") ?? "";
  for (const rule of ["microphone=(self)", "camera=()", "geolocation=()", "payment=()"]) assert.ok(permissions.includes(rule), rule);
}

test("the app document carries the production header set on 200, HEAD and 304", async () => {
  const body = html(), revision = hex(body), worker = withStudentWeb(gateway, () => body, revision);
  const get = await worker.fetch(new Request(origin + "/"));
  assert.equal(get.status, 200); assertProductionHeaders(get); assert.equal(await get.text(), body);
  const head = await worker.fetch(new Request(origin + "/index.html", { method: "HEAD" }));
  assert.equal(head.status, 200); assertProductionHeaders(head); assert.equal(await head.text(), "");
  const notModified = await worker.fetch(new Request(origin + "/", { headers: { "if-none-match": `"${revision}"` } }));
  assert.equal(notModified.status, 304); assertProductionHeaders(notModified);
});

test("an option payload marked data-lms-option is hashed whatever its type, and an unmarked text block is not", async () => {
  // DP04.18 2a ships each inert option as <script type="text/plain" data-lms-option="b"> (to become text/x-lms-option);
  // its loader runs a <script> with byte-identical text, which only the hash of that marked block allows.
  const payload = "optionD();", note = "not an option";
  const body = html().replace("</body>", `<script type="text/plain" data-lms-option="d">${payload}</script>`
    + `<script type="text/plain">${note}</script></body>`);
  const csp = policy(await withStudentWeb(gateway, () => body, hex(body)).fetch(new Request(origin + "/")));
  assert.ok(csp.get("script-src")!.includes(sha(payload)));
  assert.ok(!csp.get("script-src")!.includes(sha(note)));
});

test("the JSON data block is not trusted as script, and gateway responses are left as they were", async () => {
  const body = html(), worker = withStudentWeb(gateway, () => body, hex(body));
  const csp = policy(await worker.fetch(new Request(origin + "/")));
  assert.ok(!csp.get("script-src")!.includes(sha(`{"not":"code"}`)));
  for (const path of ["/health", "/api/student/overview", "/missing"]) {
    const response = await worker.fetch(new Request(origin + path));
    assert.equal(response.headers.get("content-security-policy"), null, path);
  }
});

test("script hashes follow the HTML revision: a new build is never served under the old build's policy", async () => {
  const one = html("boot(1);"), two = html("boot(2);");
  const first = withStudentWeb(gateway, () => one, hex(one)), second = withStudentWeb(gateway, () => two, hex(two));
  assertProductionHeaders(await first.fetch(new Request(origin + "/")), "boot(1);");
  assertProductionHeaders(await second.fetch(new Request(origin + "/")), "boot(2);");
  // Without a pinned revision (local serving), the policy is computed from the document actually served.
  let current = one;
  const unpinned = withStudentWeb(gateway, () => current);
  assertProductionHeaders(await unpinned.fetch(new Request(origin + "/")), "boot(1);");
  current = two;
  assertProductionHeaders(await unpinned.fetch(new Request(origin + "/")), "boot(2);");
});
