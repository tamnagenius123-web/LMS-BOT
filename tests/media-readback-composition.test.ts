import assert from "node:assert/strict";
import test from "node:test";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import gateway from "../workers/gateway/src/index.js";
import { composeMediaActions } from "../workers/media/src/composition.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";

test("normal student lecture URL reaches the authenticated readback instead of the web fallback", async () => {
  const response = await gateway.fetch(new Request("https://fixture.invalid/api/student/lectures?courseId=invalid"));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { status: "bad_request" });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("frame capture is unavailable without explicit host ports and participates in audited dispatch when bound", async () => {
  const OBJECTS = new MemoryObjectStore();
  assert.equal(composeMediaActions({ OBJECTS })!.has("media-highlights.capture"), false);
  let commands = 0, audits = 0;
  const action = composeMediaActions({ OBJECTS, WORKDIR: "synthetic-unused", FRAME_COMMANDS: {
    async capture() { commands++; return { status: "ok" }; },
  } })!.get("media-highlights.capture");
  assert.ok(action);
  const outcome = await dispatchAction({ tenantId: "synthetic", userId: "student", enabledCapabilities: action.capabilities },
    { tenantId: "synthetic", pluginId: action.manifest.id, actionId: action.id,
      requestId: "synthetic-frame-rejection", resourceRefs: [], input: {} }, action,
    { async record() { audits++; return null; }, async complete() {} }, () => "2026-12-02T00:00:00Z");
  assert.equal(outcome.ok, false);
  assert.equal(commands, 0);
  assert.equal(audits, 1);
});
