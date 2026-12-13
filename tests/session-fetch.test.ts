import test from "node:test";
import assert from "node:assert/strict";
import type { PortableCookie } from "../packages/contracts/src/browser-auth-state.js";
import type { CourseTarget, ItemHeader, RawItem } from "../packages/contracts/src/collection.js";
import { CollectionError, rawContentHash } from "../packages/core/src/collection.js";
import { kstStamp } from "../apps/web/src/core/kst.js";
import { createCanvasSource } from "../workers/collector/src/canvas-source.js";
import { createSsuCanvasFetch, SSU_CANVAS_RULES, type HttpFetch } from "../workers/collector/src/session-fetch.js";

// Captured-response tests for BA12.1. Every response below is synthetic and
// shaped like the BA11 route register (tests/fixtures/ssu-observed/
// source-register.json); no value here came from a real session.
const CANVAS = "https://canvas.ssu.ac.kr";
const target: CourseTarget = { tenantId: "t1", courseKey: "2026-2/CODE/01", sourceId: "1001", service: "canvas" };
const cookie = (name: string, domain: string, value = `fixture-${name}`): PortableCookie =>
  ({ name, value, domain, path: "/", expires: -1, size: 0, httpOnly: true, secure: true, session: true });
const JAR: PortableCookie[] = [
  cookie("_normandy_session", "canvas.ssu.ac.kr"), cookie("log_session_id", "canvas.ssu.ac.kr"),
  cookie("sToken", ".ssu.ac.kr"), cookie("laravel_token", "lms.ssu.ac.kr"),
];
const json = (value: unknown, link?: string) => ({ status: 200, body: JSON.stringify(value),
  headers: { "content-type": "application/json; charset=utf-8", ...(link ? { link } : {}) } });
type Reply = { status: number; body: string; headers: Record<string, string> };
const announcementsPath = "/api/v1/courses/1001/discussion_topics";
const assignmentsPath = "/api/v1/courses/1001/assignments";

function harness(routes: Record<string, Reply>, jar: readonly PortableCookie[] | null = JAR) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch: HttpFetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const reply = routes[url];
    if (!reply) return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    return new Response(reply.body, { status: reply.status, headers: reply.headers });
  };
  const source = createCanvasSource(createSsuCanvasFetch({ fetch, cookies: { cookies: async () => jar } }), SSU_CANVAS_RULES);
  return { source, calls };
}
async function collectAll(source: ReturnType<typeof harness>["source"]) {
  const headers: ItemHeader[] = [], bodies: RawItem[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const listed = await source.list(target, cursor);
    for (const header of listed.items) { headers.push(header); bodies.push(await source.body(target, header)); }
    cursor = listed.nextCursor;
    if (cursor === null) return { headers, bodies };
  }
  throw new Error("pagination did not end");
}
const fault = async (run: () => Promise<unknown>): Promise<string> => {
  try { await run(); } catch (error) {
    assert.ok(error instanceof CollectionError, String(error));
    return error.code;
  }
  throw new Error("expected a collection fault");
};
const first = `${CANVAS}${announcementsPath}?only_announcements=true&per_page=50`;
const firstAssignments = `${CANVAS}${assignmentsPath}?per_page=50`;
const announcement = (id: number, extra: Record<string, unknown> = {}) => ({ id, title: `Notice ${id}`,
  message: `<p>Body ${id}</p>`, posted_at: "2026-12-01T00:00:00Z", attachments: [],
  html_url: `${CANVAS}/courses/1001/discussion_topics/${id}`, ...extra });

test("announcements then assignments are listed by following the Link header, with the session cookies only", async () => {
  const next = `${CANVAS}${announcementsPath}?only_announcements=true&page=2&per_page=50`;
  const h = harness({
    [first]: json([announcement(1)], `<${next}>; rel="next", <${first}>; rel="first"`),
    [next]: json([announcement(2)]),
    [firstAssignments]: json([{ id: 7, name: "Report 1", due_at: null, html_url: `${CANVAS}/courses/1001/assignments/7`,
      submission_types: ["online_upload"], description: "<p>Write it.</p>" }]),
  });
  const { headers, bodies } = await collectAll(h.source);
  assert.deepEqual(headers.map(item => [item.itemId, item.kind]),
    [["announcement:1", "notice"], ["announcement:2", "notice"], ["assignment:7", "assignment"]]);
  assert.deepEqual(h.calls.map(call => call.url), [first, next, firstAssignments]);
  assert.equal(bodies[0]!.body, "<p>Body 1</p>");
  assert.equal(bodies[0]!.modifiedAt, "2026-12-01T00:00:00Z");
  assert.equal(bodies[0]!.sourceLocator, `${CANVAS}/courses/1001/discussion_topics/1`);
  // An assignment records no modification time in the register: left blank, never due_at.
  assert.equal(bodies[2]!.modifiedAt, "");
  assert.equal(bodies[2]!.title, "Report 1");
  for (const call of h.calls) {
    assert.equal(call.headers.cookie, "_normandy_session=fixture-_normandy_session; log_session_id=fixture-log_session_id; sToken=fixture-sToken");
    assert.equal(call.headers.authorization, undefined);
  }
});

// U54: Canvas due_at (listed in the BA11 register) is the assignment's LMS deadline. It is kept exactly as served, in
// dueAt; it is still not a modification time. A due_at that is null, missing or not a full timestamp with an offset
// gives no deadline, and never fails the course.
test("an assignment keeps its Canvas due_at as its LMS deadline, read in KST", async () => {
  const assignment = (id: number, due: unknown) => ({ id, name: `Report ${id}`, html_url: `${CANVAS}/courses/1001/assignments/${id}`,
    submission_types: ["online_upload"], description: "<p>Write it.</p>", ...(due === undefined ? {} : { due_at: due }) });
  const h = harness({ [first]: json([]), [firstAssignments]: json([assignment(1, "2026-12-14T14:59:59Z"),
    assignment(2, "2026-12-14T15:00:00Z"), assignment(3, null), assignment(4, undefined), assignment(5, "다음 주 월요일"), assignment(6, 1765724399)]) });
  const { bodies } = await collectAll(h.source);
  assert.deepEqual(bodies.map(item => item.dueAt), ["2026-12-14T14:59:59Z", "2026-12-14T15:00:00Z", undefined, undefined, undefined, undefined]);
  assert.deepEqual(bodies.map(item => "dueAt" in item), [true, true, false, false, false, false]);
  assert.equal(kstStamp(bodies[0]!.dueAt!), "12/14(월) 23:59");
  assert.equal(kstStamp(bodies[1]!.dueAt!), "12/15(화) 00:00");
  for (const item of bodies) assert.equal(item.modifiedAt, "", "due_at is not a modification time");
});

// U31.1: every field the school serves is part of the revision, so a moved deadline is a new (변경) revision, while an
// item without a deadline hashes exactly as it did before dueAt existed (no stored revision is re-minted by U54).
test("a changed due_at is a new revision, and an item without one keeps its revision identity", async () => {
  const item: RawItem = { itemId: "assignment:1", modifiedAt: "", kind: "assignment", title: "Report", body: "b",
    sourceLocator: `${CANVAS}/courses/1001/assignments/1`, attachments: [], tenantId: "t1", sourceId: "1001",
    courseKey: target.courseKey, bodyFetched: true };
  const before = await rawContentHash({ ...item, dueAt: "2026-12-14T14:59:59Z" });
  assert.notEqual(await rawContentHash({ ...item, dueAt: "2026-12-15T14:59:59Z" }), before);
  assert.notEqual(await rawContentHash(item), before);
  const legacy = ["assignment:1", "", "assignment", "Report", "b", item.sourceLocator, null, []];
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(legacy))))]
    .map(v => v.toString(16).padStart(2, "0")).join("");
  assert.equal(await rawContentHash(item), digest);
});

test("an announcement keeps its attachment as a download locator without the verifier", async () => {
  const h = harness({
    [first]: json([announcement(3, { attachments: [{
      url: `${CANVAS}/files/555/download?download_frd=1&verifier=fixture-verifier` }] })]),
    [firstAssignments]: json([]),
  });
  const { bodies } = await collectAll(h.source);
  assert.deepEqual(bodies[0]!.attachments, [{ name: "", sourceLocator: `${CANVAS}/files/555/download` }]);
  assert.ok(!JSON.stringify(bodies).includes("fixture-verifier"));
});

test("an empty but positively decoded listing is an empty page, not a fault", async () => {
  const h = harness({ [first]: json([]), [firstAssignments]: json([]) });
  const { headers } = await collectAll(h.source);
  assert.deepEqual(headers, []);
  assert.equal(h.calls.length, 2);
  // Exactly a while(1); prefix is tolerated; anything looser is not a listing.
  const prefixed = harness({ [first]: { ...json([]), body: "while(1);[]" }, [firstAssignments]: json([]) });
  assert.deepEqual((await collectAll(prefixed.source)).headers, []);
  assert.equal(await fault(() => harness({ [first]: { ...json([]), body: "while(1); []x" } }).source.list(target, null)),
    "invalid_output");
});

test("401 and login pages are auth-required, never an empty listing", async () => {
  assert.equal(await fault(() => harness({ [first]: { status: 401, body: '{"errors":[{"message":"x"}]}',
    headers: { "content-type": "application/json" } } }).source.list(target, null)), "reauth_required");
  const loginHtml = '<html><a class="btn btn-primary btn-login xn-sso-login-btn" href="https://lms.ssu.ac.kr/login?type=xn-sso-dir-sso">x</a></html>';
  assert.equal(await fault(() => harness({ [first]: { status: 200, body: loginHtml,
    headers: { "content-type": "text/html" } } }).source.list(target, null)), "reauth_required");
  const smartid = "https://smartid.ssu.ac.kr/Symtra_sso/smln.asp?apiReturnUrl=x";
  const h = harness({ [first]: { status: 302, body: "", headers: { location: smartid } } });
  assert.equal(await fault(() => h.source.list(target, null)), "reauth_required");
  // The redirect is reported, not followed: no request (and no cookie) ever reaches the login host.
  assert.deepEqual(h.calls.map(call => call.url), [first]);
});

test("a garbage 200 is invalid output, never an empty listing", async () => {
  for (const body of ["not json", '{"errors":[]}', "[1,2]", '[{"id":1}]'])
    assert.equal(await fault(() => harness({ [first]: { status: 200, body,
      headers: { "content-type": "application/json" } } }).source.list(target, null)), "invalid_output", body);
});

test("a Link or cursor that leaves the registered route is refused before any cookie is sent", async () => {
  const h = harness({ [first]: json([], `<https://evil.example/api/v1/courses/1001/discussion_topics?page=2>; rel="next"`) });
  assert.equal(await fault(() => h.source.list(target, null)), "invalid_output");
  const other = harness({});
  for (const cursor of ["/api/v1/courses/2002/assignments?per_page=50", "/api/v1/courses/1001/files",
    "https://evil.example/api/v1/courses/1001/assignments", "/api/v1/courses/1001/discussion_topics?per_page=50"])
    assert.equal(await fault(() => other.source.list(target, cursor)), "invalid_output", cursor);
  assert.equal(other.calls.length, 0);
});

test("no stored session sends nothing and asks for re-authentication; faults never echo secrets", async () => {
  const none = harness({}, null);
  assert.equal(await fault(() => none.source.list(target, null)), "reauth_required");
  assert.equal(none.calls.length, 0);
  const failing = createCanvasSource(createSsuCanvasFetch({
    fetch: async () => { throw new Error(`${first}&verifier=fixture-verifier fixture-_normandy_session`); },
    cookies: { cookies: async () => JAR } }), SSU_CANVAS_RULES);
  try { await failing.list(target, null); assert.fail("expected a fault"); } catch (error) {
    assert.ok(error instanceof CollectionError);
    assert.equal(error.code, "source_unavailable");
    assert.ok(!String(error.message).includes("fixture-") && !String(error.stack).includes("fixture-"));
  }
});
