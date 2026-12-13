import { DurableObject } from "cloudflare:workers";
import { r2ObjectStore, type R2BucketLike } from "../../../collector/src/r2-object-store.js";
import { knowledgePort, type KnowledgeNamespace } from "./user-knowledge.js";
import type { BrowserTask } from "../../../../packages/contracts/src/browser.js";
import type { AuditCompletion, AuditEntry, AuditRecord } from "../../../../packages/contracts/src/gateway.js";
import type {
  DeploymentProviderStatus, DeploymentProviderValidation,
  DeploymentRegistrationReport, DeploymentSecretPresence,
} from "../../../../packages/providers/src/env-provider.js";
import type { TaskEnvelope } from "../../../../packages/contracts/src/task-envelope.js";
import type { ScheduleView } from "../../../../packages/core/src/task-scheduler.js";
import { UserRuntimeDO, type UserRuntimeStateLike } from "./user-runtime-do.js";
import type { CredentialMaterial } from "../../../../packages/contracts/src/credentials.js";
import type { StudentCollectionResult } from "../../../../packages/contracts/src/student-collection.js";
import type { CollectionFault } from "../../../../packages/contracts/src/collection.js";
import type {
  CollectionStatus, StudentConnectionState, VerificationStatus,
} from "./student-connection.js";

// Deployed form of the gateway state object. Workers RPC stub calls fail
// unless the receiving class extends DurableObject from "cloudflare:workers"
// (measured on the first binding deployment: every stub call threw
// "The receiving Durable Object does not support RPC, because its class was
// not declared with `extends DurableObject`"). The plain class in
// user-runtime-do.ts stays the storage-backed implementation the Node test
// suite constructs directly; this subclass keeps the deployed RPC surface
// identical by forwarding every method to that implementation, constructed
// over the real Durable Object storage. build.mjs exports this class under
// the deployed class name UserRuntimeDO (wrangler.toml, migration v1).
export class UserRuntimeDORuntime extends DurableObject {
  private readonly impl: UserRuntimeDO;

  constructor(ctx: UserRuntimeStateLike, env: unknown) {
    super(ctx, env);
    // Only string-valued env entries reach the provider port: Worker
    // secrets are strings, while bindings (namespaces, buckets) are
    // objects and are not the provider port's business.
    const strings: Record<string, string | undefined> = {};
    if (typeof env === "object" && env !== null) {
      for (const [name, value] of Object.entries(env as Record<string, unknown>)) {
        if (typeof value === "string") strings[name] = value;
      }
    }
    const bindings = env as { VAULT?: R2BucketLike; USER_KNOWLEDGE?: KnowledgeNamespace } | null;
    this.impl = new UserRuntimeDO(ctx, strings, bindings?.USER_KNOWLEDGE ? {
      knowledge: knowledgePort(bindings.USER_KNOWLEDGE), assets: bindings.VAULT && r2ObjectStore(bindings.VAULT),
    } : undefined);
  }

  fetch(request: Request): Promise<Response> {
    return this.impl.fetch();
  }

  studentFeedback(...args: Parameters<UserRuntimeDO["studentFeedback"]>) {
    return this.impl.studentFeedback(...args);
  }

  // Forwarders the deployed class lacked before GW07 (the stub members were undefined in a deployed gateway).
  loginHandoffRead(...args: Parameters<UserRuntimeDO["loginHandoffRead"]>) { return this.impl.loginHandoffRead(...args); }
  loginHandoffWrite(...args: Parameters<UserRuntimeDO["loginHandoffWrite"]>) { return this.impl.loginHandoffWrite(...args); }
  recordTaskRun(...args: Parameters<UserRuntimeDO["recordTaskRun"]>) { return this.impl.recordTaskRun(...args); }
  taskRunPending(...args: Parameters<UserRuntimeDO["taskRunPending"]>) { return this.impl.taskRunPending(...args); }
  recordTaskSettlements(...args: Parameters<UserRuntimeDO["recordTaskSettlements"]>) { return this.impl.recordTaskSettlements(...args); }
  taskRunHistory(...args: Parameters<UserRuntimeDO["taskRunHistory"]>) { return this.impl.taskRunHistory(...args); }
  quizSave(...args: Parameters<UserRuntimeDO["quizSave"]>) { return this.impl.quizSave(...args); }
  quizAnswer(...args: Parameters<UserRuntimeDO["quizAnswer"]>) { return this.impl.quizAnswer(...args); }
  quizDiagnosis(...args: Parameters<UserRuntimeDO["quizDiagnosis"]>) { return this.impl.quizDiagnosis(...args); }
  revokeSessionFence(...args: Parameters<UserRuntimeDO["revokeSessionFence"]>) { return this.impl.revokeSessionFence(...args); }

  runtimeOwnerAdopted(...args: Parameters<UserRuntimeDO["runtimeOwnerAdopted"]>) { return this.impl.runtimeOwnerAdopted(...args); }
  runtimeExportOwner(...args: Parameters<UserRuntimeDO["runtimeExportOwner"]>) { return this.impl.runtimeExportOwner(...args); }
  runtimeAdoptOwner(...args: Parameters<UserRuntimeDO["runtimeAdoptOwner"]>) { return this.impl.runtimeAdoptOwner(...args); }
  runtimeReleaseOwner(...args: Parameters<UserRuntimeDO["runtimeReleaseOwner"]>) { return this.impl.runtimeReleaseOwner(...args); }

  semanticNotebook(...args: Parameters<UserRuntimeDO["semanticNotebook"]>) {
    return this.impl.semanticNotebook(...args);
  }

  readSession(digest: string): Promise<unknown> {
    return this.impl.readSession(digest);
  }

  putSession(digest: string, session: unknown, expectedEpoch?: number): Promise<void> {
    return this.impl.putSession(digest, session, expectedEpoch);
  }

  deleteSession(digest: string): Promise<void> {
    return this.impl.deleteSession(digest);
  }

  revokeOwnerSessions(tenantId: string, userId: string): Promise<void> {
    return this.impl.revokeOwnerSessions(tenantId, userId);
  }

  beginStudentConnection(tenantId: string, userId: string, sourceDigest: string): Promise<number> {
    return this.impl.beginStudentConnection(tenantId, userId, sourceDigest);
  }

  setSessionFence(digest: string, session: unknown): Promise<void> {
    return this.impl.setSessionFence(digest, session);
  }

  revokeSessionFences(tenantId: string, userId: string): Promise<void> {
    return this.impl.revokeSessionFences(tenantId, userId);
  }

  readTask(tenantId: string, userId: string, parentRunId: string, taskId: string): Promise<unknown> {
    return this.impl.readTask(tenantId, userId, parentRunId, taskId);
  }

  putTask(task: BrowserTask): Promise<void> {
    return this.impl.putTask(task);
  }

  admitCurrent(...args: Parameters<UserRuntimeDO["admitCurrent"]>) {
    return this.impl.admitCurrent(...args);
  }

  recordAudit(record: AuditRecord): Promise<AuditEntry | null> {
    return this.impl.recordAudit(record);
  }

  completeAudit(tenantId: string, requestId: string, completion: AuditCompletion): Promise<void> {
    return this.impl.completeAudit(tenantId, requestId, completion);
  }

  beginProposal(...args: Parameters<UserRuntimeDO["beginProposal"]>) { return this.impl.beginProposal(...args); }
  finishProposalStage(...args: Parameters<UserRuntimeDO["finishProposalStage"]>) { return this.impl.finishProposalStage(...args); }
  studentTasks(...args: Parameters<UserRuntimeDO["studentTasks"]>) { return this.impl.studentTasks(...args); }

  schedule(tenantId: string, envelope: TaskEnvelope): ScheduleView {
    return this.impl.schedule(tenantId, envelope);
  }

  recordStage(tenantId: string, envelope: TaskEnvelope, stageId: string, outcome: "succeeded" | "failed"): ScheduleView {
    return this.impl.recordStage(tenantId, envelope, stageId, outcome);
  }

  providerPresence(): Promise<DeploymentSecretPresence> {
    return this.impl.providerPresence();
  }

  providerRegister(tenantId: string, userId: string): Promise<DeploymentRegistrationReport> {
    return this.impl.providerRegister(tenantId, userId);
  }

  providerStatus(tenantId: string, userId: string): Promise<DeploymentProviderStatus> {
    return this.impl.providerStatus(tenantId, userId);
  }

  providerValidate(tenantId: string, userId: string, connectionId: string): Promise<DeploymentProviderValidation> {
    return this.impl.providerValidate(tenantId, userId, connectionId);
  }

  studentSealCredential(tenantId: string, userId: string, material: CredentialMaterial, expectedEpoch?: number): Promise<void> {
    return this.impl.studentSealCredential(tenantId, userId, material, expectedEpoch);
  }

  studentConnectionStatus(tenantId: string, userId: string): Promise<StudentConnectionState> {
    return this.impl.studentConnectionStatus(tenantId, userId);
  }

  studentRecordVerification(tenantId: string, userId: string, status: VerificationStatus, reason: string | null, expectedEpoch?: number): Promise<void> {
    return this.impl.studentRecordVerification(tenantId, userId, status, reason, expectedEpoch);
  }

  studentRecordCollection(tenantId: string, userId: string, status: CollectionStatus, reason: string | null, expectedEpoch?: number, result?: StudentCollectionResult, fault?: CollectionFault, expectedResultSequence?: number | null): Promise<void> {
    return this.impl.studentRecordCollection(tenantId, userId, status, reason, expectedEpoch, result, fault, expectedResultSequence);
  }

  studentRevokeCredential(tenantId: string, userId: string, expectedEpoch?: number): Promise<boolean> {
    return this.impl.studentRevokeCredential(tenantId, userId, expectedEpoch);
  }

  studentDisconnect(tenantId: string, userId: string, expectedEpoch?: number): Promise<boolean> {
    return this.impl.studentDisconnect(tenantId, userId, expectedEpoch);
  }
}
