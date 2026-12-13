import { z } from "zod";
import { timetableCourseKeySchema } from "./timetable.js";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ref = z.strictObject({ tenantId: z.string().min(1).max(256), artifactId: z.string().min(1).max(2048),
  revisionId: z.string().min(1).max(256) });
/** Saved spoken-date evidence; it is never a confirmed calendar event or a written notice. */
export const studentLectureNoticeRowSchema = z.strictObject({
  id: z.string().min(1).max(256), courseKey: timetableCourseKeySchema, title: z.string().max(1000), transcript: ref,
  date: date.nullable(), quote: z.string().max(200_000), startSeconds: z.number().finite().nonnegative().nullable(),
  endSeconds: z.number().finite().positive().nullable(), status: z.enum(["matched", "video_only_as_of", "comparison_pending"]),
  asOf: z.string().datetime({ offset: true }).nullable(),
}).refine(row => (row.startSeconds === null && row.endSeconds === null)
  || (row.startSeconds !== null && row.endSeconds !== null && row.endSeconds > row.startSeconds))
  .refine(row => row.status !== "video_only_as_of" || (row.date !== null && row.asOf !== null && row.startSeconds !== null));
export const studentLectureNoticesPageSchema = z.strictObject({
  items: z.array(studentLectureNoticeRowSchema).max(256), cursor: z.string().min(1).max(4096).nullable(),
  state: z.enum(["ready", "unavailable"]),
});
export type StudentLectureNoticeRow = z.infer<typeof studentLectureNoticeRowSchema>;
export type StudentLectureNoticesPage = z.infer<typeof studentLectureNoticesPageSchema>;
