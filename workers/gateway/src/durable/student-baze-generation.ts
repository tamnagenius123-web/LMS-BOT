import { BAZE_CATALOG_REVISION } from "../../../../packages/contracts/src/model-routing.js";
import { ModelFault, type ModelRequest, type ModelResult, type PaidMeter } from "../../../../packages/contracts/src/model.js";
import { STUDENT_AI_KEY_CONNECTION_ID } from "../../../../packages/contracts/src/student-ai-key.js";
import { BazeRateLimiter, type BazeRoutedMeter } from "../../../../packages/providers/src/baze.js";
import { bazePlanBinding } from "../../../../packages/providers/src/baze-owner-pin.js";
import { ConnectionService } from "../../../../packages/providers/src/connection-service.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../../../../packages/providers/src/env-provider.js";
import { TenantProviderFactory } from "../../../../packages/providers/src/provider-factory.js";
import { masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import { SqlitePaidCounter } from "../../../../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../../../../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { effectiveStudentModelPlan } from "./student-model-plan.js";
import { billingDay, studentPayerBinding } from "./student-payer-binding.js";

// One limiter per student key per isolate: the gateway's 120 req / 60 s
// limit is per member, and a payer binding is built per call.
const limiters = new Map<string, BazeRateLimiter>();

export interface StudentBazeGeneration {
  current(): boolean;
  generate(request: ModelRequest, authorized: () => Promise<boolean>): Promise<ModelResult>;
}

// The student's OWN SSU gateway key as the payer of their generation
// (BK11 BYOK). Null unless the student's selected generation route is
// their own active student-ssu-baze connection. The payer binding pins
// the connection, credential version and route revision observed now,
// so a rotation or disconnect mid-call stops the dispatch. The BK04
// per-user daily ceiling applies unchanged (the counter's default cap).
export function studentBazeGeneration(sql: SqlPort, env: Readonly<Record<string, string | undefined>>, owner: string,
  approved: () => boolean, http: typeof fetch = fetch, now: () => number = Date.now): StudentBazeGeneration | null {
  if (!env[DEPLOYMENT_MASTER_KEY_ENV] || !sql.rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='route_selections'").length)
    return null;
  const vault = new ProviderCredentialVault(sql, masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
  const selected = new ConnectionService(sql, { credentials: vault, checks: { async check() { return null; } } })
    .selectedConnection(owner, owner, "generation");
  if (selected?.connectionId !== STUDENT_AI_KEY_CONNECTION_ID || selected.provider !== "ssu-baze" || selected.status !== "active")
    return null;
  const payer = studentPayerBinding(sql, env, owner, {
    connectionId: selected.connectionId, credentialVersion: selected.credentialVersion, routeRevision: selected.routeRevision,
    priceRevision: BAZE_CATALOG_REVISION, startsAtMs: 0, endsAtMs: Number.MAX_SAFE_INTEGER,
  }, "ssu-baze", "generation", approved, now);
  return {
    current: payer.current,
    async generate(request, authorized) {
      const gate = async () => payer.current() && await authorized();
      // The whole default daily cap is available to generation; no explicit cap is written.
      const counter = new SqlitePaidCounter(sql, owner, () => billingDay.format(now()), { now, subBudgetsUSD: { generation: 5 } });
      const meter: PaidMeter & BazeRoutedMeter = { run: counter.run.bind(counter),
        runRoutedAttempt: (ctx, bound, call) => counter.runAuthorizedRoutedAttempt({ ...ctx, route: "generation" }, bound, gate, call) };
      let limiter = limiters.get(owner);
      if (!limiter) limiters.set(owner, limiter = new BazeRateLimiter());
      const port = new TenantProviderFactory(owner, owner, { credentials: payer.credentials, meter, http,
        audio: { async readChunkAudio() { throw new ModelFault("budget_wait", "speech is not on the student's gateway key"); } },
        // The student's own model and reasoning level per tier (owner pin until they choose).
        baze: bazePlanBinding("student-own-key", limiter, effectiveStudentModelPlan(sql, owner, owner)) }).modelPort(payer.connection);
      return port.generate(request);
    },
  };
}
