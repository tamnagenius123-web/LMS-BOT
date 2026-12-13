import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL } from "../../contracts/src/provider-connection.js";
import { sameEmbeddingProfile, type EmbeddingProfile } from "../../contracts/src/retrieval.js";

const dimensions = 1024;
export const MAX_EMBEDDING_INPUTS = 6;
export const MAX_EMBEDDING_TOKENS = 1000;
const instruction = "Instruct: Given a Korean university course query, retrieve the course-material passage that most directly answers the question. Respect course, semester, week, and topic distinctions.\nQuery: ";
type HostedModel = typeof OPENAI_EMBEDDING_MODEL | typeof QWEN_EMBEDDING_MODEL;
export interface EncoderPins {
  model: HostedModel; modelRevision: string; tokenizerRevision: string; priceSnapshot: string; payerRef: string;
}
export interface EmbeddingInput {
  role: "query" | "document";
  /** Raw student query, or the passage with its deterministic source-supported header already attached. */
  text: string;
}
export interface EmbeddingTokenizer {
  revision: string;
  /** Includes the provider tokenizer's special tokens for this complete string. */
  countInput(text: string): number;
}

export function hostedEmbeddingProfile(pins: EncoderPins): EmbeddingProfile {
  const { model, modelRevision, tokenizerRevision, priceSnapshot, payerRef } = pins;
  if ((model !== QWEN_EMBEDDING_MODEL && model !== OPENAI_EMBEDDING_MODEL) ||
      [modelRevision, tokenizerRevision, priceSnapshot, payerRef].some(v => typeof v !== "string" || !v.trim()))
    throw new Error("invalid hosted embedding profile");
  const qwen = model === QWEN_EMBEDDING_MODEL;
  return { id: model, revision: "hosted-1024-v1", dimensions, modelRevision, tokenizerRevision, priceSnapshot, payerRef,
    compatibilityGroup: JSON.stringify([model, modelRevision, dimensions, tokenizerRevision, "hosted-1024-v1"]),
    adapterRevision: qwen ? "openrouter-v1" : "openai-v1", pooling: "provider",
    queryTemplate: qwen ? instruction : "plain", documentTemplate: "source-passage-header-v1",
    normalization: "unit-l2", encoding: "float", truncationPolicy: "reject" };
}

/** The index and the selected server profile bind both roles. An incompatible index stays lexical. */
export function prepareEmbeddingBatch(selected: EmbeddingProfile, index: EmbeddingProfile,
  items: readonly EmbeddingInput[], tokenizer: EmbeddingTokenizer): { input: string[]; inputTokens: number } {
  if (!sameEmbeddingProfile(selected, index)) throw new Error("incompatible embedding profile");
  if (selected.tokenizerRevision !== tokenizer.revision) throw new Error("incompatible embedding tokenizer");
  if (items.length < 1 || items.length > MAX_EMBEDDING_INPUTS) throw new Error("invalid embedding batch size");
  let inputTokens = 0;
  const input: string[] = [];
  for (const item of items) {
    if (!item || (item.role !== "query" && item.role !== "document") || typeof item.text !== "string" || !item.text.trim())
      throw new Error("invalid embedding input");
    let text = item.text;
    if (item.role === "query" && selected.id === QWEN_EMBEDDING_MODEL) {
      if (text.startsWith(instruction)) throw new Error("query already contains the embedding instruction");
      text = instruction + text;
    }
    const count = tokenizer.countInput(text);
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_EMBEDDING_TOKENS - inputTokens) throw new Error("embedding token budget exceeded");
    inputTokens += count;
    input.push(text);
  }
  return { input, inputTokens };
}

export function readEmbeddingVectors(data: unknown, count: number): number[][] | null {
  if (!Number.isInteger(count) || count < 1 || count > MAX_EMBEDDING_INPUTS || !Array.isArray(data) || data.length !== count) return null;
  const ordered: number[][] = new Array(count);
  for (const row of data) {
    if (!row || !Number.isInteger(row.index) || row.index < 0 || row.index >= count || ordered[row.index]) return null;
    const vector: unknown = row.embedding;
    if (!Array.isArray(vector) || vector.length !== dimensions || !vector.every(Number.isFinite)) return null;
    const norm = Math.hypot(...vector);
    if (!Number.isFinite(norm) || Math.abs(norm - 1) > 0.001) return null;
    ordered[row.index] = vector;
  }
  return ordered;
}
