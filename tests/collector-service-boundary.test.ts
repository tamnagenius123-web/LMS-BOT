import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import type { StudentCollectionAuthority, StudentCollectionAuthorityPort } from "../packages/contracts/src/student-collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import collector, * as collectorModule from "../workers/collector/src/index.js";
import type { CollectorEnv } from "../workers/collector/src/index.js";
import { handleStudentOverviewRead } from "../workers/collector/src/student-overview-endpoint.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";

const authority: StudentCollectionAuthority = {
  tenantId: "synthetic-tenant", userId: "synthetic-owner", sessionDigest: "a".repeat(64), generation: 2,
};
const term = "2099-1";
const request = (path: string, body: unknown = authority, host = "collector.synthetic.invalid") => new Request(`https://${host}${path}`, {
  method: "POST", headers: { "content-type": "application/json", "x-worker-entrypoint": "CollectorServiceEntrypoint",
    "x-forwarded-host": "collector.internal", authorization: "Bearer synthetic-untrusted-value" }, body: JSON.stringify(body),
});
const privateResponse = (response: Response) => assert.equal(response.headers.get("cache-control"), "private, no-store");

async function fixture() {
  const objects = new MemoryObjectStore();
  await new TimetableStore(new VaultStore(objects), { now: () => "2099-01-01T00:00:00Z", release: "synthetic" }).sync({
    tenantId: authority.tenantId, userId: authority.userId, syncId: "synthetic-sync", term,
    capture: { sourceLocator: "https://school.synthetic.invalid/timetable", records: [{ courseCode: "SYN-1",
      title: "Synthetic private course", section: "01", meetings: [] }] }, mappings: [],
  });
  const get = objects.get.bind(objects);
  let reads = 0;
  objects.get = async key => { reads++; return get(key); };
  const env: CollectorEnv = { OBJECTS: objects, ACTIVE_TERM: term,
    STUDENT_COLLECTION_AUTHORITY: { current: async () => true } };
  return { env, objects, get reads() { return reads; } };
}

test("the default HTTP surface cannot select internal collection, overview or actions by URL or headers", async () => {
  let portAccess = 0;
  const env: CollectorEnv = {
    get OBJECTS(): CollectorEnv["OBJECTS"] { portAccess++; throw new Error("default HTTP must not access collection storage"); },
    get STUDENT_COLLECTION_AUTHORITY(): CollectorEnv["STUDENT_COLLECTION_AUTHORITY"] {
      portAccess++; throw new Error("default HTTP must not access authority");
    },
  };
  for (const host of ["collector.synthetic.invalid", "collector.internal"]) {
    for (const path of ["/actions", "/internal/student-overview", "/internal/student-collection", "/health"]) {
      const response = await collector.fetch(request(path, authority, host), env);
      assert.equal(response.status, 404);
      privateResponse(response);
      assert.deepEqual(await response.json(), { worker: "collector", status: "not_found" });
    }
  }
  assert.equal(portAccess, 0);
  const health = await collector.fetch(new Request("https://collector.synthetic.invalid/health"), env);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { worker: "collector", status: "ok" });
  assert.equal(portAccess, 0);
});

test("overview rejects incomplete or extended authority before storage or validity lookup", async () => {
  const f = await fixture();
  let checked = 0;
  f.env.STUDENT_COLLECTION_AUTHORITY = { current: async () => { checked++; return true; } };
  for (const input of [
    { tenantId: authority.tenantId, userId: authority.userId }, { ...authority, extra: true },
    { ...authority, sessionDigest: "not-a-digest" }, { ...authority, generation: -1 },
    { ...authority, tenantId: " " }, { ...authority, userId: " " },
  ]) {
    const response = await handleStudentOverviewRead(request("/internal/student-overview", input), f.env);
    assert.equal(response.status, 400); privateResponse(response);
  }
  assert.equal(checked, 0); assert.equal(f.reads, 0);
});

test("overview fails closed before reading storage when authority is absent, rejected or unavailable", async () => {
  for (const mode of ["missing", "rejected", "error"] as const) {
    const f = await fixture();
    f.env.STUDENT_COLLECTION_AUTHORITY = mode === "missing" ? undefined : { async current(input) {
      assert.deepEqual(input, authority);
      if (mode === "error") throw new Error("synthetic authority unavailable");
      return false;
    } };
    const response = await handleStudentOverviewRead(request("/internal/student-overview"), f.env);
    assert.equal(response.status, mode === "rejected" ? 403 : 503);
    privateResponse(response);
    assert.deepEqual(await response.json(), { status: mode === "rejected" ? "forbidden" : "unavailable" });
    assert.equal(f.reads, 0);
  }
});

test("revocation or authority failure during overview storage reads prevents all result disclosure", async () => {
  for (const mode of ["rejected", "error"] as const) {
    const f = await fixture();
    let checks = 0;
    f.env.STUDENT_COLLECTION_AUTHORITY = { async current(input) {
      assert.deepEqual(input, authority);
      if (++checks === 1) return true;
      if (mode === "error") throw new Error("synthetic authority unavailable after read");
      return false;
    } };
    const response = await handleStudentOverviewRead(request("/internal/student-overview"), f.env);
    assert.equal(response.status, mode === "rejected" ? 403 : 503);
    privateResponse(response);
    assert.deepEqual(await response.json(), { status: mode === "rejected" ? "forbidden" : "unavailable" });
    assert.equal(checks, 2); assert.ok(f.reads > 0);
  }
});

test("only literal true validity permits an overview to be disclosed", async () => {
  const f = await fixture();
  f.env.STUDENT_COLLECTION_AUTHORITY = { current: async () => ({ allowed: true }) } as unknown as StudentCollectionAuthorityPort;
  const response = await handleStudentOverviewRead(request("/internal/student-overview"), f.env);
  assert.equal(response.status, 403); assert.equal(f.reads, 0);
});

test("the platform named entrypoint forwards service actions and guarded overview while its default stays closed", async t => {
  const f = await fixture();
  let checks = 0;
  f.env.STUDENT_COLLECTION_AUTHORITY = { async current(input) { assert.deepEqual(input, authority); checks++; return true; } };
  const admissions: string[] = [];
  f.env.AUDIT = { record: async row => { admissions.push(row.actionId); return null; }, complete: async () => {} };
  const shim = registerHooks({ resolve(id, ctx, next) {
    return id === "cloudflare:workers" ? { shortCircuit: true,
      url: "data:text/javascript,export class WorkerEntrypoint { constructor(ctx, env) { this.env = env; } }",
    } : next(id, ctx);
  } });
  t.after(() => shim.deregister());
  const { CollectorServiceEntrypoint, default: http } = await import("../workers/collector/src/worker-entry.js");
  const service = new CollectorServiceEntrypoint({}, f.env);
  const ready = await service.fetch(request("/internal/student-overview"));
  assert.equal(ready.status, 200); privateResponse(ready);
  const body = await ready.json();
  assert.equal(body.tenantId, authority.tenantId); assert.equal(body.userId, authority.userId);
  assert.equal(body.courses[0].name, "Synthetic private course"); assert.equal(checks, 2);
  const action = await service.fetch(request("/actions", {
    requestId: "synthetic-request", tenantId: authority.tenantId, userId: authority.userId,
    actionId: "timetable-sync.read", input: { tenantId: authority.tenantId, userId: authority.userId, term },
  }));
  assert.equal(action.status, 200); assert.equal((await action.json()).ok, true);
  assert.deepEqual(admissions, ["timetable-sync.read"]);
  assert.ok(Reflect.get(collectorModule, "collectorService"));
  assert.equal((await http.fetch(request("/internal/student-overview"), f.env)).status, 404);
});
