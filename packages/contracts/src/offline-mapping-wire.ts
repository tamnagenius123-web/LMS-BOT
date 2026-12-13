import { z } from "zod";
import { MAPPING_ALGORITHM, type MappingRunData } from "./offline-mapping.js";

// U48: wire check for a MappingRunData readback (gateway route and browser).
// It validates against the offline-mapping.ts contract; the type itself is
// defined there and only there.
const ref = z.strictObject({ tenantId: z.string().min(1), artifactId: z.string().min(1), revisionId: z.string().min(1) });
const candidate = z.strictObject({ anchorId: z.string().min(1), material: ref, edition: z.string().min(1),
  page: z.number().int().positive().nullable(), blockIndex: z.number().int().nonnegative(), score: z.number().min(0).max(1),
  // U46.2: absent on runs stored before sections existed.
  section: z.strictObject({ heading: z.string().trim().min(1), page: z.number().int().positive().nullable(), anchorId: z.string().min(1) })
    .nullable().optional() });
const correction = z.strictObject({ heard: z.string(), suggested: z.string(), anchorId: z.string().min(1) });
// U48.2: a suspected typo quotes its material block verbatim and cites the block and page.
const typo = z.strictObject({ quote: z.string().min(1), suggested: z.string().min(1), anchorId: z.string().min(1),
  blockIndex: z.number().int().nonnegative(), page: z.number().int().positive().nullable() });
const result = z.strictObject({
  span: z.strictObject({ segmentIndex: z.number().int().nonnegative(), startSeconds: z.number().nonnegative(), endSeconds: z.number().nonnegative() }),
  state: z.enum(["mapped", "unresolved"]), primary: candidate.nullable(), candidates: z.array(candidate),
  unresolvedReason: z.enum(["no-defensible-anchor", "ambiguous"]).nullable(), repeatOfSegment: z.number().int().nonnegative().nullable(),
  lecturerSpeech: z.string(), materialText: z.string().nullable(),
  sttCorrections: z.array(correction), textbookTypos: z.array(typo),
}).refine(r => (r.state === "mapped") === (r.primary !== null && r.materialText !== null && r.unresolvedReason === null));
export const mappingRunSchema: z.ZodType<MappingRunData> = z.strictObject({
  algorithm: z.literal(MAPPING_ALGORITHM), transcript: ref,
  recording: z.strictObject({ recording: ref, courseKey: z.string().min(1), meetingId: z.string().min(1) }),
  materials: z.array(ref), results: z.array(result),
  typoReview: z.enum(["checked", "no-student-key", "not-enabled", "budget-wait", "failed"]).optional(),
});

// U48.1: the live 복습 노트 block's per-recording summary, served beside the
// runs on the alignment route's first page. One entry per attributed upload:
// awaiting its transcript, pending its mapping, no collected material, failed,
// or mapped with the first primary page and the unresolved span count.
export const recordingMappingSummarySchema = z.discriminatedUnion("state", [
  z.strictObject({ recording: z.string().regex(/^[a-f0-9]{64}$/), courseKey: z.string().min(1), date: z.string().min(1),
    state: z.enum(["awaiting-transcript", "pending", "no-material", "failed"]) }),
  z.strictObject({ recording: z.string().regex(/^[a-f0-9]{64}$/), courseKey: z.string().min(1), date: z.string().min(1),
    state: z.literal("mapped"), page: z.number().int().positive().nullable(),
    // U46.2: the heading the first mapped span sits under, with its own page; null when the material has none.
    section: z.strictObject({ heading: z.string().trim().min(1), page: z.number().int().positive().nullable() }).nullable(),
    unresolved: z.number().int().nonnegative() }),
]);
export type RecordingMappingSummary = z.infer<typeof recordingMappingSummarySchema>;
