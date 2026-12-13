// TF02 thin client for explicit result feedback (pane-local; no view-model field).
// It sends only the request id, the run id, the student's answer and the input
// format; the gateway attaches the run's context from the recorded run.

export type RatingReason = "inaccurate" | "format" | "length" | "other";
export type RatingPurpose = "assignment" | "exam-study" | "presentation";
export interface RatingSubmission {
  requestId: string; runId: string; rating: "up" | "down"; reasons: RatingReason[];
  freeText: string | null; purposeContext: RatingPurpose | null; inputFormat: "none";
}
export type SendResult = "stored" | "duplicate" | "conflict" | "invalid" | "refused" | "signed-out" | "unavailable";
export interface RatableDraft { title: string; runId: string }

async function post(path: string, body: unknown, fetcher: typeof fetch): Promise<Response> {
  return fetcher(path, {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  });
}

export async function sendRating(submission: RatingSubmission, fetcher: typeof fetch = fetch): Promise<SendResult> {
  try {
    const response = await post("/api/student/feedback", { kind: "rate", submission }, fetcher);
    if (response.status === 401) return "signed-out";
    const result = (await response.json().catch(() => null) as { result?: unknown } | null)?.result;
    if (typeof result === "string" && ["stored", "duplicate", "conflict", "invalid", "refused"].includes(result)) return result as SendResult;
    return response.status === 400 ? "invalid" : response.status === 403 ? "refused" : response.status === 409 ? "conflict" : "unavailable";
  } catch { return "unavailable"; }
}

// The student's current study drafts that carry the run that built them. null when the list could not be read: an
// unknown is never reported as "nothing to rate" (DP04.9).
export async function loadRatableDrafts(fetcher: typeof fetch = fetch): Promise<RatableDraft[] | null> {
  try {
    const response = await post("/api/student/study-drafts", { action: "list", requestId: "rating-" + crypto.randomUUID() }, fetcher);
    if (!response.ok) return null;
    const drafts = (await response.json() as { drafts?: unknown }).drafts;
    if (!Array.isArray(drafts)) return null;
    return drafts.flatMap(d => typeof d?.title === "string" && typeof d?.runId === "string" && d.runId
      ? [{ title: d.title, runId: d.runId }] : []);
  } catch { return null; }
}
