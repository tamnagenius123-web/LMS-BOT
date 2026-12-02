import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCaptureAcquisition,
  type CaptureStream,
} from "../apps/web/src/voice/acquire-capture.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;

  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });

  return { promise, resolve, reject };
}

function fixtureStream() {
  const counts = [0, 0];

  const stream: CaptureStream = {
    getTracks: () => tracks,
  };

  const tracks = counts.map((_, i) => ({
    stop() {
      counts[i]!++;
    },
  }));

  return { stream, counts };
}

function callbacks() {
  const ready: CaptureStream[] = [];
  const failures: unknown[] = [];

  return {
    ready,
    failures,
    onReady: (stream: CaptureStream) => ready.push(stream),
    onFailure: (error: unknown) => failures.push(error),
  };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

test("acquisition occurs only on explicit start", () => {
  let calls = 0;
  const pending = deferred<CaptureStream>();

  const capture = createCaptureAcquisition(() => {
    calls++;
    return pending.promise;
  });

  assert.equal(calls, 0);

  capture.start(callbacks());
  assert.equal(calls, 1);

  capture.dispose();
});

test("cancelled pending acquisition releases all late tracks", async () => {
  const pending = deferred<CaptureStream>();
  const capture = createCaptureAcquisition(() => pending.promise);
  const observed = callbacks();
  const fixture = fixtureStream();

  const cancel = capture.start(observed);
  cancel();
  cancel();

  pending.resolve(fixture.stream);
  await flush();

  assert.deepEqual(fixture.counts, [1, 1]);
  assert.equal(observed.ready.length, 0);
  assert.equal(observed.failures.length, 0);
});

test("disposing while pending also releases late tracks", async () => {
  const pending = deferred<CaptureStream>();
  const capture = createCaptureAcquisition(() => pending.promise);
  const observed = callbacks();
  const fixture = fixtureStream();

  capture.start(observed);
  capture.dispose();

  pending.resolve(fixture.stream);
  await flush();

  assert.deepEqual(fixture.counts, [1, 1]);
  assert.equal(observed.ready.length, 0);
  assert.equal(observed.failures.length, 0);
});

test("resolved capture is released once on repeated stop", async () => {
  const fixture = fixtureStream();
  const capture = createCaptureAcquisition(
    async () => fixture.stream,
  );
  const observed = callbacks();

  const cancel = capture.start(observed);
  await flush();

  assert.deepEqual(observed.ready, [fixture.stream]);

  cancel();
  cancel();
  capture.dispose();

  assert.deepEqual(fixture.counts, [1, 1]);
});

test("superseded rejection is ignored; current rejection is reported", async () => {
  const first = deferred<CaptureStream>();
  const second = deferred<CaptureStream>();

  let calls = 0;
  const capture = createCaptureAcquisition(
    () => ++calls === 1 ? first.promise : second.promise,
  );

  const previous = callbacks();
  const current = callbacks();

  capture.start(previous);
  capture.start(current);

  first.reject(new Error("superseded"));
  const denied = new Error("permission denied");
  second.reject(denied);

  await flush();

  assert.equal(previous.failures.length, 0);
  assert.deepEqual(current.failures, [denied]);
  assert.equal(current.ready.length, 0);
});

test("superseded successful result releases its tracks only", async () => {
  const first = deferred<CaptureStream>();
  const second = deferred<CaptureStream>();
  const oldStream = fixtureStream();
  const newStream = fixtureStream();

  let calls = 0;
  const capture = createCaptureAcquisition(
    () => ++calls === 1 ? first.promise : second.promise,
  );

  const previous = callbacks();
  const current = callbacks();

  capture.start(previous);
  capture.start(current);

  first.resolve(oldStream.stream);
  second.resolve(newStream.stream);

  await flush();

  assert.deepEqual(oldStream.counts, [1, 1]);
  assert.deepEqual(newStream.counts, [0, 0]);
  assert.equal(previous.ready.length, 0);
  assert.deepEqual(current.ready, [newStream.stream]);

  capture.dispose();
  assert.deepEqual(newStream.counts, [1, 1]);
});

test("disposed acquisition does not reopen from a stale UI callback", () => {
  let calls = 0;
  const capture = createCaptureAcquisition(async () => {
    calls++;
    return fixtureStream().stream;
  });
  capture.dispose();
  const cancel = capture.start(callbacks());
  cancel();
  assert.equal(calls, 0);
});
