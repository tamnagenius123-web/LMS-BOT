import assert from "node:assert/strict";
import test from "node:test";
import { verifyArtifacts } from "../packages/core/src/artifact-verify.js";

const hash = (n: number): string => n.toString(16).padStart(64, "0");

test("a matching tree covers its sources", () => {
  const report = verifyArtifacts(
    [{ path: "notes.md", sha256: hash(1) }],
    [{ path: "notes.md", sha256: hash(1) }, { path: "extra.txt", sha256: hash(2) }],
    ["notes.md"],
  );
  assert.equal(report.ok, true);
});

test("a missing file, a changed hash, and an uncovered source are reported", () => {
  const report = verifyArtifacts(
    [{ path: "notes.md", sha256: hash(1) }, { path: "gone.md", sha256: hash(3) }],
    [{ path: "notes.md", sha256: hash(9) }],
    ["notes.md", "brief.md"],
  );
  assert.deepEqual(report.missing, ["gone.md"]);
  assert.deepEqual(report.hashMismatch, ["notes.md"]);
  assert.deepEqual(report.uncoveredSources, ["brief.md"]);
  assert.equal(report.ok, false);
});
