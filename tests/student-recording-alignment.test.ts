import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import gateway from "../workers/gateway/src/index.js";
import { alignmentFixture } from "./alignment-review-fixture.js";
import { wav } from "./offline-upload-fixture.js";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.js";

const courseKey = courseKeyOf("2026-2", "CSE101", "01");

async function setup(t: test.TestContext) {
  const f = await studentRecordingSpeechFixture(); t.after(f.close);
  const vault = new VaultStore(r2ObjectStore(f.env.VAULT)), now = () => "2026-12-14T00:00:00.000Z";
  await new TimetableStore(vault, { now, release: "test" }).sync({ tenantId: f.tenantId, userId: f.tenantId, syncId: "s", term: "2026-2",
    mappings: [], capture: { sourceLocator: "fixture:timetable", records: [{ courseCode: "CSE101", title: "자료구조", section: "01",
      meetings: [{ dayOfWeek: "mon", periodText: "3-4교시", room: "정보과학관 101" }] }] } });
  const cookie = "__Host-lms-session=" + f.token, base = f.origin + "/api/student/recordings";
  const upload = async (sample: number) => (await (await gateway.fetch(new Request(base, { method: "POST",
    headers: { origin: f.origin, cookie, "content-type": "audio/wav" }, body: new Uint8Array(wav(sample)) }), f.env)).json()).recording;
  const recording = await upload(21), other = await upload(22);
  assert.equal((await gateway.fetch(new Request(base + "/attribute", { method: "POST",
    headers: { origin: f.origin, cookie, "content-type": "application/json" },
    body: JSON.stringify({ recording, selection: { courseKey, date: "2026-12-14" } }) }), f.env)).status, 200);
  const publish = async (id: string, data: unknown) => (await publishRevision(vault, { schemaVersion: "1", tenantId: f.tenantId,
    artifactId: "offline-mapping:" + id, kind: "MappingResult", courseKey, provenance: { state: "derived", method: "bigram-containment/v1" },
    state: "complete", producer: { pluginId: "offline-mapping", version: "0.1.0", runId: "r", release: "test" },
    inputRefs: [], evidenceRefs: [], data }, now)).ref;
  const transcript = { tenantId: f.tenantId, artifactId: "transcript-1", revisionId: "t1" };
  const mine = await publish("a", await alignmentFixture(f.tenantId, recording, transcript));
  await publish("b", await alignmentFixture(f.tenantId, other, transcript));
  await publish("c", { malformed: true });
  const read = (query: string, headers: Record<string, string> = { cookie, "sec-fetch-site": "same-origin" }) =>
    gateway.fetch(new Request(base + "/alignment" + query, { headers }), f.env);
  // Follow cursors to the end, as the client does; a page may hold no runs of this recording.
  const readAll = async (hash: string) => {
    let cursor: string | null = null, attribution: unknown, pages = 0;
    const runs: { mapping: unknown; run: { recording: { recording: unknown }; results: { lecturerSpeech: string }[] } }[] = [];
    do {
      const response = await read("?recording=" + hash + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
      assert.equal(response.status, 200);
      const body = await response.json();
      attribution = body.attribution; runs.push(...body.runs); cursor = body.cursor; pages++;
    } while (cursor && pages < 10);
    assert.equal(cursor, null);
    return { attribution, runs };
  };
  return { ...f, recording, other, mine, read, readAll, cookie };
}

test("U48 route: the student reads back only their own recording's mapping runs, with its U40 attribution", async t => {
  const f = await setup(t);
  const body = await f.readAll(f.recording.revisionId);
  assert.deepEqual(body.attribution, { courseKey, date: "2026-12-14", dayOfWeek: "mon",
    meetings: [{ periodText: "3-4교시", room: "정보과학관 101" }] });
  assert.deepEqual(body.runs.map(r => r.mapping), [f.mine]);
  assert.deepEqual(body.runs[0]!.run.recording.recording, f.recording);
  assert.equal(body.runs[0]!.run.results[1]!.lecturerSpeech, "push 연산음 원소를 맨 위에 넣는다");
  // A recording with no U40 attribution reads back with attribution null, never a guessed one.
  const unattributed = await f.readAll(f.other.revisionId);
  assert.equal(unattributed.attribution, null);
  assert.equal(unattributed.runs.length, 1);
});

test("U48 route: malformed, cross-site and signed-out reads are refused", async t => {
  const f = await setup(t);
  assert.equal((await f.read("")).status, 400);
  assert.equal((await f.read("?recording=xyz")).status, 400);
  assert.equal((await f.read("?recording=" + f.recording.revisionId + "&extra=1")).status, 400);
  assert.equal((await f.read("?recording=" + f.recording.revisionId, { cookie: f.cookie, "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await f.read("?recording=" + f.recording.revisionId, { "sec-fetch-site": "same-origin" })).status, 401);
  f.revoke();
  assert.equal((await f.read("?recording=" + f.recording.revisionId)).status, 401);
});
