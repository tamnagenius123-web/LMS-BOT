import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult } from "../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors } from "../packages/contracts/src/material-anchors.js";
import { mapTranscriptToAnchors, type MappingRunData } from "../packages/contracts/src/offline-mapping.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";

// U48 fixture: a synthetic lecture mapped by the real U47 algorithm over real
// U46 anchors. No course data, no provider call.
export function alignmentFixtureParts(tenantId: string) {
  const book: ArtifactRef = { tenantId, artifactId: "material-ds", revisionId: "rev-1" };
  const handout: ArtifactRef = { tenantId, artifactId: "material-ds-handout", revisionId: "rev-1" };
  const parsed = (ref: ArtifactRef, blocks: readonly (readonly [number, string, "heading"?])[]): DocumentParseResult => ({
    markdown: blocks.map(([, t]) => t).join("\n"),
    blocks: blocks.map(([page, text, heading], index) => ({ index, kind: heading ?? "paragraph", text, level: heading ? 1 : null,
      markdownSpan: { start: 0, end: 1 },
      leaf: { kind: "source", ref: { ...ref, anchor: { kind: "page", page } } } })),
    receipt: { tenantId, source: ref, sourceSha256: "f".repeat(64), fileType: "pdf", parser: { id: "fixture", version: "1" },
      markdownSha256: "0".repeat(64), blockCount: blocks.length, pageCount: 9,
      fidelity: { tables: "none-present", ocrUsed: false, unsupportedConstructs: [], partial: false, pageBoundaries: "layout" },
      warnings: [], parsedAt: "2026-12-13T00:00:00Z" },
  });
  const speech = [
    "스택은 후입선출 구조이다",              // mapped p.141
    "push 연산음 원소를 맨 위에 넣는다",       // mapped p.142, STT proposal 연산음 → 연산은
    "오늘 점심은 뭐 먹지",                   // unresolved: no defensible anchor
    "다시 말하지만 스택은 후입선출 구조이다",   // mapped, repeat of span 0
    "큐는 선입선출 구조이다",                // unresolved: ambiguous between two materials
  ];
  const transcript: TranscriptData = {
    itemId: "offline-item", courseKey: "2026-2/CSE101/01", contentId: "offline-1", status: "complete",
    text: speech.join(" "), gaps: [], accountedUSD: 0, occurrence: null, wordTimeFlags: [],
    completeness: { expected: 5, present: [0, 1, 2, 3, 4], missing: [] },
    segments: speech.map((text, index) => ({ index, chunk: { tenantId, artifactId: "chunk", revisionId: String(index) },
      result: { tenantId, artifactId: "stt", revisionId: String(index) }, startSeconds: index * 30 + 735, endSeconds: index * 30 + 765,
      text, words: [], accountedUSD: 0 })),
  };
  return { book, handout, parsed, transcript };
}

// U46.2: with sections, the book carries its own chapter headings (3장 스택 on p.140, 4장 큐 on p.143); the handout
// never has one, so its anchors stay page-only.
export async function alignmentFixture(tenantId: string, recording: ArtifactRef, transcriptRef: ArtifactRef,
  options: { sections?: boolean; typoReview?: MappingRunData["typoReview"] } = {}): Promise<MappingRunData> {
  const { book, handout, parsed, transcript } = alignmentFixtureParts(tenantId);
  const anchors = [
    ...await cutMaterialAnchors({ edition: "3판", parse: parsed(book, [
      ...(options.sections ? [[140, "3장 스택", "heading"] as const] : []),
      [141, "스택은 후입선출 구조이다."], [142, "push 연산은 원소를 맨 위에 넣는다."],
      ...(options.sections ? [[143, "4장 큐", "heading"] as const] : []),
      [144, "큐는 선입선출 구조이다."]]) }),
    ...await cutMaterialAnchors({ edition: "2026 유인물", parse: parsed(handout, [[1, "큐는 선입선출 구조이다!"]]) }),
  ];
  const run = mapTranscriptToAnchors(transcriptRef, transcript,
    { recording, courseKey: transcript.courseKey, meetingId: "2026-12-14" }, anchors);
  // U47 leaves suspected typos to the U48.2 reasoning stage; one verbatim-quoted proposal stands in for its output here,
  // so the review can show that a typo proposal never edits the material.
  const typoReview = options.typoReview ?? "checked";
  const results = run.results.map(r => typoReview === "checked" && r.span.segmentIndex === 0 && r.primary
    ? { ...r, textbookTypos: [{ quote: "후입선출", suggested: "후입 선출", anchorId: r.primary.anchorId, blockIndex: r.primary.blockIndex,
      page: r.primary.page }] } : r);
  return { ...run, results, typoReview };
}
