import assert from "node:assert/strict";
import test from "node:test";
import { browserUiState, sortBrowserTimeline } from "../apps/web/src/browser/status-model.js";
test("waiting-auth and uncertain remain nonterminal", () => {
  assert.equal(browserUiState({ kind: "waiting_auth", taskId: "t1", label: "Login", takeoverAvailable: true }).kind, "waiting_auth");
  assert.equal(browserUiState({ kind: "uncertain", taskId: "t2", label: "Readback", readbackRequired: true }).kind, "uncertain");
});
test("timeline is stable chronological order", () => {
  assert.deepEqual(sortBrowserTimeline([
    { eventId: "b", taskId: "t", at: "2026-01-02", state: "running", summary: "b" },
    { eventId: "a", taskId: "t", at: "2026-01-01", state: "running", summary: "a" },
  ]).map(x => x.eventId), ["a", "b"]);
});
