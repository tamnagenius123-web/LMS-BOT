import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import test, { type TestContext } from "node:test";
import type { RuntimeSlice } from "../packages/contracts/src/runtime.js";
import { createRuntimeRequestHandler } from "../packages/runtime/src/server.js";

async function loopback(t: TestContext, handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

test("the HTTP boundary accepts only verified slices and exposes bounded readback", async t => {
  const slice: RuntimeSlice = {
    tenantId: "fixture-tenant", userId: "fixture-user", taskId: "fixture-task", service: "lms",
    attemptId: "fixture-attempt", leaseId: "fixture-lease", checkpointRef: null,
    deadline: "2027-01-01T00:01:00Z", remainingActions: 2, remainingDecisionCalls: 1,
  };
  const admitted: Readonly<RuntimeSlice>[] = [];
  let statusReads = 0;
  let now = Date.parse("2027-01-01T00:00:00Z");
  const url = await loopback(t, createRuntimeRequestHandler({
    now: () => now,
    verify: async ({ authorization }) => authorization === "Fixture issued" ? { ...slice } : null,
    admit: async grant => { admitted.push(grant); return true; },
    status: async () => { statusReads++; return admitted.length ? "accepted" : null; },
  }));
  const unwired = await loopback(t, createRuntimeRequestHandler());
  const post = (base: string, raw: string, authorization = "Fixture issued") => fetch(`${base}/runtime/slices`, {
    method: "POST", headers: { authorization, "content-type": "application/json" }, body: raw,
  });
  const encode = (operation: string, value: unknown = slice) => JSON.stringify({ operation, slice: value });
  async function expect(response: Response, status: number, body: object): Promise<void> {
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), body);
  }

  await expect(await fetch(`${url}/health`), 200, { service: "runtime", protocolVersion: 1, ready: true });
  await expect(await fetch(`${unwired}/health`), 503, { service: "runtime", protocolVersion: 1, ready: false });
  await expect(await post(unwired, encode("admit")), 403, { error: "not_authorized" });
  await expect(await post(url, encode("admit"), "Fixture unverified"), 403, { error: "not_authorized" });
  await expect(await post(url, encode("admit", { ...slice, userId: "fixture-other" })), 403,
    { error: "not_authorized" });
  await expect(await post(url, encode("status", { ...slice, taskId: "fixture-other" })), 403,
    { error: "not_authorized" });
  await expect(await post(url, encode("unregistered")), 400, { error: "invalid_slice_request" });
  await expect(await post(url, encode("admit", { ...slice, remainingActions: 25 })), 400,
    { error: "invalid_slice_request" });
  await expect(await post(url, "{"), 400, { error: "invalid_json" });
  await expect(await post(url, " ".repeat(8193)), 413, { error: "body_too_large" });
  now = Date.parse(slice.deadline);
  await expect(await post(url, encode("admit")), 403, { error: "not_authorized" });
  assert.deepEqual(admitted, []);
  assert.equal(statusReads, 0);

  now -= 1;
  await expect(await post(url, encode("admit")), 202, { status: "accepted" });
  assert.deepEqual(admitted, [slice]);
  await expect(await post(url, encode("status")), 200, { status: "accepted" });
  assert.equal(statusReads, 1);
  assert.equal(admitted.length, 1);
});
