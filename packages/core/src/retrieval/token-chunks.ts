import type { SourcePassage } from "./source-passages.js";

export interface PassageBudget {
  tokenizerRevision: string;
  maxTokens: number;
  /** Count the complete submitted input, including any template/special-token overhead of this profile. */
  countInput: (input: string) => number;
}

export function budgetKey(budget: PassageBudget): string {
  if (!budget.tokenizerRevision.trim() || !Number.isSafeInteger(budget.maxTokens) || budget.maxTokens < 1) {
    throw new Error("invalid passage tokenizer or budget");
  }
  return JSON.stringify([budget.tokenizerRevision, budget.maxTokens]);
}

/** Text retains its original half-open UTF-16 range. A split table also points to its original column
 * headings. The course candidate is still authorized against the parent publication at disclosure. */
export interface BudgetedPassage extends SourcePassage {
  mode: "bounded" | "lexical-only";
  input: string;
  support?: { start: number; end: number };
}

export function chunkPassage(p: SourcePassage, budget: PassageBudget): BudgetedPassage[] {
  const key = budgetKey(budget);
  if (p.end - p.start !== p.text.length) throw new Error("passage coordinates disagree with its text");
  const output: BudgetedPassage[] = [];
  let headerEnd = 0;
  const inputFor = (start: number, end: number) =>
    p.header + "\n" + p.text.slice(0, headerEnd) + p.text.slice(start, end);
  function fits(start: number, end: number) {
    const count = budget.countInput(inputFor(start, end));
    if (!Number.isSafeInteger(count) || count < 0) throw new Error("invalid tokenizer measurement");
    return count <= budget.maxTokens;
  }
  function emit(start: number, end: number, mode: BudgetedPassage["mode"]) {
    output.push({ ...p, start: p.start + start, end: p.start + end,
      id: JSON.stringify([p.id, key, start, end, headerEnd]), text: p.text.slice(start, end),
      ...(headerEnd ? { support: { start: p.start, end: p.start + headerEnd } } : {}),
      input: inputFor(start, end), mode });
  }
  if (fits(0, p.text.length)) {
    emit(0, p.text.length, "bounded");
    return output;
  }
  if (!fits(0, 0)) {
    emit(0, p.text.length, "lexical-only");
    return output;
  }

  // Keep complete table rows indivisible. When the parser cannot express the header as Markdown,
  // retain the whole table for lexical search instead of guessing the row/column correspondence.
  let units: Iterable<{ index: number; text: string }>;
  if (p.kind === "table") {
    const lines = [...p.text.matchAll(/[^\r\n]*(?:\r\n|[\r\n]|$)/gu)].filter(m => m[0].length);
    const divider = lines[1]?.[0].trim();
    if (!divider?.includes("|") || !/^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/.test(divider) || lines.length < 3) {
      emit(0, p.text.length, "lexical-only");
      return output;
    }
    headerEnd = lines[2]!.index;
    units = lines.slice(2).map(line => ({ index: line.index, text: line[0] }));
  } else {
    // Prefer a whole sentence or paragraph. Subdivide at words only when the sentence itself is too long.
    const sentences = p.text.matchAll(/[\s\S]+?(?:[.!?。！？](?=\s)|\r\n|[\r\n]|$)\s*/gu);
    units = (function* () {
      for (const sentence of sentences) {
        if (fits(sentence.index, sentence.index + sentence[0].length)) {
          yield { index: sentence.index, text: sentence[0] };
        } else {
          for (const word of sentence[0].matchAll(/\s+|\S+\s*/gu)) {
            yield { index: sentence.index + word.index, text: word[0] };
          }
        }
      }
    })();
  }
  let start = headerEnd;
  for (const unit of units) {
    const from = unit.index, end = from + unit.text.length;
    if (fits(start, end)) continue;
    if (start < from) emit(start, from, "bounded");
    start = from;
    if (fits(start, end)) continue;
    if (p.kind === "table") {
      emit(start, end, "lexical-only");
      start = end;
      continue;
    }
    // A Korean word, formula or URL may have no spaces. Iterate Unicode scalars to preserve offsets.
    let cursor = from;
    for (const scalar of unit.text) {
      const next = cursor + scalar.length;
      if (!fits(start, next)) {
        if (start < cursor) emit(start, cursor, "bounded");
        start = cursor;
        if (!fits(start, next)) {
          emit(start, next, "lexical-only");
          start = next;
        }
      }
      cursor = next;
    }
  }
  if (start < p.text.length) emit(start, p.text.length, "bounded");
  return output;
}
