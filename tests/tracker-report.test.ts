import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { runCli } from "../tools/tracker/src/cli.js";
import { regenerateViews, renderViews } from "../tools/tracker/src/regenerate.js";
import { buildHealthReport, renderReport } from "../tools/tracker/src/report.js";
import type { Board } from "../tools/tracker/src/types.js";

const board = JSON.parse(
  readFileSync(new URL("./tracker-fixtures/board-snapshot.json", import.meta.url), "utf8"),
) as Board;
const NOW = Date.parse("2026-11-30T01:00:00.000Z");

test("Algorithm G (narrowed): regeneration is byte-deterministic and CURRENT for a clean board", () => {
  const first = renderViews(regenerateViews(board));
  const second = renderViews(regenerateViews(board));
  assert.equal(first, second);
  assert.equal(regenerateViews(board).freshness, "CURRENT");
  assert.equal(regenerateViews(board).boardRevision, 170);
});

test("freshness: an expected-revision mismatch is STALE; a cycle is INVALID", () => {
  assert.equal(regenerateViews(board, 999).freshness, "STALE");
  const cyclic: Board = {
    revision: 1,
    units: [
      { unit_id: "A", version: "1", title: "a", predecessors: ["B"], lane: "dev", state: "unclaimed", claim: null, block: null },
      { unit_id: "B", version: "1", title: "b", predecessors: ["A"], lane: "dev", state: "unclaimed", claim: null, block: null },
    ],
  };
  const views = regenerateViews(cyclic);
  assert.equal(views.freshness, "INVALID");
  assert.ok(views.graphView.integrityIssues[0]?.startsWith("GRAPH_CYCLE"));
});

test("health report over the real board: totals, ready order, and the NOT_RUN decider line", () => {
  const { report } = buildHealthReport(board, [], new Map(), NOW);
  assert.equal(report.totals.units, 220);
  assert.equal(report.totals.merged, 108);
  assert.equal(report.totals.blockedSource, 9);
  assert.equal(report.readyOrdered.length, 14);
  // The 9 board claims carry no timestamps: ages unknown, verdicts
  // indeterminate, and the report keeps them visible as such.
  assert.equal(report.activeClaims.length, 9);
  assert.equal(report.noHeartbeatClaims.length, 9);
  assert.ok(report.activeClaims.every((c) => c.ageMinutes === null));
  assert.equal(report.deciderStatus, "not_run:decider_unconfigured");
  const text = renderReport(report);
  assert.ok(text.includes("revision 170"));
  assert.ok(text.includes("blocked_source (9)"));
});

test("CLI: reads the fixture board and prints the health report, writing nothing", async () => {
  const fixturePath = fileURLToPath(new URL("./tracker-fixtures/board-snapshot.json", import.meta.url));
  const result = await runCli(["--board", fixturePath, "--now", "2026-11-30T01:00:00.000Z"]);
  assert.equal(result.code, 0);
  assert.ok(result.stdout.includes("board health — revision 170"));
  assert.ok(result.stdout.includes("decider: not_run:decider_unconfigured"));
  const missing = await runCli([]);
  assert.equal(missing.code, 2);
});
