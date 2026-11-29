import type {
  PaperTranslationInput, PaperTranslationResult, TranslationOutcome,
} from "../../contracts/src/paper-translation.js";

// SK10 provider seam + source-preservation verifier. The metered
// model/provider orchestration behind this port is separate work:
// an implementation must use injected metered model ports — no direct
// provider call, no unmetered translation, no citation rewrite.

export interface PaperTranslatorPort {
  translate(input: PaperTranslationInput): Promise<TranslationOutcome>;
}
export function verifyTranslation(input: PaperTranslationInput, result: PaperTranslationResult): void {
  if (input.tenantId !== input.paperRef.tenantId) throw new Error("cross-tenant paper");
  if (result.paperRef.revisionId !== input.paperRef.revisionId ||
      result.paperRef.artifactId !== input.paperRef.artifactId) throw new Error("translation source revision mismatch");
  if (result.blocks.length !== input.blocks.length) throw new Error("translation block count mismatch");
  for (const [i, block] of result.blocks.entries()) {
    if (block.index !== i || block.sourceAnchor !== input.blocks[i]?.sourceAnchor || !block.translatedText.trim())
      throw new Error(`translation block ${i} lost its source position`);
  }
  if (result.figures.some(f => f.label !== "interpretation"))
    throw new Error("figure explanation must be labelled interpretation");
}
