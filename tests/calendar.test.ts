import test from "node:test";
import assert from "node:assert/strict";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type {
  ApplyCalendarInput, CalendarEventData, ExtractDateCandidatesInput,
  ReadCalendarEventInput,
} from "../packages/contracts/src/digest.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type { Timetable } from "../packages/contracts/src/timetable.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  CalendarStore, calendarApplyAction, calendarReadAction, isApplyCalendarInput,
} from "../workers/digest/src/calendar.js";
import { NoticeDigestStore, noticeDigestAction } from "../workers/digest/src/notice-digest.js";

// Synthetic fixtures only — no real course identifiers or notice text.
// Weekday expectations were checked against the calendar: 2026-12-07 is
// a Monday, 2026-12-09 a Wednesday.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";
const DEADLINE_BODY = "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다.";

function setup() {
  const vault = new VaultStore(new MemoryObjectStore());
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const digestStore = new NoticeDigestStore({ vault, now: () => NOW, release: "test" });
  const digestAction = noticeDigestAction(digestStore);
  const calendarStore = new CalendarStore({ vault, now: () => NOW, release: "test" });
  const applyAction = calendarApplyAction(calendarStore);
  const readAction = calendarReadAction(calendarStore);
  const extract = async (source: ArtifactRef): Promise<ArtifactRef> => {
    const input: ExtractDateCandidatesInput = { tenantId: "tenant-a", userId: "user-a", runId: "run-1", source };
    const result = await dispatchAction(AUTH, { tenantId: "tenant-a", pluginId: "notice-digest",
      actionId: digestAction.id, requestId: `extract-${source.revisionId}`, resourceRefs: [source], input },
      digestAction, audit, () => NOW);
    assert.equal(result.ok, true); if (!result.ok || result.value.status === "refused") throw new Error("extract failed");
    return result.value.digest;
  };
  const apply = (input: ApplyCalendarInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "calendar-apply", actionId: applyAction.id,
      requestId, resourceRefs: [input.digest], input }, applyAction, audit, () => NOW);
  const read = (event: ArtifactRef, requestId: string) => {
    const input: ReadCalendarEventInput = { tenantId: "tenant-a", userId: "user-a", event };
    return dispatchAction(AUTH, { tenantId: "tenant-a", pluginId: "calendar-apply", actionId: readAction.id,
      requestId, resourceRefs: [event], input }, readAction, audit, () => NOW);
  };
  // A U30-shaped collected notice; re-publishing the same item with a
  // new body advances the artifact's head to the new revision.
  const publishNotice = async (itemId: string, body: string): Promise<ArtifactRef> => {
    const data: RawItem = { tenantId: "tenant-a", sourceId: "syn-source", courseKey: COURSE,
      itemId, modifiedAt: "2026-11-25T09:00:00+09:00", kind: "notice",
      body, title: "일정 안내", sourceLocator: `fixture://notice/${itemId}`,
      bodyFetched: true, attachments: [] };
    const contentHash = await hashValue(data);
    const artifactId = `raw/syn-source/${itemId}`;
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId, revisionId: contentHash };
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "RawItem", courseKey: COURSE,
      observedAt: NOW, contentHash,
      provenance: { state: "original", sourceLocator: `fixture://notice/${itemId}` }, state: "complete",
      producer: { pluginId: "lms-watch", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data });
    const current = await vault.readHeadEntry("tenant-a", artifactId);
    await vault.commitHead(ref, current?.artifact.revisionId ?? null);
    return ref;
  };
  // A U29-shaped timetable: the synthetic course meets on Mondays.
  const publishTimetable = async (): Promise<ArtifactRef> => {
    const data: Timetable = { term: "2099-1",
      courses: [{ courseKey: COURSE, courseCode: "SYN-101", title: "합성 강의", section: "01",
        meetings: [{ dayOfWeek: "mon", periodText: "3교시", room: "SYN-301" }] }],
      capture: { sourceLocator: "fixture://timetable", records: [] } };
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: "timetable/user-a/2099-1", revisionId: contentHash };
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "Timetable",
      observedAt: NOW, contentHash,
      provenance: { state: "original", sourceLocator: "fixture://timetable" }, state: "complete",
      producer: { pluginId: "timetable-sync", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data });
    await vault.commitHead(ref, null);
    return ref;
  };
  const eventHeads = async (): Promise<ArtifactRef[]> =>
    (await vault.listHeads("tenant-a")).filter(r => r.artifactId.startsWith("calendar-events/"));
  return { vault, records, extract, apply, read, publishNotice, publishTimetable, eventHeads };
}
const applyInput = (digest: ArtifactRef, timetable?: ArtifactRef): ApplyCalendarInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", digest, ...(timetable ? { timetable } : {}) });

test("a resolved candidate publishes one confirmed event, linked to its exact occurrence and source span", async () => {
  const h = setup();
  const timetable = await h.publishTimetable();
  const notice = await h.publishNotice("item-1", DEADLINE_BODY);
  const digest = await h.extract(notice);
  const result = await h.apply(applyInput(digest, timetable), "req-a1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "refused") return;
  assert.equal(result.value.changes.length, 1);
  assert.equal(result.value.changes[0]!.change, "created");
  assert.deepEqual(result.value.unresolvedSkipped, []);
  const eventRef = result.value.changes[0]!.event;
  // Readback through the read action: the event opens its source span
  // and its exact class occurrence (Dec 7 2026 is a Monday session).
  const read = await h.read(eventRef, "req-r1");
  assert.equal(read.ok, true); if (!read.ok || read.value.status === "absent") return;
  const detail: CalendarEventData = read.value.detail;
  assert.equal(detail.status, "confirmed");
  assert.equal(detail.reason, null);
  assert.equal(detail.eventKey, `${COURSE}#item-1#0`);
  assert.equal(detail.candidate.date, "2026-12-07");
  assert.equal(detail.candidate.time, "23:59");
  assert.deepEqual(detail.source, notice);
  assert.deepEqual(detail.digest, digest);
  assert.equal(detail.supersedesRevision, null);
  assert.deepEqual(detail.occurrence, { courseKey: COURSE, date: "2026-12-07", dayOfWeek: "mon",
    meetings: [{ periodText: "3교시", room: "SYN-301" }] });
  const stored = await h.vault.readRevision(eventRef);
  assert.equal(stored?.kind, "CalendarEvent");
  assert.deepEqual(stored?.inputRefs, [digest, timetable]);
  assert.deepEqual(stored?.evidenceRefs, [{ ...notice,
    anchor: { kind: "span", start: detail.candidate.span.start, end: detail.candidate.span.end } }]);
  assert.equal(DEADLINE_BODY.slice(detail.candidate.span.start, detail.candidate.span.end), detail.candidate.text);
  // The timetable is evidence only: the apply never wrote to it.
  const ttHead = await h.vault.readHeadEntry("tenant-a", timetable.artifactId);
  assert.equal(ttHead?.sequence, 0);
  assert.equal(ttHead?.artifact.revisionId, timetable.revisionId);
});

test("re-applying the same digest is a no-op: still exactly one event", async () => {
  const h = setup();
  const notice = await h.publishNotice("item-1", DEADLINE_BODY);
  const digest = await h.extract(notice);
  const first = await h.apply(applyInput(digest), "req-a1");
  assert.equal(first.ok, true); if (!first.ok || first.value.status === "refused") return;
  const second = await h.apply(applyInput(digest), "req-a2");
  assert.equal(second.ok, true); if (!second.ok || second.value.status === "refused") return;
  assert.equal(second.value.changes.length, 1);
  assert.equal(second.value.changes[0]!.change, "unchanged");
  assert.deepEqual(second.value.changes[0]!.event, first.value.changes[0]!.event);
  assert.equal((await h.eventHeads()).length, 1);
  const head = await h.vault.readHeadEntry("tenant-a", first.value.changes[0]!.event.artifactId);
  assert.equal(head?.sequence, 0);
});

test("a changed notice supersedes the prior event revision instead of duplicating the event", async () => {
  const h = setup();
  const v1 = await h.publishNotice("item-1", DEADLINE_BODY);
  const digest1 = await h.extract(v1);
  const first = await h.apply(applyInput(digest1), "req-a1");
  assert.equal(first.ok, true); if (!first.ok || first.value.status === "refused") return;
  const firstRef = first.value.changes[0]!.event;
  // The notice is edited: the deadline moves to Wednesday Dec 9.
  const v2 = await h.publishNotice("item-1", "과제 제출 마감은 12월 9일(수) 오후 11시 59분까지입니다.");
  const digest2 = await h.extract(v2);
  const second = await h.apply(applyInput(digest2), "req-a2");
  assert.equal(second.ok, true); if (!second.ok || second.value.status === "refused") return;
  assert.equal(second.value.changes.length, 1);
  assert.equal(second.value.changes[0]!.change, "updated");
  const secondRef = second.value.changes[0]!.event;
  assert.equal(secondRef.artifactId, firstRef.artifactId);
  assert.notEqual(secondRef.revisionId, firstRef.revisionId);
  // Still exactly one event for the item, at the new date, naming the
  // revision it superseded; the superseded revision stays readable.
  assert.equal((await h.eventHeads()).length, 1);
  const current = await h.vault.readRevision(secondRef);
  const currentData = current?.data as CalendarEventData;
  assert.equal(currentData.candidate.date, "2026-12-09");
  assert.equal(currentData.status, "confirmed");
  assert.equal(currentData.supersedesRevision, firstRef.revisionId);
  const prior = await h.vault.readRevision(firstRef);
  assert.equal((prior?.data as CalendarEventData).candidate.date, "2026-12-07");
  assert.equal((prior?.data as CalendarEventData).status, "confirmed");
  // The stale digest revision can no longer be applied over the newer one.
  const stale = await h.apply(applyInput(digest1), "req-a3");
  assert.equal(stale.ok, true); if (!stale.ok) return;
  assert.equal(stale.value.status, "refused");
  if (stale.value.status === "refused") assert.match(stale.value.reason, /not the current head/);
});

test("a candidate that disappears or stops resolving cancels its event — a state transition, with history kept", async () => {
  const h = setup();
  const notice = await h.publishNotice("item-1", DEADLINE_BODY);
  const applied = await h.apply(applyInput(await h.extract(notice)), "req-a1");
  assert.equal(applied.ok, true); if (!applied.ok || applied.value.status === "refused") return;
  const confirmedRef = applied.value.changes[0]!.event;
  // The edited notice carries no date expression at all any more.
  const v2 = await h.publishNotice("item-1", "강의 자료를 업로드했습니다. 질문은 게시판에 남겨 주세요.");
  const digest2 = await h.extract(v2);
  const cancelled = await h.apply(applyInput(digest2), "req-a2");
  assert.equal(cancelled.ok, true); if (!cancelled.ok || cancelled.value.status === "refused") return;
  assert.equal(cancelled.value.changes.length, 1);
  assert.equal(cancelled.value.changes[0]!.change, "cancelled");
  const cancelledRef = cancelled.value.changes[0]!.event;
  assert.equal(cancelledRef.artifactId, confirmedRef.artifactId);
  const headData = (await h.vault.readRevision(cancelledRef))?.data as CalendarEventData;
  assert.equal(headData.status, "cancelled");
  assert.match(headData.reason ?? "", /no longer appears/);
  assert.equal(headData.supersedesRevision, confirmedRef.revisionId);
  // History is preserved: the confirmed revision still reads back, and
  // the event was transitioned, not deleted — its head still exists.
  assert.equal(((await h.vault.readRevision(confirmedRef))?.data as CalendarEventData).status, "confirmed");
  assert.equal((await h.eventHeads()).length, 1);
  // Re-applying the same digest leaves the cancelled event untouched.
  const again = await h.apply(applyInput(digest2), "req-a3");
  assert.equal(again.ok, true); if (!again.ok || again.value.status === "refused") return;
  assert.deepEqual(again.value.changes, []);

  // Second item: the date expression survives but stops resolving
  // (the stated weekday now contradicts the date) — same transition.
  const other = await h.publishNotice("item-2", DEADLINE_BODY);
  const applied2 = await h.apply(applyInput(await h.extract(other)), "req-b1");
  assert.equal(applied2.ok, true); if (!applied2.ok || applied2.value.status === "refused") return;
  const otherV2 = await h.publishNotice("item-2", "과제 제출 마감은 12월 7일(화) 오후 11시 59분까지입니다.");
  const flipped = await h.apply(applyInput(await h.extract(otherV2)), "req-b2");
  assert.equal(flipped.ok, true); if (!flipped.ok || flipped.value.status === "refused") return;
  assert.equal(flipped.value.changes.length, 1);
  assert.equal(flipped.value.changes[0]!.change, "cancelled");
  assert.deepEqual(flipped.value.unresolvedSkipped, [0]);
  const flippedData = (await h.vault.readRevision(flipped.value.changes[0]!.event))?.data as CalendarEventData;
  assert.equal(flippedData.status, "cancelled");
  assert.match(flippedData.reason ?? "", /no longer resolved/);
});

test("an unresolved candidate never becomes an event", async () => {
  const h = setup();
  const notice = await h.publishNotice("item-1", "자세한 일정은 다음 시간에 안내하겠습니다.");
  const digest = await h.extract(notice);
  const result = await h.apply(applyInput(digest), "req-a1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "refused") return;
  assert.deepEqual(result.value.changes, []);
  assert.deepEqual(result.value.unresolvedSkipped, [0]);
  assert.equal((await h.eventHeads()).length, 0);
});

test("a conflicting date from another notice stays proposed and forces nothing", async () => {
  const h = setup();
  const first = await h.publishNotice("item-1", DEADLINE_BODY);
  const appliedFirst = await h.apply(applyInput(await h.extract(first)), "req-a1");
  assert.equal(appliedFirst.ok, true); if (!appliedFirst.ok || appliedFirst.value.status === "refused") return;
  // A second notice for the same course names the same date and time.
  const second = await h.publishNotice("item-2", "중간 점검 제출도 12월 7일(월) 오후 11시 59분까지입니다.");
  const appliedSecond = await h.apply(applyInput(await h.extract(second)), "req-a2");
  assert.equal(appliedSecond.ok, true); if (!appliedSecond.ok || appliedSecond.value.status === "refused") return;
  assert.equal(appliedSecond.value.changes.length, 1);
  assert.equal(appliedSecond.value.changes[0]!.change, "proposed");
  const proposed = (await h.vault.readRevision(appliedSecond.value.changes[0]!.event))?.data as CalendarEventData;
  assert.equal(proposed.status, "proposed");
  assert.match(proposed.reason ?? "", /conflicts with confirmed event/);
  assert.match(proposed.reason ?? "", /item-1#0/);
  // The first event is untouched and still the confirmed holder.
  const holder = (await h.vault.readRevision(appliedFirst.value.changes[0]!.event))?.data as CalendarEventData;
  assert.equal(holder.status, "confirmed");
  assert.equal((await h.eventHeads()).length, 2);
});

test("cross-tenant dispatch is denied and malformed inputs fail exact-shape validation", async () => {
  const h = setup();
  const notice = await h.publishNotice("item-1", DEADLINE_BODY);
  const digest = await h.extract(notice);
  const foreign: ApplyCalendarInput = { ...applyInput(digest), tenantId: "tenant-b",
    digest: { ...digest, tenantId: "tenant-b" } };
  const denied = await h.apply(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  const good = applyInput(digest);
  assert.equal(isApplyCalendarInput(good), true);
  assert.equal(isApplyCalendarInput({ ...good, digest: { ...digest, tenantId: "tenant-b" } }), false);
  assert.equal(isApplyCalendarInput({ ...good, extra: 1 }), false);
  const { runId: _dropped, ...missingRun } = good;
  assert.equal(isApplyCalendarInput(missingRun), false);
});
