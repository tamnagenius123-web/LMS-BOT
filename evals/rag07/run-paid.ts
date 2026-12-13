import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { QWEN_EMBEDDING_MODEL } from "../../packages/contracts/src/provider-connection.js";
import { loadEvalCorpus } from "./corpus.js";
import { embedCorpus, RUN_CAP_LIMIT_USD, SpendCap, type DenseRun, type EmbedCall } from "./dense.js";

// The separately labelled paid run for the dense arms. It refuses to start without --confirm-paid-run, reads the
// current price from OpenRouter's free model listing, caps the run at 1.00 USD in code, and writes only rankings and
// receipts to dense-run.json. The credential is injected by the environment's proxy; none is read or stored here.

const RUN_FILE = new URL("./dense-run.json", import.meta.url);
export function loadDenseRun(): DenseRun | undefined {
  return existsSync(RUN_FILE) ? JSON.parse(readFileSync(RUN_FILE, "utf8")) as DenseRun : undefined;
}

async function listedPrice(): Promise<number> {
  const listing = await (await fetch("https://openrouter.ai/api/v1/embeddings/models", { redirect: "error" })).json() as
    { data?: { id: string; pricing?: { prompt?: string } }[] };
  const price = Number(listing.data?.find(m => m.id === QWEN_EMBEDDING_MODEL)?.pricing?.prompt);
  if (!(price > 0 && Number.isFinite(price))) throw new Error(QWEN_EMBEDDING_MODEL + " is not listed with a prompt price");
  return price;
}

const call: EmbedCall = async input => {
  const response = await fetch("https://openrouter.ai/api/v1/embeddings", { method: "POST", redirect: "error",
    headers: { authorization: "Bearer " + (process.env.OPENROUTER_API_KEY ?? "proxy-injected"), "content-type": "application/json" },
    body: JSON.stringify({ model: QWEN_EMBEDDING_MODEL, input, dimensions: 1024, encoding_format: "float", usage: { include: true } }) });
  if (!response.ok) throw new Error("embedding request failed with HTTP " + response.status);
  return await response.json() as Awaited<ReturnType<EmbedCall>>;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--confirm-paid-run")) throw new Error("refusing to spend: pass --confirm-paid-run");
  const run = await embedCorpus(loadEvalCorpus(), call, new SpendCap(RUN_CAP_LIMIT_USD, await listedPrice()));
  writeFileSync(RUN_FILE, "{\n" + Object.entries(run).map(([k, v]) => k === "rankings"
    ? ' "rankings": {\n' + Object.entries(v as DenseRun["rankings"]).map(([q, r]) => `  ${JSON.stringify(q)}: ${JSON.stringify(r)}`).join(",\n") + "\n }"
    : ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n}\n");
  process.stdout.write(JSON.stringify({ calls: run.calls, promptTokens: run.promptTokens, costUsd: run.costUsd, latencyMs: run.latencyMs }) + "\n");
}
