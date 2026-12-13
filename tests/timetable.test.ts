import test from "node:test";
import assert from "node:assert/strict";
import { expectOk, expectStatus } from "./expect.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import type { ActionRegistration, AuthContext } from "../packages/contracts/src/gateway.js";
import type {
  CourseMappingRecord, TimetableRecord, TimetableSyncInput,
} from "../packages/contracts/src/timetable.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import {
  TimetableStore, bindCourses, courseKeyOf, isTimetableSyncInput, normalizeTimetable,
  timetableReadAction, timetableSyncAction,
} from "../workers/collector/src/timetable.js";

// Synthetic fixtures only — no real term, course, or Canvas ID values. The
// per-course Canvas IDs are blank in the originals (ORIGINALS_FIELDS §6);
// every sourceId below is an invented fixture label, not a measured binding.
const NOW = "2026-11-29T00:00:00Z";
const TERM = "2099-1";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };

const RECORDS: readonly TimetableRecord[] = [
  { courseCode: "SYN-101", title: "Synthetic Alpha", section: "01", meetings: [
    { dayOfWeek: "wed", periodText: "3-4", room: "R-101" }, { dayOfWeek: "mon", periodText: "3-4", room: "R-101" }] },
  // Duplicate capture row for the same identity: one meeting repeats exactly, one is new.
  { courseCode: "SYN-101", title: "Synthetic Alpha", section: "01", meetings: [
    { dayOfWeek: "wed", periodText: "3-4", room: "R-101" }, { dayOfWeek: "fri", periodText: "5-6", room: "R-102" }] },
  { courseCode: "SYN-102", title: "Synthetic Beta", section: "01", meetings: [
    { dayOfWeek: "tue", periodText: "1-2", room: "R-202" }] },
  // Same title as SYN-101, different course: a title must never bind it.
  { courseCode: "SYN-201", title: "Synthetic Alpha", section: "01", meetings: [
    { dayOfWeek: "thu", periodText: "5-6", room: "R-303" }] },
  { courseCode: "SYN-202", title: "Synthetic Gamma", section: "01", meetings: [
    { dayOfWeek: "mon", periodText: "7-8", room: "R-404" }] },
  { courseCode: "SYN-202", title: "Synthetic Gamma", section: "02", meetings: [
    { dayOfWeek: "tue", periodText: "7-8", room: "R-404" }] },
  { courseCode: "SYN-303", title: "Synthetic Delta", section: "01", meetings: [
    { dayOfWeek: "fri", periodText: "1-2", room: "R-505" }] },
];
const MAPPINGS: readonly CourseMappingRecord[] = [
  { term: TERM, courseCode: "SYN-101", section: "01", service: "canvas", sourceId: "canvas-syn-101" },
  { term: TERM, courseCode: "SYN-102", section: "01", service: "learningx", sourceId: "lx-syn-102" },
  // Section not captured: a candidate for both SYN-202 sections, binding neither.
  { term: TERM, courseCode: "SYN-202", section: null, service: "canvas", sourceId: "canvas-syn-202" },
  // Two exact mappings that disagree: a conflict, not a choice.
  { term: TERM, courseCode: "SYN-303", section: "01", service: "canvas", sourceId: "canvas-syn-303-a" },
  { term: TERM, courseCode: "SYN-303", section: "01", service: "learningx", sourceId: "lx-syn-303-b" },
  // Another term's mapping must not leak into this term's binding.
  { term: "2099-2", courseCode: "SYN-101", section: "01", service: "learningx", sourceId: "lx-other-term" },
];
const SYNC: TimetableSyncInput = { tenantId: "tenant-a", userId: "user-a", syncId: "sync-1", term: TERM,
  capture: { sourceLocator: "usaint:timetable:synthetic-fixture", records: RECORDS }, mappings: MAPPINGS };
const key = (code: string, section: string): string => courseKeyOf(TERM, code, section);

// A clock that advances on every read, like production: a constant `now`
// makes a re-offered revision byte-identical and hides revision-identity bugs.
const advancingClock = (): (() => string) => {
  let at = Date.now();
  return () => new Date(at += 1000).toISOString();
};

function setup(clock: () => string = () => NOW) {
  const { sql, close } = nodeSqlitePort();
  const vault = new VaultStore(new MemoryObjectStore());
  const store = new TimetableStore(vault, { now: clock, release: "test" });
  return { sql, close, vault, store, audit: new SqliteAudit(sql), now: () => NOW };
}
function dispatch<I, O>(s: ReturnType<typeof setup>, auth: AuthContext,
  action: ActionRegistration<I, O>, requestId: string, input: I) {
  return dispatchAction(auth, { actionId: action.id, pluginId: "timetable-sync", tenantId: auth.tenantId,
    requestId, resourceRefs: [], input }, action, s.audit, s.now);
}

test("collection scope pins the exact current timetable and binding revisions", async () => {
  const s = setup();
  try {
    const refs = await s.store.sync(SYNC);
    const input = { tenantId: SYNC.tenantId, userId: SYNC.userId, term: TERM };
    const scope = await s.store.collectionScope(input);
    assert.ok(scope);
    assert.deepEqual(scope.timetableRef, refs.timetable);
    assert.deepEqual(scope.bindingsRef, refs.bindings);
    assert.deepEqual(scope.targets, refs.targets);
    assert.equal(scope.unresolved.length, refs.unresolved.length);
    assert.equal(await s.store.collectionScope({ ...input, userId: "peer" }), null);
    const read = s.vault.readHead.bind(s.vault);
    let changed = false;
    s.vault.readHead = async (tenant, id) => {
      const value = await read(tenant, id);
      if (!changed && id.startsWith("bindings/")) {
        changed = true;
        await s.store.sync({ ...SYNC, syncId: "changed", capture: { ...SYNC.capture, records: [] }, mappings: [] });
      }
      return value;
    };
    assert.equal(await s.store.collectionScope(input), null);
  } finally { s.close(); }
});

test("sync binds by term/section/source identity, never by title; readback opens the original capture", async () => {
  const s = setup();
  try {
    const result = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-sync-1", SYNC);
    assert.ok(result.ok);
    assert.deepEqual(result.value.targets, [
      { tenantId: "tenant-a", courseKey: key("SYN-101", "01"), sourceId: "canvas-syn-101", service: "canvas" },
      { tenantId: "tenant-a", courseKey: key("SYN-102", "01"), sourceId: "lx-syn-102", service: "learningx" },
    ]);
    assert.deepEqual(result.value.unresolved, [
      { courseKey: key("SYN-201", "01"), reason: "no mapping observed for this course" },
      { courseKey: key("SYN-202", "01"), reason: "no mapping names this section" },
      { courseKey: key("SYN-202", "02"), reason: "no mapping names this section" },
      { courseKey: key("SYN-303", "01"), reason: "conflicting mappings for this section" },
    ]);
    const read = await dispatch(s, AUTH, timetableReadAction(s.store), "req-read-1",
      { tenantId: "tenant-a", userId: "user-a", term: TERM });
    assert.ok(read.ok && read.value.status === "found");
    // The duplicate capture rows merged: three meetings, weekday order, the exact duplicate gone.
    const alpha = read.value.timetable.courses.find(c => c.courseKey === key("SYN-101", "01"))!;
    assert.deepEqual(alpha.meetings, [
      { dayOfWeek: "mon", periodText: "3-4", room: "R-101" },
      { dayOfWeek: "wed", periodText: "3-4", room: "R-101" },
      { dayOfWeek: "fri", periodText: "5-6", room: "R-102" },
    ]);
    // The stored normalized timetable still opens its original capture, verbatim.
    assert.deepEqual(read.value.timetable.capture.records, RECORDS);
    assert.equal(read.value.timetable.capture.sourceLocator, "usaint:timetable:synthetic-fixture");
    const bindings = new Map(read.value.bindings.map(b => [b.status === "bound" ? b.target.courseKey : b.courseKey, b]));
    assert.equal(bindings.size, 6);
    // The duplicate-title course stayed unresolved with no candidates — its title twin's mapping did not leak.
    const twin = bindings.get(key("SYN-201", "01"))!;
    assert.equal(twin.status, "unresolved");
    if (twin.status === "unresolved") assert.deepEqual(twin.candidates, []);
    const gamma = bindings.get(key("SYN-202", "01"))!;
    assert.equal(gamma.status, "unresolved");
    if (gamma.status === "unresolved")
      assert.deepEqual(gamma.candidates, [{ tenantId: "tenant-a", courseKey: key("SYN-202", "01"), sourceId: "canvas-syn-202", service: "canvas" }]);
    const delta = bindings.get(key("SYN-303", "01"))!;
    assert.equal(delta.status, "unresolved");
    if (delta.status === "unresolved") assert.equal(delta.candidates.length, 2);
    // Every binding's evidence source is the committed timetable revision.
    for (const b of read.value.bindings) assert.deepEqual(b.source, { ...result.value.timetable, anchor: { kind: "body" } });
  } finally { s.close(); }
});

test("a section-exact mapping binds only its own section (pure binding rules)", () => {
  const courses = normalizeTimetable(TERM, RECORDS.filter(r => r.courseCode === "SYN-202"));
  const source = { tenantId: "tenant-a", artifactId: "timetable/user-a/2099-1", revisionId: "r0", anchor: { kind: "body" } } as const;
  const bindings = bindCourses("tenant-a", TERM, courses,
    [{ term: TERM, courseCode: "SYN-202", section: "02", service: "canvas", sourceId: "canvas-syn-202-02" }], source);
  assert.equal(bindings[0]!.status, "unresolved");
  assert.equal(bindings[1]!.status, "bound");
  if (bindings[1]!.status === "bound") assert.equal(bindings[1]!.target.sourceId, "canvas-syn-202-02");
});

test("re-running the same sync is a no-op; a changed capture advances the head revision", async () => {
  const s = setup();
  try {
    const first = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-sync-1", SYNC);
    const again = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-sync-2", { ...SYNC, syncId: "sync-2" });
    assert.ok(first.ok && again.ok);
    assert.deepEqual(again.value.timetable, first.value.timetable);
    assert.deepEqual(again.value.bindings, first.value.bindings);
    const entry = await s.vault.readHeadEntry("tenant-a", `timetable/user-a/${TERM}`);
    assert.equal(entry!.sequence, 0); // no new revision was committed by the re-run
    const changed: TimetableSyncInput = { ...SYNC, syncId: "sync-3", capture: { ...SYNC.capture, records:
      RECORDS.map(r => r.courseCode === "SYN-102"
        ? { ...r, meetings: [...r.meetings, { dayOfWeek: "thu" as const, periodText: "1-2", room: "R-202" }] } : r) } };
    const third = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-sync-3", changed);
    assert.ok(third.ok);
    assert.notEqual(third.value.timetable.revisionId, first.value.timetable.revisionId);
    assert.equal((await s.vault.readHeadEntry("tenant-a", `timetable/user-a/${TERM}`))!.sequence, 1);
    const read = await s.store.read({ tenantId: "tenant-a", userId: "user-a", term: TERM });
    assert.equal(read.status, "found");
    if (read.status === "found")
      assert.equal(read.timetable.courses.find(c => c.courseKey === key("SYN-102", "01"))!.meetings.length, 2);
  } finally { s.close(); }
});

test("a timetable returning to an earlier state (A → B → A) is a new revision on top of the head", async () => {
  const s = setup(advancingClock());
  try {
    const moved: TimetableSyncInput = { ...SYNC, syncId: "sync-b", capture: { ...SYNC.capture, records:
      RECORDS.map(r => r.courseCode === "SYN-102" ? { ...r, meetings: [{ dayOfWeek: "thu" as const, periodText: "1-2", room: "R-999" }] } : r) } };
    const a1 = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-a1", SYNC);
    const b = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-b", moved);
    const a2 = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-a2", { ...SYNC, syncId: "sync-a2" });
    assert.ok(a1.ok && b.ok);
    assert.ok(a2.ok, a2.ok ? "" : a2.reason);
    // The head is A's content again, as a third revision — never the old revision re-bound.
    const artifactId = `timetable/user-a/${TERM}`;
    const head = await s.vault.readHeadEntry("tenant-a", artifactId);
    assert.equal(head!.sequence, 2);
    assert.equal(head!.artifact.revisionId, a2.value.timetable.revisionId);
    assert.equal(new Set([a1, b, a2].map(r => r.value.timetable.revisionId)).size, 3);
    const read = await s.store.read({ tenantId: "tenant-a", userId: "user-a", term: TERM });
    assert.ok(read.status === "found");
    assert.deepEqual(read.timetable.capture.records, RECORDS);
    // Both earlier revisions stay readable as history.
    assert.deepEqual(((await s.vault.readRevision(a1.value.timetable))!.data as typeof read.timetable).capture.records, RECORDS);
    assert.deepEqual(((await s.vault.readRevision(b.value.timetable))!.data as typeof read.timetable).capture.records,
      moved.capture.records);
    // Re-running the exact same sync against that head commits nothing.
    const a3 = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-a3", { ...SYNC, syncId: "sync-a3" });
    assert.ok(a3.ok);
    assert.deepEqual([a3.value.timetable, a3.value.bindings], [a2.value.timetable, a2.value.bindings]);
    assert.equal((await s.vault.readHeadEntry("tenant-a", artifactId))!.sequence, 2);
  } finally { s.close(); }
});

test("dropping a course and re-adding it, or adding then removing a mapping, keeps syncing", async () => {
  const s = setup(advancingClock());
  try {
    const sync = (requestId: string, over: Partial<TimetableSyncInput>) =>
      dispatch(s, AUTH, timetableSyncAction(s.store), requestId, { ...SYNC, syncId: requestId, ...over });
    const full = await sync("req-1", {});
    const dropped = await sync("req-2", { capture: { ...SYNC.capture,
      records: RECORDS.filter(r => r.courseCode !== "SYN-102") } });
    const readded = await sync("req-3", {});
    assert.ok(full.ok && dropped.ok);
    assert.ok(readded.ok, readded.ok ? "" : readded.reason);
    assert.equal(dropped.value.targets.length, 1);
    assert.deepEqual(readded.value.targets, full.value.targets);
    // A mapping observed once and then gone: the timetable head does not move, the bindings head does.
    const extra: CourseMappingRecord = { term: TERM, courseCode: "SYN-201", section: "01", service: "canvas", sourceId: "canvas-syn-201" };
    const mapped = await sync("req-4", { mappings: [...MAPPINGS, extra] });
    const unmapped = await sync("req-5", {});
    assert.ok(mapped.ok);
    assert.ok(unmapped.ok, unmapped.ok ? "" : unmapped.reason);
    assert.equal(mapped.value.targets.length, 3);
    assert.deepEqual(unmapped.value.targets, full.value.targets);
    assert.deepEqual(unmapped.value.timetable, readded.value.timetable);
    assert.equal((await s.vault.readHeadEntry("tenant-a", `timetable/user-a/${TERM}`))!.sequence, 2);
    const bindings = await s.vault.readHeadEntry("tenant-a", `bindings/user-a/${TERM}`);
    assert.equal(bindings!.sequence, 4);
    assert.equal(bindings!.artifact.revisionId, unmapped.value.bindings.revisionId);
    const read = await s.store.read({ tenantId: "tenant-a", userId: "user-a", term: TERM });
    assert.ok(read.status === "found");
    assert.equal(read.bindings.filter(x => x.status === "bound").length, 2);
  } finally { s.close(); }
});

test("an interrupted sync exposes the new timetable without the previous revision's bindings", async () => {
  const s = setup();
  try {
    await s.store.sync(SYNC);
    const updated = { ...SYNC, syncId: "drop-course",
      capture: { ...SYNC.capture, records: RECORDS.filter(r => r.courseCode !== "SYN-102") } };
    const put = s.vault.putArtifact.bind(s.vault);
    s.vault.putArtifact = artifact => {
      if (artifact.kind === "CourseBindingSet") throw new Error("binding write interrupted");
      return put(artifact);
    };
    await assert.rejects(s.store.sync(updated), /binding write interrupted/);
    const query = { tenantId: SYNC.tenantId, userId: SYNC.userId, term: SYNC.term };
    const interrupted = await s.store.read(query);
    expectStatus(interrupted, "found");
    assert.ok(interrupted.timetable.courses.every(course => course.courseCode !== "SYN-102"));
    assert.deepEqual(interrupted.bindings, []);
    s.vault.putArtifact = put;
    await s.store.sync(updated);
    const restored = await s.store.read(query);
    expectStatus(restored, "found");
    assert.equal(restored.bindings.filter(binding => binding.status === "bound").length, 1);
  } finally { s.close(); }
});

test("cross-tenant sync is denied before execution and recorded; another user's read is absent", async () => {
  const s = setup();
  try {
    const intruder: AuthContext = { tenantId: "tenant-b", userId: "user-b", enabledCapabilities: ["read-source", "write-internal"] };
    const denied = await dispatch(s, intruder, timetableSyncAction(s.store), "req-x-1", SYNC);
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, "permission_denied");
    assert.deepEqual(await s.store.read({ tenantId: "tenant-a", userId: "user-a", term: TERM }), { status: "absent" });
    const rows = s.sql.rows("SELECT outcome, reason FROM action_audit");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.outcome, "denied");
    assert.match(String(rows[0]!.reason), /tenant/);
    const legit = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-sync-1", SYNC);
    assert.ok(legit.ok);
    // Same tenant, different user: the gateway refuses user-b reading user-a's
    // timetable or replacing it with an empty sync (F1-R10).
    const peer: AuthContext = { ...AUTH, userId: "user-b" };
    const refused = { ok: false, code: "permission_denied", reason: "user mismatch" };
    assert.deepEqual(await dispatch(s, peer, timetableReadAction(s.store), "req-x-2",
      { tenantId: "tenant-a", userId: "user-a", term: TERM }), refused);
    assert.deepEqual(await dispatch(s, peer, timetableSyncAction(s.store), "req-x-3",
      { ...SYNC, syncId: "sync-x", capture: { ...SYNC.capture, records: [] }, mappings: [] }), refused);
    const kept = await s.store.read({ tenantId: "tenant-a", userId: "user-a", term: TERM });
    assert.ok(kept.status === "found" && kept.timetable.courses.length > 0);
  } finally { s.close(); }
});

test("invalid inputs are refused by validateInput and recorded as denials", async () => {
  const s = setup();
  try {
    const badRecord = { ...RECORDS[0]!, room: "R-101" }; // unknown key on a record
    const badWeekday = { ...RECORDS[0]!, meetings: [{ dayOfWeek: "funday", periodText: "1-2", room: "R-1" }] };
    const badSection = { term: TERM, courseCode: "SYN-101", section: 1, service: "canvas", sourceId: "x" };
    const cases: unknown[] = [
      { ...SYNC, capture: { ...SYNC.capture, records: [badRecord] } },
      { ...SYNC, capture: { ...SYNC.capture, records: [badWeekday] } },
      { ...SYNC, mappings: [badSection] },
      { ...SYNC, capture: { ...SYNC.capture, records: [{ ...RECORDS[0]!, courseCode: "" }] } },
      { ...SYNC, mappings: "not-an-array" },
    ];
    for (const [i, input] of cases.entries()) {
      assert.equal(isTimetableSyncInput(input), false, `case ${i}`);
      const result = await dispatch(s, AUTH, timetableSyncAction(s.store), `req-bad-${i}`, input as TimetableSyncInput);
      assert.equal(result.ok, false);
      if (!result.ok) { assert.equal(result.code, "permission_denied"); assert.match(result.reason, /invalid/); }
    }
    assert.deepEqual(await s.store.read({ tenantId: "tenant-a", userId: "user-a", term: TERM }), { status: "absent" });
    const denied = s.sql.rows("SELECT COUNT(*) AS n FROM action_audit WHERE outcome = 'denied'")[0]!.n;
    assert.equal(denied, cases.length);
  } finally { s.close(); }
});

test("two sections bound to one source fail only themselves; every mapping conflict is named in the sync result", async () => {
  const s = setup();
  try {
    const records: TimetableRecord[] = ["01", "02"].map(section =>
      ({ courseCode: "SYN-401", title: "Synthetic Shared", section, meetings: [] }));
    const mappings: CourseMappingRecord[] = ["01", "02"].map(section =>
      ({ term: TERM, courseCode: "SYN-401", section, service: "canvas", sourceId: "canvas-syn-401" }));
    const result = await dispatch(s, AUTH, timetableSyncAction(s.store), "req-shared",
      { ...SYNC, capture: { ...SYNC.capture, records: [...RECORDS, ...records] }, mappings: [...MAPPINGS, ...mappings] });
    expectOk(result);
    // The clean bindings are still watched: one bad binding does not unwatch the term.
    assert.deepEqual(result.value.targets.map(t => t.courseKey), [key("SYN-101", "01"), key("SYN-102", "01")]);
    const shared = (section: string) => ({ courseKey: key("SYN-401", section), conflict: "shared-source",
      candidates: [{ tenantId: "tenant-a", courseKey: key("SYN-401", section), sourceId: "canvas-syn-401", service: "canvas" }] });
    assert.deepEqual(result.value.conflicts, [
      { courseKey: key("SYN-303", "01"), conflict: "multiple-services", candidates: [
        { tenantId: "tenant-a", courseKey: key("SYN-303", "01"), sourceId: "canvas-syn-303-a", service: "canvas" },
        { tenantId: "tenant-a", courseKey: key("SYN-303", "01"), sourceId: "lx-syn-303-b", service: "learningx" }] },
      shared("01"), shared("02"),
    ]);
    assert.deepEqual(result.value.unresolved.filter(u => u.courseKey.includes("SYN-401")).map(u => u.reason),
      ["source is bound to more than one section", "source is bound to more than one section"]);
    assert.equal(new Set(result.value.targets.map(t => t.sourceId)).size, result.value.targets.length);
  } finally { s.close(); }
});

test("composed keys escape their separator and normalise whitespace; plain keys keep their bytes", async () => {
  assert.equal(courseKeyOf("2099-1", "SYN-101", "01"), "2099-1/SYN-101/01"); // existing stored keys do not move
  assert.notEqual(courseKeyOf(TERM, "A/B", "C"), courseKeyOf(TERM, "A", "B/C"));
  assert.notEqual(courseKeyOf(TERM, "A%2FB", "C"), courseKeyOf(TERM, "A/B", "C"));
  assert.equal(courseKeyOf(TERM, " X1 ", "0\t1"), courseKeyOf(TERM, "X1", "0 1"));
  const meeting = (room: string) => ({ dayOfWeek: "mon", periodText: "1-2", room } as const);
  const courses = normalizeTimetable(TERM, [
    { courseCode: "X1 ", title: "Synthetic", section: "01", meetings: [meeting("R-1")] },
    { courseCode: "X1", title: "Synthetic", section: " 01", meetings: [meeting("R-2")] },
    { courseCode: "A/B", title: "Slash one", section: "C", meetings: [] },
    { courseCode: "A", title: "Slash two", section: "B/C", meetings: [] }]);
  assert.deepEqual(courses.map(c => [c.courseCode, c.section, c.meetings.length]),
    [["A/B", "C", 0], ["A", "B/C", 0], ["X1", "01", 2]]);
  // A mapping captured with stray whitespace still binds the same course.
  const source = { tenantId: "tenant-a", artifactId: "timetable/user-a/2099-1", revisionId: "r0", anchor: { kind: "body" } } as const;
  const bound = bindCourses("tenant-a", TERM, courses.slice(2),
    [{ term: ` ${TERM}`, courseCode: " X1", section: "01 ", service: "canvas", sourceId: "canvas-x1 " }], source);
  expectStatus(bound[0]!, "bound");
  assert.deepEqual([bound[0].target.sourceId, bound[0].target.courseKey], ["canvas-x1", courseKeyOf(TERM, "X1", "01")]);
  assert.equal(isTimetableSyncInput({ ...SYNC, capture: { ...SYNC.capture, records: [{ ...RECORDS[0]!, section: "  " }] } }), false);
  // A user ID or term containing the separator cannot address another user's term.
  const s = setup();
  try {
    await s.store.sync({ ...SYNC, userId: "alice/x", term: "2099-1" });
    assert.deepEqual(await s.store.read({ tenantId: "tenant-a", userId: "alice", term: "x/2099-1" }), { status: "absent" });
    expectStatus(await s.store.read({ tenantId: "tenant-a", userId: "alice/x", term: " 2099-1 " }), "found");
  } finally { s.close(); }
});
