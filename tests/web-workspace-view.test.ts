import assert from "node:assert/strict";
import test from "node:test";
import { disconnectWorkspace, exportableCalendarEvent, listCollectedEvents, parseWorkspaceProof, readWorkspace, runProof, workspaceNotice } from "../apps/web/src/live/workspace.js";

const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const row = (status: string, reason: string) => ({ status, reason, recordedAt: null, remoteId: null });
const body = (r: ReturnType<typeof row>) => ({ status: "ok", operations: OPS.map(operation => ({ operation, ...r })) });
type Fetch = typeof fetch;
const answer = (status: number, json: unknown): Fetch => async () => Response.json(json, { status });

test("the status answer is parsed strictly: order, vocabulary and shape, or nothing", async () => {
  assert.ok(parseWorkspaceProof(body(row("unavailable", "oauth_app_not_configured"))));
  for (const bad of [null, {}, { ...body(row("missing", "no_receipt")), status: "maybe" },
    { status: "ok", operations: body(row("missing", "no_receipt")).operations.slice(0, 3) },
    { status: "ok", operations: [...body(row("missing", "no_receipt")).operations].reverse() },
    body(row("verified-ish", "receipt")), body(row("verified", "made_up")),
    { status: "ok", operations: body(row("verified", "receipt")).operations.map(o => ({ ...o, recordedAt: "now" })) }])
    assert.equal(parseWorkspaceProof(bad), null, JSON.stringify(bad));
  assert.deepEqual(await readWorkspace(answer(401, {})), { status: "signed-out" });
  assert.deepEqual(await readWorkspace(answer(200, { status: "ok" })), { status: "unreadable" });
  assert.deepEqual(await readWorkspace(async () => { throw new Error("offline"); }), { status: "unreadable" });
});

test("each operation answer becomes done (with the server's value) or failed with a Korean reason", async () => {
  const calls: string[] = [];
  const ok = await runProof("gmail-read", { threadId: "t1" }, async (url, init) => {
    calls.push(`${init?.method} ${url} ${init?.body}`);
    return Response.json({ status: "ok", threadId: "t1", messages: [] });
  });
  assert.deepEqual(ok, { status: "done", value: { status: "ok", threadId: "t1", messages: [] } });
  assert.deepEqual(calls, ['POST /api/student/workspace/proof/gmail-read {"threadId":"t1"}']);
  assert.deepEqual(await runProof("professor-draft", {}, answer(409, { status: "refused", code: "citation_not_read" })),
    { status: "failed", reason: "먼저 이 앱에서 읽은 메일만 근거로 쓸 수 있어요." });
  assert.deepEqual(await runProof("drive-upload", {}, answer(502, { status: "failed", googleStatus: 403 })),
    { status: "failed", reason: "Google이 요청을 거절했어요 (HTTP 403)." });
  assert.deepEqual(await runProof("calendar-event", {}, answer(503, { status: "unavailable", reason: "oauth_app_not_configured" })),
    { status: "failed", reason: "Google 연동 앱이 아직 설정되지 않았어요." });
  assert.equal((await runProof("calendar-event", {}, answer(404, { status: "not_found" }))).status, "failed");
});

test("disconnect posts once; the callback notice and the collected-event list are read defensively", async () => {
  const calls: string[] = [];
  assert.equal(await disconnectWorkspace(async (url, init) => { calls.push(`${init?.method} ${url}`); return Response.json({ status: "revoked" }); }), true);
  assert.equal(await disconnectWorkspace(async () => { throw new Error("offline"); }), false);
  assert.deepEqual(calls, ["POST /api/student/workspace/disconnect"]);
  assert.equal(workspaceNotice("#settings/workspace-connected"), "Google 계정을 연결했어요.");
  assert.equal(workspaceNotice("#settings/workspace-<script>"), "");
  assert.equal(workspaceNotice("#today"), "");
  assert.deepEqual(await listCollectedEvents(answer(200, { events: [{ eventKey: "k1", status: "confirmed", date: "2026-12-17", time: "10:00", courseKey: "c", candidate: { text: "시험" } }, { eventKey: "k2", status: "confirmed", date: null }] })),
    [{ eventKey: "k1", label: "2026-12-17 10:00 · c · 시험" }]);
  assert.equal(await listCollectedEvents(answer(503, {})), null);
});

test("U86: the export picker offers only events the export writes — not 내가 뺌, 취소, 제안 or undated ones", async () => {
  const row = (eventKey: string, over: Record<string, unknown>) => ({ eventKey, status: "confirmed", date: "2026-12-17", time: null,
    courseKey: "c", candidate: { text: eventKey }, decision: null, ...over });
  const page = { events: [row("auto", {}), row("dismissed", { decision: { decision: "dismissed" } }), row("cancelled", { status: "cancelled" }),
    row("proposed", { status: "proposed" }), row("undated", { date: null })] };
  assert.deepEqual((await listCollectedEvents(answer(200, page)))?.map(e => e.eventKey), ["auto"]);
  assert.deepEqual(page.events.filter(exportableCalendarEvent).map(e => e.eventKey), ["auto"]);
});

test("U82: a date the student confirmed (내가 확정) is offered at the student's date, labelled as theirs; a stale one is not", async () => {
  const row = (eventKey: string, over: Record<string, unknown>) => ({ eventKey, status: "proposed", date: "2026-12-17", time: null,
    courseKey: "c", candidate: { text: "12월 17일 2시" }, decision: null, decisionStale: false, ...over });
  const mine = { decision: "confirmed", date: "2026-12-18", time: null };
  const page = { events: [row("mine", { decision: mine }), row("stale", { decision: mine, decisionStale: true }),
    row("dismissed", { decision: { decision: "dismissed", date: null, time: null } }), row("undecided", {})] };
  assert.deepEqual(await listCollectedEvents(answer(200, page)), [{ eventKey: "mine", label: "내가 확정 · 2026-12-18 · c · 12월 17일 2시" }]);
  assert.deepEqual(page.events.filter(exportableCalendarEvent).map(e => e.eventKey), ["mine"]);
});

test("pickers return their items or a Korean reason; creating a folder is a POST", async () => {
  const { pickFolders, pickRecordings, pickThreads } = await import("../apps/web/src/live/workspace.js");
  const calls: string[] = [];
  const ok = await pickFolders(true, async (url, init) => { calls.push(`${init?.method} ${url}`); return Response.json({ status: "ok", folders: [{ folderId: "f1", name: "LMS-BOT 녹음" }] }); });
  assert.deepEqual(ok, { status: "ok", items: [{ folderId: "f1", name: "LMS-BOT 녹음" }] });
  assert.deepEqual(calls, ["POST /api/student/workspace/pick/folders"]);
  assert.deepEqual(await pickThreads(answer(409, { status: "refused", code: "scope_not_granted" })),
    { status: "failed", reason: "이 작업 권한을 허용하지 않았어요. 다시 연결하면서 허용해 주세요.", retry: false, reauth: true }); // U95: re-read
  assert.deepEqual(await pickRecordings(answer(200, { status: "ok" })), { status: "failed", reason: "지금은 목록을 불러올 수 없어요.", retry: true });
  // DP04.14: a forbidden account cannot be helped by reading again; a lost network can.
  assert.deepEqual(await pickThreads(answer(403, { status: "forbidden" })),
    { status: "failed", reason: "이 계정으로는 목록을 볼 수 없어요. 학생 계정으로 다시 로그인해 주세요.", retry: false });
  assert.deepEqual(await pickFolders(false, async () => { throw new TypeError("Failed to fetch"); }),
    { status: "failed", reason: "네트워크에 연결하지 못했어요. 다시 시도해 주세요.", retry: true });
});

test("DP04.14: a 403 names the account, and a write with no answer is an unknown outcome, never a plain failure", async () => {
  const { readWorkspace, runProof } = await import("../apps/web/src/live/workspace.js");
  assert.deepEqual(await readWorkspace(answer(403, { status: "forbidden" })), { status: "forbidden" });
  assert.deepEqual(await runProof("calendar-event", {}, answer(403, { status: "forbidden" })),
    { status: "failed", reason: "이 계정으로는 이 작업을 할 수 없어요. 학생 계정으로 다시 로그인해 주세요." });
  const lost = async () => { throw new DOMException("signal timed out", "TimeoutError"); };
  for (const kind of ["drive-upload", "calendar-event"] as const)
    assert.deepEqual(await runProof(kind, {}, lost),
      { status: "failed", reason: "응답을 받지 못해 Google에서 실행됐는지 알 수 없어요. 기록된 상태를 다시 읽었어요.", unknown: true });
  // U67: a draft retry carries the same request key, so the answer says a retry leaves one draft
  assert.deepEqual(await runProof("professor-draft", {}, lost), { status: "failed", unknown: true,
    reason: "응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요. 기록된 상태를 다시 읽었어요. 같은 내용으로 다시 시도해도 초안은 하나만 남아요." });
  assert.deepEqual(await runProof("gmail-read", {}, lost), { status: "failed", reason: "네트워크에 연결하지 못했어요. 다시 시도해 주세요." });
});

test("U127: an event whose LMS due date moved to another day is not offered for export until the student looks again", async () => {
  const row = (eventKey: string, over: Record<string, unknown>) => ({ eventKey, status: "confirmed", date: "2026-12-17", time: null,
    courseKey: "c", candidate: { text: eventKey }, decision: null, ...over });
  const page = { events: [row("agrees", {}), row("moved", { lmsDue: { dueAt: "2026-12-24T14:59:00Z", date: "2026-12-24", time: "23:59" } })] };
  assert.deepEqual(page.events.filter(exportableCalendarEvent).map(e => e.eventKey), ["agrees"]);
  assert.deepEqual((await listCollectedEvents(answer(200, page)))?.map(e => e.eventKey), ["agrees"]);
});
