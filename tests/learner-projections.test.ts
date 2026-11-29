import assert from "node:assert/strict";
import test from "node:test";
import { generateReadableProjection } from "../packages/vault/src/learner-memory/projections.js";
test("projection generation respects code-point caps", async () => {
  const result = await generateReadableProjection("user", "t", "2026-11-30T00:00:00Z", []);
  assert.equal(result.status, "generated");
  if (result.status === "generated") assert.ok(result.result.projection.bodyCodePoints <= 1375);
});
test("overflow produces a proposal instead of truncating canonical entries", async () => {
  const entry = { tenantId: "t", data: { lifecycle: "confirmed" } } as never;
  const result = await generateReadableProjection("memory", "t", "2026-11-30T00:00:00Z", [
    { entry, renderedLine: "가".repeat(2201), currentPointer: true },
  ]);
  assert.equal(result.status, "compression_proposed");
});
