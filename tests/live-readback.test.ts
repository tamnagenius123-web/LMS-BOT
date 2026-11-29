import assert from "node:assert/strict";
import test from "node:test";
import type { DemoReadback } from "../packages/contracts/src/demo-readback.js";
import { resolveReadback } from "../apps/web/src/live-readback.js";

const synthetic = { schemaVersion: 1, source: "u61-synthetic" } as DemoReadback;
const live = { schemaVersion: 1, source: "live" } as DemoReadback;

test("a live gateway body stays live, and the fixture is never relabeled", async () => {
  const ok = await resolveReadback("https://gateway.test", synthetic, async () => live);
  assert.equal(ok.source, "live");
  assert.equal(ok.readback?.source, "live");
  const offline = await resolveReadback(null, synthetic, async () => { throw new Error("unused"); });
  assert.equal(offline.source, "offline-demo");
  assert.equal(offline.readback?.source, "u61-synthetic");
});

test("a failed or synthetic gateway response is an offline demo", async () => {
  const failed = await resolveReadback("https://gateway.test", synthetic, async () => { throw new Error("down"); });
  assert.equal(failed.source, "offline-demo");
  assert.equal(failed.readback?.source, "u61-synthetic");
  const mislabeled = await resolveReadback("https://gateway.test", synthetic, async () => synthetic);
  assert.equal(mislabeled.source, "offline-demo");
  assert.notEqual(mislabeled.readback?.source, "live");
});
