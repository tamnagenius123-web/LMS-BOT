import type { PaperCard } from "../../providers/src/paper-search.js";

// Citation formatting (SK02). A reference is printed only from source
// metadata. A field the source did not carry is a marked gap. Nothing
// here invents an author, a year, or a URL.

export const CITATION_STYLES = ["apa", "mla", "chicago", "school"] as const;
export type CitationStyle = typeof CITATION_STYLES[number];

export interface PaperMetadata {
  url: string;
  title: string;
  year: number | null;
  authors: readonly string[] | null;
}

export interface Citation {
  style: CitationStyle;
  text: string;
  gaps: readonly string[];
}

const GAP = {
  authors: "[author missing]",
  year: "[year missing]",
} as const;

function authorsOf(authors: readonly string[] | null): { text: string; gap: boolean } {
  const names = (authors ?? []).map(name => name.trim()).filter(name => name.length > 0);
  if (!names.length) return { text: GAP.authors, gap: true };
  if (names.length === 1) return { text: names[0]!, gap: false };
  return { text: `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`, gap: false };
}

export function formatCitation(meta: PaperMetadata, style: CitationStyle): Citation {
  if (!CITATION_STYLES.includes(style)) throw new Error("unknown citation style");
  if (!meta.url.trim()) throw new Error("citation has no retrieved url");
  if (!meta.title.trim()) throw new Error("citation has no title");
  const authors = authorsOf(meta.authors);
  const year = meta.year === null ? GAP.year : String(meta.year);
  const gaps = [...(authors.gap ? ["authors"] : []), ...(meta.year === null ? ["year"] : [])];
  const title = meta.title.trim();
  const url = meta.url.trim();
  const text = style === "apa" ? `${authors.text}. (${year}). ${title}. ${url}`
    : style === "mla" ? `${authors.text}. "${title}." ${year}. ${url}`
    : style === "chicago" ? `${authors.text}. ${year}. "${title}." ${url}`
    : `${authors.text}. 「${title}」. ${year}. ${url}`;
  return { style, text, gaps };
}

export function citationFromCard(card: PaperCard, style: CitationStyle): Citation {
  return formatCitation({ url: card.url, title: card.title, year: card.year, authors: null }, style);
}
