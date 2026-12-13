import assert from "node:assert/strict";
import test from "node:test";
import { readAppSession, sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import gateway from "../workers/gateway/src/index.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// DP04.32 part 3: the gateway mounts POST /api/student/sign-out (student-sign-out.ts) over its own authorities.
const hex = "c".repeat(32), owner = "app:" + hex, token = `${hex}_${"3".repeat(64)}`, origin = "https://gateway.example";
const session = { tenantId: owner, userId: owner, enabledCapabilities: ["read-source"],
  expiresAt: "2099-01-01T00:00:00Z", revokedAt: null, studentMemoryVerified: true };

test("the gateway routes sign-out to the handler over its authorities: the session ends and the cookie is cleared", async t => {
  const f = authorityFixture(); t.after(() => f.close());
  const identity = f.env.USER_IDENTITY.get(f.env.USER_IDENTITY.idFromName(await authorityName("identity", owner)));
  await identity.bind(owner, owner);
  await identity.putSession(owner, await sessionDigest(token), session, 0);
  const sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  assert.ok(await readAppSession(token, sessions));
  const call = (method: string) => gateway.fetch(new Request(origin + "/api/student/sign-out", { method,
    headers: { origin, "sec-fetch-site": "same-origin", cookie: "__Host-lms-session=" + token, "content-type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify({ scope: "this" }) } : {}) }), f.env);
  assert.equal((await call("GET")).status, 405);
  const response = await call("POST");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "signed_out", scope: "this" });
  assert.equal(response.headers.get("set-cookie"), "__Host-lms-session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  assert.equal(await readAppSession(token, sessions), null);
});
