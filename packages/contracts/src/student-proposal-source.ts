import { studentNotebookPinSchema } from "./student-notebooks.js";

type Source = { kind: "note" | "notice"; artifactId: string; revisionId: string };
const digest = /^[a-f0-9]{64}$/;

export const encodeStudentProposalSource = (source: Source): string =>
  [source.kind, encodeURIComponent(source.artifactId), encodeURIComponent(source.revisionId)].join(":");

export function decodeStudentProposalSource(value: string): Source | null {
  const [kind, artifact, revision, ...extra] = value.split(":");
  if (extra.length || !artifact || !revision || (kind !== "note" && kind !== "notice")) return null;
  try {
    const source = { kind, artifactId: decodeURIComponent(artifact), revisionId: decodeURIComponent(revision) } as const;
    if (encodeStudentProposalSource(source) !== value) return null;
    if (kind === "note") return digest.test(source.artifactId) && digest.test(source.revisionId) ? source : null;
    return studentNotebookPinSchema.safeParse({ artifactId: source.artifactId, revisionId: source.revisionId }).success ? source : null;
  } catch { return null; }
}
