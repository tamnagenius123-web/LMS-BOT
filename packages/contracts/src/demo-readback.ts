import type { CollectionSnapshot, CourseResult } from "./collection.js";
import type { CalendarEventData } from "./digest.js";
import type { TranscriptData, TranscriptSegment } from "./speech.js";
import type { StudyBodyBlock } from "./study.js";
import type { TimetableMeeting } from "./timetable.js";

/** Public fields from the in-process U61 synthetic scenario. */
export interface DemoReadback {
  schemaVersion: 1;
  source: "u61-synthetic";
  access: { credentialStored: boolean; sessionValid: boolean };
  collection: {
    status: CollectionSnapshot["status"];
    courses: {
      code: string; title: string; status: CourseResult["status"];
      fault: NonNullable<CourseResult["fault"]> | null;
      meetings: Pick<TimetableMeeting, "dayOfWeek" | "periodText" | "room">[];
    }[];
  };
  notice: { title: string; body: string };
  transcript: Pick<TranscriptData, "status" | "text"> & {
    segments: Pick<TranscriptSegment, "startSeconds" | "endSeconds" | "text">[];
  };
  event: Pick<CalendarEventData, "status" | "date" | "time"> & { quote: string };
  study: {
    status: "published";
    title: string;
    units: { id: string; title: string; blocks: Pick<StudyBodyBlock, "kind" | "text">[] }[];
  };
  progress: { readUnitIds: string[]; totalUnits: number; fraction: number };
}
