import assert from "node:assert/strict";
import test from "node:test";
import { collectionNamespace } from "../packages/vault/src/collection-store.js";
import { COLLECTION_TERM, studentCollectionFixture } from "./student-collection-fixture.js";
import { lecturePublisher, seedLectureChain } from "./student-lectures-fixture.js";

// U100: a lecture the school no longer lists, by the latest complete from-start scan of its course (U57's
// removedItemIds rule), is said to be taken down by the school. It stays readable: the stored original and its
// transcript are never deleted. A round that could not list the course proves nothing. Synthetic only.
const COURSE = COLLECTION_TERM + "/SYN-101/01", NOW = "2099-01-04T00:00:00Z";
async function setup(t: test.TestContext) {
  const videos = ["101"];
  const f = studentCollectionFixture({ videos }); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  assert.equal((await f.request("/api/student/collect", cookie, {})).status, 200);
  const raw = await f.vault.readHead(owner.tenantId, `${await collectionNamespace(owner)}/raw/synthetic-source-101/video-1`);
  assert.ok(raw);
  await seedLectureChain({ vault: f.vault, owner, publish: lecturePublisher(f.vault, owner, COURSE, NOW), now: NOW }, COURSE, "video-1", raw,
    { text: "합성 강의의 말" });
  const read = async () => {
    const response = await f.request("/api/student/lectures?" + new URLSearchParams({ courseId: COURSE }), cookie);
    assert.equal(response.status, 200);
    return (await response.json()).lectures as { status: string; segments: unknown[]; removed?: true }[];
  };
  const collect = async () => { f.reopen(); return (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result; };
  return { f, videos, read, collect };
}

test("a lecture the school no longer lists is marked removed and stays readable", async t => {
  const { videos, read, collect } = await setup(t);
  const [listed] = await read();
  assert.equal(listed!.status, "complete");
  assert.equal("removed" in listed!, false, "a listed lecture carries no removed flag");
  videos.splice(0);
  assert.equal((await collect()).status, "collected");
  const [gone] = await read();
  assert.equal(gone!.removed, true, "the complete scan no longer lists it");
  assert.equal(gone!.status, "complete"); assert.equal(gone!.segments.length, 1, "its stored transcript stays readable");
});

test("a round that could not list the course proves nothing about removal", async t => {
  const { f, videos, read, collect } = await setup(t);
  videos.splice(0);
  f.faults.set("synthetic-source-101", "unavailable");
  await collect();
  const [lecture] = await read();
  assert.equal("removed" in lecture!, false, "the last complete scan still lists the lecture");
});
