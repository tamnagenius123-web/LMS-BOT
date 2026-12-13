import { z } from "zod";
import { browserRefSchema } from "./browser.js";
import { noticeClassificationSchema } from "./notice-classification.js";
import { timetableCourseKeySchema } from "./timetable.js";
import { studentNotebookPinSchema } from "./student-notebooks.js";
import { studentLectureNoticesPageSchema } from "./student-lecture-notices.js";

export const studentInboxIntentSchema = z.strictObject({ requestId: browserRefSchema,
  cursor: z.string().min(1).max(2048).optional(), comparisonCursor: z.string().min(1).max(4096).optional() });
export const studentInboxItemSchema = studentNotebookPinSchema.extend({
  kind: z.enum(["notice", "assignment"]), title: z.string(), modifiedAt: z.string(), classification: noticeClassificationSchema.nullable(),
  // U54: an assignment's LMS deadline exactly as the school served it (RawItem.dueAt); absent when none was stored.
  dueAt: z.string().optional(),
  /** U57: the school no longer lists this item. The entry is its last stored revision, which is kept, never deleted. */
  removed: z.literal(true).optional(),
  /** U91: the body has no readable text, only an image or other embedded media; it was not judged. */
  unreadable: z.enum(["image", "media"]).optional(),
});
export const studentInboxSchema = z.strictObject({
  roundId: browserRefSchema, sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), baseline: z.boolean(),
  courses: z.array(z.strictObject({ courseKey: timetableCourseKeySchema, state: z.enum(["known", "unknown"]),
    items: z.array(studentInboxItemSchema).max(16),
    /** "known" only when this round and the previous one both scanned the course completely from the start. */
    removals: z.enum(["known", "unknown"]).optional() })).max(200),
  cursor: z.string().min(1).max(2048).nullable(),
  lectureComparisons: studentLectureNoticesPageSchema.optional(),
});
export type StudentInbox = z.infer<typeof studentInboxSchema>;
export type StudentInboxItem = z.infer<typeof studentInboxItemSchema>;
