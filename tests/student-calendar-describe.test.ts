import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { hashValue } from "../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { StudentCalendar } from "../workers/gateway/src/student-calendar.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U86: the calendar export names the course and the item. describe() reads the course's display name from the owner's
// overview and the item's title from the stored original the event came from; anything it cannot show truthfully is null.
const owner = { tenantId: "app:" + "a".repeat(32), userId: "app:" + "a".repeat(32) };
const courseKey = "2099-1/SYNTHETIC/01";

async function fixture(overview: unknown) {
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const data: RawItem = { tenantId: owner.tenantId, courseKey, kind: "assignment", itemId: "item-1", sourceId: "canvas",
    title: "  과제 3 제출  ", body: "12월 7일 09:00까지 제출", attachments: [], modifiedAt: "2099-01-01",
    sourceLocator: "fixture-private-location", bodyFetched: true };
  const item: Artifact<RawItem> = { tenantId: owner.tenantId, artifactId: "raw/item-1", revisionId: "r1", schemaVersion: "1",
    kind: "RawItem", courseKey, observedAt: "2099-01-01", state: "complete",
    producer: { pluginId: "lms-watch", version: "1", runId: "r1", release: "1" },
    provenance: { state: "original", sourceLocator: data.sourceLocator }, contentHash: await hashValue(data),
    inputRefs: [], evidenceRefs: [], data };
  await vault.putArtifact(item);
  await vault.commitHead(artifactRef(item), null);
  await new ObservedNotebookOriginals(objects, vault).observe(owner, item, async () => true);
  const calendar = new StudentCalendar(bucket, { fetch: async () => Response.json({}) },
    { readOverview: async () => overview }, async () => null);
  const event = (over: Partial<CalendarEventData> = {}) => ({ eventKey: courseKey + "#item-1#0", courseKey, itemId: "item-1",
    source: artifactRef(item), ...over }) as CalendarEventData;
  let authorized = 0;
  return { calendar, event, authorize: async () => { authorized++; }, authorized: () => authorized };
}
const ready = (courses: { id: string; name: string }[], who = owner) => ({ ...who, status: "ready", updatedAt: null,
  courses: courses.map(c => ({ ...c, schedule: null, room: null })) });

test("U86: describe names the course from the overview and the item from its stored original, after re-authorizing", async () => {
  const f = await fixture(ready([{ id: courseKey, name: "자료구조" }]));
  assert.deepEqual(await f.calendar.describe(owner, f.event(), f.authorize), { courseName: "자료구조", itemTitle: "과제 3 제출" });
  assert.equal(f.authorized(), 1);
});

test("U86: a course missing from the overview, another owner's overview or an unreadable one gives no course name", async () => {
  for (const overview of [ready([]), ready([{ id: courseKey, name: "자료구조" }], { tenantId: "app:" + "b".repeat(32), userId: "x" }),
    null, { status: "broken" }]) {
    const f = await fixture(overview);
    assert.deepEqual(await f.calendar.describe(owner, f.event(), f.authorize), { courseName: null, itemTitle: "과제 3 제출" });
  }
});

test("U86: an event whose original is another item, course or tenant gets no item title", async () => {
  const f = await fixture(ready([{ id: courseKey, name: "자료구조" }]));
  assert.equal((await f.calendar.describe(owner, f.event({ itemId: "item-2" }), f.authorize)).itemTitle, null);
  assert.equal((await f.calendar.describe(owner, f.event({ courseKey: "2099-1/OTHER/01" }), f.authorize)).itemTitle, null);
  const foreign = f.event(); foreign.source = { ...foreign.source, tenantId: "app:" + "b".repeat(32) };
  assert.equal((await f.calendar.describe(owner, foreign, f.authorize)).itemTitle, null);
});
