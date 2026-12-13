import { z } from "zod";
import { MAPPING_ALGORITHM, type MappingRunData } from "./offline-mapping.js";

// U48: wire check for a MappingRunData readback (gateway route and browser).
// It validates against the offline-mapping.ts contract; the type itself is
// defined there and only there.
const ref = z.strictObject({ tenantId: z.string().min(1), artifactId: z.string().min(1), revisionId: z.string().min(1) });
const candidate = z.strictObject({ anchorId: z.string().min(1), material: ref, edition: z.string().min(1),
  page: z.number().int().positive().nullable(), blockIndex: z.number().int().nonnegative(), score: z.number().min(0).max(1) });
const correction = z.strictObject({ heard: z.string(), suggested: z.string(), anchorId: z.string().min(1) });
const result = z.strictObject({
  span: z.strictObject({ segmentIndex: z.number().int().nonnegative(), startSeconds: z.number().nonnegative(), endSeconds: z.number().nonnegative() }),
  state: z.enum(["mapped", "unresolved"]), primary: candidate.nullable(), candidates: z.array(candidate),
  unresolvedReason: z.enum(["no-defensible-anchor", "ambiguous"]).nullable(), repeatOfSegment: z.number().int().nonnegative().nullable(),
  lecturerSpeech: z.string(), materialText: z.string().nullable(),
  sttCorrections: z.array(correction), textbookTypos: z.array(correction),
}).refine(r => (r.state === "mapped") === (r.primary !== null && r.materialText !== null && r.unresolvedReason === null));
export const mappingRunSchema: z.ZodType<MappingRunData> = z.strictObject({
  algorithm: z.literal(MAPPING_ALGORITHM), transcript: ref,
  recording: z.strictObject({ recording: ref, courseKey: z.string().min(1), meetingId: z.string().min(1) }),
  materials: z.array(ref), results: z.array(result),
});
