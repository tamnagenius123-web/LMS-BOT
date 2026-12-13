// DP04.37 check 1, slice 3b: feedback event ids, the calendar's second-page cursor and the login-handoff cookie, through
// the real gateway handler over the student collection fixture (synthetic school with nine courses so the calendar
// pages; in-memory stores; no live school, Google or model calls). B aims A's ids, taken from A's own responses, and must
// get the answer for an id that does not exist; A's data reads the same afterwards.
import assert from "node:assert/strict";
import test from "node:test";
import { studentCollectionFixture } from "./student-collection-fixture.js";

type Json = Record<string, unknown>;
const R = () => crypto.randomUUID();

test("DP04.37 (1): B aiming A's feedback events, calendar cursor and handoff cookie gets the missing-id answer", async t => {
  const f = studentCollectionFixture({ courses: 9 }); t.after(f.close);
  const a = await f.connect(), b = await f.connect();
  for (const cookie of [a, b]) assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.status, "committed");
  const call = async (cookie: string | undefined, path: string, body?: unknown) => {
    const r = await f.request("/api/student/" + path, cookie, body);
    return { status: r.status, body: await r.json().catch(() => null) as Json | null };
  };
  const same = async (label: string, withA: () => Promise<{ status: number; body: unknown }>, missing: () => Promise<{ status: number; body: unknown }>) => {
    const theirs = await withA(), none = await missing();
    await t.test(`${label} (${theirs.status})`, () => assert.deepEqual(theirs, none, label));
  };

  // Feedback: A opts in, is shown a study surface and records an exposure; its event id comes from A's own list.
  const feedback = (cookie: string, body: object) => call(cookie, "feedback", body);
  const optIn = async (cookie: string) => {
    const { binding, generation } = (await feedback(cookie, { kind: "status" })).body as { binding: string; generation: number };
    assert.equal((await feedback(cookie, { kind: "preference", binding, enabled: true, generation })).status, 200);
    return (await feedback(cookie, { kind: "status" })).body as { binding: string; generation: number };
  };
  const aOpt = await optIn(a), bOpt = await optIn(b);
  const exposed = await feedback(a, { kind: "exposure", binding: aOpt.binding, generation: aOpt.generation, surface: "study" });
  assert.equal(exposed.status, 200);
  const aEvent = (exposed.body as { id: string }).id; // the exposure event id, from A's own answer
  const summary = (exposureId: string) => ({ kind: "summary", summary: { version: 1, exposureId, counts: [{ control: "page", signal: "activate", count: 1 }] } });

  // Calendar: A's second page cursor.
  const aCalendar = (await call(a, "calendar", { action: "list", requestId: R() })).body!;
  assert.ok(typeof aCalendar.cursor === "string", "A's calendar has a second page");

  // Login handoff: a pending login (no session yet) opens one and holds its cookie.
  const opened = await f.request("/api/student/login-handoff", undefined, {});
  assert.equal(opened.status, 200);
  const handoff = opened.headers.get("set-cookie")!.split(";")[0]!;

  const aView = async () => [(await feedback(a, { kind: "status" })).body, (await call(a, "calendar", { action: "list", requestId: R() })).body,
    (await call(handoff, "login-handoff")).body];
  const before = await aView();

  await same("feedback delete: A's event id, with B's binding", () => feedback(b, { kind: "delete", binding: bOpt.binding, eventId: aEvent }),
    () => feedback(b, { kind: "delete", binding: bOpt.binding, eventId: "00000000-0000-4000-8000-00000000dead" }));
  await same("feedback delete: A's event id with A's binding", () => feedback(b, { kind: "delete", binding: aOpt.binding, eventId: aEvent }),
    () => feedback(b, { kind: "delete", binding: "00000000-0000-4000-8000-00000000beef", eventId: aEvent }));
  await same("feedback summary: A's exposure id", () => feedback(b, summary(aEvent)), () => feedback(b, summary("00000000-0000-4000-8000-00000000dead")));
  await same("feedback reset: A's binding", () => feedback(b, { kind: "reset", binding: aOpt.binding, generation: aOpt.generation }),
    () => feedback(b, { kind: "reset", binding: "00000000-0000-4000-8000-00000000beef", generation: aOpt.generation }));
  const bogus = String(aCalendar.cursor).replace(/notice-1/g, "notice-9");
  // The first list after a collection drains B's own calendar queue (pending: true once); warm it so both answers are steady.
  await call(b, "calendar", { action: "list", requestId: R() });
  await same("calendar list: A's second-page cursor", () => call(b, "calendar", { action: "list", requestId: R(), cursor: aCalendar.cursor }),
    () => call(b, "calendar", { action: "list", requestId: R(), cursor: bogus }));
  const withHandoff = (cookie: string) => `${b}; ${cookie}`;
  await same("login-handoff status: A's pending handoff cookie with B's session", () => call(withHandoff(handoff), "login-handoff"),
    () => call(withHandoff("__Host-lms-handoff=" + "0".repeat(43)), "login-handoff"));
  await same("login-handoff cancel: A's pending handoff cookie with B's session", () => call(withHandoff(handoff), "login-handoff/cancel", {}),
    () => call(withHandoff("__Host-lms-handoff=" + "0".repeat(43)), "login-handoff/cancel", {}));

  await t.test("A's feedback events, calendar and pending handoff are unchanged", async () => assert.deepEqual(await aView(), before));
  await t.test("A's exposure event survived B's delete: A can still summarize it", async () =>
    assert.equal((await feedback(a, summary(aEvent))).status, 200));
});

// Inbox cursors (slice 3e): the inbox never pages in any fixture (one page holds 16 items; the synthetic school has one
// notice per course and at most nine courses), so no real cursor exists to steal. The guard is exercised directly through
// the route instead: a cursor carries a scope hashed from its owner, connection, receipt and round (student-inbox.ts,
// decodeCursor); any well-formed cursor whose scope is not the caller's is refused with one answer, whoever it came from.
test("DP04.37 (1) inbox cursor guard: a cursor scoped to anyone else gets one refusal; a malformed one is a bad request", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const b = await f.connect();
  assert.equal((await (await f.request("/api/student/collect", b, {})).json()).collection.status, "committed");
  const inbox = async (cursor?: string) => { const r = await f.request("/api/student/inbox", b, { requestId: R(), ...(cursor ? { cursor } : {}) });
    return { status: r.status, body: await r.text() }; };
  const cursor = (scope: string, offset = 0) => Buffer.from(JSON.stringify({ version: "student-inbox-v1", scope, offset })).toString("base64url");
  const plain = await inbox();
  assert.equal(plain.status, 200, "B's own inbox reads");
  const other = await inbox(cursor("a".repeat(64))), another = await inbox(cursor("c".repeat(64)));
  await t.test(`a cursor scoped to another owner (${other.status})`, () => {
    assert.equal(other.status, 409);
    assert.deepEqual(other, another, "every foreign scope gets the same answer");
  });
  await t.test("a cursor of another family or a malformed one", async () => {
    assert.equal((await inbox(Buffer.from(JSON.stringify({ version: "other-v1", scope: "a".repeat(64), offset: 0 })).toString("base64url"))).status, 409);
    assert.equal((await inbox("not+a/cursor=")).status, 400);
  });
  await t.test("B's inbox is unchanged by the refused cursors", async () => assert.deepEqual(await inbox(), plain));
});
