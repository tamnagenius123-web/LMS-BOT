// One free read of the chat models the key's organization grants
// (GET /models/?type=llm, getting-started/models). The key is used only
// as the Authorization header; no result carries it. Null when the list
// could not be read; the caller then falls back to the priced catalog.
export const BAZE_MODELS_URL = "https://factchat-cloud.mindlogic.ai/v1/gateway/models/?type=llm";

export async function readBazeModelIds(http: typeof fetch, key: string): Promise<ReadonlySet<string> | null> {
  let response: Response;
  try {
    response = await http(BAZE_MODELS_URL, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
  } catch { return null; }
  if (!response.ok) return null;
  let body: unknown;
  try { body = await response.json(); } catch { return null; }
  const data = body && typeof body === "object" && Array.isArray((body as { data?: unknown }).data) ? (body as { data: unknown[] }).data : null;
  if (!data) return null;
  const ids = data.map(m => m && typeof m === "object" ? (m as { id?: unknown }).id : null).filter((id): id is string => typeof id === "string" && id.length > 0);
  return ids.length ? new Set(ids) : null;
}
