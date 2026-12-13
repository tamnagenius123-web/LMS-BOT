import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { WORKSPACE_SCOPE_URIS } from "../packages/contracts/src/workspace-connection.js";
import type { GoogleCalendarPort } from "../packages/contracts/src/workspace-calendar.js";
import { WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { CalendarSyncRefusal, WorkspaceCalendarSyncService } from "../packages/providers/src/workspace-calendar.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";

const event = (sourceTenant = "tenant-a", digestTenant = "tenant-a"): CalendarEventData => ({
  eventKey: "course-a#notice#0", status: "confirmed", reason: null,
  courseKey: "course-a", itemId: "notice", candidateIndex: 0,
  candidate: { text: "12월 7일", span: { start: 0, end: 6 }, status: "resolved", basis: "absolute",
    date: "2026-12-07", endDate: null, time: null, weekday: null, reason: null, flags: [], segmentIndex: null },
  date: "2026-12-07", time: null, periodStart: null,
  source: { tenantId: sourceTenant, artifactId: "notices/n1", revisionId: "r1" },
  digest: { tenantId: digestTenant, artifactId: "digests/d1", revisionId: "r1" },
  occurrence: null, supersedesRevision: null,
});

for (const operation of ["preview", "sync"] as const) test(`Calendar ${operation} rejects foreign sources before refresh or any batch write`, async () => {
  const db = nodeSqlitePort();
  let refreshes = 0, calls = 0;
  try {
    const credentials = new ProviderCredentialVault(db.sql, masterKeyFromBase64(Buffer.alloc(32, 8).toString("base64"), "synthetic"));
    const workspace = new WorkspaceConnectionService("tenant-a", "user-a", db.sql, { credentials, now: () => 0,
      oauth: {
        exchangeCode: async () => ({ accessToken: "synthetic-access", refreshToken: "synthetic-refresh", expiresInSec: 0,
          grantedScopeUris: [WORKSPACE_SCOPE_URIS.calendar] }),
        refresh: async () => { refreshes++; return { accessToken: "synthetic-refreshed", expiresInSec: 3600 }; },
        revoke: async () => {},
      } });
    const { consent } = workspace.beginConnect(["calendar"]);
    await workspace.completeConnect(consent.consentId, consent.state, "synthetic-code");
    const calendar: GoogleCalendarPort = {
      findByKey: async () => { calls++; return null; },
      insert: async (_token, _calendar, id, body) => { calls++; return { id, ...body }; },
      patch: async (_token, _calendar, id, body) => { calls++; return { id, ...body }; },
      get: async () => { calls++; return null; },
    };
    const service = new WorkspaceCalendarSyncService("tenant-a", "user-a", db.sql, { workspace, calendar });
    service.setEnabled(true);
    for (const foreign of [event("tenant-b"), event("tenant-a", "tenant-b"), event("tenant-b", "tenant-b"),
      { ...event("tenant-b"), status: "proposed" as const, date: null }]) {
      const batch = [event(), { ...foreign, eventKey: "foreign#notice#0" }];
      const denied = (error: unknown) => error instanceof CalendarSyncRefusal && error.code === "cross_tenant";
      await assert.rejects(operation === "preview" ? service.preview(batch)
        : service.sync(batch, { approveFirstSync: true }), denied);
      assert.equal(refreshes, 0);
      assert.equal(calls, 0);
      assert.deepEqual(service.readback().links, []);
      assert.equal(service.readback().settings.firstSyncApprovedAt, null);
    }
  } finally { db.close(); }
});
