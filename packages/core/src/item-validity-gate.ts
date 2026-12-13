import type { ArtifactRef } from "../../contracts/src/artifacts.js";
import type { ExamItem, ItemRejection } from "../../contracts/src/exam-prep.js";

// SK05.2 (memo SK05.G1) ItemValidityGate: between generation and use, deterministic checks decide whether an item is
// answerable from its declared material. Assertion: every anchor resolves to the declared source revision, a quiz has
// distinct non-empty choices with one correct index, the correct answer and each accepted alternative appear in the
// anchored text (normalized), no other choice is equally supported, and the prompt does not already contain the
// answer. A passing item becomes validated; a failing one rejected with a typed reason (never scored as weakness, never
// offered). No model call: the actuator is "reject", repair is a later slice.

/** A declared source the items were built from: its exact revision and its text. */
export interface GateSource extends ArtifactRef { text: string }

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, " ").trim();

function rejection(item: ExamItem, sources: readonly GateSource[]): ItemRejection | null {
  if (!item.anchors.length) return "anchor_unresolved";
  const texts: string[] = [];
  for (const a of item.anchors) {
    const source = sources.find(s => s.tenantId === a.tenantId && s.artifactId === a.artifactId);
    if (!source) return "anchor_unresolved";
    if (source.revisionId !== a.revisionId) return "stale_source";
    const at = a.anchor;
    if (at.kind === "body") texts.push(source.text);
    else if (at.kind === "span" && Number.isSafeInteger(at.start) && Number.isSafeInteger(at.end)
      && at.start >= 0 && at.start < at.end && at.end <= source.text.length) texts.push(source.text.slice(at.start, at.end));
    else return "anchor_unresolved"; // a page or time anchor has no text here to check the answer against
  }
  const material = norm(texts.join("\n"));
  const supported = (answer: string) => { const n = norm(answer); return n.length > 0 && material.includes(n); };
  let correct = item.answer;
  const choices = item.choices;
  if (item.kind === "quiz") {
    const index = item.correctChoice;
    if (!choices || choices.length < 2 || choices.some(c => !norm(c)) || new Set(choices.map(norm)).size !== choices.length
      || index === null || !Number.isSafeInteger(index) || index < 0 || index >= choices.length) return "invalid_choices";
    correct = choices[index]!;
  } else if (choices !== null || item.correctChoice !== null) return "invalid_choices";
  if (!supported(correct)) return "answer_unsupported";
  if (item.acceptedAnswers.some(alt => !supported(alt))) return "alternative_unsupported";
  if (choices && choices.some((c, i) => i !== item.correctChoice && supported(c))) return "ambiguous";
  if (norm(item.prompt).includes(norm(correct))) return "answer_in_prompt";
  return null;
}

/** The item with its gate verdict; its content and revision are unchanged. */
export function validateExamItem(item: ExamItem, sources: readonly GateSource[]): ExamItem {
  const reason = rejection(item, sources);
  return { ...item, validity: reason ? { status: "rejected", reason } : { status: "validated", reason: null } };
}

/** Gates a batch: the validated items to offer, and a count per rejection reason to report. */
export function gateExamItems(items: readonly ExamItem[], sources: readonly GateSource[]) {
  const judged = items.map(item => validateExamItem(item, sources));
  const counts = new Map<ItemRejection, number>();
  for (const { validity } of judged) if (validity.status === "rejected") counts.set(validity.reason, (counts.get(validity.reason) ?? 0) + 1);
  return { validated: judged.filter(i => i.validity.status === "validated"), judged,
    reasons: [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([reason, count]) => ({ reason, count })) };
}
