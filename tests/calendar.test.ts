import test from "node:test";
import assert from "node:assert/strict";
import { expectNotStatus, expectOk } from "./expect.js";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type {
  ApplyCalendarInput, CalendarEventData, ExtractDateCandidatesInput,
  NoticeDateDigestData, ReadCalendarEventInput,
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
import { CalendarDecisionStore } from "../workers/digest/src/calendar-decision.js";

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
  const publishNotice = async (itemId: string, body: string, course = COURSE): Promise<ArtifactRef> => {
    const data: RawItem = { tenantId: "tenant-a", sourceId: "syn-source", courseKey: course,
      itemId, modifiedAt: "2026-11-25T09:00:00+09:00", kind: "notice",
      body, title: "일정 안내", sourceLocator: `fixture://notice/${itemId}`,
      bodyFetched: true, attachments: [] };
    const contentHash = await hashValue(data);
    const artifactId = `raw/syn-source/${itemId}`;
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId, revisionId: contentHash };
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "RawItem", courseKey: course,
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
  // Publish a notice body, extract, apply, and read every resulting
  // event back through the read action — the calendar's public path.
  const applyBody = async (itemId: string, body: string, timetable?: ArtifactRef) => {
    const notice = await publishNotice(itemId, body);
    const digest = await extract(notice);
    const candidates = ((await vault.readRevision(digest))?.data as NoticeDateDigestData).candidates;
    const result = await apply({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", digest,
      ...(timetable ? { timetable } : {}) }, `apply-${itemId}-${digest.revisionId}`);
    expectOk(result); expectNotStatus(result.value, "refused");
    const events: { change: string; detail: CalendarEventData; evidenceRefs: unknown }[] = [];
    for (const change of result.value.changes) {
      const got = await read(change.event, `read-${change.event.revisionId}`);
      expectOk(got); expectNotStatus(got.value, "absent");
      events.push({ change: change.change, detail: got.value.detail,
        evidenceRefs: (await vault.readRevision(change.event))?.evidenceRefs });
    }
    return { notice, candidates, events, output: result.value };
  };
  return { vault, records, extract, apply, read, publishNotice, publishTimetable, eventHeads, applyBody };
}
const applyInput = (digest: ArtifactRef, timetable?: ArtifactRef): ApplyCalendarInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", digest, ...(timetable ? { timetable } : {}) });

for (const change of ["advance", "withdraw"]) {
  test(`calendar refuses a head digest after source ${change}, without creating an event`, async () => {
    const h = setup();
    const source = await h.publishNotice("item-1", DEADLINE_BODY);
    const digest = await h.extract(source);
    if (change === "advance") await h.publishNotice("item-1", "새 공지입니다.");
    else await h.vault.deleteHead(source.tenantId, source.artifactId);
    const result = await h.apply(applyInput(digest), "stale-source");
    expectOk(result);
    assert.equal(result.value.status, "refused");
    assert.deepEqual(await h.eventHeads(), []);
  });
}

test("a resolved candidate publishes one confirmed event, linked to its exact occurrence and source span", async () => {
  const h = setup();
  const timetable = await h.publishTimetable();
  const notice = await h.publishNotice("item-1", DEADLINE_BODY);
  const digest = await h.extract(notice);
  const result = await h.apply(applyInput(digest, timetable), "req-a1");
  expectOk(result); expectNotStatus(result.value, "refused");
  assert.equal(result.value.changes.length, 1);
  assert.equal(result.value.changes[0]!.change, "created");
  const eventRef = result.value.changes[0]!.event;
  // Readback through the read action: the event opens its source span
  // and its exact class occurrence (Dec 7 2026 is a Monday session).
  const read = await h.read(eventRef, "req-r1");
  expectOk(read); expectNotStatus(read.value, "absent");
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
  expectOk(first); expectNotStatus(first.value, "refused");
  const second = await h.apply(applyInput(digest), "req-a2");
  expectOk(second); expectNotStatus(second.value, "refused");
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
  expectOk(first); expectNotStatus(first.value, "refused");
  const firstRef = first.value.changes[0]!.event;
  // The notice is edited: the deadline moves to Wednesday Dec 9.
  const v2 = await h.publishNotice("item-1", "과제 제출 마감은 12월 9일(수) 오후 11시 59분까지입니다.");
  const digest2 = await h.extract(v2);
  const second = await h.apply(applyInput(digest2), "req-a2");
  expectOk(second); expectNotStatus(second.value, "refused");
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
  expectOk(stale);
  assert.equal(stale.value.status, "refused");
  if (stale.value.status === "refused") assert.match(stale.value.reason, /not the current head/);
});

test("a candidate that disappears cancels its event, one that stops resolving falls back to proposed — history kept", async () => {
  const h = setup();
  const notice = await h.publishNotice("item-1", DEADLINE_BODY);
  const applied = await h.apply(applyInput(await h.extract(notice)), "req-a1");
  expectOk(applied); expectNotStatus(applied.value, "refused");
  const confirmedRef = applied.value.changes[0]!.event;
  // The edited notice carries no date expression at all any more.
  const v2 = await h.publishNotice("item-1", "강의 자료를 업로드했습니다. 질문은 게시판에 남겨 주세요.");
  const digest2 = await h.extract(v2);
  const cancelled = await h.apply(applyInput(digest2), "req-a2");
  expectOk(cancelled); expectNotStatus(cancelled.value, "refused");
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
  expectOk(again); expectNotStatus(again.value, "refused");
  assert.deepEqual(again.value.changes, []);

  // Second item: the date expression survives but stops resolving
  // (the stated weekday now contradicts the date): the confirmed event
  // steps back to a proposal on the same chain, awaiting the user.
  const other = await h.publishNotice("item-2", DEADLINE_BODY);
  const applied2 = await h.apply(applyInput(await h.extract(other)), "req-b1");
  expectOk(applied2); expectNotStatus(applied2.value, "refused");
  const otherV2 = await h.publishNotice("item-2", "과제 제출 마감은 12월 7일(화) 오후 11시 59분까지입니다.");
  const flipped = await h.apply(applyInput(await h.extract(otherV2)), "req-b2");
  expectOk(flipped); expectNotStatus(flipped.value, "refused");
  assert.equal(flipped.value.changes.length, 1);
  assert.equal(flipped.value.changes[0]!.change, "proposed");
  const flippedData = (await h.vault.readRevision(flipped.value.changes[0]!.event))?.data as CalendarEventData;
  assert.equal(flippedData.status, "proposed");
  assert.match(flippedData.reason ?? "", /unresolved/);
  assert.equal(flippedData.date, null);
  assert.equal(flippedData.supersedesRevision, applied2.value.changes[0]!.event.revisionId);
});

test("a conflicting date from another notice stays proposed and forces nothing", async () => {
  const h = setup();
  const first = await h.publishNotice("item-1", DEADLINE_BODY);
  const appliedFirst = await h.apply(applyInput(await h.extract(first)), "req-a1");
  expectOk(appliedFirst); expectNotStatus(appliedFirst.value, "refused");
  // A second notice for the same course names the same date and time.
  const second = await h.publishNotice("item-2", "중간 점검 제출도 12월 7일(월) 오후 11시 59분까지입니다.");
  const appliedSecond = await h.apply(applyInput(await h.extract(second)), "req-a2");
  expectOk(appliedSecond); expectNotStatus(appliedSecond.value, "refused");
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

// ---- U98: one time slot holds one confirmed event across the student's courses (F4-R9, F4-R10) ----
const OTHER_COURSE = "2099-1/SYN-202/02";

test("U98: the same notice cross-posted to a second course stays proposed, naming the first course's event", async () => {
  const h = setup();
  const first = await h.apply(applyInput(await h.extract(await h.publishNotice("exam-a", DEADLINE_BODY))), "req-u98-a");
  expectOk(first); expectNotStatus(first.value, "refused");
  const holderKey = first.value.changes[0]!.eventKey;
  const second = await h.apply(applyInput(await h.extract(await h.publishNotice("exam-b", DEADLINE_BODY, OTHER_COURSE))), "req-u98-b");
  expectOk(second); expectNotStatus(second.value, "refused");
  assert.equal(second.value.changes[0]!.change, "proposed");
  const crossPost = (await h.vault.readRevision(second.value.changes[0]!.event))?.data as CalendarEventData;
  assert.equal(crossPost.courseKey, OTHER_COURSE);
  assert.equal(crossPost.status, "proposed");
  assert.ok(crossPost.reason?.startsWith("conflicts with confirmed event " + holderKey + " "), crossPost.reason ?? "");
  const holder = (await h.vault.readRevision(first.value.changes[0]!.event))?.data as CalendarEventData;
  assert.equal(holder.status, "confirmed");
});

test("U98: two different items from two courses at the same date and time yield one confirmed event", async () => {
  const h = setup();
  const first = await h.apply(applyInput(await h.extract(await h.publishNotice("quiz-a", DEADLINE_BODY))), "req-u98-c");
  expectOk(first); expectNotStatus(first.value, "refused");
  const other = await h.apply(applyInput(await h.extract(await h.publishNotice("report-b",
    "보고서 제출은 12월 7일(월) 오후 11시 59분까지입니다.", OTHER_COURSE))), "req-u98-d");
  expectOk(other); expectNotStatus(other.value, "refused");
  const statuses = await Promise.all((await h.eventHeads()).map(async ref => ((await h.vault.readRevision(ref))?.data as CalendarEventData).status));
  assert.deepEqual(statuses.sort(), ["confirmed", "proposed"]);
});

test("U98: re-applying the holder's digest keeps it confirmed and the cross-post proposed — no flip", async () => {
  const h = setup();
  const notice = await h.publishNotice("exam-a", DEADLINE_BODY);
  const digest = await h.extract(notice);
  expectOk(await h.apply(applyInput(digest), "req-u98-e"));
  expectOk(await h.apply(applyInput(await h.extract(await h.publishNotice("exam-b", DEADLINE_BODY, OTHER_COURSE))), "req-u98-f"));
  const again = await h.apply(applyInput(digest), "req-u98-g");
  expectOk(again); expectNotStatus(again.value, "refused");
  assert.equal(again.value.changes[0]!.change, "unchanged");
  const byCourse = new Map<string, string>();
  for (const ref of await h.eventHeads()) {
    const data = (await h.vault.readRevision(ref))?.data as CalendarEventData;
    byCourse.set(data.courseKey, data.status);
  }
  assert.deepEqual(Object.fromEntries(byCourse), { [COURSE]: "confirmed", [OTHER_COURSE]: "proposed" });
});

// (a)–(c): the slot rule and the student's own decisions (U82's decidedEvent). A conflict proposal names its date and
// time, so the student can confirm it (내가 확정) or dismiss it.
const THIRD_COURSE = "2099-1/SYN-303/03";
const NO_DATE_BODY = "공지 내용을 정정합니다.";
async function decidedSetup() {
  const h = setup();
  const decisions = new CalendarDecisionStore({ vault: h.vault, now: () => NOW, release: "test" });
  const applyItem = async (itemId: string, body: string, course = COURSE, requestId = "req-" + itemId) => {
    const digest = await h.extract(await h.publishNotice(itemId, body, course));
    const out = await h.apply(applyInput(digest), requestId);
    expectOk(out); expectNotStatus(out.value, "refused");
    return { digest, change: out.value.changes[0] };
  };
  const decide = async (event: ArtifactRef, decision: "confirm" | "dismiss") => {
    const decisionBase = (await h.vault.readHeadEntry("tenant-a", "calendar-decisions/" + event.artifactId))?.artifact.revisionId ?? null;
    const out = await decisions.decide({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", event, decision, decisionBase });
    assert.equal(out.status, "decided", JSON.stringify(out));
  };
  const head = async (eventKey: string) => {
    for (const ref of await h.eventHeads()) {
      const data = (await h.vault.readRevision(ref))?.data as CalendarEventData;
      if (data.eventKey === eventKey) return { ref, data, decision: (await decisions.heads("tenant-a", [ref]))[0]! };
    }
    throw new Error("no event " + eventKey);
  };
  return { ...h, applyItem, decide, head };
}

test("U98 (a): a date the student confirmed holds its slot, is never demoted, and a newcomer from another course stays proposed", async () => {
  const h = await decidedSetup();
  const holder = await h.applyItem("exam-x", DEADLINE_BODY);
  const mine = await h.applyItem("exam-a", DEADLINE_BODY, OTHER_COURSE);
  assert.equal(mine.change!.change, "proposed");
  await h.decide(mine.change!.event, "confirm"); // 내가 확정
  // The school withdraws the original holder: only the student's own decision now holds the slot.
  await h.applyItem("exam-x", NO_DATE_BODY, COURSE, "req-exam-x-edit");
  assert.notEqual((await h.head(holder.change!.eventKey)).data.status, "confirmed");
  const newcomer = await h.applyItem("exam-n", DEADLINE_BODY, THIRD_COURSE);
  assert.equal(newcomer.change!.change, "proposed");
  const proposed = (await h.vault.readRevision(newcomer.change!.event))?.data as CalendarEventData;
  assert.ok(proposed.reason?.startsWith("conflicts with confirmed event " + mine.change!.eventKey + " "), proposed.reason ?? "");
  // Re-applying the student's digest would now compute another slot reason; the decided event keeps its revision.
  const again = await h.apply(applyInput(mine.digest), "req-exam-a-again");
  expectOk(again); expectNotStatus(again.value, "refused");
  assert.equal(again.value.changes[0]!.change, "unchanged");
  const after = await h.head(mine.change!.eventKey);
  assert.deepEqual([after.ref.revisionId, after.decision.decision?.decision, after.decision.decisionStale],
    [mine.change!.event.revisionId, "confirmed", false], "not republished, so the decision is not left stale");
});

test("U98 (b): two dates the student confirmed in one slot both stay confirmed — the student's explicit choice", async () => {
  const h = await decidedSetup();
  await h.applyItem("exam-x", DEADLINE_BODY);
  const a = await h.applyItem("exam-a", DEADLINE_BODY, OTHER_COURSE);
  const b = await h.applyItem("exam-b", DEADLINE_BODY, THIRD_COURSE);
  await h.decide(a.change!.event, "confirm");
  await h.decide(b.change!.event, "confirm");
  await h.applyItem("exam-x", NO_DATE_BODY, COURSE, "req-exam-x-edit");
  for (const [item, requestId] of [[a, "req-a-again"], [b, "req-b-again"]] as const) {
    const again = await h.apply(applyInput(item.digest), requestId);
    expectOk(again); expectNotStatus(again.value, "refused");
    assert.equal(again.value.changes[0]!.change, "unchanged");
    const now = await h.head(item.change!.eventKey);
    assert.deepEqual([now.ref.revisionId, now.decision.decision?.decision, now.decision.decisionStale],
      [item.change!.event.revisionId, "confirmed", false]);
  }
});

test("U98 (c): when the holder is withdrawn, the next apply of the proposed cross-post promotes it to confirmed", async () => {
  const h = await decidedSetup();
  const holder = await h.applyItem("exam-x", DEADLINE_BODY);
  const crossPost = await h.applyItem("exam-b", DEADLINE_BODY, OTHER_COURSE);
  assert.equal(crossPost.change!.change, "proposed");
  await h.applyItem("exam-x", NO_DATE_BODY, COURSE, "req-exam-x-edit");
  assert.notEqual((await h.head(holder.change!.eventKey)).data.status, "confirmed");
  const promoted = await h.apply(applyInput(crossPost.digest), "req-exam-b-again");
  expectOk(promoted); expectNotStatus(promoted.value, "refused");
  assert.equal(promoted.value.changes[0]!.change, "updated");
  const data = (await h.vault.readRevision(promoted.value.changes[0]!.event))?.data as CalendarEventData;
  assert.deepEqual([data.status, data.reason], ["confirmed", null]);
});

test("U98 (c): a dismissed proposal holds no slot, so once the holder is withdrawn a newcomer confirms", async () => {
  const h = await decidedSetup();
  await h.applyItem("exam-x", DEADLINE_BODY);
  const set = await h.applyItem("exam-a", DEADLINE_BODY, OTHER_COURSE);
  await h.decide(set.change!.event, "dismiss");
  await h.applyItem("exam-x", NO_DATE_BODY, COURSE, "req-exam-x-edit");
  const newcomer = await h.applyItem("exam-n", DEADLINE_BODY, THIRD_COURSE);
  assert.equal(newcomer.change!.change, "created");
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

// ---- Flags, periods, and nothing dropped (the agent proposes, the user confirms) ----

test("a plain single date confirms on its own date, with no period start", async () => {
  const h = setup();
  const { events } = await h.applyBody("item-1", DEADLINE_BODY);
  assert.equal(events.length, 1);
  const { detail, change } = events[0]!;
  assert.equal(change, "created");
  assert.equal(detail.status, "confirmed");
  assert.deepEqual([detail.date, detail.time, detail.periodStart], ["2026-12-07", "23:59", null]);
});

test("a period puts the deadline event on its END date, with the end's time, and keeps the start", async () => {
  const h = setup();
  const timetable = await h.publishTimetable();
  for (const [itemId, body] of [
    ["item-1", "제출 기간: 11월 30일(월) ~ 12월 7일(월) 23:59까지"],
    ["item-2", "보고서 접수 11/30~12/7 23:59"]] as const) {
    const { events } = await h.applyBody(itemId, body, timetable);
    assert.equal(events.length, 1, body);
    const { detail } = events[0]!;
    assert.equal(detail.status, itemId === "item-1" ? "confirmed" : "proposed", body);
    assert.match(detail.reason ?? "confirmed", itemId === "item-1" ? /^confirmed$/ : /conflicts with confirmed event .*item-1#0/, body);
    assert.deepEqual([detail.date, detail.time, detail.periodStart], ["2026-12-07", "23:59", "2026-11-30"], body);
    // The linked class occurrence is the deadline's day, not the start's.
    assert.equal(detail.occurrence?.date, "2026-12-07", body);
    // The candidate itself is carried verbatim: start in date, end in endDate.
    assert.deepEqual([detail.candidate.date, detail.candidate.endDate], ["2026-11-30", "2026-12-07"], body);
  }
  // (The second notice names the first one's deadline slot: the
  // conflict is found on the END date, so it stays proposed — F4-R9.)
  assert.equal((await h.eventHeads()).length, 2);
});

test("a flagged candidate needs confirmation: proposed with the flag named, never confirmed", async () => {
  const h = setup();
  const midnight = await h.applyBody("item-1", "과제는 12월 3일 자정까지 제출하세요.");
  assert.equal(midnight.events.length, 1);
  const m = midnight.events[0]!;
  assert.equal(m.change, "proposed");
  assert.equal(m.detail.status, "proposed");
  assert.deepEqual(m.detail.candidate.flags, ["midnight-day-ambiguous"]);
  assert.match(m.detail.reason ?? "", /midnight-day-ambiguous/);
  // The earlier reading is offered as the proposal's placement, not decided.
  assert.deepEqual([m.detail.date, m.detail.time], ["2026-12-03", "00:00"]);

  const bareHour = await h.applyBody("item-2", "시험은 12월 3일 2시에 봅니다.");
  assert.equal(bareHour.events.length, 1);
  const t = bareHour.events[0]!;
  assert.equal(t.detail.status, "proposed");
  assert.deepEqual(t.detail.candidate.flags, ["time-unresolved"]);
  assert.match(t.detail.reason ?? "", /time-unresolved/);
  assert.deepEqual([t.detail.date, t.detail.time], ["2026-12-03", null]);

  // A flagged proposal holds no slot: a later plain notice at the same
  // course, date, and time confirms instead of conflicting with it.
  const plain = await h.applyBody("item-3", "퀴즈 마감은 12월 3일 00:00입니다.");
  assert.deepEqual(plain.events.map(e => e.detail.status), ["confirmed"]);
});

test("an unresolved candidate needs confirmation: a proposal with its reason and no placement", async () => {
  const h = setup();
  const { events, candidates } = await h.applyBody("item-1", "자세한 일정은 다음 시간에 안내하겠습니다.");
  assert.equal(candidates.length, 1);
  assert.equal(events.length, 1);
  const { detail, change } = events[0]!;
  assert.equal(change, "proposed");
  assert.equal(detail.status, "proposed");
  assert.match(detail.reason ?? "", /unresolved/);
  assert.match(detail.reason ?? "", /no calendar anchor/);
  assert.deepEqual([detail.date, detail.time, detail.periodStart, detail.occurrence], [null, null, null, null]);
});

test("nothing is dropped: every candidate has exactly one outcome, each opening its exact source span", async () => {
  const h = setup();
  const body = "과제 1 마감은 12월 7일(월) 오후 11시 59분입니다. 과제 2는 12월 3일 자정까지, "
    + "발표 신청은 11월 30일(월) ~ 12월 4일(금) 18:00까지입니다. 시험은 12월 9일 2시에 보고, 범위는 다음 시간에 안내합니다.";
  const { notice, candidates, events, output } = await h.applyBody("item-1", body);
  assert.equal(candidates.length, 5);
  assert.deepEqual(output.changes.map(c => c.candidateIndex), [0, 1, 2, 3, 4]);
  assert.deepEqual(events.map(e => e.detail.status),
    ["confirmed", "proposed", "confirmed", "proposed", "proposed"]);
  for (const [index, { detail, evidenceRefs }] of events.entries()) {
    assert.deepEqual(detail.candidate, candidates[index]);
    assert.equal(body.slice(detail.candidate.span.start, detail.candidate.span.end), detail.candidate.text);
    assert.deepEqual(detail.source, notice);
    assert.deepEqual(evidenceRefs, [{ ...notice,
      anchor: { kind: "span", start: detail.candidate.span.start, end: detail.candidate.span.end } }]);
    assert.equal(detail.reason === null, detail.status === "confirmed", `candidate ${index}`);
  }
  // Re-applying changes nothing: proposals are as idempotent as confirmations.
  const again = await h.apply(applyInput(events[0]!.detail.digest), "req-again");
  expectOk(again); expectNotStatus(again.value, "refused");
  assert.deepEqual(again.value.changes.map(c => c.change), Array(5).fill("unchanged"));
  assert.equal((await h.eventHeads()).length, 5);
});

test("two students in one tenant can hold the same calendar slot without seeing each other's events", async () => {
  const h = setup();
  const a = await h.applyBody("one", DEADLINE_BODY);
  const peer = { ...AUTH, userId: "user-b" };
  const digest = await h.extract(await h.publishNotice("two", DEADLINE_BODY));
  const b = await h.apply({ ...applyInput(digest), userId: peer.userId }, "peer-apply", peer);
  expectOk(b); expectNotStatus(b.value, "refused");
  assert.equal(b.value.changes[0]?.change, "created");
  const store = new CalendarStore({ vault: h.vault, now: () => NOW, release: "test" });
  const first = await store.list({ tenantId: AUTH.tenantId, userId: AUTH.userId });
  assert.deepEqual(first.events.map(event => event.itemId), ["one"]);
  assert.equal(first.cursor, null);
  assert.equal((await store.read({ tenantId: peer.tenantId, userId: peer.userId, event: a.output.changes[0]!.event })).status, "absent");
});

test("owner event listing pages its own committed heads without crossing a tenant peer", async () => {
  const h = setup();
  for (let i = 0; i < 5; i++) await h.applyBody("paged-" + i, DEADLINE_BODY);
  const store = new CalendarStore({ vault: h.vault, now: () => NOW, release: "test" });
  const owner = { tenantId: AUTH.tenantId, userId: AUTH.userId };
  const page = await store.list(owner);
  assert.equal(page.events.length, 4);
  assert.ok(page.cursor);
  const last = await store.list({ ...owner, cursor: page.cursor });
  assert.equal(last.cursor, null);
  assert.equal(new Set([...page.events, ...last.events].map(e => e.itemId)).size, 5);
  assert.deepEqual((await store.list({ ...owner, userId: "peer", cursor: page.cursor })).events, []);
});
