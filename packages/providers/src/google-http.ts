// The shared HTTP seam for Google adapters. The fetch is injected, so
// tests drive a fake Google with no network. An error carries Google's
// status and its short error code only: never a request body, header or
// token, so a thrown error is safe to log.
export type GoogleFetch = (url: string, init: RequestInit) => Promise<Response>;

export class GoogleApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`Google API answered ${status}${code ? ` (${code})` : ""}`);
  }
}

async function errorCode(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: unknown };
    const error = body.error;
    const code = typeof error === "string" ? error
      : typeof error === "object" && error !== null ? (error as { status?: unknown }).status : undefined;
    return typeof code === "string" && /^[A-Za-z_]{1,64}$/.test(code) ? code : "";
  } catch { return ""; }
}

// One Google call. 2xx answers parse as JSON (empty bodies as null);
// anything else throws GoogleApiError.
export async function googleCall(fetch: GoogleFetch, url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, init);
  if (!response.ok) throw new GoogleApiError(response.status, await errorCode(response));
  const text = await response.text();
  return text ? JSON.parse(text) as unknown : null;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
