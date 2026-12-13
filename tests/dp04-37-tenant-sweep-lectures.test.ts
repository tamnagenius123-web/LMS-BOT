// DP04.37 check 1, slice 3d: lectures. The real gateway handler over the lectures fixture (tests/student-lectures-fixture.ts:
// synthetic lecture bundles, transcripts and highlight frames in an in-memory vault). A has five lectures (so the list
// pages); B is another app tenant enrolled in the same course. B aims A's sealed list cursor and A's transcript id and
// revision (a frame's address) at /api/student/lectures and must get the answer for an id that does not exist; A's lectures
// read the same afterwards.
import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./student-lectures-fixture.js";

test("DP04.37 (1) lectures: B aiming A's cursor and frame ids gets the missing-id answer; A's lectures are unchanged", async t => {
  const f = await fixture();
  for (const id of ["a", "b", "c", "d", "e"]) await f.seed(id);
  const A = f.owner, B = { tenantId: "app:" + "b".repeat(32), userId: "app:" + "b".repeat(32) };
  await f.enroll(["01"], "source01", B);
  const as = async (who: typeof A, query: Record<string, string> = {}) => {
    f.state.actor = who;
    const r = await f.send(query);
    return { status: r.status, type: r.headers.get("content-type"), body: Buffer.from(await r.arrayBuffer()).toString("base64") };
  };
  f.state.actor = A;
  const first = await (await f.send()).json() as { lectures: unknown[]; cursor: string };
  assert.ok(first.cursor, "A's list pages");
  const row = first.lectures[0] as { transcriptRef: { artifactId: string; revisionId: string } };
  // The list's cursor is sealed afresh on every call, so A's view compares the lectures, not the cursor.
  const lectures = async (who: typeof A, query: Record<string, string> = {}) => {
    f.state.actor = who; const r = await f.send(query); return { status: r.status, body: { ...await r.json(), cursor: undefined } };
  };
  const before = [await lectures(A), await lectures(A, { cursor: first.cursor })];
  assert.equal(before[0]!.status, 200);

  const same = async (label: string, withA: Record<string, string>, missing: Record<string, string>) => {
    const theirs = await as(B, withA), none = await as(B, missing);
    await t.test(`${label} (${theirs.status})`, () => assert.deepEqual(theirs, none, label));
  };
  const forged = Buffer.from(Buffer.from(first.cursor, "base64url").map((x, i) => i > 12 ? x ^ 1 : x)).toString("base64url");
  await same("list: A's sealed cursor", { cursor: first.cursor }, { cursor: forged });
  // A frame is addressed by the transcript the list returned and a candidate id. The fixture seeds no frame images, so
  // this aims A's real transcript id and revision at the lookup, against a transcript that does not exist.
  const frame = { frame: "candidate-1", transcript: row.transcriptRef.artifactId, revision: row.transcriptRef.revisionId };
  await same("frame: A's transcript id and revision", frame, { ...frame, transcript: row.transcriptRef.artifactId.replace(/[^/]+$/, "missing"), revision: "r-missing" });
  await t.test("A's lectures read the same afterwards", async () => assert.deepEqual([await lectures(A), await lectures(A, { cursor: first.cursor })], before));
});

// lecture-notice-comparison: a transcript pin names its tenant, and the route refuses any pin outside the caller's own
// tenant before it reads anything (student-lecture-comparison.ts, transcript.tenantId check). B aims a pin naming A's
// tenant and A's course transcript path, and a missing one; both get the same refusal.
test("DP04.37 (1) lecture-notice-comparison: a transcript pin in A's tenant gets B the missing-id answer", async t => {
  const { studentCollectionFixture } = await import("./student-collection-fixture.js");
  const f = studentCollectionFixture(); t.after(f.close);
  const a = await f.connect(), b = await f.connect();
  const aTenant = (await f.owner(a)).tenantId, courseId = "2099-1/SYN-101/01";
  const compare = async (transcript: object) => { const r = await f.request("/api/student/lecture-notice-comparison", b, { courseId, transcript });
    return { status: r.status, body: await r.text() }; };
  const theirs = await compare({ tenantId: aTenant, artifactId: `transcript/${courseId}/lecture-a`, revisionId: "r1" });
  const none = await compare({ tenantId: aTenant, artifactId: `transcript/${courseId}/missing`, revisionId: "r-missing" });
  await t.test(`A's transcript pin (${theirs.status})`, () => assert.deepEqual(theirs, none));
});

// Frame images (slice 3e): A's lecture gets a committed highlight set with one frame and its PNG under A's tenant, as the
// media-highlights stage writes them. A's frame is a real image for A; B, another tenant enrolled in the same course,
// aims A's candidate, transcript and revision at the frame route and must get the answer for a frame that does not exist.
test("DP04.37 (1) lecture frames: B aiming A's real frame gets the missing-frame answer; A still gets A's image", async t => {
  const { createHash } = await import("node:crypto");
  const f = await fixture();
  const seeded = await f.seed("a");
  const A = f.owner, B = { tenantId: "app:" + "b".repeat(32), userId: "app:" + "b".repeat(32) };
  await f.enroll(["01"], "source01", B);
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 7, 7]);
  const sha256 = createHash("sha256").update(png).digest("hex");
  const objectKey = `media-bytes/${encodeURIComponent(A.tenantId)}/${sha256}`;
  await f.objects.put(objectKey, png);
  const ref = (x: { tenantId: string; artifactId: string; revisionId: string }) => ({ tenantId: x.tenantId, artifactId: x.artifactId, revisionId: x.revisionId });
  const transcript = ref(seeded.transcript!), bundle = ref(seeded.bundle);
  const selectionKey = createHash("sha256").update("selection-a").digest("hex");
  await f.publish("HighlightSet", `highlight-set/${f.courseId}/a/${selectionKey}`, {
    itemId: "a", courseKey: f.courseId, contentId: (seeded.bundle.data as { contentId: string }).contentId, bundle, transcript, selectionKey,
    frames: [{ candidateId: "candidate-a1", playbackSeconds: 5, selectionReason: "합성 장면 선택 이유",
      transcriptRef: { ...transcript, anchor: { kind: "time", startSeconds: 0, endSeconds: 30 } }, objectKey, sha256, byteSize: png.length }],
  }, [transcript, bundle], { producer: { pluginId: "media-highlights", version: "1", runId: "fixture", release: "synthetic" } });
  const frame = async (who: typeof A, query: Record<string, string>) => {
    f.state.actor = who;
    const r = await f.send(query);
    return { status: r.status, type: r.headers.get("content-type"), body: Buffer.from(await r.arrayBuffer()).toString("base64") };
  };
  const aFrame = { frame: "candidate-a1", transcript: transcript.artifactId, revision: transcript.revisionId };
  const before = await frame(A, aFrame);
  assert.equal(before.type, "image/png", "A's frame is a real image for A: " + JSON.stringify(before).slice(0, 200));
  const theirs = await frame(B, aFrame), none = await frame(B, { ...aFrame, frame: "candidate-missing" });
  await t.test(`A's frame (${theirs.status})`, () => {
    assert.deepEqual(theirs, none);
    assert.notEqual(theirs.type, "image/png");
  });
  await t.test("A's frame is unchanged", async () => assert.deepEqual(await frame(A, aFrame), before));
});
