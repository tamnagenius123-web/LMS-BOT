import assert from "node:assert/strict";
import test from "node:test";
import { courseNoteSchema } from "../packages/contracts/src/student-course-notes.js";
import gateway from "../workers/gateway/src/index.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";
import { collectorService as collector } from "../workers/collector/src/index.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";

test("the student route persists notes for exactly the authenticated owner and their current course", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const tenantId = "ssu", courseId = "course1", origin = "https://fixture.invalid";
  let userId = "first", enrolled = true, verified = true, collectorOwner: string | undefined;
  const env = { VAULT: fakeR2Bucket(), AUDIT: new SqliteAudit(sql), APP_SESSIONS: { async readSession() {
    return { tenantId, userId, ...(verified ? { studentMemoryVerified: true } : {}), enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" };
  } }, STUDENT_OVERVIEW: { async readOverview() {
    return { tenantId, userId: collectorOwner ?? userId, status: "ready", updatedAt: "2026-11-30T00:00:00Z",
      courses: enrolled ? [{ id: courseId, name: "Synthetic course", schedule: null, room: null }] : [] };
  } } };
  const send = async (intent: object) => {
    const res = await gateway.fetch(new Request(origin + "/api/student/course-notes", {
      method: "POST", headers: { origin, cookie: "__Host-lms-session=" + "q".repeat(43) },
      body: JSON.stringify({ requestId: crypto.randomUUID(), courseId, ...intent }),
    }), env);
    return { status: res.status, body: await res.json() };
  };
  const initial = await send({ action: "list" });
  assert.equal(initial.status, 200);
  assert.equal((await send({ action: "list", courseId: "x".repeat(257) })).status, 400);
  assert.equal((await send({ action: "list", requestId: "invalid request id" })).status, 400);
  const context = initial.body.context;
  const create = { action: "create", context, requestId: "create-once", title: "Synthetic title", body: "Synthetic private note" };
  const made = await send(create);
  assert.equal(made.status, 200);
  const { noteId, revisionId } = made.body.note;
  assert.deepEqual((await send(create)).body, made.body);
  assert.equal((await send({ ...create, title: "different" })).status, 409);
  const list = await send({ action: "list" });
  assert.deepEqual(list.body.notes, [{ noteId, title: create.title, revisionId }]);
  const save = { action: "save", context, noteId, expectedRevisionId: revisionId, title: create.title };
  const editA = { ...save, requestId: "edit-a", body: "edit a" };
  const editB = { ...save, requestId: "edit-b", body: "edit b" };
  const [a,b] = await Promise.all([send(editA), send(editB)]);
  assert.deepEqual([a.status,b.status].sort(), [200,409]);
  assert.deepEqual((a.status === 409 ? a : b).body, { code: "revision_conflict" });
  const saved = a.status === 200 ? a : b;
  assert.deepEqual((await send(a.status === 200 ? editA : editB)).body, saved.body);
  assert.deepEqual((await send({ action: "read", context, noteId })).body, saved.body);
  const complete = env.AUDIT.complete.bind(env.AUDIT);
  env.AUDIT.complete = async (...args) => { await complete(...args); enrolled = false; };
  assert.deepEqual(await send({ action: "read", context, noteId }), { status: 404, body: {} });
  env.AUDIT.complete = complete;
  assert.equal((await send({ action: "read", context, noteId })).status, 404);
  enrolled = true; userId = "second";
  const other = await send({ action: "list" });
  assert.deepEqual(other.body.notes, []);
  assert.deepEqual(await send({ ...create, requestId: "late" }), { status: 409, body: {} });
  assert.equal((await send({ action: "read", context: other.body.context, noteId })).status, 404);
  collectorOwner = "first";
  assert.equal((await send({ action: "list" })).status, 503);
  verified = false;
  assert.equal((await send({ action: "list" })).status, 401);
  const auditRows = JSON.stringify(sql.rows("SELECT * FROM action_audit"));
  for (const privateField of ["first", "second", create.title, create.body, "edit a", "edit b", "q".repeat(43)])
    assert.equal(auditRows.includes(privateField), false);
});

test("opaque student cookie reopens a note through the identity, runtime, collector and vault bindings", async t => {
  const f = authorityFixture(); t.after(() => f.close());
  const connected = await gateway.fetch(new Request("https://fixture.invalid/api/student/connect", {
    method: "POST", headers: { origin: "https://fixture.invalid", "content-type": "application/json" },
    body: JSON.stringify({ loginId: "synthetic-note-reader", password: "synthetic-password" }),
  }), { ...f.env, LMS_VERIFY: { verify: async () => ({ status: "verified" as const }) } });
  assert.equal(connected.status, 200);
  const token = connected.headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!;
  const owner = await readAppSession(token, authorityBrowserEnv(f.env).APP_SESSIONS!); assert.ok(owner);
  const tenant = owner.tenantId;
  const namespace = f.env.USER_IDENTITY;
  const id = namespace.idFromName(await authorityName("identity", tenant));
  const VAULT = fakeR2Bucket(), term = "2099-1";
  const store = new TimetableStore(new VaultStore(r2ObjectStore(VAULT)), { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  await store.sync({ tenantId: tenant, userId: tenant, syncId: "fixture-sync", term, mappings: [],
    capture: { sourceLocator: "fixture://timetable", records: [{ courseCode: "합성 (실습)/A%", title: "Synthetic", section: "01", meetings: [] }] } });
  const stored = await store.read({ tenantId: tenant, userId: tenant, term });
  assert.equal(stored.status, "found");
  const courseId = stored.timetable.courses[0]!.courseKey;
  assert.equal(courseId, "2099-1/합성 (실습)%2FA%25/01");
  const env = { ...f.env, VAULT, COLLECTOR: { fetch: (request: Request) => collector.fetch(request, { VAULT, ACTIVE_TERM: term,
    STUDENT_COLLECTION_AUTHORITY: studentCollectionAuthority(f.env) }) } };
  const post = async (command: object) => gateway.fetch(new Request("https://fixture.invalid/api/student/course-notes", {
    method: "POST", headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + token },
    body: JSON.stringify({ courseId, requestId: crypto.randomUUID(), ...command }),
  }), env);
  const listed = await post({ action: "list" });
  assert.equal(listed.status, 200);
  assert.equal((await post({ action: "list", courseId: courseId.replace("/01", "/02") })).status, 404);
  const { context } = await listed.json();
  const created = await post({ action: "create", context, title: "Bound note", body: "Committed content" });
  assert.equal(created.status, 200);
  const { note } = await created.json();
  assert.equal(note.courseId, courseId);
  assert.deepEqual(courseNoteSchema.parse(note), note);
  f.restart();
  const reopened = await post({ action: "read", context, noteId: note.noteId });
  assert.deepEqual(await reopened.json(), { note });
  await namespace.get(id).revokeOwnerSessions(tenant, tenant);
  assert.equal((await post({ action: "read", context, noteId: note.noteId })).status, 401);
});
