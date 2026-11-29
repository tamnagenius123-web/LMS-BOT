// Speech-style evidence (VS01). Counts form, endings, connectors, hedges
// and repeated words in text the user opted in. The profile is a proposal.
// It does not record personality, emotion, identity, health, or a voice print.

export const STYLE_SOURCE_KINDS = ["selected-text", "opted-in-transcript", "draft-correction"] as const;
export type StyleSourceKind = typeof STYLE_SOURCE_KINDS[number];

export interface StyleSample {
  kind: StyleSourceKind;
  optedIn: boolean;
  text: string;
}

export interface CountedExample {
  token: string;
  count: number;
  example: string;
}

export interface SpeechStyleProfile {
  status: "proposed";
  formality: "honorific" | "polite" | "plain" | "mixed";
  sentenceLengths: { count: number; mean: number };
  endings: readonly CountedExample[];
  connectors: readonly CountedExample[];
  hedging: readonly CountedExample[];
  lexical: readonly CountedExample[];
}

const CONNECTORS = ["그리고", "그러나", "그래서", "하지만", "또한", "그런데", "즉"];
const HEDGES = ["것 같다", "듯하다", "아마", "혹시", "정도"];
const HONORIFIC = /(?:습니다|입니다|습니까|십시오)$/;
const POLITE = /(?:요|죠)$/;

function sentencesOf(text: string): string[] {
  return text.split(/\n+|(?<=[.!?。])\s+/).map(part => part.trim()).filter(part => part.length > 0);
}

function bump(map: Map<string, { count: number; example: string }>, token: string, example: string): void {
  const row = map.get(token);
  if (row) row.count += 1;
  else map.set(token, { count: 1, example });
}

function ranked(map: Map<string, { count: number; example: string }>, limit: number): CountedExample[] {
  return [...map].map(([token, row]) => ({ token, count: row.count, example: row.example }))
    .sort((a, b) => b.count - a.count || a.token.localeCompare(b.token))
    .slice(0, limit);
}

export function proposeSpeechStyle(samples: readonly StyleSample[]): SpeechStyleProfile {
  if (!samples.length) throw new Error("style analysis needs an opted-in source");
  for (const sample of samples) {
    if (!sample.optedIn || !(STYLE_SOURCE_KINDS as readonly string[]).includes(sample.kind))
      throw new Error("style analysis needs an opted-in source");
  }
  const sentences = samples.flatMap(sample => sentencesOf(sample.text));
  if (!sentences.length) throw new Error("style analysis needs an opted-in source");
  const endings = new Map<string, { count: number; example: string }>();
  const connectors = new Map<string, { count: number; example: string }>();
  const hedging = new Map<string, { count: number; example: string }>();
  const lexical = new Map<string, { count: number; example: string }>();
  let honorific = 0;
  let polite = 0;
  let plain = 0;
  let chars = 0;
  for (const sentence of sentences) {
    chars += sentence.length;
    const bare = sentence.replace(/[.!?。]+$/u, "");
    const ending = HONORIFIC.test(bare) ? "습니다" : POLITE.test(bare) ? "요" : bare.slice(-1);
    bump(endings, ending, sentence);
    if (ending === "습니다") honorific += 1;
    else if (ending === "요") polite += 1;
    else plain += 1;
    for (const token of CONNECTORS) if (sentence.includes(token)) bump(connectors, token, sentence);
    for (const token of HEDGES) if (sentence.includes(token)) bump(hedging, token, sentence);
    for (const token of bare.match(/[가-힣]{2,}/g) ?? []) {
      if (CONNECTORS.includes(token) || HEDGES.some(hedge => hedge.includes(token))) continue;
      bump(lexical, token, sentence);
    }
  }
  const formality = honorific > polite && honorific > plain ? "honorific"
    : polite > honorific && polite > plain ? "polite"
    : plain > honorific && plain > polite ? "plain"
    : "mixed";
  return {
    status: "proposed",
    formality,
    sentenceLengths: { count: sentences.length, mean: Math.round(chars / sentences.length) },
    endings: ranked(endings, 5),
    connectors: ranked(connectors, 5),
    hedging: ranked(hedging, 5),
    lexical: ranked(lexical, 5),
  };
}
