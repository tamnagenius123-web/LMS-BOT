import { z } from "zod";
import { browserRefSchema as id } from "./browser.js";
import type { DateCandidate } from "./digest.js";
import { studentNotebookPinSchema } from "./student-notebooks.js";

export const studentSourceDetailIntentSchema = z.strictObject({
  requestId: id, notebookId: id, sourceSetRevisionId: id, source: studentNotebookPinSchema,
});
export const dateCandidateSchema: z.ZodType<DateCandidate> = z.strictObject({
  text: z.string(), span: z.strictObject({ start: z.int().nonnegative(), end: z.int().positive() }),
  status: z.enum(["resolved", "unresolved"]), basis: z.enum(["absolute", "inferred", "relative"]).nullable(),
  date: z.string().nullable(), endDate: z.string().nullable(), time: z.string().nullable(),
  weekday: z.string().nullable(), reason: z.string().nullable(),
  flags: z.array(z.enum(["midnight-day-ambiguous", "time-unresolved"])), segmentIndex: z.int().nonnegative().nullable(),
});
export const studentSourceDetailSchema = z.strictObject({
  notebookId: id, sourceSetRevisionId: id, source: studentNotebookPinSchema,
  title: z.string(), body: z.string(), kind: z.enum(["notice", "assignment"]),
  sourceUrl: z.string().nullable(), observedAt: z.string(),
  dates: z.array(dateCandidateSchema),
}).superRefine((value, ctx) => {
  for (const date of value.dates) {
    if (date.span.start >= date.span.end || date.span.end > value.body.length ||
      value.body.slice(date.span.start, date.span.end) !== date.text)
      ctx.addIssue({ code: "custom", message: "Date evidence must match the original body" });
  }
});
export type StudentSourceDetailIntent = z.infer<typeof studentSourceDetailIntentSchema>;
export type StudentSourceDetail = z.infer<typeof studentSourceDetailSchema>;
