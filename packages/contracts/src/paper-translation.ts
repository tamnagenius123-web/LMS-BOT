import type { ArtifactRef } from "./artifacts.js";
import type { ParsedBlockKind, ParsedDocumentBlock } from "./document-parse.js";
import type { ModelResult } from "./model.js";

// Paper translation output (SK10). Translation runs over SK08.2 parse blocks:
// every block keeps its reading-order place, kind and original SR01 source
// leaf, so a translated sentence still cites the page of the original. The
// original text is kept beside the translation, never replaced. A figure
// explanation is a separate record labelled "interpretation" — it is the
// model's reading of the caption and surrounding text, not source text.
// The references section is passed through untranslated so citation
// metadata (SK02) is unchanged.

export interface TranslatedBlock {
  sourceIndex: number;
  kind: ParsedBlockKind;
  sourceText: string;
  translation: string | null;
  untranslatedReason: "reference-metadata" | "figure" | "separator" | null;
  leaf: ParsedDocumentBlock["leaf"];
}

export interface FigureInterpretation {
  figureIndex: number;
  captionIndex: number;
  label: "interpretation";
  explanation: string;
  leaf: ParsedDocumentBlock["leaf"];
}

export interface PaperTranslation {
  source: ArtifactRef; // the original document
  parse: ArtifactRef; // the SK08.2 parse artifact translated
  targetLanguage: string;
  blocks: readonly TranslatedBlock[];
  interpretations: readonly FigureInterpretation[];
  receipts: readonly ModelResult["receipt"][];
}
