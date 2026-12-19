import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS } from "../packages/contracts/src/workspace-connection.js";
import { callback, clientSecret, origin, setup, tokenA, tokenB } from "./workspace-gateway-fixture.js";

const location = (response: Response) => response.headers.get("location");

test("without a Google OAuth client every route answers unavailable, and disconnect still works locally", async () => {
  const s = await setup({ configured: false });
  try {
    assert.equal(location(await s.call("/api/student/workspace/connect")), origin + "/#settings/workspace-unavailable");
    assert.equal(location(await s.call("/api/student/workspace/oauth/callback?state=x&code=y")), origin + "/#settings/workspace-unavailable");
    assert.deepEqual(new Set(Object.values(await s.statuses())), new Set(["unavailable/oauth_app_not_configured"]));
    const off = await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST", headers: { origin } });
    assert.deepEqual(await off.json(), { status: "absent" });
    assert.equal(s.google.length, 0);
  } finally { s.close(); }
});

test("connect redirects to Google with PKCE; the callback exchanges once and the status stays honest", async () => {
  const s = await setup();
  try {
    const google = await s.connect();
    assert.equal(google.origin + google.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(google.searchParams.get("redirect_uri"), callback);
    assert.equal(google.searchParams.get("code_challenge_method"), "S256");
    assert.equal(google.searchParams.get("access_type"), "offline");
    assert.equal(google.toString().includes(clientSecret), false);
    const state = google.searchParams.get("state")!;
    const done = await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=synthetic-code`, tokenA,
      { headers: { "sec-fetch-site": "cross-site" } });
    assert.equal(done.status, 303);
    assert.equal(location(done), origin + "/#settings/workspace-connected");
    assert.equal(done.headers.get("referrer-policy"), "no-referrer");
    const [exchange] = s.google;
    assert.equal(exchange!.form.redirect_uri, callback);
    assert.equal(exchange!.form.client_secret, clientSecret);
    assert.equal(createHash("sha256").update(exchange!.form.code_verifier!).digest("base64url"), google.searchParams.get("code_challenge"));
    // Connected is not verified: nothing has run yet.
    assert.deepEqual(new Set(Object.values(await s.statuses())), new Set(["missing/no_receipt"]));
    const replay = await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=synthetic-code`);
    assert.equal(location(replay), origin + "/#settings/workspace-refused");
    assert.equal(s.google.length, 1);
  } finally { s.close(); }
});

test("a fixed redirect URI (the local http server) is the one sent to Google at consent and at the exchange", async () => {
  // Loopback serves plain http while the gateway sees https, so origin + path names a URL nothing listens on.
  const local = "http://localhost:8787/api/student/workspace/oauth/callback";
  const s = await setup({ redirect: local });
  try {
    const google = await s.connect();
    assert.equal(google.searchParams.get("redirect_uri"), local);
    await s.call(`/api/student/workspace/oauth/callback?state=${google.searchParams.get("state")}&code=synthetic-code`);
    assert.equal(s.google[0]!.form.redirect_uri, local);
  } finally { s.close(); }
});

test("a forged state, a denied consent and another owner's state never reach Google", async () => {
  const s = await setup();
  try {
    const state = (await s.connect(tokenA)).searchParams.get("state")!;
    assert.equal(location(await s.call(`/api/student/workspace/oauth/callback?state=${"0".repeat(32)}.${"1".repeat(32)}&code=c`)), origin + "/#settings/workspace-refused");
    assert.equal(location(await s.call("/api/student/workspace/oauth/callback?state=not-a-state&code=c")), origin + "/#settings/workspace-refused");
    assert.equal(location(await s.call(`/api/student/workspace/oauth/callback?state=${state}&error=access_denied`)), origin + "/#settings/workspace-denied");
    const crossTenant = await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`, tokenB);
    assert.equal(location(crossTenant), origin + "/#settings/workspace-refused");
    assert.equal(s.google.length, 0);
    assert.equal((await s.statuses(tokenB)).driveUpload, "missing/not_connected");
    assert.equal(location(await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`)), origin + "/#settings/workspace-connected");
    assert.equal((await s.statuses(tokenB)).driveUpload, "missing/not_connected");
  } finally { s.close(); }
});

test("a partial grant records only what Google granted; an unrequested scope refuses the grant", async () => {
  const partial = await setup({ granted: () => WORKSPACE_SCOPE_URIS.drive });
  try {
    const state = (await partial.connect()).searchParams.get("state")!;
    assert.equal(location(await partial.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`)), origin + "/#settings/workspace-connected");
    assert.deepEqual(await partial.statuses(), { driveUpload: "missing/no_receipt", gmailRead: "missing/scope_not_granted",
      professorDraft: "missing/scope_not_granted", calendarCreate: "missing/scope_not_granted" });
  } finally { partial.close(); }
  const wider = await setup({ granted: all => all + " openid" });
  try {
    const state = (await wider.connect()).searchParams.get("state")!;
    assert.equal(location(await wider.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`)), origin + "/#settings/workspace-refused");
    assert.equal((await wider.statuses()).driveUpload, "missing/not_connected");
  } finally { wider.close(); }
});

test("disconnect revokes at Google and every operation reads revoked; methods, origin and session are enforced", async () => {
  const s = await setup();
  try {
    const state = (await s.connect()).searchParams.get("state")!;
    await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`);
    assert.equal((await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST" })).status, 403);
    assert.equal((await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST", headers: { origin: "https://evil.test" } })).status, 403);
    assert.equal((await s.call("/api/student/workspace/disconnect", "", { method: "POST", headers: { origin, cookie: "" } })).status, 401);
    const off = await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST", headers: { origin } });
    assert.deepEqual(await off.json(), { status: "revoked" });
    assert.deepEqual(s.google.at(-1), { url: "https://oauth2.googleapis.com/revoke", form: { token: "synthetic-access" } });
    assert.deepEqual(new Set(Object.values(await s.statuses())), new Set(["revoked/revoked"]));
    assert.equal((await s.call("/api/student/workspace/connect", tokenA, { method: "POST" })).status, 405);
    assert.equal((await s.call("/api/student/workspace/oauth/callback", tokenA, { method: "POST" })).status, 405);
    assert.equal((await s.call("/api/student/workspace/disconnect")).status, 405);
    assert.equal(location(await s.call("/api/student/workspace/connect", "", { headers: { cookie: "" } })), origin + "/#settings/workspace-sign_in_required");
    assert.equal(location(await s.call("/api/student/workspace/connect", tokenA, { headers: { "sec-fetch-site": "cross-site" } })), origin + "/#settings/workspace-forbidden");
    assert.equal((await s.call("/api/student/workspace/elsewhere")).status, 404);
  } finally { s.close(); }
});
