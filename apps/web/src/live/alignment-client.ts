import { z } from "zod";
import { mappingRunSchema, recordingMappingSummarySchema, type RecordingMappingSummary } from "../../../../packages/contracts/src/offline-mapping-wire.js";
import { alignmentReview, type AlignmentReview } from "./alignment-review.js";

// U48: the browser side of GET /api/student/recordings/alignment. It follows
// cursors to the end (bounded), validates every run against the contract, and
// projects each to review view-data. Read only.
const MAX_PAGES = 20;
const occurrence = z.object({ courseKey: z.string().min(1), date: z.string().min(1),
  dayOfWeek: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
  meetings: z.array(z.object({ periodText: z.string(), room: z.string() })) });
const page = z.object({
  runs: z.array(z.object({ mapping: z.object({ artifactId: z.string().min(1), revisionId: z.string().min(1) }).passthrough(),
    observedAt: z.string(), run: mappingRunSchema, attribution: occurrence.nullable() })),
  cursor: z.string().min(1).nullable(),
});

export interface ReviewedRun { review: AlignmentReview; attribution: z.infer<typeof occurrence> | null; observedAt: string }
export type AlignmentLoad =
  | { state: "ready"; runs: readonly ReviewedRun[] }
  | { state: "empty" | "offline" | "reauth_required" | "unavailable" };

export async function loadAlignmentReviews(send: typeof fetch, signal?: AbortSignal,
  online: () => boolean = () => globalThis.navigator?.onLine !== false): Promise<AlignmentLoad> {
  if (!online()) return { state: "offline" };
  const runs: ReviewedRun[] = [];
  let cursor: string | null = null, pages = 0;
  try {
    do {
      const response = await send("/api/student/recordings/alignment" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
        { credentials: "same-origin", cache: "no-store", signal });
      if (response.status === 401 || response.status === 403) return { state: "reauth_required" };
      if (!response.ok) return { state: "unavailable" };
      const parsed = page.safeParse(await response.json());
      if (!parsed.success) return { state: "unavailable" };
      for (const r of parsed.data.runs)
        runs.push({ review: alignmentReview(r.run), attribution: r.attribution, observedAt: r.observedAt });
      cursor = parsed.data.cursor; pages++;
    } while (cursor && pages < MAX_PAGES);
  } catch (error) {
    if (signal?.aborted) throw error;
    return { state: online() ? "unavailable" : "offline" };
  }
  return runs.length ? { state: "ready", runs } : { state: "empty" };
}

// U48.1: the live 복습 노트 block reads only the first page's per-recording summary.
export type MappingSummaryLoad =
  | { state: "ready"; recordings: readonly RecordingMappingSummary[] }
  | { state: "offline" | "reauth_required" | "unavailable" };
const summaries = z.object({ recordings: z.array(recordingMappingSummarySchema) });

export async function loadMappingSummary(send: typeof fetch, signal?: AbortSignal,
  online: () => boolean = () => globalThis.navigator?.onLine !== false): Promise<MappingSummaryLoad> {
  if (!online()) return { state: "offline" };
  try {
    const response = await send("/api/student/recordings/alignment", { credentials: "same-origin", cache: "no-store", signal });
    if (response.status === 401 || response.status === 403) return { state: "reauth_required" };
    if (!response.ok) return { state: "unavailable" };
    const parsed = summaries.safeParse(await response.json());
    return parsed.success ? { state: "ready", recordings: parsed.data.recordings } : { state: "unavailable" };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { state: online() ? "unavailable" : "offline" };
  }
}
