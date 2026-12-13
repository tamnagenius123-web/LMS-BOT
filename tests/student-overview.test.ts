import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import type { GatewayEnv } from "../workers/gateway/src/student-overview.js";

const COOKIE_VALUE = "synthetic_fixture_cookie_only_01234";
const scope = { tenantId: "fixture-tenant", userId: "fixture-student" };
const data = {
  ...scope, status: "ready", courses: [{ id: "fixture-1", name: "Local fixture course", schedule: "월 10:00", room: null }],
  updatedAt: "2026-11-29T00:00:00Z",
};

function request(opts: RequestInit = {}, query = "") {
  return new Request("https://fixture.invalid/api/student/overview" + query, {
    ...opts, headers: new Headers(opts.headers ?? { cookie: "__Host-lms-session=" + COOKIE_VALUE }),
  });
}
function fixture(verifiedStudent = false) {
  const reads: Array<[string, string]> = [];
  const owner = verifiedStudent ? { ...scope, tenantId: "ssu" } : scope;
  const env: GatewayEnv = {
    APP_SESSIONS: { readSession: async digest => {
      assert.match(digest, /^[a-f0-9]{64}$/);
      return { ...owner, ...(verifiedStudent ? { studentMemoryVerified: true } : {}),
        enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
    } },
    STUDENT_OVERVIEW: { readOverview: async (tenantId, userId) => { reads.push([tenantId, userId]); return { ...data, ...owner }; } },
  };
  return { env, reads, owner };
}
test("gateway student overview uses only verified user scope and emits a private bounded response", async () => {
  const { env, reads } = fixture();
  const result = await gateway.fetch(request(), env);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.match(result.headers.get("vary") ?? "", /Cookie/i);
  assert.deepEqual(await result.json(), { status: "ready", courses: data.courses, updatedAt: data.updatedAt });
  assert.deepEqual(reads, [[scope.tenantId, scope.userId]]);
});
test("unwired, signed-out, and disconnected student state are not presented as ready", async () => {
  const { env, reads } = fixture();
  const unwired = await gateway.fetch(request(), {});
  assert.equal(unwired.status, 503);
  assert.deepEqual(await unwired.json(), { status: "unavailable" });
  const signedOut = await gateway.fetch(request({ headers: {} }), env);
  assert.equal(signedOut.status, 401);
  assert.deepEqual(await signedOut.json(), { status: "sign_in_required" });
  const disconnected = await gateway.fetch(request(), { ...env, STUDENT_OVERVIEW: { readOverview: async () => null } });
  assert.equal(disconnected.status, 200);
  assert.deepEqual(await disconnected.json(), { status: "disconnected", courses: [], updatedAt: null });
  assert.deepEqual(reads, []);
});
test("a verified student awaits first collection only when the collector has no committed timetable", async () => {
  const { env, owner } = fixture(true);
  for (const expected of ["disconnected", "reauth_required", "ready", "awaiting_collection"] as const) {
    const view = { status: expected, courses: [], updatedAt: null };
    const raw = expected === "awaiting_collection" ? null : { ...owner, ...view };
    const res = await gateway.fetch(request(), { ...env, STUDENT_OVERVIEW: { readOverview: async () => raw } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), view);
  }
});

test("the overview protects session capability, source scope, and verified output", async () => {
  const { env, reads } = fixture();
  const denied = await gateway.fetch(request(), { ...env, APP_SESSIONS: { readSession: async () =>
    ({ ...scope, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null, enabledCapabilities: [] }) } });
  assert.equal(denied.status, 403);
  const unexpectedQuery = await gateway.fetch(request({}, "?userId=fixture-peer"), env);
  assert.equal(unexpectedQuery.status, 400);
  const crossOrigin = await gateway.fetch(request({ headers: { origin: "https://elsewhere.invalid", cookie: "__Host-lms-session=" + COOKIE_VALUE } }), env);
  assert.equal(crossOrigin.status, 403);
  const mismatch = await gateway.fetch(request(), { ...env, STUDENT_OVERVIEW: { readOverview: async () => ({ ...data, userId: "fixture-peer" }) } });
  assert.equal(mismatch.status, 503);
  const unfiltered = await gateway.fetch(request(), { ...env, STUDENT_OVERVIEW: { readOverview: async () => ({ ...data, unexpected: "not projected" }) } });
  assert.equal(unfiltered.status, 503);
  assert.deepEqual(reads, []);
});

test("expired and revoked app sessions never reach the private readback", async () => {
  const { env, reads } = fixture();
  for (const metadata of [
    { expiresAt: "2000-01-01T00:00:00Z", revokedAt: null },
    { expiresAt: "2099-01-01T00:00:00Z", revokedAt: "2026-01-01T00:00:00Z" },
  ]) {
    const response = await gateway.fetch(request(), {
      ...env, APP_SESSIONS: { readSession: async () => ({ ...scope, ...metadata, enabledCapabilities: ["read-source"] }) },
    });
    assert.equal(response.status, 401);
  }
  assert.deepEqual(reads, []);
});

test("session revocation during an injected overview read withholds both empty and populated responses", async () => {
  const { env, owner } = fixture(true);
  for (const raw of [null, { ...data, ...owner }]) {
    let revokedAt: string | null = null, overviewReads = 0;
    const response = await gateway.fetch(request(), {
      ...env,
      APP_SESSIONS: { readSession: async () => ({ ...owner, studentMemoryVerified: true,
        enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt }) },
      STUDENT_OVERVIEW: { async readOverview(tenantId, userId) {
        assert.deepEqual([tenantId, userId], [owner.tenantId, owner.userId]);
        overviewReads++;
        revokedAt = "2026-11-30T00:00:00Z";
        return raw;
      } },
    });
    assert.equal(overviewReads, 1);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { status: "forbidden" });
  }
});

test("verified LMS expiry is returned without stale courses; readback exceptions expose no details", async () => {
  const { env } = fixture();
  const reauth = await gateway.fetch(request(), {
    ...env, STUDENT_OVERVIEW: { readOverview: async () => ({ ...scope, status: "reauth_required", courses: [], updatedAt: null }) },
  });
  assert.equal(reauth.status, 200);
  assert.deepEqual(await reauth.json(), { status: "reauth_required", courses: [], updatedAt: null });
  const unavailable = await gateway.fetch(request(), {
    ...env, STUDENT_OVERVIEW: { readOverview: async () => { throw new Error("internal fixture"); } },
  });
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { status: "unavailable" });
});

test("overview accepts paired meeting details and rejects unknown fields or unsupported clock times", async () => {
  const { env } = fixture();
  const course = data.courses[0]!;
  const meeting = { dayOfWeek: "sun", periodText: "집중 수업 · 3교시", room: null, start: null, end: null };
  const read = (row: object) => gateway.fetch(request(), { ...env,
    STUDENT_OVERVIEW: { readOverview: async () => ({ ...data, courses: [row] }) } });
  const response = await read({ ...course, meetings: [meeting] });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json() as { courses: unknown[] }).courses, [{ ...course, meetings: [meeting] }]);
  for (const invalid of [{ ...meeting, source: "private" }, { ...meeting, start: "10:00" }, { ...meeting, dayOfWeek: "x" }]) {
    assert.equal((await read({ ...course, meetings: [invalid] })).status, 503);
  }
  assert.equal((await read({ ...course, meetings: [], source: "private" })).status, 503);
});
