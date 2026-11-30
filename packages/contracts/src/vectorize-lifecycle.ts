import type { EmbeddingProfile, RetrievalCandidate } from "./retrieval.js";

export interface VectorizeGeneration { id: string; profile: EmbeddingProfile }
export interface VectorizeManifestHead { revision: string; lexicalHead: string; deletionEpoch: number }
export interface VectorizeManifest extends VectorizeManifestHead {
  records: readonly { key: string; candidate: RetrievalCandidate; values: readonly number[] }[];
}
export interface VectorizeVector {
  id: string; namespace: string; values: number[] | Float32Array | Float64Array;
  metadata: { record: string };
}
export interface VectorizeQueryOptions {
  namespace: string; topK: number; returnValues: false; returnMetadata: "none";
  filter?: { record: { $eq: string } };
}
export interface VectorizeIndex {
  upsert(vectors: VectorizeVector[]): Promise<{ mutationId: string }>;
  deleteByIds(ids: string[]): Promise<{ mutationId: string }>;
  getByIds(ids: string[]): Promise<VectorizeVector[]>;
  query(vector: number[], options: VectorizeQueryOptions): Promise<{ matches: { id: string; score: number }[] }>;
}
export type IndexLocator = (generation: VectorizeGeneration) => VectorizeIndex | null;
export interface VectorizeAuthority {
  eligible(candidate: RetrievalCandidate): Promise<boolean>;
  current(manifest: VectorizeManifestHead): Promise<boolean>;
}
