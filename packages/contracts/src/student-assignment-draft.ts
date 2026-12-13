import { z } from "zod";
import { studentNotebookPinSchema } from "./student-notebooks.js";
import { taskRunIdSchema } from "./task-run.js";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const assignmentSpanSchema = z.strictObject({
  start: z.int().nonnegative(), end: z.int().positive(), text: z.string().min(1).max(32_000),
});
export const assignmentModelDraftSchema = z.strictObject({
  body: z.string().min(1).max(32_000), evidence: z.array(assignmentSpanSchema).min(1).max(24),
});
export const assignmentDraftSchema = z.strictObject({
  draft: studentNotebookPinSchema, draftHash: hash, title: z.string().min(1).max(160), body: z.string().min(1).max(32_000),
  evidence: z.array(assignmentSpanSchema.extend({sourceRef: studentNotebookPinSchema})).min(1).max(24),
  // TF02: the ratable run of this generation, present in route responses only.
  runId: taskRunIdSchema.optional(),
});
export type AssignmentDraft = z.infer<typeof assignmentDraftSchema>;

export function matchesAssignmentBody(body: string, span: z.infer<typeof assignmentSpanSchema>): boolean {
  const splitsPair = (i: number) => i > 0 && i < body.length && /[\uD800-\uDBFF]/.test(body[i-1]!) && /[\uDC00-\uDFFF]/.test(body[i]!);
  return span.start < span.end && span.end <= body.length && !splitsPair(span.start) && !splitsPair(span.end)
    && !!span.text.trim() && body.slice(span.start, span.end) === span.text;
}
