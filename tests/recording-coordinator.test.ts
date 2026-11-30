import assert from "node:assert/strict";
import test from "node:test";
import {
  createRecordingCoordinator, type CommittedRecording, type RecordingPorts, type RecordingStatus,
} from "../apps/web/src/voice/recording-coordinator.js";

type Result = Awaited<ReturnType<RecordingPorts["transcribe"]>>;
const batch = (id = "one"): CommittedRecording => ({
  recording: { tenantId: "tenant-a", artifactId: `recording/${id}`, revisionId: "r1" }, totalSeconds: 30,
});
const result = (input: CommittedRecording, text = "합성 전사"): Result => ({
  recording: { ...input.recording }, fragments: [{ index: 0, text, recording: { ...input.recording },
    transcript: { ...input.recording, artifactId: `${input.recording.artifactId}/transcript` } }],
});
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function fixture() {
  const captures: Array<{ emit: (input: CommittedRecording) => void; error: (error: unknown) => void; releases: number }> = [];
  const sent: CommittedRecording[] = [], pending: ReturnType<typeof deferred<Result>>[] = [];
  const statuses: RecordingStatus[] = [], text: string[] = [];
  const ports: RecordingPorts = { tenantId: "tenant-a", capture: {
    start(emit, error) {
      const capture = { emit, error, releases: 0 };
      captures.push(capture);
      return () => { capture.releases++; capture.emit(batch("release-callback")); };
    },
  }, transcribe(input) {
    sent.push(input);
    const reply = deferred<Result>(); pending.push(reply); return reply.promise;
  } };
  const coordinator = createRecordingCoordinator(ports, status => statuses.push(status));
  const start = () => {
    const before = captures.length;
    const stop = coordinator.start(value => text.push(value));
    assert.equal(captures.length, before + 1, "start acquires exactly one capture");
    return stop;
  };
  return { coordinator, captures, sent, pending, statuses, text, start };
}

test("capture remains inert until start, and committed batches are transcribed serially", async () => {
  const f = fixture();
  assert.equal(f.captures.length, 0);
  assert.deepEqual(f.statuses, []);
  const stop = f.start();
  f.captures[0]!.emit(batch()); f.captures[0]!.emit(batch("two"));
  await flush();
  assert.equal(f.sent.length, 1);
  assert.equal(f.statuses.at(-1), "transcribing");
  f.pending[0]!.resolve(result(batch(), "first")); await flush();
  assert.deepEqual(f.text, ["first"]);
  assert.equal(f.sent.length, 2);
  f.pending[1]!.resolve(result(batch("two"), "second")); await flush();
  assert.deepEqual(f.text, ["first", "second"]);
  assert.equal(f.statuses.at(-1), "recording");
  stop(); stop();
  assert.equal(f.captures[0]!.releases, 1);
  assert.equal(f.statuses.at(-1), "released");
});

test("release drops queued batches and late results, while resume waits for the in-flight request", async () => {
  const f = fixture(), stop = f.start();
  f.captures[0]!.emit(batch()); f.captures[0]!.emit(batch("dropped")); await flush();
  stop();
  f.start(); f.captures[1]!.emit(batch("resumed"));
  f.captures[0]!.emit(batch("obsolete")); stop();
  await flush();
  assert.equal(f.sent.length, 1);
  assert.equal(f.captures[1]!.releases, 0);
  f.pending[0]!.resolve(result(batch(), "late")); await flush();
  assert.deepEqual(f.text, []);
  assert.deepEqual(f.sent.map(input => input.recording.artifactId), ["recording/one", "recording/resumed"]);
  f.pending[1]!.resolve(result(batch("resumed"), "current")); await flush();
  assert.deepEqual(f.text, ["current"]);
});

test("the queued recording is snapshotted and a revision is dispatched at most once", async () => {
  const f = fixture(), stop = f.start(), input = batch();
  f.captures[0]!.emit(input); f.captures[0]!.emit(batch());
  input.recording.revisionId = "mutated"; input.totalSeconds = 90;
  await flush();
  assert.deepEqual(f.sent, [batch()]);
  f.pending[0]!.resolve(result(batch())); await flush();
  stop(); f.start(); f.captures[1]!.emit(batch()); await flush();
  assert.equal(f.sent.length, 1);
});

test("a repeated revision with changed duration fails without a second dispatch", async () => {
  const f = fixture(); f.start(); f.captures[0]!.emit(batch()); await flush();
  f.captures[0]!.emit({ ...batch(), totalSeconds: 31 }); await flush();
  assert.equal(f.sent.length, 1);
  assert.equal(f.statuses.at(-1), "failed");
  assert.equal(f.captures[0]!.releases, 1);
  f.pending[0]!.resolve(result(batch())); await flush();
  assert.deepEqual(f.text, []);
});

for (const [label, input] of [
  ["foreign tenant", { ...batch(), recording: { ...batch().recording, tenantId: "tenant-b" } }],
  ["empty revision", { ...batch(), recording: { ...batch().recording, revisionId: "" } }],
  ["invalid duration", { ...batch(), totalSeconds: Number.NaN }],
] as const) test(`${label} is refused before transcription`, async () => {
  const f = fixture(); f.start(); f.captures[0]!.emit(input); await flush();
  assert.equal(f.sent.length, 0);
  assert.equal(f.statuses.at(-1), "failed");
  assert.equal(f.captures[0]!.releases, 1);
});

for (const [label, corrupt] of [
  ["wrong recording revision", (reply: Result) => { reply.recording.revisionId = "other"; }],
  ["foreign fragment recording", (reply: Result) => { reply.fragments[0]!.recording.tenantId = "tenant-b"; }],
  ["foreign transcript", (reply: Result) => { reply.fragments[0]!.transcript.tenantId = "tenant-b"; }],
  ["recording used as transcript", (reply: Result) => { reply.fragments[0]!.transcript = { ...reply.recording }; }],
  ["missing fragments", (reply: Result) => { reply.fragments = []; }],
] as const) test(`${label} cannot reach the transcript display`, async () => {
  const f = fixture(); f.start(); f.captures[0]!.emit(batch()); await flush();
  const reply = result(batch()); corrupt(reply); f.pending[0]!.resolve(reply); await flush();
  assert.deepEqual(f.text, []);
  assert.equal(f.statuses.at(-1), "failed");
  assert.equal(f.captures[0]!.releases, 1);
});

test("a transport rejection releases local capture and preserves failure without claiming cancellation", async () => {
  const f = fixture(), stop = f.start();
  f.captures[0]!.emit(batch()); f.captures[0]!.emit(batch("queued")); await flush();
  f.pending[0]!.reject(new Error("synthetic unavailable")); await flush();
  stop();
  assert.equal(f.statuses.at(-1), "failed");
  assert.equal(f.captures[0]!.releases, 1);
  assert.equal(f.sent.length, 1);
  assert.deepEqual(f.text, []);
  f.start(); f.captures[1]!.emit(batch("retry-new-revision")); await flush();
  assert.equal(f.sent.length, 2);
});

test("a truncated rolling result is refused instead of displaying a completed batch", async () => {
  const f = fixture(), input = { ...batch(), totalSeconds: 70 };
  f.start(); f.captures[0]!.emit(input); await flush();
  f.pending[0]!.resolve(result(input)); await flush();
  assert.deepEqual(f.text, []);
  assert.equal(f.statuses.at(-1), "failed");
  assert.equal(f.captures[0]!.releases, 1);
});

test("a malformed later fragment prevents even earlier valid text from displaying", async () => {
  const f = fixture(), input = { ...batch(), totalSeconds: 58 };
  f.start(); f.captures[0]!.emit(input); await flush();
  const reply = result(input);
  reply.fragments.push({ index: 1, text: "foreign fragment",
    recording: { ...input.recording, tenantId: "tenant-b" },
    transcript: { ...input.recording, artifactId: "recording/one/transcript-2" },
  });
  f.pending[0]!.resolve(reply); await flush();
  assert.deepEqual(f.text, []);
  assert.equal(f.statuses.at(-1), "failed");
});

test("synchronous capture errors release the late-returned handle once, even on failed-status disposal", () => {
  let releases = 0;
  const statuses: RecordingStatus[] = [];
  const coordinator = createRecordingCoordinator({ tenantId: "tenant-a", capture: {
    start(emit, error) { error(new Error("synthetic capture")); return () => { releases++; emit(batch()); }; },
  }, async transcribe() { assert.fail("failed capture cannot transcribe"); } }, status => {
    statuses.push(status);
    if (status === "failed") coordinator.dispose();
  });
  const stop = coordinator.start(() => assert.fail("no text"));
  stop(); coordinator.dispose();
  assert.equal(releases, 1);
  assert.equal(statuses.at(-1), "failed");
});

test("a thrown capture start is reported and a new attempt can start", () => {
  let starts = 0, releases = 0;
  const statuses: RecordingStatus[] = [];
  const coordinator = createRecordingCoordinator({ tenantId: "tenant-a", capture: {
    start() { if (++starts === 1) throw new Error("synthetic start"); return () => { releases++; }; },
  }, async transcribe() { assert.fail("no committed recording"); } }, status => statuses.push(status));
  assert.throws(() => coordinator.start(() => {}), /synthetic start/);
  assert.equal(statuses.at(-1), "failed");
  const stop = coordinator.start(() => {}); stop();
  assert.equal(starts, 2); assert.equal(releases, 1);
});

test("an unconfirmed capture release permanently refuses another capture", () => {
  let releases = 0, starts = 0;
  const statuses: RecordingStatus[] = [];
  const coordinator = createRecordingCoordinator({ tenantId: "tenant-a", capture: {
    start() { starts++; return () => { releases++; throw new Error("release unconfirmed"); }; },
  }, async transcribe() { assert.fail("no committed recording"); } }, status => statuses.push(status));
  const stop = coordinator.start(() => {});
  assert.doesNotThrow(stop);
  assert.equal(statuses.at(-1), "cleanup-failed");
  assert.throws(() => coordinator.start(() => {}), /disposed/);
  stop(); coordinator.dispose();
  assert.equal(starts, 1); assert.equal(releases, 1);
  assert.equal(statuses.at(-1), "cleanup-failed");
});

test("a late-returned release failure after synchronous capture error also prevents restart", () => {
  let releases = 0;
  const statuses: RecordingStatus[] = [];
  const coordinator = createRecordingCoordinator({ tenantId: "tenant-a", capture: {
    start(_emit, error) {
      error(new Error("capture failed"));
      return () => { releases++; throw new Error("release unconfirmed"); };
    },
  }, async transcribe() { assert.fail("no committed recording"); } }, status => statuses.push(status));
  assert.doesNotThrow(() => coordinator.start(() => {}));
  assert.deepEqual(statuses, ["recording", "failed", "cleanup-failed"]);
  assert.throws(() => coordinator.start(() => {}), /disposed/);
  coordinator.dispose(); assert.equal(releases, 1);
});

test("disposal fences late callbacks and refuses reuse", async () => {
  const f = fixture(), stop = f.start();
  f.captures[0]!.emit(batch()); await flush();
  f.coordinator.dispose(); f.coordinator.dispose(); stop();
  f.captures[0]!.error(new Error("late")); f.captures[0]!.emit(batch("late"));
  f.pending[0]!.resolve(result(batch())); await flush();
  assert.equal(f.captures[0]!.releases, 1);
  assert.equal(f.sent.length, 1);
  assert.deepEqual(f.text, []);
  assert.throws(() => f.start(), /disposed/);
});
