// DP04.43: the Secret DO's domain-paid session check, shared by the production DO (user-secret-object.ts) and the E2E
// journey harness. A domain generation runs only for the student's current, verified app session.
import assert from "node:assert/strict";
import test from "node:test";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { domainSessionCurrent } from "../workers/gateway/src/durable/domain-session.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

test("a domain generation's session is current only for the issuing, verified app session of that student", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const authority = { ...owner, generation: 1, sessionDigest: await sessionDigest(cookie.slice(cookie.indexOf("=") + 1)) };
  const current = domainSessionCurrent(f.env.USER_IDENTITY);
  assert.equal(await current(authority), true, "the session that connected the account");
  assert.equal(await current({ ...authority, sessionDigest: "0".repeat(64) }), false, "another session");
  assert.equal(await current({ ...authority, userId: "app:" + "e".repeat(32) }), false, "another student");
  assert.equal(await domainSessionCurrent(undefined)(authority), false, "no identity binding");
});
