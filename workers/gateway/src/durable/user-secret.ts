import type { CredentialMaterial } from "../../../../packages/contracts/src/credentials.js";
import type { ModelRequest } from "../../../../packages/contracts/src/model.js";
import type { DomainPaidAction, DomainModelAction } from "../../../../packages/contracts/src/domain-paid.js";
import type { StudentCollectionAuthority } from "../../../../packages/contracts/src/student-collection.js";
import type { SpeechChunk, SpeechProfile } from "../../../../packages/contracts/src/speech.js";
import type { SpeechAudioPort } from "../../../../packages/providers/src/openrouter-speech.js";
import { DomainPaidFunding, paidReply } from "./domain-paid-funding.js";
import { lastReceiptRow, paidAttemptSince } from "./settled-call-cost.js";
import { linkPaidRequests, linkPaidRun, paidReceiptRow, paidRequestStates, type PaidRequestState } from "../../../../packages/vault/src/paid-request-links.js";
import type { StudentCollectionResult } from "../../../../packages/contracts/src/student-collection.js";
import type { CollectionFault } from "../../../../packages/contracts/src/collection.js";
import {
  DEPLOYMENT_MASTER_KEY_ENV, DeploymentProviderEnv, type DeploymentProviderStatus, type DeploymentProviderValidation,
  type DeploymentRegistrationReport, type DeploymentSecretPresence,
} from "../../../../packages/providers/src/env-provider.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { readPaidUsage } from "../../../../packages/vault/src/paid-counter.js";
import { isAppTenant } from "./authority-scope.js";
import { generateFundedStudentProposal, studentProposalReady } from "./student-proposal-model.js";
import { StudentAiKeyStore } from "./student-ai-key.js";
import type { StudentAiKeyView } from "../../../../packages/contracts/src/student-ai-key.js";
import type { StudentModelPlanView } from "../../../../packages/contracts/src/student-model-plan.js";
import type { GoogleFetch } from "../../../../packages/providers/src/google-http.js";
import type { ObjectStorePort } from "../../../../packages/vault/src/object-store.js";
import { WorkspaceAuthority } from "./workspace-authority.js";
import { StudentConnectionStore, type CollectionStatus, type StudentConnectionState, type VerificationStatus } from "./student-connection.js";

export class UserSecretAuthority {
  private readonly students: StudentConnectionStore;
  private readonly providers: DeploymentProviderEnv;
  private readonly vaultEnv: Readonly<Record<string, string | undefined>>;
  private readonly workspace: WorkspaceAuthority;

  constructor(
    private readonly sql: SqlPort,
    env: Readonly<Record<string, string | undefined>>,
    private readonly acceptsTenant: (tenantId: string) => Promise<boolean>,
    private readonly proposalTransport?: typeof fetch,
    private readonly domainPorts?: { sessionCurrent(authority: StudentCollectionAuthority): Promise<boolean>; audio?: SpeechAudioPort; now?: () => number },
    workspacePorts: { fetch?: GoogleFetch; objects?: ObjectStorePort } = {},
  ) {
    sql.run(`CREATE TABLE IF NOT EXISTS secret_authority_scope (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL,
      epoch INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0) STRICT`);
    this.students = new StudentConnectionStore(sql, env);
    // A student's vault can unwrap its own provisioned keys, never inherit the deployment owner's keys.
    this.vaultEnv = { [DEPLOYMENT_MASTER_KEY_ENV]: env[DEPLOYMENT_MASTER_KEY_ENV] };
    this.providers = new DeploymentProviderEnv(sql, this.vaultEnv);
    this.workspace = new WorkspaceAuthority(sql, { ...this.vaultEnv, GOOGLE_OAUTH_CLIENT_ID: env.GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET: env.GOOGLE_OAUTH_CLIENT_SECRET }, (tenant, user) => this.authorize(tenant, user), workspacePorts.fetch, workspacePorts.objects);
  }

  private async authorize(tenantId: string, userId: string): Promise<void> {
    if (typeof tenantId !== "string" || !isAppTenant(tenantId) || tenantId !== userId || !await this.acceptsTenant(tenantId))
      throw new Error("secret authority scope mismatch");
    // Persist ownership independently of the namespace check, including after eviction.
    this.sql.transaction(() => {
      this.sql.run("INSERT OR IGNORE INTO secret_authority_scope (singleton, tenant_id, user_id) VALUES (1, ?, ?)", tenantId, userId);
      const [bound] = this.sql.rows("SELECT tenant_id, user_id FROM secret_authority_scope WHERE singleton = 1");
      if (bound?.tenant_id !== tenantId || bound.user_id !== userId)
        throw new Error("secret authority scope mismatch");
    });
  }

  workspaceBegin(...args: Parameters<WorkspaceAuthority["workspaceBegin"]>) { return this.workspace.workspaceBegin(...args); }
  workspaceComplete(...args: Parameters<WorkspaceAuthority["workspaceComplete"]>) { return this.workspace.workspaceComplete(...args); }
  workspaceRevoke(...args: Parameters<WorkspaceAuthority["workspaceRevoke"]>) { return this.workspace.workspaceRevoke(...args); }
  workspaceRecord(...args: Parameters<WorkspaceAuthority["workspaceRecord"]>) { return this.workspace.workspaceRecord(...args); }
  workspaceReadThread(...args: Parameters<WorkspaceAuthority["workspaceReadThread"]>) { return this.workspace.workspaceReadThread(...args); }
  workspaceCreateDraft(...args: Parameters<WorkspaceAuthority["workspaceCreateDraft"]>) { return this.workspace.workspaceCreateDraft(...args); }
  workspaceAttempt(...args: Parameters<WorkspaceAuthority["workspaceAttempt"]>) { return this.workspace.workspaceAttempt(...args); }
  workspaceUploadRecording(...args: Parameters<WorkspaceAuthority["workspaceUploadRecording"]>) { return this.workspace.workspaceUploadRecording(...args); }
  workspaceCreateEvent(...args: Parameters<WorkspaceAuthority["workspaceCreateEvent"]>) { return this.workspace.workspaceCreateEvent(...args); }
  workspacePick(...args: Parameters<WorkspaceAuthority["workspacePick"]>) { return this.workspace.workspacePick(...args); }
  workspaceExportSlides(...args: Parameters<WorkspaceAuthority["workspaceExportSlides"]>) { return this.workspace.workspaceExportSlides(...args); }

  async studentBeginConnection(tenantId: string, userId: string, epoch: number): Promise<void> {
    await this.authorize(tenantId, userId);
    this.validateEpoch(epoch);
    const current = this.connectionEpoch();
    if (epoch < current.epoch || (epoch === current.epoch && current.closed)) throw new Error("secret connection epoch changed");
    this.sql.run("UPDATE secret_authority_scope SET epoch = ?, closed = 0 WHERE singleton = 1", epoch);
  }

  async studentSealCredential(tenantId: string, userId: string, material: CredentialMaterial, expectedEpoch?: number): Promise<void> {
    await this.authorize(tenantId, userId);
    this.assertCurrentEpoch(expectedEpoch);
    this.students.sealCredential(tenantId, userId, material);
  }
  async studentConnectionStatus(tenantId: string, userId: string): Promise<StudentConnectionState> {
    await this.authorize(tenantId, userId);
    return { ...this.students.connectionState(tenantId, userId), generation: this.connectionEpoch().epoch };
  }
  async studentRecordVerification(tenantId: string, userId: string, status: VerificationStatus, reason: string | null, expectedEpoch?: number): Promise<void> {
    await this.authorize(tenantId, userId);
    this.assertCurrentEpoch(expectedEpoch);
    this.students.recordVerification(tenantId, userId, status, reason);
  }
  async studentRecordCollection(tenantId: string, userId: string, status: CollectionStatus, reason: string | null, expectedEpoch?: number, result?: StudentCollectionResult, fault?: CollectionFault, expectedResultSequence?: number | null): Promise<void> {
    await this.authorize(tenantId, userId);
    this.assertCurrentEpoch(expectedEpoch);
    this.students.recordCollection(tenantId, userId, status, reason, result, fault, expectedResultSequence);
  }
  async studentRevokeCredential(tenantId: string, userId: string, epoch?: number): Promise<boolean> {
    await this.authorize(tenantId, userId);
    this.closeConnection(epoch);
    return this.students.revokeCredential(tenantId, userId);
  }
  async studentDisconnect(tenantId: string, userId: string, epoch?: number): Promise<boolean> {
    await this.authorize(tenantId, userId);
    this.closeConnection(epoch);
    return this.students.disconnect(tenantId, userId);
  }
  async providerPresence(): Promise<DeploymentSecretPresence> {
    return this.providers.presence();
  }
  async studentProposalReady(tenantId: string, userId: string) {
    await this.authorize(tenantId, userId);
    return studentProposalReady(this.sql, this.vaultEnv, tenantId, () => !this.connectionEpoch().closed);
  }
  private async domainFunding(a: StudentCollectionAuthority) {
    await this.authorize(a.tenantId, a.userId);
    return new DomainPaidFunding(this.sql, this.vaultEnv, a.tenantId, () => {
      const state = this.connectionEpoch(), student = this.students.connectionState(a.tenantId, a.userId);
      return state.epoch === a.generation && !state.closed && student.sealed && student.record?.verificationStatus === "verified";
    }, async () => !!await this.domainPorts?.sessionCurrent(a), this.proposalTransport ?? fetch, this.domainPorts?.audio, this.domainPorts?.now);
  }
  async domainPaidReady(a: StudentCollectionAuthority, action: DomainPaidAction) {
    return (await this.domainFunding(a)).ready(action);
  }
  domainGenerate(a: StudentCollectionAuthority, action: DomainModelAction, request: ModelRequest, runKey?: string) {
    // TF01.3: as for student generations, every receipt this call opened is linked to its request id, whatever the outcome.
    return this.reply(a.tenantId, async () => {
      const before = paidReceiptRow(this.sql, a.tenantId);
      try { return await (await this.domainFunding(a)).generate(action, request); }
      finally {
        linkPaidRequests(this.sql, a.tenantId, request.requestId, before);
        if (typeof runKey === "string" && runKey.length <= 256) linkPaidRun(this.sql, a.tenantId, runKey, request.requestId);
      }
    });
  }
  domainTranscribe(a: StudentCollectionAuthority, chunk: SpeechChunk, profile: SpeechProfile, attempt: number) {
    return this.reply(a.tenantId, async () => (await this.domainFunding(a)).transcribe(chunk, profile, attempt));
  }
  /** Typed replies (TF01): a thrown fault loses its code across Workers RPC, so the code travels as data. */
  generateStudentProposal(tenantId: string, userId: string, request: ModelRequest) {
    return this.reply(tenantId, () => this.generateStudentModel("proposal", tenantId, userId, request));
  }
  async assignmentDraftReady(tenantId: string, userId: string) {
    await this.authorize(tenantId, userId);
    return studentProposalReady(this.sql, this.vaultEnv, tenantId, () => !this.connectionEpoch().closed, "assignment");
  }
  generateAssignmentDraft(tenantId: string, userId: string, request: ModelRequest) {
    return this.reply(tenantId, () => this.generateStudentModel("assignment", tenantId, userId, request));
  }
  /** MY07.3: notebook answers on the student's own gateway key only; false sends the student the verified passages. */
  async notebookAnswerReady(tenantId: string, userId: string) {
    await this.authorize(tenantId, userId);
    return studentProposalReady(this.sql, this.vaultEnv, tenantId, () => !this.connectionEpoch().closed, "notebook");
  }
  /** A typed reply, so budget and reauthentication refusals keep their codes across the RPC boundary. */
  generateNotebookAnswer(tenantId: string, userId: string, request: ModelRequest) {
    return this.reply(tenantId, () => this.generateStudentModel("notebook", tenantId, userId, request));
  }
  /** The typed reply of a paid generation; this DO's own ledger says whether an unexpected error came after dispatch. */
  private reply<T>(owner: string, run: () => Promise<T>) {
    const before = lastReceiptRow(this.sql, owner);
    return paidReply(run, () => paidAttemptSince(this.sql, owner, before));
  }
  private async generateStudentModel(use: "proposal" | "assignment" | "notebook", tenantId: string, userId: string, request: ModelRequest) {
    await this.authorize(tenantId, userId);
    const { epoch } = this.connectionEpoch();
    // TF01.2: whatever the outcome, the receipts this call opened are linked to its request id (append-only).
    const before = paidReceiptRow(this.sql, tenantId);
    try {
      return await generateFundedStudentProposal(this.sql, this.vaultEnv, tenantId, request, () => {
        const state = this.connectionEpoch();
        return !state.closed && state.epoch === epoch;
      }, this.proposalTransport, use);
    } finally { linkPaidRequests(this.sql, tenantId, request.requestId, before); }
  }
  /** TF01.2: the ledger state (held or settled, derived figures only) of the student's own linked model requests. */
  async paidRequestStates(tenantId: string, userId: string, requestIds: readonly string[]): Promise<PaidRequestState[]> {
    await this.authorize(tenantId, userId);
    if (!Array.isArray(requestIds) || requestIds.length > 200 || requestIds.some(id => typeof id !== "string"))
      throw new Error("invalid request ids");
    return paidRequestStates(this.sql, tenantId, requestIds);
  }
  async providerRegister(tenantId: string, userId: string): Promise<DeploymentRegistrationReport> {
    await this.authorize(tenantId, userId);
    return this.providers.registerDeploymentConnections(tenantId, userId);
  }
  async providerStatus(tenantId: string, userId: string): Promise<DeploymentProviderStatus> {
    await this.authorize(tenantId, userId);
    return this.providers.status(tenantId, userId);
  }
  async usage(tenantId: string, userId: string, day: string) {
    await this.authorize(tenantId, userId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("invalid usage day");
    return readPaidUsage(this.sql, tenantId, day);
  }
  // The student's own SSU gateway key (BK11). The key enters here once
  // and leaves only as the Authorization header of gateway reads.
  async studentAiKeyView(tenantId: string, userId: string): Promise<StudentAiKeyView> {
    await this.authorize(tenantId, userId);
    return this.aiKeys().view(tenantId, userId);
  }
  async studentAiKeyConnect(tenantId: string, userId: string, key: string): Promise<StudentAiKeyView> {
    await this.authorize(tenantId, userId);
    if (typeof key !== "string" || !/^\S{8,512}$/.test(key)) throw new TypeError("invalid gateway key shape");
    return this.aiKeys().connect(tenantId, userId, key);
  }
  async studentAiKeyDisconnect(tenantId: string, userId: string): Promise<StudentAiKeyView> {
    await this.authorize(tenantId, userId);
    return this.aiKeys().disconnect(tenantId, userId);
  }
  // The student's own model and reasoning level per task tier on that key.
  async studentModelPlanView(tenantId: string, userId: string): Promise<StudentModelPlanView> {
    await this.authorize(tenantId, userId);
    return this.aiKeys().planView(tenantId, userId);
  }
  async studentModelPlanSet(tenantId: string, userId: string, plan: unknown): Promise<StudentModelPlanView | null> {
    await this.authorize(tenantId, userId);
    return this.aiKeys().setPlan(tenantId, userId, plan, new Date(this.domainPorts?.now?.() ?? Date.now()));
  }
  private aiKeys(): StudentAiKeyStore {
    return new StudentAiKeyStore(this.sql, this.vaultEnv, this.proposalTransport ?? fetch);
  }
  async providerValidate(tenantId: string, userId: string, connectionId: string): Promise<DeploymentProviderValidation> {
    await this.authorize(tenantId, userId);
    return this.providers.validate(tenantId, userId, connectionId);
  }

  private connectionEpoch(): { epoch: number; closed: boolean } {
    const [row] = this.sql.rows("SELECT epoch, closed FROM secret_authority_scope WHERE singleton = 1");
    if (!row) throw new Error("secret authority unbound");
    return { epoch: Number(row.epoch), closed: row.closed !== 0 };
  }

  private validateEpoch(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch < 0) throw new TypeError("invalid secret connection epoch");
  }

  private assertCurrentEpoch(expectedEpoch: number | undefined): void {
    const current = this.connectionEpoch();
    if (expectedEpoch !== undefined) this.validateEpoch(expectedEpoch);
    if (current.closed || (expectedEpoch !== undefined && expectedEpoch !== current.epoch))
      throw new Error("secret connection epoch changed");
  }

  private closeConnection(epoch: number | undefined): void {
    const current = this.connectionEpoch();
    if (epoch !== undefined) this.validateEpoch(epoch);
    if (epoch !== undefined && epoch < current.epoch) throw new Error("secret connection epoch changed");
    // Persist the fence before vault deletion, so late calls stay blocked after a crash.
    this.sql.run("UPDATE secret_authority_scope SET epoch = ?, closed = 1 WHERE singleton = 1", epoch ?? current.epoch);
  }
}

export type UserSecretStub = Pick<UserSecretAuthority,
  "studentBeginConnection" | "studentSealCredential" | "studentConnectionStatus" | "studentRecordVerification" | "studentRecordCollection"
  | "studentRevokeCredential" | "studentDisconnect" | "providerPresence" | "providerRegister" | "providerStatus" | "providerValidate"
  | "usage" | "paidRequestStates" | "generateStudentProposal" | "studentProposalReady" | "domainPaidReady" | "domainGenerate" | "domainTranscribe"
  | "generateAssignmentDraft" | "assignmentDraftReady" | "notebookAnswerReady" | "generateNotebookAnswer"
  | "studentAiKeyView" | "studentAiKeyConnect" | "studentAiKeyDisconnect" | "studentModelPlanView" | "studentModelPlanSet"
  | "workspaceBegin" | "workspaceComplete" | "workspaceRevoke" | "workspaceRecord" | "workspaceReadThread" | "workspaceCreateDraft"
  | "workspaceUploadRecording" | "workspaceCreateEvent" | "workspacePick" | "workspaceExportSlides" | "workspaceAttempt">;

export interface UserSecretNamespace {
  idFromName(name: string): { toString(): string };
  get(id: { toString(): string }): UserSecretStub;
}
