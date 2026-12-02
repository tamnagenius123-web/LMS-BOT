import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { DomainModelBinding, PaidEnvelope } from "../../../packages/contracts/src/domain-paid.js";
import { boundDomainModel } from "../../../packages/core/src/domain-model.js";
import type { DomainWorkerPorts } from "../../../packages/core/src/worker-entrypoint.js";
import { domainD1Progress } from "../../../packages/vault/src/domain-d1.js";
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
export interface StudyPorts extends DomainWorkerPorts {
  MODEL?: ModelPort;
  DOMAIN_MODEL?: DomainModelBinding;
  // A trusted broker routing revision enables reuse across runs.
  MODEL_PROFILE_REVISION?: string;
  RELEASE?: string;
}

export function composeStudyActions(
  env: StudyPorts,
  envelope?: PaidEnvelope,
): ReadonlyMap<string, ActionRegistration<unknown, unknown>> | null {
  if (!env.OBJECTS) return null;
  const now = (): string => new Date().toISOString();
  const release = env.RELEASE ?? "local";
  const vault = new VaultStore(env.OBJECTS);
  const registrations: ActionRegistration<unknown, unknown>[] = [];
  const progress = env.SQL ? new PageProgressStore(env.SQL) : env.DOMAIN_DB && domainD1Progress(env.DOMAIN_DB);
  if (progress) {
    const publish = new StudyPublishStore({ vault, progress, now, release });
    registrations.push(
      publishStudyPageAction(publish),
      readPublicationAction(publish),
      markStudyUnitReadAction(publish),
      readStudyProgressAction(publish),
    );
  }
  const model = env.MODEL ?? boundDomainModel(env.DOMAIN_MODEL, envelope, "study-page-builder.build");
  if (model) {
    const build = new StudyPageBuildStore({ vault, model, modelProfileRevision: env.MODEL_PROFILE_REVISION, now, release });
    registrations.push(buildStudyPageAction(build));
  }
  return registrations.length > 0 ? new Map(registrations.map((action) => [action.id, action])) : null;
}
