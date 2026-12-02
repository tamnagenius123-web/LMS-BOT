import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { WorkerEnvPorts } from "../../../packages/core/src/worker-entrypoint.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { CalendarStore, calendarApplyAction, calendarListAction, calendarReadAction } from "./calendar.js";
import { NoticeDigestStore, noticeDigestAction } from "./notice-digest.js";
import { NoticeClassificationStore, noticeClassificationAction } from "./notice-classification.js";

// Date extraction and calendar state need only the vault. Semantic
// classification additionally uses the existing metered model port.
export interface DigestPorts extends WorkerEnvPorts {
  OBJECTS?: ObjectStorePort;
  MODEL?: ModelPort;
  MODEL_PROFILE_REVISION?: string;
  NOTICE_POLICY_REVISION?: string;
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
    calendarListAction(calendar),
    noticeDigestAction(digest),
  ];
  if (env.MODEL) {
    registrations.push(noticeClassificationAction(new NoticeClassificationStore({
      vault, model: env.MODEL, now, release,
      modelProfileRevision: env.MODEL_PROFILE_REVISION,
      policyRevision: env.NOTICE_POLICY_REVISION,
    })));
  }
  return new Map(registrations.map((action) => [action.id, action]));
}
