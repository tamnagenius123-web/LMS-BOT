import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Artifact } from "../../packages/contracts/src/artifacts.js";
import { ModelFault } from "../../packages/contracts/src/model.js";
import type { ProviderConnection } from "../../packages/contracts/src/provider-connection.js";
import type { TranscriptData } from "../../packages/contracts/src/speech.js";
import { TenantProviderFactory } from "../../packages/providers/src/provider-factory.js";
import { summarizeTranscript } from "../../packages/providers/src/study-summary.js";
import { TERRA_MODEL } from "../../packages/providers/src/terra.js";
import { masterKeyFromBase64 } from "../../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../../packages/vault/src/provider-credentials.js";

// A summary run produces its own per-batch request ID. Each phase opens its own
// provider factory, encrypted credential vault and SQLite connection in a fresh process.
const ref = { tenantId: "fixture", artifactId: "transcript", revisionId: "r1" };
const transcript: Artifact<TranscriptData> = {
  ...ref, schemaVersion: "1", kind: "transcript", observedAt: "2026-11-30T00:00:00Z", contentHash: "fixture",
  provenance: { state: "derived", method: "fixture" }, state: "complete", inputRefs: [], evidenceRefs: [],
  producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "fixture" },
  data: { itemId: "lecture", courseKey: "fixture", contentId: "fixture", status: "complete", text: "Example.",
    segments: [{ index: 0, startSeconds: 0, endSeconds: 1, text: "Example.", words: [], accountedUSD: 0, chunk: ref, result: ref }],
    gaps: [], accountedUSD: 0, completeness: { expected: 1, present: [0], missing: [] }, occurrence: null, wordTimeFlags: [] },
};
const connection: ProviderConnection = { tenantId: ref.tenantId, userId: "member", connectionId: "fixture-connection",
  provider: "openai", credentialKind: "api-key", secretRef: "fixture-key-ref", credentialVersion: 1,
  status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1 };
const actual = "50000", bound = "10025000"; // 10 counted input tokens, 2,000 output bound, 5 output used.
const trace = { version: 1, unit: "NanoUSD", initial: { tenant: 1, user: 1, task: 1, day: 1, cap: "5000000000" },
  events: [1, 2, 1, 2, 3].map(attempt => ({ kind: "paid.call", day: 1, attempt, bound, actual: attempt === 2 ? null : actual })) };

async function observe(file: string, first: boolean) {
  const { sql, close } = nodeSqlitePort(file);
  try {
    const credentials = new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 7).toString("base64"), "fixture"));
    if (first) credentials.store(connection, { kind: "openai-api-key", apiKey: "synthetic" });
    const meter = new SqlitePaidCounter(sql, ref.tenantId, () => "1");
    const ledger = () => sql.rows("SELECT used_exact, frozen FROM paid_counter WHERE tenant=?", ref.tenantId)[0]!;
    const nanos = () => {
      const [whole, fraction = ""] = String(ledger().used_exact).split(".");
      return String(BigInt(whole!) * 1000000000n + BigInt(fraction.padEnd(9, "0")));
    };
    const observations = [];
    let counts = 0, paid = 0;
    for (const event of first ? trace.events.slice(0, 2) : trace.events.slice(2)) {
      let during: string | null = null;
      const factory = new TenantProviderFactory(ref.tenantId, connection.userId, { meter, credentials,
        audio: { readChunkAudio: async () => assert.fail() }, http: async input => {
          if (String(input).endsWith("/responses/input_tokens")) { counts++; return Response.json({ input_tokens: 10 }); }
          assert.equal(String(input), "https://api.openai.com/v1/responses");
          paid++;
          during = nanos();
          if (event.actual === null) return Response.json({}, { status: 500 });
          return Response.json({ id: "fixture", status: "completed", model: TERRA_MODEL,
            output: [{ type: "message", content: [{ type: "output_text", text: '[{"text":"Example.","sources":[0]}]' }] }],
            usage: { input_tokens: 10, output_tokens: 5 } });
        } });
      let outcome = "settled";
      try {
        const summary = await summarizeTranscript(transcript, { model: factory.modelPort(connection),
          runId: "fixture-run-" + event.attempt, language: "en" });
        assert.deepEqual(summary.points[0]?.anchors, [{ ...ref, anchor: { kind: "time", startSeconds: 0, endSeconds: 1 } }]);
      } catch (error) {
        assert.ok(error instanceof ModelFault && error.code === "provider_failed");
        outcome = during === null ? "refused" : "unknown";
      }
      observations.push([outcome, during, nanos(), Boolean(ledger().frozen)]);
    }
    const receipts = meter.receipts();
    assert.ok(receipts.every(r => r.route === null && r.connectionId === connection.connectionId && r.credentialVersion === 1));
    return { observations, counts, paid, receipts };
  } finally { close(); }
}

export function replayTerraSummary(): void {
  const [lean] = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run", "BudgetReplay.lean"], {
    cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), input: JSON.stringify([trace]) + "\n",
    encoding: "utf8", timeout: 90_000 }));
  const dir = mkdtempSync(join(tmpdir(), "lms-summary-replay-")), db = join(dir, "ledger.sqlite");
  const run = (phase: string): Awaited<ReturnType<typeof observe>> => JSON.parse(execFileSync(process.execPath,
    ["--import", "tsx", fileURLToPath(import.meta.url), "observe", db, phase], { encoding: "utf8", timeout: 30_000 }));
  try {
    const first = run("first"), second = run("restarted");
    assert.deepEqual([...first.observations, ...second.observations], lean.observations);
    assert.deepEqual([first.counts, second.counts, first.paid, second.paid], [2, 3, 2, 1]);
    assert.deepEqual(second.receipts.map(r => r.status).sort(), ["settled", "settled", "unknown"]);
    for (const old of first.receipts) assert.deepEqual(second.receipts.find(r => r.reservationId === old.reservationId), old);
    console.log("OpenAI lecture summaries: 5 Lean/SQLite admissions agree across restart. 5 token preflights, 3 paid calls, 3 receipts.");
  } finally { rmSync(db, { force: true }); rmdirSync(dir); }
}

if (process.argv[2] === "observe" && process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await observe(process.argv[3]!, process.argv[4] === "first")));
