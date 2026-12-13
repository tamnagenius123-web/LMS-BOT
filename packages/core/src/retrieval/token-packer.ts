import type { PlannedUnit } from "./hybrid-plan.js";

/** RAG memo §2.4 step 7 and §4.2: pack actual source spans into a fixed generation-input budget measured with the
 * selected generator's tokenizer. Protected evidence groups are indivisible and go in before discretionary text;
 * when they alone overflow, the result is a sectioned plan with per-section packs instead of a silent prune.
 * Every unit that is not packed is reported with its reason. Pure and deterministic. */
export interface PackCandidate extends PlannedUnit {
  /** Citation label the generator sees, such as "E1"; unique within one pack. */
  label: string;
  text: string;
  groups?: readonly string[];
}
export interface PackBudget {
  tokenizerRevision: string;
  maxTokens: number;
  /** Count the complete rendered evidence input with the generator's tokenizer. */
  countInput(input: string): number;
}
export type PackedUnit = Omit<PackCandidate, "groups"> & { groups?: readonly string[] };
export interface PackDrop extends PlannedUnit { reason: "budget" | "duplicate-text" }
export interface PackSection { units: PackedUnit[]; input: string; tokens: number }
export interface EvidencePack {
  /** "sectioned": required evidence does not fit one pack; `sections` carry it and `units` is empty. */
  status: "packed" | "sectioned";
  units: PackedUnit[];
  input: string;
  tokens: number;
  dropped: PackDrop[];
  sections?: PackSection[];
  /** Required blocks that exceed the whole budget on their own: reported, never cut. */
  unpackable?: { groups: string[]; members: PlannedUnit[] }[];
  receipt: { tokenizerRevision: string; maxTokens: number; tokens: number;
    required: { units: number; groups: number }; discretionary: { kept: number; dropped: number } };
}

export function renderPack(units: readonly Pick<PackCandidate, "label" | "text">[]): string {
  return units.map(u => "[" + u.label + "]\n" + u.text).join("\n\n");
}

const unitKey = (u: PlannedUnit) => u.corpus + "\u0000" + u.id;
const plain = ({ corpus, id }: PlannedUnit): PlannedUnit => ({ corpus, id });

export function packEvidence(candidates: readonly PackCandidate[], budget: PackBudget): EvidencePack {
  if (!budget.tokenizerRevision.trim() || !Number.isSafeInteger(budget.maxTokens) || budget.maxTokens < 1) {
    throw new RangeError("invalid pack budget");
  }
  if (new Set(candidates.map(unitKey)).size !== candidates.length || new Set(candidates.map(c => c.label)).size !== candidates.length ||
      candidates.some(c => !c.id || !c.label.trim() || /[\]\n]/.test(c.label) || typeof c.text !== "string")) {
    throw new RangeError("invalid pack candidates");
  }
  const position = new Map(candidates.map((c, i) => [unitKey(c), i]));
  const byPosition = (a: PackCandidate, b: PackCandidate) => position.get(unitKey(a))! - position.get(unitKey(b))!;
  const measure = (units: readonly PackCandidate[]) => {
    const input = renderPack([...units].sort(byPosition));
    const tokens = units.length ? budget.countInput(input) : 0;
    if (!Number.isSafeInteger(tokens) || tokens < 0) throw new RangeError("invalid tokenizer measurement");
    return { input, tokens };
  };
  const fits = (units: readonly PackCandidate[]) => measure(units).tokens <= budget.maxTokens;

  // Groups that share a member form one indivisible block (union of groups), ordered by their best-ranked member.
  const blocks: { groups: string[]; members: PackCandidate[] }[] = [];
  for (const c of candidates) {
    if (!c.groups?.length) continue;
    const touching = blocks.filter(b => c.groups!.some(g => b.groups.includes(g)));
    const merged = { groups: [...new Set([...touching.flatMap(b => b.groups), ...c.groups])],
      members: [...touching.flatMap(b => b.members), c].sort(byPosition) };
    for (const b of touching) blocks.splice(blocks.indexOf(b), 1);
    blocks.push(merged);
  }
  blocks.sort((a, b) => byPosition(a.members[0]!, b.members[0]!));
  const required = blocks.flatMap(b => b.members);

  const dropped: PackDrop[] = [];
  // Exact repeated text adds no evidence; a later discretionary copy is dropped, a protected copy never is.
  const seen = new Set<string>();
  const discretionary: PackCandidate[] = [];
  for (const c of candidates) {
    if (c.groups?.length) { seen.add(c.text); continue; }
    if (seen.has(c.text)) { dropped.push({ ...plain(c), reason: "duplicate-text" }); continue; }
    seen.add(c.text);
    discretionary.push(c);
  }
  const sorted = (units: PackCandidate[]): PackedUnit[] => [...units].sort(byPosition).map(u => ({ ...u }));
  const receipt = (tokens: number, kept: number) => ({ tokenizerRevision: budget.tokenizerRevision, maxTokens: budget.maxTokens, tokens,
    required: { units: required.length, groups: new Set(blocks.flatMap(b => b.groups)).size },
    discretionary: { kept, dropped: dropped.length } });

  if (fits(required)) {
    const kept = [...required];
    let added = 0;
    for (const c of discretionary) {
      if (fits([...kept, c])) { kept.push(c); added++; } else dropped.push({ ...plain(c), reason: "budget" });
    }
    const { input, tokens } = measure(kept);
    return { status: "packed", units: sorted(kept), input, tokens, dropped, receipt: receipt(tokens, added) };
  }

  // Sectioned plan: required blocks go into sections in rank order without splitting; discretionary text takes the
  // first section with room.
  const sections: PackCandidate[][] = [];
  const unpackable: NonNullable<EvidencePack["unpackable"]> = [];
  for (const block of blocks) {
    if (!fits(block.members)) { unpackable.push({ groups: block.groups, members: block.members.map(plain) }); continue; }
    const last = sections.at(-1);
    if (last && fits([...last, ...block.members])) last.push(...block.members);
    else sections.push([...block.members]);
  }
  let added = 0;
  for (const c of discretionary) {
    const room = sections.find(s => fits([...s, c]));
    if (room) { room.push(c); added++; } else dropped.push({ ...plain(c), reason: "budget" });
  }
  const packed = sections.map(s => ({ units: sorted(s), ...measure(s) }));
  return { status: "sectioned", units: [], input: "", tokens: 0, dropped, sections: packed,
    ...(unpackable.length && { unpackable }), receipt: receipt(Math.max(0, ...packed.map(s => s.tokens)), added) };
}
