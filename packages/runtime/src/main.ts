import { probeTools } from "./dispatcher.js";
import { runKoreanAnalysis } from "./korean-analysis.js";
import { startRuntimeService, type RuntimeService } from "./lifecycle.js";

// Runtime entrypoint (BA04.2): run the admitted HTTP computer service (BA04.1 protocol) with the fixed command
// dispatcher until SIGTERM/SIGINT, instead of probing and exiting.
// - Startup failure is visible: it is logged as "runtime failed to start: ..." and the process exits 1.
// - Shutdown stops child work: running dispatches are killed, the listener and its connections close, exit 0.
// - No slice verifier is composed here yet, so /health answers ready:false and every admission is refused until
//   the service composition unit binds verify/admit/status ports. Configuration: RUNTIME_PORT (default 8080),
//   RUNTIME_HOST (default 0.0.0.0, the container interface).
async function serveRuntime(): Promise<void> {
  const rawPort = process.env.RUNTIME_PORT ?? "8080";
  const port = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : NaN;
  if (!Number.isInteger(port) || port > 65535) {
    console.error(`runtime failed to start: invalid RUNTIME_PORT ${JSON.stringify(rawPort)}`);
    process.exitCode = 1;
    return;
  }
  let service: RuntimeService;
  try {
    service = await startRuntimeService({ host: process.env.RUNTIME_HOST ?? "0.0.0.0", port });
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    console.error(`runtime failed to start: ${code ?? "error"} ${message}`);
    process.exitCode = 1;
    return;
  }
  const tools = probeTools();
  console.log(`runtime tools: ${tools.map(t => `${t.tool}=${t.present ? "present" : "absent"}`).join(" ")}`);
  console.log(`runtime listening on ${service.url}`);
  const stop = (signal: NodeJS.Signals) => {
    console.log(`runtime stopping (${signal})`);
    service.close().then(() => { console.log("runtime stopped"); process.exitCode = 0; },
      error => { console.error(`runtime stop failed: ${(error as Error).message}`); process.exit(1); });
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

if (process.argv[2] === "--korean-terms") await runKoreanAnalysis();
else if (process.argv[2] === "--embedding-tokens") await (await import("./embedding-tokenizers.js")).runEmbeddingTokenCount();
else await serveRuntime();
