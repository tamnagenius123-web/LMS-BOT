import { z } from "zod";

// TF02: the TF01 run a generating route returns so the student can rate that result through the
// feedback route. Additive in route responses; the run itself is filed under the owner only.
export const taskRunIdSchema = z.string().min(1).max(128);
export type TaskRunId = z.infer<typeof taskRunIdSchema>;

// One run per stored assignment draft (a first draft and each refine have their own).
export const assignmentDraftRunId = (draftHash: string): TaskRunId => "assignment-draft:" + draftHash;
