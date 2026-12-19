import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type GoogleTokenGrant } from "../packages/contracts/src/workspace-connection.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { GoogleApiError } from "../packages/providers/src/google-http.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { runProof } from "../apps/web/src/live/workspace.js";

// U130 — only Google's definite rejection of the refresh token (invalid_grant) asks the student to reconnect. A passing
// failure of the refresh call (a Google 5xx or 429, a malformed answer, a dropped network) leaves the connection active
// and says to try again shortly. Synthetic OAuth only.
class OAuth implements GoogleOAuthPort {
  fault: unknown = null;
  async exchangeCode(): Promise<GoogleTokenGrant> {
    return { accessToken: "synthetic-access-1", refreshToken: "synthetic-refresh-1", expiresInSec: 3600, grantedScopeUris: [WORKSPACE_SCOPE_URIS.drive] };
  }
  async refresh(): Promise<Omit<GoogleTokenGrant, "grantedScopeUris">> {
    if (this.fault) throw this.fault;
    return { accessToken: "synthetic-access-2", expiresInSec: 3600 };
  }
  async revoke(): Promise<void> {}
}

async function expired() {
  const { sql, close } = nodeSqlitePort();
  const oauth = new OAuth();
  let clock = 1_700_000_000_000;
  const service = new WorkspaceConnectionService("tenant-a", "user-a", sql,
    { credentials: new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 9).toString("base64"), "test-v1")), oauth, now: () => clock });
  const { consent } = service.beginConnect(["drive"]);
  await service.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
  clock += 3_600_000 + 1;
  return { service, oauth, close };
}

test("U130: Google's invalid_grant on refresh marks the connection reauth_required", async () => {
  const s = await expired();
  try {
    s.oauth.fault = new GoogleApiError(400, "invalid_grant");
    await assert.rejects(s.service.leaseAccessToken("drive"), (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "reauth_required");
    assert.equal(s.service.readback().connection?.status, "reauth_required");
  } finally { s.close(); }
});

test("U130: a passing refresh failure keeps the connection active and the next lease works once Google answers", async () => {
  for (const fault of [new GoogleApiError(503, ""), new GoogleApiError(429, "", "rate_limited"),
    new GoogleApiError(502, "malformed_token_response"), new TypeError("network connection lost")]) {
    const s = await expired();
    try {
      s.oauth.fault = fault;
      await assert.rejects(s.service.leaseAccessToken("drive"),
        (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "token_refresh_failed", String(fault));
      assert.equal(s.service.readback().connection?.status, "active", `${fault}: no reconnect for a passing failure`);
      s.oauth.fault = null;
      assert.equal((await s.service.leaseAccessToken("drive")).accessToken, "synthetic-access-2");
    } finally { s.close(); }
  }
});

test("U130: the pane words a passing refresh failure as try-again, not as a reconnect", async () => {
  const refused = async () => Response.json({ status: "refused", code: "token_refresh_failed" }, { status: 409 });
  assert.deepEqual(await runProof("professor-draft", {}, refused),
    { status: "failed", reason: "Google 연결을 잠시 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요." });
});
