import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  clockTimeOf, periodTableSchema, SOONGSIL_PERIOD_TABLE, type PeriodTable,
} from "../packages/contracts/src/timetable.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import gateway from "../workers/gateway/src/index.js";
import type { GatewayEnv } from "../workers/gateway/src/student-overview.js";

// Synthetic values only: these are not Soongsil's periods and are never shipped.
const SYNTHETIC: PeriodTable = periodTableSchema.parse({
  status: "published", version: "fixture-periods/1",
  source: { url: "https://fixture.invalid/periods", retrievedOn: "2026-12-13" },
  entries: [{ periodText: "2교시", start: "10:00", end: "10:50" }, { periodText: "3-4", start: "11:00", end: "12:50" }],
});
const SYNTHETIC_REF = { status: "published", version: "fixture-periods/1",
  source: { url: "https://fixture.invalid/periods", retrievedOn: "2026-12-13" } };
const UNSPECIFIED_REF = { status: "unspecified", version: "ssu-periods/unspecified-1", source: null };

test("a period maps to clock times only by exact wording; near-misses stay unknown", () => {
  assert.deepEqual(clockTimeOf(SYNTHETIC, "2교시"), { start: "10:00", end: "10:50" });
  for (const nearMiss of ["2 교시", " 2교시", "2교시 ", "2", "02교시", "2-3교시", "3~4", "3-4 ", "2교시 · 3교시", ""])
    assert.equal(clockTimeOf(SYNTHETIC, nearMiss), null, nearMiss);
});

// U29.2: the labels the school's own u-Saint grid (개인수업시간표조회, ZCMW2102) shows in column 1, as recorded in the
// observed fixture: the course row's label cell plus the full list in the fixture's note. The shipped table must be
// exactly these, keyed verbatim, with the clock times the label itself states.
function observedLabels(): string[] {
  const html = readFileSync(new URL("./fixtures/ssu-observed/usaint-timetable.html", import.meta.url), "utf8");
  const note = /period labels observed in column 1: ([^>]*?) -->/.exec(html)?.[1];
  assert.ok(note, "the fixture records the observed period labels");
  const labels = note.split(/, (?=\d+ 교시)/);
  const cell = /<td>(\d+ 교시 \(\d\d:\d\d-\d\d:\d\d\))<\/td>/.exec(html)?.[1];
  assert.ok(cell && labels.includes(cell), "the recorded row label is one of the listed labels");
  return labels;
}

test("the shipped Soongsil table is the u-Saint grid's own period labels, verbatim and cited", () => {
  assert.equal(SOONGSIL_PERIOD_TABLE.status, "published");
  assert.ok(SOONGSIL_PERIOD_TABLE.source);
  assert.equal(SOONGSIL_PERIOD_TABLE.source.url, "https://ecc.ssu.ac.kr:8443/sap/bc/webdynpro/SAP/ZCMW2102");
  assert.doesNotMatch(SOONGSIL_PERIOD_TABLE.source.url, /sap-ext-sid|;|\?/, "the citation carries no session id");
  assert.equal(SOONGSIL_PERIOD_TABLE.source.retrievedOn, "2026-12-13");
  const labels = observedLabels();
  assert.equal(labels.length, 10);
  assert.deepEqual(SOONGSIL_PERIOD_TABLE.entries.map(e => e.periodText), labels, "grid order, verbatim wording");
  for (const label of labels) {
    const [, start, end] = /\((\d\d:\d\d)-(\d\d:\d\d)\)$/.exec(label)!;
    assert.deepEqual(clockTimeOf(SOONGSIL_PERIOD_TABLE, label), { start, end }, label);
  }
  // Any other wording stays unknown: no spacing variants, ranges, merged periods or bare numbers.
  for (const wording of ["1교시", "1 교시", "1 교시(08:00-08:50)", "1 교시 (08:00-08:50) ", "1 교시 (8:00-8:50)",
    "3-4", "3-4교시", "3~4 교시", "2 교시 · 3 교시", "1", "A", ""])
    assert.equal(clockTimeOf(SOONGSIL_PERIOD_TABLE, wording), null, wording);
});

test("period tables must be cited, unique, well-formed, and an unspecified table holds no values", () => {
  const published = { status: "published", version: "v", source: SYNTHETIC_REF.source,
    entries: [{ periodText: "1교시", start: "09:00", end: "09:50" }] };
  assert.equal(periodTableSchema.safeParse(published).success, true);
  for (const invalid of [
    { ...published, source: null },
    { ...published, source: { url: "https://fixture.invalid/p" } },
    { ...published, entries: [] },
    { ...published, entries: [...published.entries, ...published.entries] },
    { ...published, entries: [{ periodText: "1교시", start: "09:50", end: "09:00" }] },
    { ...published, entries: [{ periodText: "1교시", start: "9:00", end: "09:50" }] },
    { ...UNSPECIFIED_REF, entries: [{ periodText: "1교시", start: "09:00", end: "09:50" }] },
  ]) assert.equal(periodTableSchema.safeParse(invalid).success, false, JSON.stringify(invalid));
});

async function projected(periodTable: PeriodTable, meetings: Array<{ dayOfWeek: "mon" | "wed"; periodText: string; room: string }> =
  [{ dayOfWeek: "mon", periodText: "2교시", room: "" }, { dayOfWeek: "wed", periodText: "2 교시", room: "R-1" }]) {
  const store = new TimetableStore(new VaultStore(new MemoryObjectStore()), { now: () => "2026-12-13T00:00:00Z", release: "fixture" });
  const tenantId = "fixture-tenant", userId = "fixture-user", term = "2099-1";
  await store.sync({ tenantId, userId, term, syncId: "fixture-run", mappings: [],
    capture: { sourceLocator: "fixture://timetable", records: [{ courseCode: "FIX-1", section: "01", title: "합성 과목",
      meetings }] } });
  const port = timetableOverviewPort(store, term, periodTable);
  return port.readOverview(tenantId, userId);
}

test("the overview pins the table version and source and times only exact matches", async () => {
  const overview = await projected(SYNTHETIC);
  assert.deepEqual(overview?.periodTable, SYNTHETIC_REF);
  assert.deepEqual(overview?.courses[0]?.meetings, [
    { dayOfWeek: "mon", periodText: "2교시", room: null, start: "10:00", end: "10:50" },
    { dayOfWeek: "wed", periodText: "2 교시", room: "R-1", start: null, end: null },
  ]);
});

const UNSPECIFIED: PeriodTable = periodTableSchema.parse({ ...UNSPECIFIED_REF, entries: [] });
test("with an unspecified table no clock time is invented", async () => {
  const overview = await projected(UNSPECIFIED);
  assert.deepEqual(overview?.periodTable, UNSPECIFIED_REF);
  assert.ok(overview?.courses.every(c => c.meetings.every(m => m.start === null && m.end === null)));
});

const scope = { tenantId: "fixture-tenant", userId: "fixture-student" };
const course = { id: "fixture-1", name: "Local fixture course", schedule: "월 2교시", room: null };
const untimed = { dayOfWeek: "mon", periodText: "2교시", room: null, start: null, end: null };
const timed = { ...untimed, start: "10:00", end: "10:50" };
function read(overview: object) {
  const env: GatewayEnv = {
    APP_SESSIONS: { readSession: async () => ({ ...scope, enabledCapabilities: ["read-source"],
      expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }) },
    STUDENT_OVERVIEW: { readOverview: async () => ({ ...scope, status: "ready", updatedAt: "2026-12-13T00:00:00Z", ...overview }) },
  };
  return gateway.fetch(new Request("https://fixture.invalid/api/student/overview",
    { headers: { cookie: "__Host-lms-session=synthetic_fixture_cookie_only_01234" } }), env);
}

test("gateway: stored overviews without a table reference stay valid and gain nothing", async () => {
  const response = await read({ courses: [{ ...course, meetings: [untimed] }] });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ready", updatedAt: "2026-12-13T00:00:00Z",
    courses: [{ ...course, meetings: [untimed] }] });
});

test("gateway: published clock times pass with their table reference pinned", async () => {
  const response = await read({ periodTable: SYNTHETIC_REF, courses: [{ ...course, meetings: [timed, untimed] }] });
  assert.equal(response.status, 200);
  const body = await response.json() as { periodTable: unknown; courses: Array<{ meetings: unknown[] }> };
  assert.deepEqual(body.periodTable, SYNTHETIC_REF);
  assert.deepEqual(body.courses[0]?.meetings, [timed, untimed]);
  const unspecified = await read({ periodTable: UNSPECIFIED_REF, courses: [{ ...course, meetings: [untimed] }] });
  assert.equal(unspecified.status, 200);
});

test("gateway: a clock time without a published table, or an unpaired one, is refused", async () => {
  for (const overview of [
    { courses: [{ ...course, meetings: [timed] }] },
    { periodTable: UNSPECIFIED_REF, courses: [{ ...course, meetings: [timed] }] },
    { periodTable: SYNTHETIC_REF, courses: [{ ...course, meetings: [{ ...untimed, start: "10:00" }] }] },
    { periodTable: SYNTHETIC_REF, courses: [{ ...course, meetings: [{ ...timed, start: "10:50", end: "10:00" }] }] },
    { periodTable: SYNTHETIC_REF, courses: [{ ...course, meetings: [{ ...timed, start: "10시" }] }] },
    { periodTable: { ...SYNTHETIC_REF, entries: [] }, courses: [{ ...course, meetings: [untimed] }] },
  ]) assert.equal((await read(overview)).status, 503, JSON.stringify(overview));
});

test("U29.2: the shipped table times a grid-row label and leaves any other wording null, through the gateway", async () => {
  // Synthetic capture: one observed grid-row label and one wording the grid never shows.
  const overview = await projected(SOONGSIL_PERIOD_TABLE, [
    { dayOfWeek: "mon", periodText: "3 교시 (10:30-11:45)", room: "R-1" }, { dayOfWeek: "wed", periodText: "3-4", room: "" }]);
  const ref = { status: SOONGSIL_PERIOD_TABLE.status, version: SOONGSIL_PERIOD_TABLE.version, source: SOONGSIL_PERIOD_TABLE.source };
  assert.deepEqual(overview?.periodTable, ref);
  const meetings = [
    { dayOfWeek: "mon", periodText: "3 교시 (10:30-11:45)", room: "R-1", start: "10:30", end: "11:45" },
    { dayOfWeek: "wed", periodText: "3-4", room: null, start: null, end: null },
  ];
  assert.deepEqual(overview?.courses[0]?.meetings, meetings);
  const response = await read({ periodTable: ref, courses: [{ ...course, meetings }] });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json() as { courses: Array<{ meetings: unknown }> }).courses[0]?.meetings, meetings);
});
