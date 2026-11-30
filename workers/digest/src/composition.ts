import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { WorkerEnvPorts } from "../../../packages/core/src/worker-entrypoint.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { CalendarStore, calendarApplyAction, calendarReadAction } from "./calendar.js";
import { NoticeDigestStore, noticeDigestAction } from "./notice-digest.js";

// The digest worker's composition ports: both of its stores run over
// the vault alone, so OBJECTS is the only port the composition needs.
export interface DigestPorts extends WorkerEnvPorts {
  OBJECTS?: ObjectStorePort;
  RELEASE?: string;
}

export function composeDigestActions(
  env: DigestPorts,
): ReadonlyMap<string, ActionRegistration<unknown, unknown>> | null {
  if (!env.OBJECTS) return null;
  const now = (): string => new Date().toISOString();
  const release = env.RELEASE ?? "local";
  const vault = new VaultStore(env.OBJECTS);
  const calendar = new CalendarStore({ vault, now, release });
  const digest = new NoticeDigestStore({ vault, now, release });
  const registrations: ActionRegistration<unknown, unknown>[] = [
    calendarApplyAction(calendar),
    calendarReadAction(calendar),
    noticeDigestAction(digest),
  ];
  return new Map(registrations.map((action) => [action.id, action]));
}
