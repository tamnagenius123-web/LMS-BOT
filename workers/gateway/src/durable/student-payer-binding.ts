import { resolveRoute } from "../../../../packages/contracts/src/provider-connection.js";
import type { ProviderId } from "../../../../packages/contracts/src/model.js";
import { ModelFault } from "../../../../packages/contracts/src/model.js";
import { ConnectionService } from "../../../../packages/providers/src/connection-service.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../../../../packages/providers/src/env-provider.js";
import { masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../../../../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

export const billingDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
/** U113: the first instant the paid counter's day (billingDay, the key its daily total resets on) is a new day, as an
 *  ISO instant. Found on billingDay itself, so the reset a student is told follows the counter, whatever its zone. */
export function nextBillingDayStart(now: number): string {
  const today = billingDay.format(now);
  let low = now, high = now + 26 * 3_600_000; // a day boundary lies within 26 hours of any instant
  if (billingDay.format(high) === today) throw new Error("billing day did not advance");
  while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (billingDay.format(mid) === today) low = mid; else high = mid; }
  return new Date(high).toISOString();
}
export interface StudentFundingPin {
  connectionId: string; credentialVersion: number; routeRevision: number; priceRevision: string;
  startsAtMs: number; endsAtMs: number;
}
export function studentPayerBinding(sql: SqlPort, env: Readonly<Record<string, string | undefined>>,
  owner: string, pin: StudentFundingPin, provider: ProviderId, route: "generation" | "lecture-stt", approved: () => boolean,
  clock: () => number = Date.now) {
  const credentials = new ProviderCredentialVault(sql, masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
  const connections = new ConnectionService(sql, { credentials, checks: { async check() { return null; } } });
  const selected = () => connections.selectedConnection(owner, owner, route);
  const current = () => {
    const conn = selected(), now = clock();
    return now >= pin.startsAtMs && now < pin.endsAtMs && approved()
      && conn?.provider === provider && conn.credentialKind === "api-key" && conn.tenantId === owner && conn.userId === owner
      && conn.connectionId === pin.connectionId && conn.credentialVersion === pin.credentialVersion
      && conn.routeRevision === pin.routeRevision && conn.pricingRevision === pin.priceRevision
      && resolveRoute(conn, route).status === "resolved"
      && credentials.currentVersion({ tenantId: owner, userId: owner, connectionId: pin.connectionId }) === pin.credentialVersion;
  };
  const connection = selected();
  if (!connection || !current()) throw new ModelFault("budget_wait", "student billing unavailable");
  /** U79: mark the pinned key refused after the provider rejected it on a real call. */
  const refuse = () => connections.markRefused(owner, owner, pin.connectionId, pin.credentialVersion);
  return { credentials, connection, current, refuse };
}
