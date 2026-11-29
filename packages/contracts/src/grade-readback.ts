// Grade readback contracts (IG04). Until the canonical INORI grade
// catalog lands, the readback shows the registered pending label —
// exactly 'Ungraded — INORI definition pending' — with evidence and
// reset controls. B/D definitions remain provisional interpolations
// (docs/design/INORI_GRADE_SOURCE.md); no interpolation is encoded
// here. SPEC-UNDECIDED: canonical grade catalog schema; evidence
// display structure; reset semantics and authorization; exact grade
// taxonomy meanings.

export type GradeReadback =
  | { readonly status: "graded"; readonly grade: string; readonly evidenceRefs: readonly string[]; readonly resetAvailable: boolean }
  | { readonly status: "pending"; readonly label: "Ungraded — INORI definition pending"; readonly reason: string; readonly resetAvailable: boolean };
export interface GradeReadbackInput {
  readonly catalogAvailable: boolean; readonly grade: string | null;
  readonly evidenceRefs: readonly string[]; readonly definitionRevision: string | null;
}
