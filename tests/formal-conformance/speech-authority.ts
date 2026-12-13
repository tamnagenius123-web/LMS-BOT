import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ModelFault } from "../../packages/contracts/src/model.js";
import type { ProviderConnection } from "../../packages/contracts/src/provider-connection.js";
import { MAI_TRANSCRIBE_PROFILE } from "../../packages/providers/src/openrouter-speech.js";
import { TenantProviderFactory } from "../../packages/providers/src/provider-factory.js";
import { masterKeyFromBase64 } from "../../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../../packages/vault/src/provider-credentials.js";

const c: ProviderConnection = { tenantId: "fixture", userId: "member", connectionId: "fixture-stt", secretRef: "fixture",
  provider: "openrouter", credentialKind: "api-key", credentialVersion: 1, status: "active",
  capabilityObservations: {}, pricingRevision: null, routeRevision: 1 };
const recording = { tenantId: c.tenantId, artifactId: "recording", revisionId: "r1" };
const chunk = { tenantId: c.tenantId, recording, index: 0, offsetSeconds: 0, durationSeconds: 60,
  audio: { ...recording, artifactId: "chunk" } };
const changes = ["unchanged", "rotated", "revoked"] as const;
type Change = typeof changes[number];

async function speechCredentialBoundary(wait: "audio" | "backoff", change: Change) {
  const { sql, close } = nodeSqlitePort();
  try {
    const credentials = new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 7).toString("base64"), "fixture"));
    credentials.store(c, { kind: "openrouter-api-key", apiKey: "synthetic" });
    const meter = new SqlitePaidCounter(sql, c.tenantId, () => "2026-11-29");
    const changeCredential = () => {
      if (change === "rotated") credentials.store(c, { kind: "openrouter-api-key", apiKey: "synthetic-replacement" });
      if (change === "revoked") assert.equal(credentials.revoke(c), true);
    };
    let posts = 0;
    const factory = new TenantProviderFactory(c.tenantId, c.userId, { credentials, meter,
      speechOptions: { now: () => new Date("2026-11-29T00:00:00Z") },
      audio: { async readChunkAudio() {
        if (wait === "audio") changeCredential();
        return { bytes: new Uint8Array([1, 2]), format: "mp3" };
      } },
      sleep: async () => { assert.equal(wait, "backoff"); changeCredential(); },
      http: async () => {
        assert.equal(meter.receipts()[0]?.status, "reserved");
        posts++;
        if (wait === "backoff" && posts === 1) return Response.json({}, { status: 429 });
        return Response.json({ text: "fixture", words: [{ word: "fixture", start: 0, end: 1 }], usage: { cost: 0.001 } },
          { headers: { "x-generation-id": "synthetic-receipt" } });
      },
    });
    let fault: string | null = null;
    try { await factory.speechPort(c).transcribe(chunk, MAI_TRANSCRIBE_PROFILE); }
    catch (e) { assert.ok(e instanceof ModelFault); fault = e.code; }
    const receipts = meter.receipts();
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0]!.status, "settled");
    const remainingPosts = posts - (wait === "backoff" ? 1 : 0);
    return { remainingPosts, fault, charged: receipts[0]!.accountedUSD };
  } finally { close(); }
}

export async function replaySpeechCredentials(): Promise<void> {
  const allowed: boolean[] = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run",
    "DispatchCredential.lean"], { cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), encoding: "utf8", timeout: 90_000 }));
  assert.deepEqual(allowed, [true, false, false]);
  for (const wait of ["audio", "backoff"] as const) {
    for (const [i, change] of changes.entries()) {
      const seen = await speechCredentialBoundary(wait, change);
      assert.deepEqual(seen, { remainingPosts: allowed[i] ? 1 : 0,
        fault: allowed[i] ? null : "reauth_required", charged: allowed[i] ? 0.001 : 0 }, wait + " " + change);
    }
  }
  console.log("OpenRouter lecture STT: 6 next-send credential checks agree with Lean; withdrawn or rotated credentials settle zero.");
}
