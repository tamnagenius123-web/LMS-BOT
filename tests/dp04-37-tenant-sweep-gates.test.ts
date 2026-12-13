// DP04.37 slice 1: the session, origin and cache gates of every /api/student route, through the real gateway handler over
// the student collection fixture (synthetic school, in-memory stores; no live school, Google or model calls). Inventory:
// docs/design/audit/DP04_37_TENANT_SWEEP.md. For each operation, with a well-formed request:
//   (2) no session: 401 (or the documented pre-login answer) and no store changes;
//   (3) a signed-in student's state-changing request from a foreign Origin, or with no Origin: refused, no store changes
//       (a browser sets Origin itself, so a same-origin Origin with a cross-site fetch is not a request a page can make);
//   (4) every answer of a personal route, refusals included, carries Cache-Control no-store.
import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { studentCollectionFixture, COLLECTION_ORIGIN as O } from "./student-collection-fixture.js";

const CK = "2099-1/SYN-101/01", HEX = "a".repeat(64), UUID = "00000000-0000-4000-8000-000000000001";
const PIN = { artifactId: "synthetic/item", revisionId: "r1" };
type Op = { name: string; method: "GET" | "POST"; path: string; body?: unknown; raw?: { type: string; bytes: Uint8Array<ArrayBuffer> };
  /** The answer without a session when it is not 401 (pre-login routes, by design). */
  anon?: number;
  /** State-changing: refused cross-origin. GETs are reads; a GET that changes state says so. */
  writes?: boolean;
  /** Navigation GETs that Google or the browser's address bar reach cross-site by design. */
  navigation?: boolean };
const post = (name: string, path: string, body: unknown, extra: Partial<Op> = {}): Op => ({ name, method: "POST", path, body, writes: true, ...extra });
const get = (name: string, path: string, extra: Partial<Op> = {}): Op => ({ name, method: "GET", path, ...extra });
const wav = () => { // 0.1 s of 8 kHz mono PCM16 silence
  const samples = 800, b = new Uint8Array(new ArrayBuffer(44 + samples * 2)), v = new DataView(b.buffer), w = (o: number, s: string) => [...s].forEach((c, i) => b[o + i] = c.charCodeAt(0));
  w(0, "RIFF"); v.setUint32(4, 36 + samples * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, samples * 2, true); return b;
};
const S = "/api/student/";
export const OPS: Op[] = [
  get("ai-key status", S + "ai-key"),
  post("ai-key connect", S + "ai-key", { key: "synthetic-gateway-key-value" }),
  post("ai-key disconnect", S + "ai-key/disconnect", undefined),
  get("usage", S + "usage"), get("runs", S + "runs"), get("tasks", S + "tasks"), get("overview", S + "overview"),
  get("connection", S + "connection", { anon: 200 }),
  post("connect", S + "connect", { loginId: "synthetic-sweep", password: "synthetic-password" }, { anon: 200 }),
  post("disconnect", S + "disconnect", undefined), post("collect", S + "collect", undefined),
  post("login-handoff open", S + "login-handoff", {}, { anon: 200 }),
  get("login-handoff status", S + "login-handoff", { anon: 200 }),
  post("login-handoff resume", S + "login-handoff/resume", { kind: "credentials", loginId: "synthetic-sweep", password: "synthetic-password" }, { anon: 404 }),
  post("login-handoff cancel", S + "login-handoff/cancel", undefined, { anon: 404 }),
  post("sign-out", S + "sign-out", undefined, { anon: 200 }),
  ...["status", "list"].map(kind => post("feedback " + kind, S + "feedback", { kind }, { writes: true })),
  post("feedback preference", S + "feedback", { kind: "preference", binding: "b", enabled: false, generation: 0 }),
  post("feedback exposure", S + "feedback", { kind: "exposure", binding: "b", generation: 0, surface: "study" }),
  post("feedback reset", S + "feedback", { kind: "reset", binding: "b", generation: 0 }),
  post("feedback delete", S + "feedback", { kind: "delete", binding: "b", eventId: UUID }),
  post("feedback rate", S + "feedback", { kind: "rate", submission: { requestId: UUID, runId: "r1", inputFormat: "text", rating: "up", reasons: [], freeText: null, purposeContext: null } }),
  post("recordings upload", S + "recordings", undefined, { raw: { type: "audio/wav", bytes: wav() } }),
  get("recordings status", S + "recordings/status"),
  post("recordings transcribe", S + "recordings/transcribe", { recording: { tenantId: "app:" + "c".repeat(32), artifactId: "recordings/x/" + HEX, revisionId: HEX }, totalSeconds: 1 }),
  get("recordings alignment", S + "recordings/alignment"),
  post("recordings attribute", S + "recordings/attribute", { recording: { tenantId: "app:" + "c".repeat(32), artifactId: "recordings/x/" + HEX, revisionId: HEX }, selection: { courseKey: CK, date: "2099-03-02" } }),
  post("lecture-notice-comparison", S + "lecture-notice-comparison", { courseId: CK, transcript: { tenantId: "app:" + "c".repeat(32), artifactId: "transcript/" + CK + "/x", revisionId: "r1" } }),
  get("lectures", S + "lectures?courseId=" + encodeURIComponent(CK)),
  ...["", "/read", "/confirm", "/refine"].map(suffix => post("assignment-drafts" + suffix, S + "assignment-drafts" + suffix,
    { requestId: "r1", courseId: CK, assignment: PIN, ...(suffix ? { draftHash: HEX } : {}) })),
  post("agent proposals", S + "agent/proposals", { requestId: "r1", kind: "note-summary", courseKey: CK, sourceId: `note:${HEX}:${HEX}` }),
  post("course-notes list", S + "course-notes", { courseId: CK, requestId: "r1", action: "list" }),
  post("course-notes read", S + "course-notes", { courseId: CK, requestId: "r1", action: "read", context: HEX, noteId: HEX }),
  post("course-notes create", S + "course-notes", { courseId: CK, requestId: "r1", action: "create", context: HEX, title: "t", body: "" }),
  post("course-notes save", S + "course-notes", { courseId: CK, requestId: "r1", action: "save", context: HEX, noteId: HEX, expectedRevisionId: HEX, title: "t", body: "" }),
  post("research-sources", S + "research-sources", { requestId: "r1", notebookId: "nb1" }),
  post("course-search", S + "course-search", { requestId: "r1", notebookId: "nb1", query: "q", limit: 5 }),
  post("course-search prepare", S + "course-search", { action: "prepare", requestId: "r1", notebookId: "nb1", sourceSetRevisionId: "rev1" }),
  ...["list-notebooks", "list-sources"].map(action => post("notebooks " + action, S + "notebooks", { action, requestId: "r1" })),
  post("notebooks read", S + "notebooks", { action: "read", requestId: "r1", notebookId: "nb1" }),
  post("notebooks select", S + "notebooks", { action: "select", requestId: "r1", notebookId: "nb1", expectedRevisionId: null, sources: [] }),
  post("source-detail", S + "source-detail", { requestId: "r1", notebookId: "nb1", sourceSetRevisionId: "rev1", source: PIN }),
  post("study-drafts list", S + "study-drafts", { action: "list", requestId: "r1" }),
  post("study-drafts confirm", S + "study-drafts", { action: "confirm", requestId: "r1", draft: { artifactId: "study-page/" + CK + "/2099-W10", revisionId: "r1" } }),
  post("study-deck", S + "study-deck", { requestId: "r1", draft: { artifactId: "study-page/" + CK + "/2099-W10", revisionId: "r1" } }),
  post("course-notices list", S + "course-notices", { action: "list", requestId: "r1", courseKey: CK }),
  post("course-notices read", S + "course-notices", { action: "read", requestId: "r1", courseKey: CK, artifactId: "synthetic/item", revisionId: "r1" }),
  post("inbox", S + "inbox", { requestId: "r1" }),
  post("calendar", S + "calendar", { action: "list", requestId: "r1" }),
  ...["keep", "not-now", "dont-remember"].map(action => post("memory " + action, S + "memory/decisions",
    { requestId: "r1", operationId: "op1", artifactId: "a", revisionId: "r", contentHash: "h", action })),
  post("memory edit", S + "memory/decisions", { requestId: "r1", operationId: "op1", artifactId: "a", revisionId: "r", contentHash: "h", action: "edit-and-keep", statement: "s" }),
  post("memory delete", S + "memory/decisions", { requestId: "r1", operationId: "op1", action: "delete", deletionId: "d1", artifactId: "a", includeEpisodes: false }),
  get("workspace-proof", S + "workspace-proof"),
  get("workspace connect", S + "workspace/connect", { anon: 303, writes: true, navigation: true }),
  get("workspace oauth callback", S + "workspace/oauth/callback?state=s&code=c", { anon: 303, writes: true, navigation: true }),
  post("workspace disconnect", S + "workspace/disconnect", undefined),
  post("workspace gmail-read", S + "workspace/proof/gmail-read", { threadId: "t1" }),
  post("workspace professor-draft", S + "workspace/proof/professor-draft", { to: ["p@synthetic.invalid"], subject: "s", body: "b", threadId: "t1", citedSources: [{ messageId: "m1", sourceHash: "h" }], requestKey: "00000000-0000-4000-8000-000000000001" }),
  post("workspace drive-upload", S + "workspace/proof/drive-upload", { revisionId: HEX, folderId: "f1" }),
  post("workspace calendar-event", S + "workspace/proof/calendar-event", { eventKey: "e1" }),
  ...["threads", "folders", "recordings"].map(kind => get("workspace pick " + kind, S + "workspace/pick/" + kind)),
  post("workspace pick folders create", S + "workspace/pick/folders", undefined),
];

/** Everything the fixture stores: every object's key and etag, and every row of every authority database. */
async function snapshot(f: ReturnType<typeof studentCollectionFixture>) {
  const keys: string[] = [];
  let cursor: string | undefined;
  do { const page = await f.storage.bucket.list({ cursor }); keys.push(...page.objects.map(o => o.key)); cursor = page.truncated ? page.cursor : undefined; } while (cursor);
  const objects = await Promise.all(keys.sort().map(async k => k + "=" + (await f.storage.bucket.head(k))?.etag));
  const a = f.authorities, dbs = [a.state, ...a.identityStores.values(), ...a.secretStores.values()].map(s => s.db);
  const rows = dbs.map(db => (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[])
    .map(({ name }) => name + ":" + JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())).join("|"));
  return JSON.stringify([objects, rows]);
}
function send(f: ReturnType<typeof studentCollectionFixture>, op: Op, headers: Record<string, string>) {
  const body = op.raw ? new Blob([op.raw.bytes]) : op.body === undefined ? undefined : JSON.stringify(op.body);
  const type = op.raw ? op.raw.type : "application/json";
  return gateway.fetch(new Request(O + op.path,
    { method: op.method, ...(body !== undefined ? { body } : {}), headers: { ...(op.method === "POST" ? { "content-type": type } : {}), ...headers } }), f.env);
}
const noStore = (r: Response) => /no-store/.test(r.headers.get("cache-control") ?? "");

test("DP04.37 (2): without a session every route answers 401 (pre-login routes their documented answer) and stores nothing", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  for (const op of OPS) {
    const before = await snapshot(f);
    const response = await send(f, op, { origin: O, "sec-fetch-site": "same-origin" });
    const after = await snapshot(f);
    await t.test(op.name, () => {
      assert.equal(response.status, op.anon ?? 401, `${op.method} ${op.path}`);
      if (op.anon === undefined || op.anon >= 300) assert.equal(after, before, "nothing stored");
    });
  }
});

test("DP04.37 (3): a signed-in student's state-changing request from another origin, or with no Origin, is refused and stores nothing", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const cookie = await f.connect();
  for (const op of OPS.filter(o => o.writes && !o.navigation)) for (const [label, headers] of [
    ["foreign Origin", { origin: "https://evil.invalid", "sec-fetch-site": "cross-site" }],
    ["no Origin", {}],
  ] as const) {
    const before = await snapshot(f);
    const response = await send(f, op, { cookie, ...headers });
    const after = await snapshot(f);
    await t.test(`${op.name} · ${label}`, () => {
      assert.equal(response.status, 403, `${op.method} ${op.path}`);
      assert.equal(after, before, "nothing stored");
    });
  }
  // Navigation GETs a browser makes cross-site by design never start or finish a Google grant from a cross-site fetch.
  for (const op of OPS.filter(o => o.navigation)) {
    const before = await snapshot(f);
    const response = await send(f, op, { cookie, "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" });
    await t.test(`${op.name} · cross-site fetch`, async () => {
      assert.ok(response.status === 403 || response.status === 303, String(response.status));
      assert.equal(await snapshot(f), before, "nothing stored");
    });
  }
});

test("DP04.37 (4): every answer of a personal route carries Cache-Control no-store, refusals and failures included", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  // a fresh session per operation: disconnect and sign-out end the one they run with
  for (const op of OPS) for (const cookie of [await f.connect()]) for (const [label, headers] of [
    ["signed in", { cookie, origin: O, "sec-fetch-site": "same-origin" }],
    ["no session", { origin: O, "sec-fetch-site": "same-origin" }],
    ["foreign Origin", { cookie, origin: "https://evil.invalid" }],
  ] as const) {
    const response = await send(f, op, headers);
    await t.test(`${op.name} · ${label} (${response.status})`, () => assert.ok(noStore(response), `${op.method} ${op.path}: ${response.headers.get("cache-control")}`));
  }
});
