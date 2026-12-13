import { MemoryObjectStore } from "../../vault/src/memory-object-store.js";
import { VaultStore } from "../../vault/src/vault-store.js";
import { nodeSqlitePort } from "../../vault/src/node-sqlite.js";
import { SqliteAudit } from "../../vault/src/sql-audit.js";
import { BrowserHandleRegistry } from "./browser.js";
import { StageRunner } from "./stages.js";
import { tmpdir } from "node:os";
import { dispatchCommand, probeTools } from "./dispatcher.js";
import { runKoreanAnalysis } from "./korean-analysis.js";

// Runtime entrypoint (B02.5): boot the per-user Node runtime — vault-backed
// stage persistence, the gateway audit sink, the browser handle registry and
// the fixed command dispatcher — print tool readiness, run one synthetic
// dispatch, and exit. No tenant work happens here; the orchestrator's
// ExecutionPlans drive real stages after admission (DESIGN §2).
async function probeRuntime(): Promise<void> {
  const now = (): string => new Date().toISOString();
  const vault = new VaultStore(new MemoryObjectStore());
  const { sql, close } = nodeSqlitePort();
  const audit = new SqliteAudit(sql);
  const registry = new BrowserHandleRegistry();
  const stages = new StageRunner(vault, now);
  void stages; void registry; void audit; // wired for the orchestrator's stage calls

  const tools = probeTools();
  console.log(`runtime ready: ${tools.map(t => `${t.tool}=${t.present ? "present" : "absent"}`).join(" ")}`);
  const probe = await dispatchCommand({ command: "ffprobe", args: ["-version"],
    sandbox: { scratchDir: tmpdir(), allowedHosts: [] } });
  console.log(`synthetic dispatch ffprobe -version: ${probe.ok ? `exit ${probe.exitCode}` : probe.code}`);
  close();
  process.exitCode = probe.ok && probe.exitCode === 0 ? 0 : 1;
}

if (process.argv[2] === "--korean-terms") await runKoreanAnalysis();
else if (process.argv[2] === "--embedding-tokens") await (await import("./embedding-tokenizers.js")).runEmbeddingTokenCount();
else await probeRuntime();
