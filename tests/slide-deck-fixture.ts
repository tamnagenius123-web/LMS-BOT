import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult, ParsedDocumentBlock } from "../packages/contracts/src/document-parse.js";
import type { ModelPort, ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import { deckFromSummary, type ReportDeckSpec } from "../packages/core/src/slide-deck.js";
import { SK03_PROFILE_PIN } from "../packages/core/src/slide-profile.js";
import { summarizeDocument } from "../packages/providers/src/study-summary.js";

// SK03.5 (memo H1): a course source goes through the real SK04 summarizer (fake model) into a minimal-report
// DeckSpec, rendered with tokens compiled from DESIGN.md. Synthetic course material, no student data.
export const doc = { tenantId: "tenant-a", artifactId: "uploads/ds-week8", revisionId: "r3" };
const LINES = ["그래프는 정점과 간선의 집합이다.", "BFS는 시작 정점에서 가까운 층부터 방문한다.", "DFS는 한 경로를 끝까지 따라간 뒤 되돌아온다.",
  "BFS는 큐, DFS는 스택(또는 재귀)을 쓴다.", "가중치 없는 그래프의 최단 경로는 BFS로 구한다.", "두 탐색 모두 시간 복잡도는 O(V+E)이다.",
  "중간고사 범위는 8주차 그래프 탐색까지이다."];
const block = (index: number, text: string): ParsedDocumentBlock => ({ index, kind: "paragraph", text, level: null,
  markdownSpan: { start: index * 10, end: index * 10 + 5 }, leaf: { kind: "source", ref: { ...doc, anchor: { kind: "page", page: index + 1 } } } });
const parse: Artifact<DocumentParseResult> = { schemaVersion: "1", observedAt: "2026-12-13T00:00:00+09:00", contentHash: "h", state: "complete",
  producer: { pluginId: "t", version: "1", runId: "r", release: "dev" }, evidenceRefs: [], tenantId: "tenant-a",
  artifactId: "parses/uploads/ds-week8", revisionId: "p1", kind: "document-parse", provenance: { state: "derived", method: "kordoc" },
  inputRefs: [doc], data: { markdown: "", blocks: LINES.map((text, i) => block(i, text)), receipt: {} as DocumentParseResult["receipt"] } };
const model: ModelPort = { async generate(request: ModelRequest): Promise<ModelResult> {
  const units = JSON.parse(request.input).units as { id: number; text: string }[];
  return { provider: "openrouter", model: "fake", effort: request.effort, text: JSON.stringify(units.map(u => ({ text: u.text, sources: [u.id] }))),
    receipt: { providerRequestId: "f", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
} };
export async function courseDeck(template?: string): Promise<ReportDeckSpec> {
  const summary = await summarizeDocument(parse, { model, runId: "sk03-5", language: "ko" });
  return deckFromSummary(summary, { profile: SK03_PROFILE_PIN, course: "자료구조 · 8주차", title: "그래프 탐색: BFS와 DFS",
    subtitle: "강의 자료를 근거로 정리한 발표 초안", meta: "자료구조 · 합성 발표자 · 2026-12-13",
    sourceTitles: { "uploads/ds-week8": "8주차 강의 자료" }, ...template ? { template } : {} });
}
