import { isSessionExpired } from "./session-expired.js";
import { z } from "zod";

const pin = z.object({ artifactId: z.string().min(1), revisionId: z.string().min(1) });
const row = z.object({ draft: pin, title: z.string(), overview: z.string(), courseKey: z.string(), weekKey: z.string(),
  state: z.enum(["draft", "failed"]), observedAt: z.iso.datetime({ offset: true }), publication: pin.nullable(),
  units: z.array(z.object({ unitId: z.string(), header: z.string(), summary: z.string(),
    selfTest: z.array(z.object({ question: z.string(), answer: z.string() })),
    checkpoints: z.array(z.object({ text: z.string() })) })), violations: z.array(z.string()) });
const list = z.object({ drafts: z.array(row).max(20), cursor: z.string().min(1).nullable() });
export type DraftPage = z.infer<typeof list>;
export type DraftPin = z.infer<typeof pin>;

async function send(fetcher: typeof fetch, value: object) {
  return fetcher("/api/student/study-drafts", { method: "POST", credentials: "same-origin", cache: "no-store",
    redirect: "error", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(12000),
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...value }) });
}

export async function readDraftPage(fetcher: typeof fetch, cursor?: string): Promise<DraftPage | null> {
  try {
    const r = await send(fetcher, { action: "list", ...(cursor ? { cursor } : {}) });
    return r.ok ? list.parse(await r.json()) : null;
  } catch { return null; }
}

/** "session_expired": the app session ended before the confirm (DP04.27); nothing was confirmed. */
export async function publishStudentDraft(fetcher: typeof fetch, draft: DraftPin): Promise<DraftPin | null | "session_expired"> {
  try {
    const r = await send(fetcher, { action: "confirm", draft });
    if (isSessionExpired(r)) return "session_expired";
    return r.ok ? z.object({ publication: pin }).parse(await r.json()).publication : null;
  } catch { return null; }
}
