import assert from "node:assert/strict";
import test from "node:test";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";

test("student overview reads the committed, normalized timetable for one principal", async () => {
  let now = "2026-11-29T00:00:00Z";
  const store = new TimetableStore(new VaultStore(new MemoryObjectStore()), {
    now: () => now, release: "synthetic-test",
  });
  const tenantId = "fixture-tenant", userId = "fixture-user", term = "2026-2";
  const adapter = timetableOverviewPort(store, term);
  assert.equal(await adapter.readOverview(tenantId, userId), null);
  await store.sync({ tenantId, userId, term, syncId: "fixture-run",
    capture: { sourceLocator: "fixture://timetable", records: [{ courseCode: "FIX-1", section: "01",
      title: "테스트 시간표 과목", meetings: [{ dayOfWeek: "mon", periodText: "2교시", room: "" }] }] },
    mappings: [],
  });
  assert.deepEqual(await adapter.readOverview(tenantId, userId), {
    tenantId, userId, status: "ready", updatedAt: "2026-11-29T00:00:00Z", term: { id: "2026-2", label: "2026학년도 2학기" },
    periodTable: { status: "published", version: "ssu-periods/usaint-zcmw2102-2026-12-13", source: { url: "https://ecc.ssu.ac.kr:8443/sap/bc/webdynpro/SAP/ZCMW2102", retrievedOn: "2026-12-13" } },
    courses: [{ id: "2026-2/FIX-1/01", name: "테스트 시간표 과목", schedule: "월 2교시", room: null,
      meetings: [{ dayOfWeek: "mon", periodText: "2교시", room: null, start: null, end: null }] }],
  });
  now = "2026-11-30T00:00:00Z";
  await store.sync({ tenantId, userId, term, syncId: "fixture-run-2",
    capture: { sourceLocator: "fixture://timetable", records: [{ courseCode: "FIX-1", section: "01",
      title: "테스트 시간표 과목", meetings: [{ dayOfWeek: "mon", periodText: "2교시", room: "" }] }] },
    mappings: [],
  });
  assert.equal((await adapter.readOverview(tenantId, userId))?.updatedAt, "2026-11-29T00:00:00Z");
  assert.equal(await adapter.readOverview(tenantId, "fixture-peer"), null);
});
