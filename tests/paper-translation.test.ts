import assert from "node:assert/strict";
import test from "node:test";
import { verifyTranslation } from "../packages/providers/src/paper-translation.js";
const input = { tenantId: "t-demo", paperRef: { tenantId: "t-demo", artifactId: "paper", revisionId: "r1" },
  targetLanguage: "ko", blocks: [{ index: 0, kind: "paragraph" as const, text: "Source", sourceAnchor: "p1:b1" }] };
test("translation preserves block order and source anchors", () => {
  verifyTranslation(input, { paperRef: input.paperRef, blocks: [{ index: 0, sourceAnchor: "p1:b1", translatedText: "번역", interpretation: null }],
    figures: [], citationMetadata: { paperId: "paper" } });
});
test("figure explanation cannot be presented as source text", () => {
  assert.throws(() => verifyTranslation(input, { paperRef: input.paperRef, blocks: [{ index: 0, sourceAnchor: "p1:b1", translatedText: "번역", interpretation: null }],
    figures: [{ sourceAnchor: "fig1", caption: "caption", surroundingText: "context", explanation: "explanation", label: "source" as never }],
    citationMetadata: {} }), /labelled interpretation/);
});
