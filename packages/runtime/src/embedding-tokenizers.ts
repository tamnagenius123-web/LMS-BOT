import { readFile } from "node:fs/promises";
import { QWEN_EMBEDDING_MODEL, OPENAI_EMBEDDING_MODEL } from "../../contracts/src/provider-connection.js";
import type { EncoderPins } from "../../providers/src/embedding-batch.js";
import { loadPinnedEmbeddingTokenizer } from "./pinned-embedding-tokenizer.js";
import { readTokenizerRequest } from "./tokenizer-request.js";

export function loadEmbeddingTokenizer(model: EncoderPins["model"]) {
  return loadPinnedEmbeddingTokenizer(model, name => readFile(new URL("../assets/qwen3-embedding-8b/" + name, import.meta.url)));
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
