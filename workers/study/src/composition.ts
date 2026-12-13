import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { DomainModelBinding, PaidEnvelope } from "../../../packages/contracts/src/domain-paid.js";
import { boundDomainModel } from "../../../packages/core/src/domain-model.js";
import type { DomainWorkerPorts } from "../../../packages/core/src/worker-entrypoint.js";
import { domainD1Progress } from "../../../packages/vault/src/domain-d1.js";
import { PageProgressStore } from "../../../packages/vault/src/progress.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { StudyPageBuildStore, buildStudyPageAction } from "./build-page.js";
import { OfflineMappingStore, offlineMappingAction } from "./offline-mapping.js";
import { refKey } from "../../../packages/contracts/src/artifacts.js";
import { currentStudyIntent, roundStudyPacks, studyIntentKey } from "./round-evidence.js";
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
  registrations.push(offlineMappingAction(new OfflineMappingStore({ objects: env.OBJECTS, vault, now, release })));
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
    const objects = env.OBJECTS;
    const build = new StudyPageBuildStore({ vault, model, modelProfileRevision: env.MODEL_PROFILE_REVISION, now, release,
      async verifyCollection(input) {
        const packs = await roundStudyPacks(objects, input, input.collectionSnapshot!, input.courseKey);
        const latest = await currentStudyIntent(objects, await studyIntentKey(input, input.courseKey, input.weekKey));
        return latest?.runId === input.runId && packs.some(pack => pack.weekKey === input.weekKey && pack.members.length === input.members.length
          && pack.members.every((ref, i) => refKey(ref) === refKey(input.members[i]!)));
      },
    });
    const action = buildStudyPageAction(build);
    registrations.push({ ...action, async execute(input: Parameters<typeof action.execute>[0]) {
      const result = await action.execute(input);
      // The background dispatcher needs the published pin. Keep the student's generated text out of its durable audit.
      // TF01: the cost summary carries no student text and no provider account ids; the route is not
      // known here, so it is null and labelled as not attached.
      return input.collectionSnapshot && "draft" in result ? { status: result.status, draft: result.draft,
        cost: { route: null, routeNote: "not attached", model: result.detail.generation.model || null,
          accountedUSD: result.detail.generation.accountedUSD } } : result;
    } });
  }
  return registrations.length > 0 ? new Map(registrations.map((action) => [action.id, action])) : null;
}
