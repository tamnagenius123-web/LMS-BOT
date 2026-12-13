import assert from "node:assert/strict";
import test from "node:test";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// BE06: the committed timetable read model, written and read through
// the R2 adapter over an R2-shaped fake bucket — the same stack the
// collector composition binds in production (OBJECTS → VaultStore →
// TimetableStore), with the overview projection on top.
test("timetable read model commits and projects through the R2 adapter", async () => {
  const bucket = fakeR2Bucket();
  const store = new TimetableStore(new VaultStore(r2ObjectStore(bucket)), {
    now: () => "2026-11-30T00:00:00Z", release: "be06-test",
  });
  const tenantId = "fixture-tenant", userId = "fixture-user", term = "2099-1";
  const overview = timetableOverviewPort(store, term);
  assert.equal(await overview.readOverview(tenantId, userId), null);

  const synced = await store.sync({
    tenantId, userId, term, syncId: "fixture-run",
    capture: {
      sourceLocator: "fixture://timetable",
      records: [{
        courseCode: "FIX-1", section: "01", title: "합성 시간표 과목",
        meetings: [
          { dayOfWeek: "wed", periodText: "5-6", room: "FIXTURE-ROOM" },
          { dayOfWeek: "mon", periodText: "3-4", room: "" },
        ],
      }],
    },
    mappings: [],
  });
  assert.equal(synced.status, "synced");

  // The vault's objects really landed in the bucket under its key layout.
  const keys = await r2ObjectStore(bucket).list("head/");
  assert.ok(keys.some(k => k.startsWith(`head/${tenantId}/timetable`)));

  assert.deepEqual(await overview.readOverview(tenantId, userId), {
    tenantId, userId, status: "ready", updatedAt: "2026-11-30T00:00:00Z",
    term: { id: "2099-1", label: "2099학년도 1학기" }, periodTable: { status: "published", version: "ssu-periods/usaint-zcmw2102-2026-12-13", source: { url: "https://ecc.ssu.ac.kr:8443/sap/bc/webdynpro/SAP/ZCMW2102", retrievedOn: "2026-12-13" } },
    courses: [{
      id: "2099-1/FIX-1/01", name: "합성 시간표 과목",
      schedule: "월 3-4 · 수 5-6", room: "FIXTURE-ROOM",
      meetings: [
        { dayOfWeek: "mon", periodText: "3-4", room: null, start: null, end: null },
        { dayOfWeek: "wed", periodText: "5-6", room: "FIXTURE-ROOM", start: null, end: null },
      ],
    }],
  });
  // Another principal's model is absent, never leaked across users.
  assert.equal(await overview.readOverview(tenantId, "fixture-peer"), null);

  // A re-sync over a changed capture advances the committed head and
  // the projection follows it.
  await store.sync({
    tenantId, userId, term, syncId: "fixture-run-2",
    capture: {
      sourceLocator: "fixture://timetable",
      records: [{
        courseCode: "FIX-2", section: "02", title: "합성 시간표 과목 2",
        meetings: [{ dayOfWeek: "fri", periodText: "1-2", room: "" }],
      }],
    },
    mappings: [],
  });
  const advanced = await overview.readOverview(tenantId, userId);
  assert.equal(advanced?.status, "ready");
  assert.deepEqual(advanced?.courses.map(c => c.id), ["2099-1/FIX-2/02"]);
});
