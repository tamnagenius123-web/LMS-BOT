import type {
  GradeReadback, GradeReadbackInput,
} from "../../contracts/src/grade-readback.js";

// IG04 readback: a grade is shown only together with the canonical
// definition revision it was read under; anything else renders the
// pending label.

export function readGrade(input: GradeReadbackInput): GradeReadback {
  if (!input.catalogAvailable || !input.definitionRevision || !input.grade)
    return { status: "pending", label: "Ungraded — INORI definition pending",
      reason: "canonical grade definition is not available", resetAvailable: true };
  return { status: "graded", grade: input.grade, evidenceRefs: input.evidenceRefs, resetAvailable: true };
}
