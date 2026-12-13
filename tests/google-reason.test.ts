import assert from "node:assert/strict";
import test from "node:test";
import { GoogleApiError, googleResponse } from "../packages/providers/src/google-http.js";
import { pickFolders, runProof } from "../apps/web/src/live/workspace.js";

// U95 — Google's reason for a refusal reaches the student as a closed, typed code (never Google's message text), and
// each class gets its own sentence: full Drive storage, a rate limit, a missing scope.
const STORAGE = { error: { code: 403, message: "The user's Drive storage quota has been exceeded.", errors: [{ domain: "usageLimits", reason: "storageQuotaExceeded" }] } };
const USER_RATE = { error: { code: 403, message: "User rate limit exceeded.", errors: [{ domain: "usageLimits", reason: "userRateLimitExceeded" }] } };
const RATE = { error: { code: 403, message: "Rate limit exceeded.", errors: [{ domain: "usageLimits", reason: "rateLimitExceeded" }] } };
const SCOPE = { error: { code: 403, message: "Request had insufficient authentication scopes.", status: "PERMISSION_DENIED",
  details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT", domain: "googleapis.com" }] } };
const LEGACY_SCOPE = { error: { code: 403, message: "Insufficient Permission", errors: [{ reason: "insufficientPermissions" }] } };
const PLAIN = { error: { code: 403, message: "The caller does not have permission", status: "PERMISSION_DENIED" } };

async function thrown(status: number, body: unknown): Promise<GoogleApiError> {
  try { await googleResponse(async () => Response.json(body, { status }), "https://www.googleapis.com/x", {}); }
  catch (fault) { if (fault instanceof GoogleApiError) return fault; throw fault; }
  throw new Error("no error thrown");
}

test("U95: a Google refusal carries a closed reason; Google's message text is never kept", async () => {
  const cases: [number, unknown, string | null][] = [[403, STORAGE, "storage_full"], [403, USER_RATE, "rate_limited"], [403, RATE, "rate_limited"],
    [429, { error: { code: 429, status: "RESOURCE_EXHAUSTED" } }, "rate_limited"], [403, SCOPE, "scope_insufficient"],
    [403, LEGACY_SCOPE, "scope_insufficient"], [403, PLAIN, null], [500, { error: "backendError" }, null]];
  for (const [status, body, reason] of cases) {
    const fault = await thrown(status, body);
    assert.equal(fault.reason, reason, JSON.stringify(body));
    assert.doesNotMatch(`${fault.message} ${JSON.stringify(fault)}`, /quota has been exceeded|insufficient authentication|rate limit exceeded/i);
  }
  assert.equal((await thrown(403, PLAIN)).code, "PERMISSION_DENIED", "the existing short code is unchanged");
});

type Fetch = typeof fetch;
const google = (googleStatus: number, googleReason?: string): Fetch => async () =>
  Response.json({ status: "failed", googleStatus, ...googleReason ? { googleReason } : {} }, { status: 502 });
const STORAGE_FULL = "Google Drive 저장공간이 가득 찼어요. 공간을 비운 뒤 다시 시도해 주세요.";
const BUSY = "Google에 요청이 몰려 잠시 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

test("U95: each Google reason gets its own sentence; a rate limit matches U93's 429 sentence", async () => {
  assert.deepEqual(await runProof("drive-upload", {}, google(403, "storage_full")), { status: "failed", reason: STORAGE_FULL });
  assert.deepEqual(await runProof("drive-upload", {}, google(403, "rate_limited")), { status: "failed", reason: BUSY });
  assert.deepEqual(await runProof("professor-draft", {}, google(429)), { status: "failed", reason: BUSY });
  assert.deepEqual(await runProof("drive-upload", {}, google(403)), { status: "failed", reason: "Google이 요청을 거절했어요 (HTTP 403)." });
  // the pickers: a full Drive cannot be helped by reloading the list; a rate limit can
  assert.deepEqual(await pickFolders(false, google(403, "storage_full")), { status: "failed", reason: STORAGE_FULL, retry: false });
  assert.deepEqual(await pickFolders(false, google(403, "rate_limited")), { status: "failed", reason: BUSY, retry: true });
});

test("U95: a scope_not_granted refusal asks the pane to re-read the connection, so it can offer Google 다시 연결", async () => {
  const refused: Fetch = async () => Response.json({ status: "refused", code: "scope_not_granted" }, { status: 409 });
  assert.deepEqual(await runProof("professor-draft", {}, refused),
    { status: "failed", reason: "이 작업 권한을 허용하지 않았어요. 다시 연결하면서 허용해 주세요.", reauth: true });
  assert.equal((await pickFolders(false, refused)).status === "failed" && (await pickFolders(false, refused) as { reauth?: true }).reauth, true);
});
