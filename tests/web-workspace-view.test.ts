import assert from "node:assert/strict";
import test from "node:test";
import { disconnectWorkspace, parseWorkspaceProof, WORKSPACE_CHANGED, workspaceNotice, workspaceView } from "../apps/web/src/live/workspace.js";
import { workspacePaneHTML } from "../apps/web/src/workspace/status-panel.js";

const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const row = (status: string, reason: string) => ({ status, reason, recordedAt: null, remoteId: null });
const body = (...rows: ReturnType<typeof row>[]) => ({ status: "ok", operations: OPS.map((operation, i) => ({ operation, ...rows[i % rows.length] })) });

test("the status answer is parsed strictly: order, vocabulary and shape, or nothing", () => {
  assert.ok(parseWorkspaceProof(body(row("unavailable", "oauth_app_not_configured"))));
  for (const bad of [null, {}, { ...body(row("missing", "no_receipt")), status: "maybe" },
    { status: "ok", operations: body(row("missing", "no_receipt")).operations.slice(0, 3) },
    { status: "ok", operations: [...body(row("missing", "no_receipt")).operations].reverse() },
    body(row("verified-ish", "receipt")), body(row("verified", "made_up")),
    { status: "ok", operations: body(row("verified", "receipt")).operations.map(o => ({ ...o, recordedAt: "now" })) }])
    assert.equal(parseWorkspaceProof(bad), null, JSON.stringify(bad));
});

test("the view offers connect only with an OAuth app and disconnect only while connected; text is escaped", () => {
  const read = (b: ReturnType<typeof body>) => ({ status: "ready" as const, value: parseWorkspaceProof(b)! });
  assert.equal(workspaceView(read(body(row("unavailable", "oauth_app_not_configured")))).connect, "none");
  assert.equal(workspaceView(read(body(row("missing", "not_connected")))).connect, "available");
  assert.equal(workspaceView(read(body(row("revoked", "revoked")))).connect, "available");
  assert.equal(workspaceView(read(body(row("verified", "receipt"), row("missing", "scope_not_granted")))).connect, "connected");
  assert.deepEqual(workspaceView({ status: "unavailable" }).rows, []);
  assert.equal(workspaceView({ status: "signed-out" }).availability.reason, "로그인하면 Google 연결 상태를 볼 수 있어요.");
  assert.equal(workspaceNotice("workspace-denied"), "Google 연결을 취소했어요.");
  assert.equal(workspaceNotice("workspace-<script>"), "");
  const html = workspacePaneHTML({ ...workspaceView(read(body(row("verified", "receipt")))), notice: "<b>x</b>" });
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /data-ws-act="disconnect"/);
  assert.match(html, /aria-labelledby="c-set-ws-h"/);
});

test("disconnect posts once and always asks for a fresh status", async () => {
  const calls: string[] = [], target = new EventTarget();
  let changed = 0;
  target.addEventListener(WORKSPACE_CHANGED, () => { changed++; });
  assert.equal(await disconnectWorkspace(async (url, init) => { calls.push(`${init?.method} ${url}`); return Response.json({ status: "revoked" }); }, target), true);
  assert.equal(await disconnectWorkspace(async () => { throw new Error("offline"); }, target), false);
  assert.deepEqual(calls, ["POST /api/student/workspace/disconnect"]);
  assert.equal(changed, 2);
});
