import { z } from "zod";
import { studentInboxSchema, type StudentInbox } from "../../../packages/contracts/src/student-inbox.js";

export type StudentInboxRead =
  | { kind: "ready"; value: StudentInbox; pending?: boolean; moreError?: boolean; capped?: boolean;
      comparisonPending?: boolean; comparisonMoreError?: boolean; comparisonCapped?: boolean }
  | { kind: "unavailable" | "changed" | "unauthorized" };
export interface StudentInboxRef { courseKey: string; artifactId: string; revisionId: string; epoch: number }
export interface InboxReadView { label: string; count: number | null; more: boolean; pending: boolean;
  comparisons?: { label: string; count: number | null; more: boolean; pending: boolean } }
const bodySchema = z.object({ title: z.string(), body: z.string(), artifactId: z.string().optional(), revisionId: z.string().optional(),
  sourceUrl: z.string().nullable().optional(), attachmentCount: z.number().int().min(0).max(1000).optional() });
// Only an https page becomes a link; anything else stays unlinked.
const httpsUrl = (value: string | null | undefined) => {
  try { return value && new URL(value).protocol === "https:" ? new URL(value).href : null; } catch { return null; }
};

async function read(path: string, input: unknown, fetcher: typeof fetch, signal?: AbortSignal): Promise<Response> {
  return fetcher(path, { method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "content-type": "application/json",
      accept: path === "/api/student/inbox" ? 'application/json; profile="inbox-v2"' : "application/json" },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...input as object }) });
}
const failure = (status: number): "unauthorized" | "changed" | "unavailable" =>
  status === 401 || status === 403 ? "unauthorized" : status === 409 ? "changed" : "unavailable";

export async function loadStudentInbox(cursor?: string, signal?: AbortSignal, fetcher: typeof fetch = fetch, comparisonCursor?: string): Promise<StudentInboxRead> {
  try {
    const response = await read("/api/student/inbox", { ...(cursor ? { cursor } : {}), ...(comparisonCursor ? { comparisonCursor } : {}) }, fetcher, signal);
    if (!response.ok) return { kind: failure(response.status) };
    const parsed = studentInboxSchema.safeParse(await response.json());
    if (!parsed.success) return { kind: "unavailable" };
    const courses = new Set<string>(), refs = new Set<string>();
    for (const course of parsed.data.courses) {
      if (courses.has(course.courseKey)) return { kind: "unavailable" };
      courses.add(course.courseKey);
      for (const item of course.items) {
        const key = JSON.stringify([item.artifactId, item.revisionId]);
        if (refs.has(key)) return { kind: "unavailable" };
        refs.add(key);
      }
    }
    if (refs.size > 16) return { kind: "unavailable" };
    const comparisons = parsed.data.lectureComparisons;
    if (comparisons && (new Set(comparisons.items.map(row => row.id)).size !== comparisons.items.length
      || comparisons.items.some(row => !courses.has(row.courseKey)))) return { kind: "unavailable" };
    return { kind: "ready", value: parsed.data };
  } catch { return { kind: "unavailable" }; }
}

/** Read the exact stored revision through the existing audited course-body action; the list is not body evidence. */
export async function loadStudentInboxBody(ref: StudentInboxRef, signal?: AbortSignal, fetcher: typeof fetch = fetch) {
  try {
    const response = await read("/api/student/course-notices", { action: "read", courseKey: ref.courseKey,
      artifactId: ref.artifactId, revisionId: ref.revisionId }, fetcher, signal);
    if (!response.ok) return { kind: failure(response.status) } as const;
    const parsed = bodySchema.safeParse(await response.json());
    if (!parsed.success) return { kind: "unavailable" } as const;
    const { title, body, artifactId, revisionId, sourceUrl, attachmentCount = 0 } = parsed.data;
    if ((artifactId !== undefined && artifactId !== ref.artifactId) || (revisionId !== undefined && revisionId !== ref.revisionId))
      return { kind: "changed" } as const;
    return { kind: "ready", title, body, sourceUrl: httpsUrl(sourceUrl), attachmentCount } as const;
  } catch { return { kind: "unavailable" } as const; }
}
