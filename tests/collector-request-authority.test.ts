import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { collectorOverviewPort, requestCollectorAuthority } from "../workers/gateway/src/collector-overview.js";
import { readAppSession, sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

async function connected() {
  const f = authorityFixture(), origin = "https://collector-authority.invalid";
  const request = (path: string, cookie?: string, body?: unknown) => new Request(origin + path, {
    method: body === undefined ? "GET" : "POST", headers: { origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const env = { ...f.env, LMS_VERIFY: { async verify() { return { status: "verified" as const }; } } };
  const response = await gateway.fetch(request("/api/student/connect", undefined,
    { loginId: "synthetic-reader", password: "synthetic-password" }), env);
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!, token = cookie.slice(cookie.indexOf("=") + 1);
  const ports = { ...authorityBrowserEnv(env), STUDENT_CONNECTION: authorityStudentConnectionEnv(env)! };
  const session = await readAppSession(token, ports.APP_SESSIONS!); assert.ok(session);
  return { f, env, request, cookie, token, ports, session,
    resolve: requestCollectorAuthority(request("/api/student/overview", cookie), ports) };
}

test("the collector adapter carries only the original verified owner and connection generation", async t => {
  const f = await connected(); t.after(f.f.close);
  const { tenantId, userId } = f.session;
  const state = await f.ports.STUDENT_CONNECTION.connectionStatus(tenantId, userId);
  let received: unknown;
  const port = collectorOverviewPort({ async fetch(request) {
    received = await request.json(); return Response.json(null);
  } }, f.resolve);
  assert.equal(await port.readOverview(tenantId, userId), null);
  assert.deepEqual(received, { tenantId, userId, sessionDigest: await sessionDigest(f.token), generation: state.generation });
  await assert.rejects(port.readOverview(tenantId, "synthetic-peer"));
});

test("an unbound authority resolver never dispatches an owner-only collector read", async () => {
  let calls = 0;
  const port = collectorOverviewPort({ async fetch() { calls++; return Response.json(null); } });
  await assert.rejects(port.readOverview("synthetic-tenant", "synthetic-reader"));
  assert.equal(calls, 0);
});

test("revocation while an overview response is being read prevents disclosure", async t => {
  const f = await connected(); t.after(f.f.close);
  const port = collectorOverviewPort({ async fetch() {
    const response = Response.json({ sensitive: "synthetic-only" });
    response.json = async () => {
      assert.equal((await gateway.fetch(f.request("/api/student/disconnect", f.cookie, {}), f.env)).status, 200);
      return { sensitive: "synthetic-only" };
    };
    return response;
  } }, f.resolve);
  await assert.rejects(port.readOverview(f.session.tenantId, f.session.userId));
});

test("the overview adapter rejects an internal owner refusal", async t => {
  const f = await connected(); t.after(f.f.close);
  const port = collectorOverviewPort({ async fetch() { return Response.json({}, { status: 403 }); } }, f.resolve);
  await assert.rejects(port.readOverview(f.session.tenantId, f.session.userId));
});
