import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.js";

function pcmWave(seconds: number) {
  const wav = new Uint8Array(44 + Math.round(seconds * 8000) * 2), v = new DataView(wav.buffer);
  for (const [at, tag] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const) wav.set(new TextEncoder().encode(tag), at);
  v.setUint32(4, wav.length - 8, true); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); v.setUint32(40, wav.length - 44, true);
  wav[44] = 17; if (seconds > 28) wav[44 + 28 * 16000] = 29;
  return wav;
}

async function setup(t: test.TestContext, seconds = 32) {
  const f = await studentRecordingSpeechFixture(); t.after(f.close);
  const headers = { origin: f.origin, cookie: "__Host-lms-session=" + f.token };
  const path = f.origin + "/api/student/recordings";
  const upload = await gateway.fetch(new Request(path, { method: "POST", headers: { ...headers, "content-type": "audio/wav" }, body: pcmWave(seconds) }), f.env);
  assert.equal(upload.status, 200);
  const pin = await upload.json();
  const send = (input = pin, signal?: AbortSignal) => gateway.fetch(new Request(path + "/transcribe", { method: "POST", signal,
    headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(input) }), f.env);
  const ready = async () => (await gateway.fetch(new Request(path + "/status", { headers: { cookie: headers.cookie, "sec-fetch-site": "same-origin" } }), f.env)).json();
  return { ...f, pin, send, ready };
}

test("gateway uses the verified student's selected speech route for each committed WAV window", async t => {
  const f = await setup(t);
  assert.deepEqual(await f.ready(), { available: false });
  assert.equal((await f.send()).status, 503);
  f.grant();
  assert.deepEqual(await f.ready(), { available: true, tenantId: f.tenantId });
  assert.equal((await f.send({ ...f.pin, recording: { ...f.pin.recording, tenantId: "app:" + "b".repeat(32) } })).status, 404);
  assert.equal((await f.send({ ...f.pin, totalSeconds: 1 })).status, 400);
  assert.deepEqual(f.calls, []);
  const response = await f.send();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.recording, f.pin.recording);
  assert.deepEqual(result.fragments.map((row: { recording: unknown }) => row.recording), [f.pin.recording, f.pin.recording]);
  assert.deepEqual(await (await f.send()).json(), result);
  assert.deepEqual(f.calls, [{ format: "wav", byteSize: 44 + 30 * 16000, firstSampleByte: 17 },
    { format: "wav", byteSize: 44 + 4 * 16000, firstSampleByte: 29 }]);
  const rows = f.db.sql.rows("SELECT route,status,accounted_usd FROM paid_receipts");
  assert.deepEqual(rows.map(row => ({ ...row })), Array(2).fill({ route: "lecture-stt", status: "settled", accounted_usd: 0.000001 }));
  f.revoke();
  assert.equal((await f.send()).status, 401);
});

test("resume after a grant withdrawal reuses the already paid window", async t => {
  const f = await setup(t); f.grant();
  f.onProvider(() => { if (f.calls.length === 1) f.db.sql.run("DELETE FROM domain_paid_grant"); });
  assert.equal((await f.send()).status, 503);
  assert.equal(f.calls.length, 1);
  f.grant();
  assert.equal((await f.send()).status, 200);
  assert.deepEqual(f.calls.map(c => c.firstSampleByte), [17, 29]);
});

test("an overrun keeps the paid fragment and stops before the next window", async t => {
  const f = await setup(t); f.grant(); f.charge(0.01);
  assert.equal((await f.send()).status, 503);
  assert.equal((await f.send()).status, 503);
  assert.deepEqual(f.calls.map(c => c.firstSampleByte), [17]);
});

test("an uncertain settlement does not repeat either window on retry", async t => {
  const f = await setup(t); f.grant(); f.charge(0);
  assert.equal((await f.send()).status, 503);
  assert.equal((await f.send()).status, 503);
  assert.deepEqual(f.calls.map(c => c.firstSampleByte), [17]);
});

test("U79: a refused key is marked and never sent again; a replaced key transcribes the recording", async t => {
  const f = await setup(t); f.grant(); f.reject(true);
  assert.equal((await f.send()).status, 503);
  assert.equal(f.calls.length, 1, "the refused key was tried once");
  assert.deepEqual(await f.ready(), { available: false }, "the refused key no longer counts as a speech route");
  assert.equal((await f.send()).status, 503);
  assert.equal(f.calls.length, 1, "and is not sent again");
  f.reject(false); f.grant(f.replaceKey());
  assert.deepEqual(await f.ready(), { available: true, tenantId: f.tenantId });
  assert.equal((await f.send()).status, 200);
  assert.deepEqual(f.calls.map(c => c.firstSampleByte), [17, 17, 29], "the refused window is sent once more, with the new key");
  assert.equal((await f.send()).status, 200);
  assert.equal(f.calls.length, 3, "a re-run under the same key stays idempotent: nothing is sent again");
});

test("U79: a session that ends just before dispatch is not taken for a refused key", async t => {
  const f = await setup(t); f.grant();
  f.onAudio(() => f.revoke());
  assert.notEqual((await f.send()).status, 200);
  assert.deepEqual(f.calls, [], "nothing reached the provider");
  assert.equal(f.connectionStatus(), "active", "the student's key is not marked refused");
});

test("U79: a refusal racing a key replacement does not mark the newly saved key", async t => {
  const f = await setup(t); f.grant(); f.reject(true);
  f.onProvider(() => { if (f.calls.length === 1) f.replaceKey(); });
  assert.equal((await f.send()).status, 503);
  assert.equal(f.connectionStatus(), "active", "the refusal belongs to the old key, which is no longer the stored one");
});

test("U79: a replaced key never re-buys a window whose earlier outcome was uncertain", async t => {
  const f = await setup(t); f.grant(); f.charge(0);
  assert.equal((await f.send()).status, 503);
  f.charge(0.000001); f.grant(f.replaceKey());
  assert.equal((await f.send()).status, 503);
  assert.deepEqual(f.calls.map(c => c.firstSampleByte), [17], "the uncertain window is not sent with the new key");
});

test("a tail which cannot be bounded refuses the whole recording before the first paid send", async t => {
  const f = await setup(t, 30.2); f.grant();
  assert.equal((await f.send()).status, 422);
  assert.deepEqual(f.calls, []);
});

test("the upload expected tenant is checked before reading the selected audio", async t => {
  const f = await studentRecordingSpeechFixture(); t.after(f.close);
  const upload = (expected: string, body: Uint8Array<ArrayBuffer>) => gateway.fetch(
    new Request(f.origin + "/api/student/recordings", { method: "POST", body,
      headers: { origin: f.origin, cookie: "__Host-lms-session=" + f.token,
        "content-type": "audio/wav", "x-recording-expected-tenant": expected } }), f.env);
  assert.equal((await upload("app:" + "b".repeat(32), new Uint8Array())).status, 403);
  assert.equal((await upload("app:" + "b".repeat(32), pcmWave(1))).status, 403);
  assert.equal((await f.env.VAULT.list()).objects.length, 0);
  assert.equal((await upload(f.tenantId, pcmWave(1))).status, 200);
});

test("cancelling a paid window preserves its settled fragment without sending another window", async t => {
  const f = await setup(t); f.grant();
  const controller = new AbortController();
  f.onProvider(() => controller.abort());
  const cancelled = await f.send(f.pin, controller.signal);
  assert.notEqual(cancelled.status, 200);
  assert.deepEqual(await cancelled.json(), {});
  assert.deepEqual(f.calls.map(c => c.firstSampleByte), [17]);
  const resumed = await f.send();
  assert.equal(resumed.status, 200);
  assert.deepEqual((await resumed.json()).fragments.map((r: { text: string }) => r.text), ["synthetic fragment 1", "synthetic fragment 2"]);
  assert.deepEqual(f.calls.map(c => c.firstSampleByte), [17, 29]);
});
