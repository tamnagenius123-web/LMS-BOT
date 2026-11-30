import assert from "node:assert/strict";
import test from "node:test";
import type { AuditPort } from "../packages/contracts/src/gateway.js";
import collector from "../workers/collector/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// BE06: the collector's production shape. With only the VAULT bucket
// binding and ACTIVE_TERM in env, the entrypoint translates VAULT into
// the composition's OBJECTS port through the R2 adapter (a timetable
// sync dispatched over /actions commits the read model into the
// bucket), and the internal overview surface serves the projection of
// that committed model to the gateway.
const origin = "https://collector.example";
const tenantId = "fixture-tenant", userId = "fixture-user", term = "2099-1";
const audit: AuditPort = { record: async () => null, complete: async () => {} };

const post = (path: string, body: unknown, env: unknown) =>
  collector.fetch(
    new Request(origin + path, {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
    }),
    env as never,
  );

const syncEnvelope = {
  requestId: "req-sync-1", tenantId, userId, actionId: "timetable-sync.sync", pluginId: "timetable-sync",
  input: {
    tenantId, userId, syncId: "sync-1", term,
    capture: {
      sourceLocator: "fixture://timetable",
      records: [{
        courseCode: "FIX-1", title: "합성 시간표 과목", section: "01",
        meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM" }],
      }],
    },
    mappings: [],
  },
};

test("collector binds OBJECTS from VAULT and serves the committed overview", async () => {
  const env = { VAULT: fakeR2Bucket(), ACTIVE_TERM: term, AUDIT: audit };
  const synced = await post("/actions", syncEnvelope, env);
  assert.equal(synced.status, 200);
  assert.equal((await synced.json()).ok, true);

  const ready = await post("/internal/student-overview", { tenantId, userId }, env);
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), {
    tenantId, userId, status: "ready", updatedAt: null,
    courses: [{ id: "2099-1/FIX-1/01", name: "합성 시간표 과목", schedule: "월 3-4", room: "FIXTURE-ROOM" }],
  });

  const absent = await post("/internal/student-overview", { tenantId, userId: "fixture-peer" }, env);
  assert.equal(absent.status, 200);
  assert.equal(await absent.json(), null);
});

test("collector overview surface stays truthful while unbound", async () => {
  const noBucket = await post("/internal/student-overview", { tenantId, userId }, { ACTIVE_TERM: term });
  assert.equal(noBucket.status, 503);
  assert.deepEqual(await noBucket.json(), { status: "unavailable" });

  const noTerm = await post("/internal/student-overview", { tenantId, userId }, { VAULT: fakeR2Bucket() });
  assert.equal(noTerm.status, 503);
  assert.deepEqual(await noTerm.json(), { status: "unavailable" });

  // The action surface is untouched by the new route: still 503 while
  // its ports are unbound, and health still answers through the wrapper.
  const unbound = await post("/actions", syncEnvelope, {});
  assert.equal(unbound.status, 503);
  const health = await collector.fetch(new Request(origin + "/health"), {} as never);
  assert.equal(health.status, 200);
});

test("collector overview surface rejects malformed scopes and non-POST reads", async () => {
  const env = { VAULT: fakeR2Bucket(), ACTIVE_TERM: term };
  for (const body of [{ tenantId }, { tenantId, userId, extra: 1 }, { tenantId: " ", userId }, "nope"]) {
    const response = await post("/internal/student-overview", body, env);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { status: "bad_request" });
  }
  const get = await collector.fetch(
    new Request(origin + "/internal/student-overview"), env as never,
  );
  assert.equal(get.status, 404);
});
