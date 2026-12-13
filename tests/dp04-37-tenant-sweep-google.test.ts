// DP04.37 check 1, slice 3a: the Google-backed ids. Two signed-in students A and B over the GW06 gateway fixture
// (tests/workspace-gateway-fixture.ts: each owner's real secret authority on SQLite, and a fake Google). B aims A's ids,
// taken from A's own responses or A's own stored data, at every workspace route that takes one, and must get the answer
// for an id that does not exist; A's grant, receipts and statuses are unchanged afterwards. Synthetic data only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { origin, setup, tokenA, tokenB } from "./workspace-gateway-fixture.js";

const A = "app:" + tokenA.slice(0, 32), B = "app:" + tokenB.slice(0, 32);
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });
const read = async (r: Response) => ({ status: r.status, location: r.headers.get("location"), body: await r.text() });

// A fake Google: one Gmail thread, a draft store, Drive app folders and upload, and Calendar insert, enough for each proof.
const FOLDERS = new Set(["f1"]);
function google() {
  const thread = { id: "t1", messages: [{ id: "m1", threadId: "t1", internalDate: "1765584000000", payload: { mimeType: "text/plain",
    headers: [{ name: "From", value: "Prof. Kim <kim@example.edu>" }, { name: "Subject", value: "합성 과제 안내" }],
    body: { data: b64("합성 본문") } } }] };
  return (url: URL, init: RequestInit) => {
    if (url.pathname === "/gmail/v1/users/me/threads/t1") return Response.json(thread);
    if (url.pathname === "/gmail/v1/users/me/drafts" && init.method === "POST") return Response.json({ id: "r-draft", message: { id: "m9", threadId: "t1" } });
    // U131: the destination folder is read before any upload.
    const folder = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    if (folder && FOLDERS.has(folder)) return Response.json({ id: folder, name: "LMS-BOT", mimeType: "application/vnd.google-apps.folder", parents: ["root"] });
    if (url.pathname === "/drive/v3/files") return Response.json({ files: [] });
    if (url.pathname.endsWith("/events") && init.method === "POST") return Response.json(JSON.parse(String(init.body)));
    if (url.pathname.endsWith("/events")) return Response.json({ items: [] });
    return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
  };
}
const event = (tenantId: string, eventKey: string): CalendarEventData => ({
  eventKey, status: "confirmed", reason: null, courseKey: "course-a", itemId: "item-1", candidateIndex: 0,
  candidate: { text: "12월 17일 10:00", span: { start: 0, end: 12 }, status: "resolved", basis: "absolute", date: "2099-12-17",
    endDate: null, time: "10:00", weekday: null, reason: null, flags: [], segmentIndex: null },
  date: "2099-12-17", time: "10:00", periodStart: null,
  digest: { tenantId, artifactId: "digests/d1", revisionId: "r1" }, source: { tenantId, artifactId: "notices/n1", revisionId: "r1" },
  occurrence: null, supersedesRevision: null,
});

test("DP04.37 (1) Google: B aiming A's workspace ids gets the answer for a missing id, and A's workspace is unchanged", async t => {
  const objects = new MemoryObjectStore(), audio = new Uint8Array([82, 73, 70, 70, 7, 7, 7]), revisionId = sha(audio);
  await objects.put(`student-recording-audio/${await hashValue(["student-recording-owner", A, A])}/${revisionId}`, audio);
  const calendars = new Map([[A, [event(A, "a-only#item-1#0")]], [B, [event(B, "b-own#item-1#0")]]]);
  const s = await setup({ api: google(), objects, calendar: () => ({ async page(owner) {
    return { events: calendars.get(owner.tenantId) ?? [], cursor: null };
  } }) });
  try {
    await s.connected(); // A holds a grant
    const aState = (await s.connect()).searchParams.get("state")!; // A's pending consent, not yet completed
    await s.connected(tokenB);
    const aRead = await (await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }))).json();
    const aCite = { messageId: aRead.messages[0].messageId, sourceHash: aRead.messages[0].sourceHash };
    const aView = async () => [await s.statuses(), await read(await s.call("/api/student/workspace/pick/recordings"))];
    const before = await aView();

    const same = async (label: string, withA: () => Promise<Response>, missing: () => Promise<Response>) => {
      const theirs = await read(await withA()), none = await read(await missing());
      await t.test(`${label} (${theirs.status})`, () => assert.deepEqual(theirs, none, label));
    };
    const draft = (cite: object) => post({ to: ["kim@example.edu"], subject: "s", body: "b", threadId: "t1", citedSources: [cite], requestKey: "00000000-0000-4000-8000-000000000001" });
    await same("professor-draft citing A's read message", () => s.call("/api/student/workspace/proof/professor-draft", tokenB, draft(aCite)),
      () => s.call("/api/student/workspace/proof/professor-draft", tokenB, draft({ messageId: "m-missing", sourceHash: "0".repeat(64) })));
    await same("drive-upload of A's stored recording", () => s.call("/api/student/workspace/proof/drive-upload", tokenB, post({ revisionId, folderId: "f1" })),
      () => s.call("/api/student/workspace/proof/drive-upload", tokenB, post({ revisionId: "e".repeat(64), folderId: "f1" })));
    await same("calendar-event for A's event key", () => s.call("/api/student/workspace/proof/calendar-event", tokenB, post({ eventKey: "a-only#item-1#0" })),
      () => s.call("/api/student/workspace/proof/calendar-event", tokenB, post({ eventKey: "missing#item-1#0" })));
    await same("oauth callback with A's pending state", () => s.call(`/api/student/workspace/oauth/callback?state=${aState}&code=synthetic-code`, tokenB),
      () => s.call(`/api/student/workspace/oauth/callback?state=${"x".repeat(aState.length)}&code=synthetic-code`, tokenB));
    await t.test("B's recording picker never lists A's recording", async () =>
      assert.equal((await (await s.call("/api/student/workspace/pick/recordings", tokenB)).text()).includes(revisionId), false));
    await t.test("A's workspace is unchanged, and A can still finish the consent B aimed at", async () => {
      assert.deepEqual(await aView(), before);
      const done = await s.call(`/api/student/workspace/oauth/callback?state=${aState}&code=synthetic-code`, tokenA);
      assert.equal(new URL(done.headers.get("location")!, origin).hash.includes("connected"), true, done.headers.get("location")!);
    });
    await t.test("the same ids work for A (they are real)", async () => {
      assert.equal((await s.call("/api/student/workspace/proof/drive-upload", tokenA, post({ revisionId, folderId: "f1" }))).status === 409, false);
      assert.equal((await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "a-only#item-1#0" }))).status, 200);
    });
  } finally { s.close(); }
});
