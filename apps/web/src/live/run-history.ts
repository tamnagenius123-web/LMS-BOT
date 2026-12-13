import { parseRunHistory, type RunHistory } from "../../../../packages/vault/src/run-history.js";

// TF01.1: the signed-in student's own run history (GET /api/student/runs), parsed by the route's strict schema.
export type RunHistoryRead = { status: "ready"; value: RunHistory }
  | { status: "signed-out" | "forbidden" | "unavailable" };

export async function loadRunHistory(fetcher: typeof fetch = fetch): Promise<RunHistoryRead> {
  try {
    const response = await fetcher("/api/student/runs", {
      method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) return { status: "signed-out" };
    if (response.status === 403) return { status: "forbidden" };
    const value = response.ok ? parseRunHistory(await response.json()) : null;
    return value ? { status: "ready", value } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}
