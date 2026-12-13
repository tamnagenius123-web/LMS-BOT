import test from "node:test";
import assert from "node:assert/strict";
import type { PortableCookie } from "../packages/contracts/src/browser-auth-state.js";
import { CollectionError } from "../packages/core/src/collection.js";
import { readSsuCourseCandidates, ssuLmsSessionCurrent, type HttpFetch } from "../workers/collector/src/session-fetch.js";

// Captured-response tests for BA12.1 slice 2 (LearningX Bearer reads and the
// LMS session probe). Responses are synthetic, shaped like the BA11 register.
const cookie = (name: string, domain: string): PortableCookie =>
  ({ name, value: `fixture-${name}`, domain, path: "/", expires: -1, size: 0, httpOnly: false, secure: true, session: true });
const JAR = [cookie("xn_api_token", "canvas.ssu.ac.kr"), cookie("_normandy_session", "canvas.ssu.ac.kr"),
  cookie("laravel_token", "lms.ssu.ac.kr"), cookie("sToken", ".ssu.ac.kr")];
type Reply = { status: number; body: string; headers?: Record<string, string> };
const JSON_TYPE = { "content-type": "application/json" };

function session(routes: Record<string, Reply>, jar: readonly PortableCookie[] | null = JAR) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch: HttpFetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    // The registered LearningX probe: any call without the Bearer header is 401 { message }.
    if (url.includes("/learningx/api/v1/") && !init.headers.authorization)
      return new Response('{"message":"unauthenticated"}', { status: 401, headers: JSON_TYPE });
    const reply = routes[url] ?? { status: 404, body: "", headers: {} };
    return new Response(reply.body, { status: reply.status, headers: reply.headers ?? JSON_TYPE });
  };
  return { options: { fetch, cookies: { cookies: async () => jar } }, calls };
}
const fault = async (run: () => Promise<unknown>): Promise<string> => {
  try { await run(); } catch (error) {
    assert.ok(error instanceof CollectionError, String(error));
    return error.code;
  }
  throw new Error("expected a collection fault");
};
const COURSES = "https://canvas.ssu.ac.kr/learningx/api/v1/learn_activities/courses?term_ids[]=77";
const STATUS = "https://lms.ssu.ac.kr/session/status";

test("learn_activities/courses is read with the Bearer xn_api_token only, and stays unconfirmed against the timetable", async () => {
  const s = session({ [COURSES]: { status: 200, body: JSON.stringify([
    { id: 1001, name: "Course A", term_id: 77, enrolled_status: "active" },
    { id: "1002", name: "Course B", term_id: "77" }]) } });
  assert.deepEqual(await readSsuCourseCandidates(s.options, "77"), {
    timetableLink: "unconfirmed",
    courses: [{ canvasCourseId: "1001", name: "Course A", termId: "77" }, { canvasCourseId: "1002", name: "Course B", termId: "77" }],
  });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0]!.url, COURSES);
  assert.equal(s.calls[0]!.headers.authorization, "Bearer fixture-xn_api_token");
  assert.equal(s.calls[0]!.headers.cookie, undefined);
});

test("without the xn_api_token cookie no LearningX call is sent; a 401 { message } is auth-required", async () => {
  const noToken = session({}, JAR.filter(c => c.name !== "xn_api_token"));
  assert.equal(await fault(() => readSsuCourseCandidates(noToken.options, "77")), "reauth_required");
  assert.equal(noToken.calls.length, 0);
  const stale = session({ [COURSES]: { status: 401, body: '{"message":"expired"}' } });
  assert.equal(await fault(() => readSsuCourseCandidates(stale.options, "77")), "reauth_required");
});

test("an empty decoded course list is empty; garbage, a foreign term or a bad term id is refused", async () => {
  assert.deepEqual(await readSsuCourseCandidates(session({ [COURSES]: { status: 200, body: "[]" } }).options, "77"),
    { timetableLink: "unconfirmed", courses: [] });
  for (const body of ["<html></html>", '{"message":"x"}', '[{"id":1,"name":"A"}]', '[{"id":1,"name":"A","term_id":78}]',
    '[{"id":1,"name":"A","term_id":77},{"id":1,"name":"A","term_id":77}]'])
    assert.equal(await fault(() => readSsuCourseCandidates(session({ [COURSES]: { status: 200, body } }).options, "77")),
      "invalid_output", body);
  const s = session({});
  assert.equal(await fault(() => readSsuCourseCandidates(s.options, "77&x=1")), "invalid_output");
  assert.equal(s.calls.length, 0);
});

test("the LMS session probe reads authenticated from /session/status with the LMS cookies only", async () => {
  const on = session({ [STATUS]: { status: 200, body: JSON.stringify({ authenticated: true, expires_at: "x", reason: null,
    server_now: "x", ttl: 7200 }) } });
  assert.equal(await ssuLmsSessionCurrent(on.options), true);
  assert.equal(on.calls[0]!.headers.cookie, "laravel_token=fixture-laravel_token; sToken=fixture-sToken");
  assert.equal(on.calls[0]!.headers["x-requested-with"], "XMLHttpRequest");
  assert.equal(await ssuLmsSessionCurrent(session({ [STATUS]: { status: 200,
    body: JSON.stringify({ authenticated: false, reason: "expired" }) } }).options), false);
  const hop = session({ [STATUS]: { status: 302, body: "", headers: { location: "https://smartid.ssu.ac.kr/Symtra_sso/smln.asp" } } });
  assert.equal(await ssuLmsSessionCurrent(hop.options), false);
  assert.equal(hop.calls.length, 1);
  assert.equal(await ssuLmsSessionCurrent(session({}, null).options), false);
  for (const body of ["<html></html>", '{"authenticated":"yes"}'])
    assert.equal(await fault(() => ssuLmsSessionCurrent(session({ [STATUS]: { status: 200, body } }).options)),
      "source_unavailable", body);
});
