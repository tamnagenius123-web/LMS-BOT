import { createHash } from "node:crypto";
import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL } from "../../contracts/src/provider-connection.js";
import type { EmbeddingTokenizer, EncoderPins } from "../../providers/src/embedding-batch.js";

const qwenRevision = "1d8ad4ca9b3dd8059ad90a75d4983776a23d44af";
// Hash the shipped gzip bytes before decompression. The same public vocabulary serves every owner.
const packed = {
  "tokenizer.json.gz": "ebc5ee9bf039346d3641cb57b632b880b9548b80be55623ffbea196d15f61a17",
  "tokenizer_config.json.gz": "958065109829c5a19c91e46df2ba6ea15ce3ca29aa61cb4c5ce1ecf90076348e",
} as const;
export type TokenizerAsset = keyof typeof packed;
export type ReadTokenizerAsset = (name: TokenizerAsset) => Promise<Uint8Array | null>;
export const QWEN_TOKENIZER_ASSET_PREFIX = "runtime/tokenizers/qwen3-embedding-8b/" + qwenRevision + "/";

async function construct(model: EncoderPins["model"], read: ReadTokenizerAsset): Promise<EmbeddingTokenizer> {
  if (model === QWEN_EMBEDDING_MODEL) {
    async function asset(name: TokenizerAsset): Promise<object> {
      const compressed = await read(name);
      if (!compressed || createHash("sha256").update(compressed).digest("hex") !== packed[name])
        throw new Error("Qwen tokenizer unavailable or digest mismatch");
      const body = new Blob([Uint8Array.from(compressed)]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Response(body).json();
    }
    const [{ Tokenizer }, vocabulary, config] = await Promise.all([
      import("@huggingface/tokenizers"), asset("tokenizer.json.gz"), asset("tokenizer_config.json.gz"),
    ]);
    const tokenizer = new Tokenizer(vocabulary, config);
    return { revision: "hf-tokenizers-js-0.2.0/qwen3-embedding-8b/" + qwenRevision,
      countInput: text => tokenizer.encode(text, { add_special_tokens: true }).ids.length };
  }
  if (model !== OPENAI_EMBEDDING_MODEL) throw new Error("unsupported embedding tokenizer");
  const [{ Tiktoken }, { default: ranks }] = await Promise.all([import("js-tiktoken/lite"), import("js-tiktoken/ranks/cl100k_base")]);
  const tokenizer = new Tiktoken(ranks);
  return { revision: "js-tiktoken-1.0.21/cl100k_base", countInput: text => tokenizer.encode(text, [], []).length };
}

const encoders = new Map<EncoderPins["model"], Promise<EmbeddingTokenizer>>();
export function loadPinnedEmbeddingTokenizer(model: EncoderPins["model"], read: ReadTokenizerAsset): Promise<EmbeddingTokenizer> {
  const existing = encoders.get(model);
  if (existing) return existing;
  const ready = construct(model, read).catch((error: unknown) => { encoders.delete(model); throw error; });
  encoders.set(model, ready);
  return ready;
}
