/** Release-pinned surface/compound analyzer for the lexical fallback. Aliases are never citation text. */
export const KOREAN_ANALYZER = "ko-course-surface-1";
const courseTerms = ["과제", "출석", "시험", "마감", "퀴즈", "중간고사", "기말고사", "반영률", "자료구조", "성적"];
const tokenPattern = /[가-힣]+|[\p{L}\p{N}]+(?:[./:_=^+%-]+[\p{L}\p{N}]+)*(?:%|\+\+|#)?/gu;

export function koreanTerms(text: string): string[] {
  const normalized = text.normalize("NFKC");
  const terms = new Set<string>();
  for (const [word] of normalized.matchAll(tokenPattern)) {
    // IDs, dates, formula fragments and unit-bearing numbers retain punctuation and case.
    if (!/^[가-힣]+$/.test(word) && /[0-9./:_=^+%#-]/.test(word)) {
      terms.add("e:" + word);
      // A Korean suffix following an ID or percentage is a separate token.
      const ascii = /^[a-zA-Z0-9./:_=^+%#-]+/.exec(word)?.[0];
      if (ascii) terms.add("e:" + ascii);
    }
    terms.add("s:" + word.toLowerCase());
  }
  for (const [phrase] of normalized.matchAll(/[가-힣]+(?:[ \t]+[가-힣]+)*/g)) {
    const joined = phrase.replace(/[ \t]/g, "");
    for (const term of courseTerms) if (joined.includes(term)) terms.add("d:" + term);
    for (let i = 0; i < joined.length - 1; i++) {
      terms.add("g:" + joined.slice(i, i + 2));
      if (i + 3 <= joined.length) terms.add("g:" + joined.slice(i, i + 3));
    }
  }
  return [...terms];
}

export function koreanQueryTerms(query: string): string[] {
  if (query.length > 512) throw new Error("lexical query exceeds the bounded search input");
  return koreanTerms(query.trim()).slice(0, 128);
}
