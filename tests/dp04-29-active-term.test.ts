// DP04.29: the student overview names the academic term it describes. The term is the collector's ACTIVE_TERM (deploy
// config), never a guess from dates; a display label is derived from the id only when the id has the known shape.
import assert from "node:assert/strict";
import test from "node:test";
import { academicTermOf } from "../packages/contracts/src/timetable.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import gateway from "../workers/gateway/src/index.js";
import type { GatewayEnv } from "../workers/gateway/src/student-overview.js";
import { loadStudentOverview } from "../apps/web/src/student-live.js";

test("an academic term id gets a Korean label only when its shape is known", () => {
  assert.deepEqual(academicTermOf("2026-2"), { id: "2026-2", label: "2026학년도 2학기" });
  assert.deepEqual(academicTermOf(" 2027-1 "), { id: "2027-1", label: "2027학년도 1학기" });
  // An unknown shape (a season term, a typo in config) is named by its id, never reinterpreted.
  assert.deepEqual(academicTermOf("2026-S"), { id: "2026-S", label: "2026-S" });
  assert.equal(academicTermOf("  "), null);
});

test("the collector overview carries the active term, with or without courses", async () => {
  const store = new TimetableStore(new VaultStore(new MemoryObjectStore()), { now: () => "2026-09-01T00:00:00Z", release: "synthetic-test" });
  const tenantId = "fixture-tenant", userId = "fixture-user", term = "2026-2";
  const port = timetableOverviewPort(store, term);
  await store.sync({ tenantId, userId, term, syncId: "fixture-run", capture: { sourceLocator: "fixture://timetable", records: [] }, mappings: [] });
  const empty = await port.readOverview(tenantId, userId);
  assert.deepEqual(empty?.term, { id: "2026-2", label: "2026학년도 2학기" });
  assert.deepEqual(empty?.courses, []);
});

const COOKIE = "synthetic_fixture_cookie_only_01234";
const owner = { tenantId: "ssu", userId: "fixture-student" };
const request = () => new Request("https://fixture.invalid/api/student/overview", { headers: { cookie: "__Host-lms-session=" + COOKIE } });
const env = (raw: unknown): GatewayEnv => ({
  APP_SESSIONS: { readSession: async () => ({ ...owner, studentMemoryVerified: true, enabledCapabilities: ["read-source"],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }) },
  STUDENT_OVERVIEW: { readOverview: async () => raw },
});

test("the gateway overview passes the term through, and an overview without one stays valid", async () => {
  const ready = { ...owner, status: "ready", courses: [], updatedAt: "2026-09-01T00:00:00Z" };
  const named = await gateway.fetch(request(), env({ ...ready, term: { id: "2026-2", label: "2026학년도 2학기" } }));
  assert.deepEqual(await named.json(), { status: "ready", courses: [], updatedAt: ready.updatedAt, term: { id: "2026-2", label: "2026학년도 2학기" } });
  // a collector from before this change (deploy skew) answers without a term: still a ready overview
  const unnamed = await gateway.fetch(request(), env(ready));
  assert.deepEqual(await unnamed.json(), { status: "ready", courses: [], updatedAt: ready.updatedAt });
  // a malformed term is not passed on as a semester name
  const bad = await gateway.fetch(request(), env({ ...ready, term: { id: "", label: "<b>x</b>".repeat(40) } }));
  assert.equal(bad.status, 503);
});

test("the web keeps the server's term and never invents one", async () => {
  const answer = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch;
  const base = { status: "ready", courses: [], updatedAt: "2026-09-01T00:00:00Z" };
  assert.deepEqual(await loadStudentOverview(answer({ ...base, term: { id: "2026-2", label: "2026학년도 2학기" } })),
    { ...base, term: { id: "2026-2", label: "2026학년도 2학기" } });
  assert.deepEqual(await loadStudentOverview(answer(base)), base);
  assert.deepEqual(await loadStudentOverview(answer({ ...base, term: { id: 7 } })), base);
});
