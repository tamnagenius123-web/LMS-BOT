import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { QWEN_EMBEDDING_MODEL, OPENAI_EMBEDDING_MODEL } from "../../contracts/src/provider-connection.js";
import type { EmbeddingTokenizer, EncoderPins } from "../../providers/src/embedding-batch.js";
import { readTokenizerRequest } from "./tokenizer-request.js";

const qwenRevision = "1d8ad4ca9b3dd8059ad90a75d4983776a23d44af";
// These are the uncompressed upstream files at https://huggingface.co/Qwen/Qwen3-Embedding-8B/tree/1d8ad4ca9b3dd8059ad90a75d4983776a23d44af.
// Both are shipped with the container so private input never goes to a tokenizer service.
const qwenAssets = {
  "tokenizer.json": "83cdf8c3a34f68862319cb1810ee7b1e2c0a44e0864ae930194ddb76bb7feb8d",
  "tokenizer_config.json": "2f58f4bbd7bbce15d683f525954ef3a92cd82f5e06415a9c513859bf8ab72436",
} as const;

async function readQwenAsset(name: keyof typeof qwenAssets): Promise<object> {
  const location = new URL("../assets/qwen3-embedding-8b/" + name + ".gz", import.meta.url);
  const raw = gunzipSync(await readFile(location), { maxOutputLength: 12_000_000 });
  if (createHash("sha256").update(raw).digest("hex") !== qwenAssets[name]) throw new Error("Qwen tokenizer digest mismatch");
  return JSON.parse(raw.toString("utf8"));
}

async function construct(model: EncoderPins["model"]): Promise<EmbeddingTokenizer> {
  if (model === QWEN_EMBEDDING_MODEL) {
    const [{ Tokenizer }, vocabulary, config] = await Promise.all([
      import("@huggingface/tokenizers"), readQwenAsset("tokenizer.json"), readQwenAsset("tokenizer_config.json"),
    ]);
    const tokenizer = new Tokenizer(vocabulary, config);
    return { revision: "hf-tokenizers-js-0.2.0/qwen3-embedding-8b/" + qwenRevision,
      countInput: text => tokenizer.encode(text, { add_special_tokens: true }).ids.length };
  }
  if (model !== OPENAI_EMBEDDING_MODEL) throw new Error("unsupported embedding tokenizer");
  const [{ Tiktoken }, { default: ranks }] = await Promise.all([import("js-tiktoken/lite"), import("js-tiktoken/ranks/cl100k_base")]);
  const tokenizer = new Tiktoken(ranks);
  // Source text may quote a special-token literal. With string input it is ordinary text for this encoding.
  return { revision: "js-tiktoken-1.0.21/cl100k_base", countInput: text => tokenizer.encode(text, [], []).length };
}

const encoders = new Map<EncoderPins["model"], Promise<EmbeddingTokenizer>>();
export function loadEmbeddingTokenizer(model: EncoderPins["model"]): Promise<EmbeddingTokenizer> {
  const existing = encoders.get(model);
  if (existing) return existing;
  const ready = construct(model).catch((error: unknown) => { encoders.delete(model); throw error; });
  encoders.set(model, ready);
  return ready;
}

export async function runEmbeddingTokenCount(): Promise<void> {
  try {
    const request = await readTokenizerRequest();
    const { model, input } = request;
    if (Object.keys(request).some(k => k !== "model" && k !== "input") ||
        (model !== QWEN_EMBEDDING_MODEL && model !== OPENAI_EMBEDDING_MODEL) ||
        !Array.isArray(input) || input.length < 1 || input.length > 6 || input.some(s => typeof s !== "string")) throw new Error();
    const tokenizer = await loadEmbeddingTokenizer(model);
    process.stdout.write(JSON.stringify({ revision: tokenizer.revision, counts: input.map(tokenizer.countInput) }) + "\n");
  } catch {
    process.stderr.write("Invalid embedding token count request or tokenizer unavailable.\n");
    process.exitCode = 2;
  }
}
