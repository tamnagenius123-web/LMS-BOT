// Paper translation and interpretation contracts (SK10). Translation
// runs over SK08.2 parsed blocks; the block kind union matches the
// landed SK08.1 `ParsedBlockKind` exactly. Figure explanation is
// labelled interpretation, never presented as source text, and SK02
// citation metadata passes through unchanged. SPEC-UNDECIDED:
// target-language default; section segmentation; translation model;
// glossary policy; fidelity/quality rubric; token limits; retry and
// partial-result semantics.

export interface TranslationBlock {
  readonly index: number; readonly kind: "paragraph" | "table" | "heading" | "list" | "image" | "separator";
  readonly text: string; readonly sourceAnchor: string;
}
export interface PaperTranslationInput {
  readonly tenantId: string; readonly paperRef: { readonly tenantId: string; readonly artifactId: string; readonly revisionId: string };
  readonly blocks: readonly TranslationBlock[]; readonly targetLanguage: string;
}
export interface TranslatedBlock {
  readonly index: number; readonly sourceAnchor: string; readonly translatedText: string;
  readonly interpretation: string | null;
}
export interface FigureInterpretation {
  readonly sourceAnchor: string; readonly caption: string; readonly surroundingText: string;
  readonly explanation: string; readonly label: "interpretation";
}
export interface PaperTranslationResult {
  readonly paperRef: PaperTranslationInput["paperRef"];
  readonly blocks: readonly TranslatedBlock[];
  readonly figures: readonly FigureInterpretation[];
  readonly citationMetadata: Readonly<Record<string, string | number | null>>;
}
export type TranslationOutcome =
  | { readonly status: "translated"; readonly result: PaperTranslationResult }
  | { readonly status: "refused"; readonly reason: "cross_tenant" | "invalid_blocks" | "translator_unavailable" | "budget_wait" };
