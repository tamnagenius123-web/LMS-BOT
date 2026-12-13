import { readFileSync } from "node:fs";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult, ParsedDocumentBlock } from "../packages/contracts/src/document-parse.js";
import type { ModelPort, ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import { deckFromSummary, type DeckImage, type ReportDeckSpec, type ReportSlide } from "../packages/core/src/slide-deck.js";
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

// SK03.9 (memo C2): a data-focus deck adds one data slide whose every number cites a synthetic lab-result source.
export async function dataDeck(): Promise<ReportDeckSpec> {
  const deck = await courseDeck("data-focus");
  const S8 = { key: "S8", title: "8주차 실습 측정표", artifactId: "uploads/ds-lab8", revisionId: "r1", locator: "p. 2" };
  const pt = (label: string, value: number, unit: string) => ({ label, value, unit, source: "S8" });
  const data: ReportSlide = { id: "data-1", type: "data", title: "그래프 크기별 BFS 탐색 시간",
    stats: [pt("측정 그래프 수", 4, "개"), pt("최대 정점 수", 50000, "개"), pt("최대 탐색 시간", 63, "ms")],
    chart: { kind: "bar", label: "정점 수별 평균 탐색 시간", unit: "ms",
      bars: [pt("1,000 정점", 1.3, "ms"), pt("5,000 정점", 6.1, "ms"), pt("10,000 정점", 12.4, "ms"), pt("50,000 정점", 63, "ms")] },
    takeaway: "탐색 시간은 정점 수에 거의 비례해 늘어난다. O(V+E)와 맞는 결과다." };
  const slides = deck.slides.flatMap((s): ReportSlide[] => s.type !== "closing" ? [s]
    : s.id === "closing-1" ? [data, { ...s, sources: [...s.sources, "S8"] }] : [s]);
  return { ...deck, sources: [...deck.sources, S8], slides };
}

// SK03.10 (memo C3): a photo-cover deck whose every image is a committed fixture raster drawn from this same course
// source (tests/fixtures/sk03/generate-rasters.mjs); the manifest's page binding picks the deck source it cites.
const PHOTOS: readonly { slide: string; file: string; alt: string }[] = [
  { slide: "cover", file: "graph-cover.png", alt: "8주차 그래프: 정점 6개와 간선 7개" },
  { slide: "section-1", file: "bfs-section.png", alt: "정점 0에서 시작한 BFS의 층별 방문" },
  { slide: "content-1", file: "bfs-layers.png", alt: "정점 0에서 시작한 BFS의 층별 방문" },
  { slide: "content-2", file: "dfs-path.png", alt: "정점 0에서 시작한 DFS의 방문 경로" },
];
interface ManifestImage { file: string; width: number; height: number; sha256: string; focal: { x: number; y: number } | null;
  source: { artifactId: string; revisionId: string; anchor: { kind: "page"; page: number } } }
export async function photoDeck(): Promise<ReportDeckSpec> {
  const deck = await courseDeck("photo-cover");
  const manifest = JSON.parse(readFileSync("tests/fixtures/sk03/photo-cover/manifest.json", "utf8")) as { images: ManifestImage[] };
  const images: DeckImage[] = PHOTOS.map(p => {
    const m = manifest.images.find(i => i.file === p.file)!;
    const source = deck.sources.find(s => s.artifactId === m.source.artifactId && s.revisionId === m.source.revisionId
      && s.locator === `p. ${m.source.anchor.page}`);
    if (!source) throw new Error(`${p.file} cites a page the deck does not cite`);
    return { key: p.slide, src: `fixtures/sk03/photo-cover/${m.file}`, width: m.width, height: m.height, sha256: m.sha256,
      focal: m.focal, source: source.key, alt: p.alt };
  });
  return { ...deck, images, slides: deck.slides.map(s => PHOTOS.some(p => p.slide === s.id) ? { ...s, image: s.id } : s) };
}

// SK03.11 (memo C4): an academic deck adds one figure slide, after the content slides, whose contained figure is the
// committed fixture drawn from source p. 3 and whose bullets cite the same pages the course deck already cites.
export async function academicDeck(): Promise<ReportDeckSpec> {
  const deck = await courseDeck("academic");
  const m = (JSON.parse(readFileSync("tests/fixtures/sk03/academic/manifest.json", "utf8")) as { images: ManifestImage[] }).images[0]!;
  const source = deck.sources.find(s => s.artifactId === m.source.artifactId && s.locator === `p. ${m.source.anchor.page}`)!;
  const bullets = deck.slides.flatMap(s => s.type === "content" ? s.bullets : []).filter(b => b.sources.includes("S3") || b.sources.includes("S4"));
  const figure: ReportSlide = { id: "figure-1", type: "figure", title: "BFS와 DFS의 방문 순서", image: "figure-1", bullets };
  const at = deck.slides.findIndex(s => s.type === "closing");
  return { ...deck, slides: [...deck.slides.slice(0, at), figure, ...deck.slides.slice(at)],
    images: [{ key: "figure-1", src: `fixtures/sk03/academic/${m.file}`, width: m.width, height: m.height, sha256: m.sha256,
      focal: m.focal, source: source.key, alt: "정점 0에서 시작한 BFS와 DFS의 방문 순서 비교" }] };
}
