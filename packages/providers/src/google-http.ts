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

// One Google call; anything but 2xx throws GoogleApiError.
export async function googleResponse(fetch: GoogleFetch, url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new GoogleApiError(response.status, await errorCode(response));
  return response;
}

// A JSON call: 2xx answers parse as JSON (empty bodies as null).
export async function googleCall(fetch: GoogleFetch, url: string, init: RequestInit): Promise<unknown> {
  const text = await (await googleResponse(fetch, url, init)).text();
  return text ? JSON.parse(text) as unknown : null;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A read whose 404 means "absent" rather than a failure.
export async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try { return await read; } catch (fault) {
    if (fault instanceof GoogleApiError && fault.status === 404) return null;
    throw fault;
  }
}

export const bearer = (accessToken: string) => ({ authorization: `Bearer ${accessToken}` });
