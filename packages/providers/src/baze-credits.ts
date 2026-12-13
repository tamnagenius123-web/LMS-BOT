import type { StudentAiCredits } from "../../contracts/src/student-ai-key.js";

export const BAZE_CREDITS_URL = "https://factchat-cloud.mindlogic.ai/v1/gateway/credits/";

export type BazeCreditsRead =
  | { kind: "ok"; credits: StudentAiCredits }
  | { kind: "rejected"; status: number } // 401: the key is invalid or revoked
  | { kind: "unreachable" }; // transport failure, 5xx, 429 or an unreadable body

const num = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) ? v : null;

// One free read of the key's credit balance (GET /credits/). Measured
// 2026-12-13: credit reads carry no masking charge (the usage summary's
// masking_count tracked chat calls only). The key is used only as the
// Authorization header; no error or result carries it.
export async function readBazeCredits(http: typeof fetch, key: string): Promise<BazeCreditsRead> {
  let response: Response;
  try {
    response = await http(BAZE_CREDITS_URL, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
  } catch { return { kind: "unreachable" }; }
  if (response.status === 401 || response.status === 403) return { kind: "rejected", status: response.status };
  if (!response.ok) return { kind: "unreachable" };
  let body: Record<string, Record<string, unknown> | undefined>;
  try { body = await response.json() as typeof body; } catch { return { kind: "unreachable" }; }
  const remaining = num(body?.total?.remaining);
  if (remaining === null) return { kind: "unreachable" };
  const renewal = body.monthly_allocated?.renewal_date;
  return { kind: "ok", credits: {
    remaining, quota: num(body.total?.quota),
    renews: typeof renewal === "string" && /^\d{4}-\d{2}-\d{2}/.test(renewal) ? renewal.slice(0, 10) : null,
  } };
}
