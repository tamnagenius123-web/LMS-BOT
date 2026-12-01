import { COLLECTION, LIVE_VERIFICATION } from "./task-type-descriptors-t01-t11.js";
import { TRANSCRIPTION, PROFESSOR_EMAIL_DRAFT, RECORDING_ROLLING } from "./task-type-descriptors-t02-t09-t10.js";
import { NOTICE_CALENDAR, STUDY_PAGE, ESSAY_DRAFT } from "./task-type-descriptors.js";
import { PRESENTATION, PROBLEM_SET, SPREADSHEET } from "./task-type-descriptors-t06-t08.js";
import { TASK_TYPE_SOURCE_IDS, type TaskTypeManifest } from "./task-type-manifest.js";

// Read-only snapshots of existing static descriptions; this does not register,
// validate, dispatch, authorize, or execute tasks. Originals are not frozen.
type DeepReadonly<T> = T extends readonly (infer U)[] ? readonly DeepReadonly<U>[]
  : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

function freezeSnapshot<T>(value: T): DeepReadonly<T> {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value as DeepReadonly<T>;
}

const entry = (manifest: TaskTypeManifest) => Object.freeze({
  sourceId: TASK_TYPE_SOURCE_IDS[manifest.taskType],
  manifest: freezeSnapshot(structuredClone(manifest)),
});

export const TASK_TYPE_CATALOG = Object.freeze([
  entry(COLLECTION), entry(TRANSCRIPTION), entry(NOTICE_CALENDAR), entry(STUDY_PAGE),
  entry(ESSAY_DRAFT), entry(PRESENTATION), entry(PROBLEM_SET), entry(SPREADSHEET),
  entry(PROFESSOR_EMAIL_DRAFT), entry(RECORDING_ROLLING), entry(LIVE_VERIFICATION),
] as const);
