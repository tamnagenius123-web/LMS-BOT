import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import gateway from "../workers/gateway/src/index.js";
import { wav } from "./offline-upload-fixture.js";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.js";

const term = "2026-2", courseKey = courseKeyOf(term, "CSE101", "01");

async function setup(t: test.TestContext) {
  const f = await studentRecordingSpeechFixture(); t.after(f.close);
  const vault = new VaultStore(r2ObjectStore(f.env.VAULT));
  await new TimetableStore(vault, { now: () => "2026-12-13T00:00:00.000Z", release: "test" }).sync({
    tenantId: f.tenantId, userId: f.tenantId, syncId: "sync-1", term, mappings: [],
    capture: { sourceLocator: "fixture:timetable", records: [{ courseCode: "CSE101", title: "자료구조", section: "01",
      meetings: [{ dayOfWeek: "mon", periodText: "3-4교시", room: "정보과학관 101" }] }] } });
  const cookie = "__Host-lms-session=" + f.token, path = f.origin + "/api/student/recordings";
  const upload = await gateway.fetch(new Request(path, { method: "POST",
    headers: { origin: f.origin, cookie, "content-type": "audio/wav" }, body: new Uint8Array(wav(11)) }), f.env);
  assert.equal(upload.status, 200);
  const { recording } = await upload.json();
  const attribute = (payload: unknown, headers: Record<string, string> = { origin: f.origin, cookie }) =>
    gateway.fetch(new Request(path + "/attribute", { method: "POST",
      headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(payload) }), f.env);
  const attributedHeads = async () => (await vault.listHeads(f.tenantId)).filter(ref => ref.artifactId.startsWith("offline-recording/"));
  return { ...f, recording, attribute, attributedHeads };
}

test("U40 route red: an upload without a course/meeting selection is refused and nothing is attributed", async t => {
  const f = await setup(t);
  const response = await f.attribute({ recording: f.recording, selection: null });
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { reason: "selection_required" });
  const off = await f.attribute({ recording: f.recording, selection: { courseKey, date: "2026-12-15" } });
  assert.equal(off.status, 422);
  assert.deepEqual(await off.json(), { reason: "occurrence_not_in_timetable" });
  assert.deepEqual(await f.attributedHeads(), []);
});

test("U40 route green: a selected meeting attributes the upload once; a replay adds nothing", async t => {
  const f = await setup(t), selection = { courseKey, date: "2026-12-14" };
  const first = await f.attribute({ recording: f.recording, selection });
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.deepEqual(body.recording, f.recording);
  assert.equal(body.replayed, false);
  assert.deepEqual(body.occurrence, { courseKey, date: "2026-12-14", dayOfWeek: "mon",
    meetings: [{ periodText: "3-4교시", room: "정보과학관 101" }] });
  const replay = await (await f.attribute({ recording: f.recording, selection })).json();
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.attributed, body.attributed);
  const moved = await f.attribute({ recording: f.recording, selection: { courseKey, date: "2026-12-21" } });
  assert.equal(moved.status, 409);
  assert.deepEqual(await moved.json(), { reason: "attribution_conflict" });
  assert.deepEqual(await f.attributedHeads(), [body.attributed]);
});

test("U40 route: cross-site, signed-out and foreign-recording requests are refused", async t => {
  const f = await setup(t), selection = { courseKey, date: "2026-12-14" };
  assert.equal((await f.attribute({ recording: f.recording, selection }, { origin: "https://evil.invalid", cookie: "__Host-lms-session=" + f.token })).status, 403);
  assert.equal((await f.attribute({ recording: f.recording, selection }, { origin: f.origin })).status, 401);
  assert.equal((await f.attribute({ recording: { ...f.recording, tenantId: "app:" + "b".repeat(32) }, selection })).status, 404);
  assert.equal((await f.attribute({ recording: f.recording, selection, extra: 1 })).status, 400);
  assert.deepEqual(await f.attributedHeads(), []);
});
