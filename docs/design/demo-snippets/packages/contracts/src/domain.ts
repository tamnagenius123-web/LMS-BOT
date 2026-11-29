import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { CourseTarget } from "./collection.js";

export type RunState = "queued" | "running" | "waiting_user" | "waiting_budget" | "retry_wait"
  | "succeeded" | "partial" | "failed" | "cancelled";
export interface SessionHandle {
  tenantId: string; handleId: string; service: "lms" | "canvas" | "usaint";
  observedAt: string; status: "unverified" | "valid" | "expired";
}
export interface Meeting {
  occurrenceId: string; startsAt: string; endsAt: string; timeZone: "Asia/Seoul"; source: EvidenceRef;
}
export interface Timetable { term: string; courses: readonly { courseKey: string; title: string; section: string; meetings: readonly Meeting[] }[] }
export type CourseBinding = { status: "bound"; term: string; section: string; target: CourseTarget; source: EvidenceRef }
  | { status: "unresolved"; courseKey: string; candidates: readonly CourseTarget[]; reason: string; source: EvidenceRef };
export interface MediaBundle {
  original: ArtifactRef; audio: ArtifactRef; durationSeconds: number;
  extraction: { codec: "mp3"; channels: 1; sampleRateHz: 16000; bitrateKbps: 64; commandVersion: string };
  chunks: readonly { index: number; audio: ArtifactRef; offsetSeconds: number; durationSeconds: number }[];
  chunkSeconds: 600; overlapSeconds: 0;
}
export interface Transcript {
  media: ArtifactRef; rawChunkResponses: readonly ArtifactRef[]; text: string;
  segments: readonly { id: string; startSeconds: number; endSeconds: number; text: string; speaker?: string }[];
  words: readonly { startSeconds: number; endSeconds: number; text: string; speaker?: string }[];
  corrections: readonly { segmentId: string; proposedText: string; reason: string; accepted: boolean }[];
}
export interface NoticeDigest { summary: string; claims: readonly { text: string; sourceRefs: readonly EvidenceRef[] }[] }
export interface CalendarCandidate {
  candidateId: string; courseKey: string; kind: "deadline" | "cancellation" | "meeting-change" | "notice";
  originalDateText: string; sourceRefs: readonly EvidenceRef[];
  resolution: { state: "resolved"; startsAt: string; endsAt?: string; occurrenceId: string; timeZone: "Asia/Seoul" }
    | { state: "unresolved"; reason: string; proposedTimes: readonly string[] };
}
export interface CalendarEvent {
  eventKey: string; courseKey: string; occurrenceId: string; startsAt: string; endsAt?: string;
  state: "proposed" | "confirmed" | "cancelled" | "superseded"; sourceRefs: readonly EvidenceRef[];
}
export interface StudyCounts { chunks: number; selfTests: number; checkpoints: number }
export interface StudyUnit {
  unitId: string; header: string; cue: string;
  body: readonly { chunkId: string; markdown: string; attribution: "lecturer-quote" | "material-quote" | "generated";
    sourceRefs: readonly EvidenceRef[] }[];
  summary: string; sourceRefs: readonly EvidenceRef[];
  readChecks: readonly { id: string; label: string }[];
  selfTests: readonly { id: string; question: string; answer: string; sourceRefs: readonly EvidenceRef[] }[];
  checkpoints: readonly { id: string; label: string }[];
}
export interface StudyPageDraft {
  courseKey: string; weekKey: string; title: string; evidencePack: ArtifactRef; units: readonly StudyUnit[];
  integrity: { expected: StudyCounts; actual: StudyCounts; issues: readonly string[] };
}
export interface PublishApproval { tenantId: string; userId: string; draft: ArtifactRef; contentHash: string; confirmedAt: string }
export interface PageProgress {
  tenantId: string; page: ArtifactRef; unitId: string; itemId: string;
  itemKind: "read-check" | "self-test" | "checkpoint"; checked: boolean; updatedAt: string;
}
