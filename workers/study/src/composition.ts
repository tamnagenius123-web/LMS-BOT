import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { WorkerEnvPorts } from "../../../packages/core/src/worker-entrypoint.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { PageProgressStore } from "../../../packages/vault/src/progress.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { StudyPageBuildStore, buildStudyPageAction } from "./build-page.js";
import {
  StudyPublishStore, markStudyUnitReadAction, publishStudyPageAction, readPublicationAction,
  readStudyProgressAction,
} from "./publish.js";

// The study worker's composition ports. Publishing runs over the vault
// plus the SQL progress store; page building also needs the model port
// (the metered broker adapter), which a provider unit supplies.
export interface StudyPorts extends WorkerEnvPorts {
  OBJECTS?: ObjectStorePort;
  MODEL?: ModelPort;
  // A trusted broker routing revision enables reuse across runs.
  MODEL_PROFILE_REVISION?: string;
  RELEASE?: string;
}

export function composeStudyActions(
  env: StudyPorts,
): ReadonlyMap<string, ActionRegistration<unknown, unknown>> | null {
  if (!env.OBJECTS) return null;
  const now = (): string => new Date().toISOString();
  const release = env.RELEASE ?? "local";
  const vault = new VaultStore(env.OBJECTS);
  const registrations: ActionRegistration<unknown, unknown>[] = [];
  if (env.SQL) {
    const publish = new StudyPublishStore({ vault, progress: new PageProgressStore(env.SQL), now, release });
    registrations.push(
      publishStudyPageAction(publish),
      readPublicationAction(publish),
      markStudyUnitReadAction(publish),
      readStudyProgressAction(publish),
    );
  }
  if (env.MODEL) {
    const build = new StudyPageBuildStore({ vault, model: env.MODEL, modelProfileRevision: env.MODEL_PROFILE_REVISION, now, release });
    registrations.push(buildStudyPageAction(build));
  }
  return registrations.length > 0 ? new Map(registrations.map((action) => [action.id, action])) : null;
}
