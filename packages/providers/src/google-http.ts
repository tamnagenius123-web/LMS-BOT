// The shared HTTP seam for Google adapters. The fetch is injected, so
// tests drive a fake Google with no network. An error carries Google's
// status and its short error code only: never a request body, header or
// token, so a thrown error is safe to log.
export type GoogleFetch = (url: string, init: RequestInit) => Promise<Response>;

// U95: why Google refused, as a closed code the student's copy is chosen from. Only Google's machine reason fields are
// read (errors[].reason, ErrorInfo.reason); its message text never is.
export type GoogleReason = "storage_full" | "rate_limited" | "scope_insufficient";
const REASONS: Readonly<Record<string, GoogleReason>> = {
  storageQuotaExceeded: "storage_full", rateLimitExceeded: "rate_limited", userRateLimitExceeded: "rate_limited",
  RATE_LIMIT_EXCEEDED: "rate_limited", insufficientPermissions: "scope_insufficient", ACCESS_TOKEN_SCOPE_INSUFFICIENT: "scope_insufficient",
};

export class GoogleApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly reason: GoogleReason | null = null) {
    super(`Google API answered ${status}${code ? ` (${code})` : ""}${reason ? ` [${reason}]` : ""}`);
  }
}

async function errorOf(response: Response): Promise<{ code: string; reason: GoogleReason | null }> {
  let code = "", reason: GoogleReason | null = response.status === 429 ? "rate_limited" : null;
  try {
    const body = await response.json() as { error?: unknown };
    const error = body.error;
    const status = typeof error === "string" ? error
      : typeof error === "object" && error !== null ? (error as { status?: unknown }).status : undefined;
    if (typeof status === "string" && /^[A-Za-z_]{1,64}$/.test(status)) code = status;
    if (typeof error === "object" && error !== null) {
      const { errors, details } = error as { errors?: unknown; details?: unknown };
      const named = [...(Array.isArray(errors) ? errors : []), ...(Array.isArray(details) ? details : [])]
        .map(e => typeof e === "object" && e !== null ? (e as { reason?: unknown }).reason : undefined);
      for (const r of named) if (typeof r === "string" && Object.hasOwn(REASONS, r)) { reason = REASONS[r]!; break; }
    }
  } catch { /* an unreadable body names no reason */ }
  return { code, reason };
}

// One Google call; anything but 2xx throws GoogleApiError.
export async function googleResponse(fetch: GoogleFetch, url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) { const { code, reason } = await errorOf(response); throw new GoogleApiError(response.status, code, reason); }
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
