/** Release-pinned surface/compound analyzer for the lexical fallback. Aliases are never citation text. */
export const KOREAN_ANALYZER = "ko-course-surface-1";
export const KOREAN_MORPH_ANALYZER = "ko-course-morph-1";
export type KoreanAnalyzerRevision = typeof KOREAN_ANALYZER | typeof KOREAN_MORPH_ANALYZER;
const courseTerms = ["과제", "출석", "시험", "마감", "퀴즈", "중간고사", "기말고사", "반영률", "자료구조", "성적"];
const particles = ["으로부터", "에게서는", "에서는", "으로는", "에서도", "에게서", "으로", "에서", "에게", "까지", "부터", "처럼", "보다", "에는", "에도", "은", "는", "이", "가", "을", "를", "의", "에", "와", "과", "도"];
const tokenPattern = /[가-힣]+|[\p{L}\p{N}]+(?:[./:_=^+%-]+[\p{L}\p{N}]+)*(?:%|\+\+|#)?/gu;

function addMorphology(text: string, terms: Set<string>): void {
  for (const [surface] of text.matchAll(/[가-힣]+/gu)) {
    terms.add("m:" + surface);
    const particle = particles.find(p => surface.endsWith(p) && surface.length - p.length >= 2);
    if (particle) terms.add("m:" + surface.slice(0, -particle.length));
  }
  // Only a literal bilingual parenthetical at a phrase boundary can introduce a source alias.
  const pair = /(?:^|[\n.!?;:·|])\s*([가-힣]+(?:[ \t]+[가-힣]+){0,4}|[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Za-z0-9-]+){0,4})[ \t]*\(([가-힣]+(?:[ \t]+[가-힣]+){0,4}|[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Za-z0-9-]+){0,4})\)/gu;
  for (const match of text.matchAll(pair)) {
    const left = match[1]!, right = match[2]!;
    if (/^[가-힣]/.test(left) === /^[가-힣]/.test(right)) continue;
    for (const name of [left, right]) terms.add("a:" + name.replace(/[ \t]/g, "").toLowerCase());
  }
}

export function koreanTerms(text: string, revision: KoreanAnalyzerRevision = KOREAN_ANALYZER): string[] {
  if (revision !== KOREAN_ANALYZER && revision !== KOREAN_MORPH_ANALYZER) throw new Error("unknown Korean analyzer revision");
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
  if (revision === KOREAN_MORPH_ANALYZER) addMorphology(normalized, terms);
  return [...terms];
}

export function koreanQueryTerms(query: string, revision: KoreanAnalyzerRevision = KOREAN_ANALYZER): string[] {
  if (query.length > 512) throw new Error("lexical query exceeds the bounded search input");
  const terms = koreanTerms(query.trim(), revision);
  const name = query.normalize("NFKC").trim();
  if (revision === KOREAN_MORPH_ANALYZER && /^[\p{L}\p{N} -]{2,64}$/u.test(name)) {
    terms.unshift("a:" + name.replace(/ /g, "").toLowerCase());
  }
  return [...new Set(terms)].slice(0, 128);
}
