import { z } from "zod";
import { browserRefSchema as id } from "./browser.js";
import { studentCourseIdSchema } from "./timetable.js";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const fields = { title: z.string().trim().min(1).max(160), body: z.string().max(32_000) };
const common = { courseId: studentCourseIdSchema, requestId: id };
export const courseNoteCommand = z.discriminatedUnion("action", [
  z.strictObject({ ...common, action: z.literal("list"), cursor: z.string().min(1).max(2048).optional(), context: digest.optional() }),
  z.strictObject({ ...common, action: z.literal("read"), context: digest, noteId: digest }),
  z.strictObject({ ...common, action: z.literal("create"), context: digest, ...fields }),
  z.strictObject({ ...common, action: z.literal("save"), context: digest, noteId: digest, expectedRevisionId: digest, ...fields }),
]).refine(c => c.action !== "list" || !c.cursor || !!c.context);
export const courseNoteSchema = z.strictObject({ courseId: studentCourseIdSchema, noteId: digest, revisionId: digest, ...fields });
export const courseNotePageSchema = z.strictObject({ context: digest, cursor: z.string().nullable(),
  notes: z.array(courseNoteSchema.pick({ noteId: true, title: true, revisionId: true })).max(20) });
export type CourseNote = z.infer<typeof courseNoteSchema>;
export type CourseNoteCommand = z.infer<typeof courseNoteCommand>;
