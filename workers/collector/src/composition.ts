import type { CollectionPort, CollectionStore } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { CredentialBindingPort } from "../../../packages/contracts/src/sessions.js";
import type { WorkerEnvPorts } from "../../../packages/core/src/worker-entrypoint.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { DEFAULT_FANOUT_POLICY, fanoutAction, type FanoutPolicy } from "./fanout.js";
import {
  SessionStore, sessionIssueAction, sessionRevokeAction, sessionValidateAction, type SessionPolicy,
} from "./session.js";
import { TimetableStore, timetableReadAction, timetableSyncAction } from "./timetable.js";

// The collector's composition ports. Registrations are built only when
// every port they need is bound; with none bound the entrypoint answers
// 503 worker_unavailable.
export interface CollectorPorts extends WorkerEnvPorts {
  OBJECTS?: ObjectStorePort;
  SESSION_POLICY?: SessionPolicy;
  CREDENTIAL_BINDING?: CredentialBindingPort;
  COLLECTION_SOURCE?: CollectionPort;
  COLLECTION_STORE?: CollectionStore;
  FANOUT_POLICY?: FanoutPolicy;
  RELEASE?: string;
}

export function composeCollectorActions(
  env: CollectorPorts,
): ReadonlyMap<string, ActionRegistration<unknown, unknown>> | null {
  const actions = new Map<string, ActionRegistration<unknown, unknown>>();
  const add = (action: ActionRegistration<unknown, unknown>): void => {
    actions.set(action.id, action);
  };
  const now = (): string => new Date().toISOString();
  const release = env.RELEASE ?? "local";
  if (env.OBJECTS) {
    const timetable = new TimetableStore(new VaultStore(env.OBJECTS), { now, release });
    add(timetableSyncAction(timetable));
    add(timetableReadAction(timetable));
  }
  if (env.SQL && env.SESSION_POLICY && env.CREDENTIAL_BINDING) {
    const sessions = new SessionStore(env.SQL, env.SESSION_POLICY, env.CREDENTIAL_BINDING);
    add(sessionIssueAction(sessions));
    add(sessionValidateAction(sessions));
    add(sessionRevokeAction(sessions));
  }
  if (env.COLLECTION_SOURCE && env.COLLECTION_STORE) {
    add(fanoutAction({
      source: env.COLLECTION_SOURCE,
      store: env.COLLECTION_STORE,
      now,
      release,
      policy: env.FANOUT_POLICY ?? DEFAULT_FANOUT_POLICY,
    }));
  }
  return actions.size > 0 ? actions : null;
}
