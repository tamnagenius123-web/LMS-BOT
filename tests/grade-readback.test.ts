import assert from "node:assert/strict";
import test from "node:test";
import { readGrade } from "../packages/core/src/grade-readback.js";
test("missing canonical catalog renders the registered pending label", () => {
  const r = readGrade({ catalogAvailable: false, grade: null, evidenceRefs: [], definitionRevision: null });
  assert.equal(r.status, "pending");
  if (r.status === "pending") assert.equal(r.label, "Ungraded — INORI definition pending");
});
test("grade is read back only with a definition revision", () => {
  assert.equal(readGrade({ catalogAvailable: true, grade: "A", evidenceRefs: ["e1"], definitionRevision: "r1" }).status, "graded");
});
