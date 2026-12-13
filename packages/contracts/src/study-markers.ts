import type { StudyMarkerKind } from "./study.js";

/** F5-R4: the highlighter kinds (yellow, pink, blue); underline, circle and star are not highlighters. */
export const HIGHLIGHTER_KINDS: ReadonlySet<StudyMarkerKind> = new Set(["core-sentence", "memorization", "evidence"]);
/** F5-R4: total highlighter coverage of the body text. */
export const HIGHLIGHTER_COVERAGE_MAX = 0.15;

export interface MarkerPlacement { marker: number; block: number; start: number; end: number }

/** U51.2: where a unit's markers sit in its body, the one rule the builder's audit and the page share. A marker sits at
 *  its first verbatim occurrence in the unit's body blocks that does not overlap an earlier marker. A marker whose text
 *  is not there verbatim (or only where another marker already sits) is unplaced: listed, never put at a guessed
 *  position. Coverage counts the placed highlighter characters over all body characters. */
export function placeMarkers(body: readonly { text: string }[], markers: readonly { kind: StudyMarkerKind; text: string }[]):
  { placed: MarkerPlacement[]; unplaced: number[]; coverage: { marked: number; total: number } } {
  const placed: MarkerPlacement[] = [], unplaced: number[] = [];
  let marked = 0;
  markers.forEach((marker, index) => {
    if (!marker.text) { unplaced.push(index); return; }
    for (const [block, { text }] of body.entries()) {
      for (let at = text.indexOf(marker.text); at >= 0; at = text.indexOf(marker.text, at + 1)) {
        const end = at + marker.text.length;
        if (placed.some(p => p.block === block && p.start < end && at < p.end)) continue;
        placed.push({ marker: index, block, start: at, end });
        if (HIGHLIGHTER_KINDS.has(marker.kind)) marked += marker.text.length;
        return;
      }
    }
    unplaced.push(index);
  });
  return { placed, unplaced, coverage: { marked, total: body.reduce((n, b) => n + b.text.length, 0) } };
}
