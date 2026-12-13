import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { DomainModelBinding, PaidEnvelope } from "../../../packages/contracts/src/domain-paid.js";
import { boundDomainModel } from "../../../packages/core/src/domain-model.js";
import type { DomainWorkerPorts } from "../../../packages/core/src/worker-entrypoint.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { CalendarStore, calendarApplyAction, calendarListAction, calendarReadAction } from "./calendar.js";
import { CalendarDecisionStore, calendarDecideAction } from "./calendar-decision.js";
import { NoticeDigestStore, noticeDigestAction } from "./notice-digest.js";
import { NoticeClassificationStore, noticeClassificationAction } from "./notice-classification.js";
import { LectureNoticeStore, lectureNoticeCompareAction } from "./lecture-notice.js";

// Date extraction and calendar state need only the vault. Semantic
// classification additionally uses the existing metered model port.
export interface DigestPorts extends DomainWorkerPorts {
  MODEL?: ModelPort;
  DOMAIN_MODEL?: DomainModelBinding;
  MODEL_PROFILE_REVISION?: string;
  NOTICE_POLICY_REVISION?: string;
  RELEASE?: string;
}

export function composeDigestActions(
  env: DigestPorts,
  envelope?: PaidEnvelope,
): ReadonlyMap<string, ActionRegistration<unknown, unknown>> | null {
  if (!env.OBJECTS) return null;
  const now = (): string => new Date().toISOString();
  const release = env.RELEASE ?? "local";
  const vault = new VaultStore(env.OBJECTS);
  const calendar = new CalendarStore({ vault, now, release }), decisions = new CalendarDecisionStore({ vault, now, release });
  const digest = new NoticeDigestStore({ vault, now, release });
  const registrations: ActionRegistration<unknown, unknown>[] = [
    calendarApplyAction(calendar),
    calendarReadAction(calendar),
    calendarListAction(calendar, decisions),
    calendarDecideAction(decisions),
    noticeDigestAction(digest),
    lectureNoticeCompareAction(new LectureNoticeStore({ objects: env.OBJECTS, vault, now, release })),
  ];
  const model = env.MODEL ?? boundDomainModel(env.DOMAIN_MODEL, envelope, "notice-digest.classify");
  if (model) {
    registrations.push(noticeClassificationAction(new NoticeClassificationStore({
      vault, model, now, release,
      modelProfileRevision: env.MODEL_PROFILE_REVISION,
      policyRevision: env.NOTICE_POLICY_REVISION,
    })));
  }
  return new Map(registrations.map((action) => [action.id, action]));
}
