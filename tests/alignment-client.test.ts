import assert from "node:assert/strict";
import test from "node:test";
import { loadAlignmentReviews } from "../apps/web/src/live/alignment-client.js";
import { alignmentFixture } from "./alignment-review-fixture.js";

const tenantId = "app:" + "7".repeat(32);
const recording = { tenantId, artifactId: "recordings/o/" + "a".repeat(64), revisionId: "a".repeat(64) };
const transcript = { tenantId, artifactId: "transcript", revisionId: "t1" };
const occurrence = { courseKey: "2026-2/CSE101/01", date: "2026-12-14", dayOfWeek: "mon", meetings: [{ periodText: "3-4교시", room: "101" }] };

test("U48 client: follows cursors, validates each run and projects it to review data", async () => {
  const run = await alignmentFixture(tenantId, recording, transcript), seen: string[] = [];
  const pages: Record<string, unknown> = {
    "/api/student/recordings/alignment": { runs: [], cursor: "c1" },
    "/api/student/recordings/alignment?cursor=c1": { runs: [{ mapping: { ...recording, artifactId: "offline-mapping:x" },
      observedAt: "2026-12-14T00:00:00Z", run, attribution: occurrence }], cursor: null },
  };
  const send = (async (url: string) => { seen.push(url); return Response.json(pages[url]); }) as unknown as typeof fetch;
  const loaded = await loadAlignmentReviews(send, undefined, () => true);
  assert.deepEqual(seen, Object.keys(pages));
  assert.equal(loaded.state, "ready");
  if (loaded.state !== "ready") return;
  assert.deepEqual(loaded.runs[0]!.attribution, occurrence);
  assert.equal(loaded.runs[0]!.review.spans[1]!.speech, "push 연산음 원소를 맨 위에 넣는다");
});

test("U48 client: empty, offline, reauth and failure are distinct states and never show stale data", async () => {
  const reply = (status: number, body: unknown = {}) => (async () => Response.json(body, { status })) as unknown as typeof fetch;
  assert.deepEqual(await loadAlignmentReviews(reply(200, { runs: [], cursor: null }), undefined, () => true), { state: "empty" });
  let asked = false;
  assert.deepEqual(await loadAlignmentReviews((async () => { asked = true; return Response.json({}); }) as unknown as typeof fetch,
    undefined, () => false), { state: "offline" });
  assert.equal(asked, false);
  assert.deepEqual(await loadAlignmentReviews(reply(401), undefined, () => true), { state: "reauth_required" });
  assert.deepEqual(await loadAlignmentReviews(reply(403), undefined, () => true), { state: "reauth_required" });
  assert.deepEqual(await loadAlignmentReviews(reply(503), undefined, () => true), { state: "unavailable" });
  // A run that fails the contract check is not shown at all.
  assert.deepEqual(await loadAlignmentReviews(reply(200, { runs: [{ mapping: recording, observedAt: "x", run: { bad: 1 }, attribution: null }],
    cursor: null }), undefined, () => true), { state: "unavailable" });
});
