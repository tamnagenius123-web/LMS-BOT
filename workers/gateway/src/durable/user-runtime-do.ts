import { browserTaskSchema, type BrowserTask } from "../../../../packages/contracts/src/browser.js";
import type { AuditCompletion, AuditEntry, AuditRecord } from "../../../../packages/contracts/src/gateway.js";
import {
  DeploymentProviderEnv, deploymentSecretPresence,
  type DeploymentProviderStatus, type DeploymentProviderValidation,
  type DeploymentRegistrationReport, type DeploymentSecretPresence,
} from "../../../../packages/providers/src/env-provider.js";
import { SqliteAudit } from "../../../../packages/vault/src/sql-audit.js";
import { FeedbackInbox, type FeedbackCommand, type FeedbackReply } from "../../../../packages/vault/src/feedback-inbox.js";
import { ExplicitFeedback } from "../../../../packages/vault/src/explicit-feedback.js";
import { QuizAttempts } from "../../../../packages/vault/src/quiz-attempts.js";
import { diagnoseResponses } from "../../../../packages/core/src/weakness-diagnosis.js";
import type { ExamItem, QuizAttemptInput } from "../../../../packages/contracts/src/exam-prep.js";
import { TaskTelemetry, taskRunTenant, type TaskRollup, type TaskRunInput, type TaskRunSettlement, type TaskRunView } from "../../../../packages/vault/src/task-telemetry.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { browserTaskActionId, currentAppSession, type BrowserAuthEnv, type QueueAuthority } from "../browser-auth.js";
import { hashValue } from "../../../../packages/core/src/collection.js";
import { doSqlPort, type DoStorageLike } from "./do-sql.js";
import { TaskScheduleStore } from "./task-schedule-store.js";
import { semanticNotebook, type NotebookSemanticInput, type NotebookSemanticResult } from "./notebook-semantic.js";
import type { NotebookDensePort } from "./user-knowledge.js";
import type { CourseEmbeddingBindings } from "./course-embedding-runtime.js";
import type { CourseOwner } from "./course-embedding-policy.js";
import { isAppTenant } from "./authority-scope.js";
import { adoptOwnerRows, exportOwnerRows, ownerAdopted, prepareAdoption, releaseOwnerRows,
  type Owner, type OwnerRowBatch } from "./runtime-owner-rows.js";
import type { CredentialMaterial } from "../../../../packages/contracts/src/credentials.js";
import type { StudentCollectionResult } from "../../../../packages/contracts/src/student-collection.js";
import type { CollectionFault } from "../../../../packages/contracts/src/collection.js";
import {
  StudentConnectionStore,
  type CollectionStatus, type StudentConnectionState, type VerificationStatus,
} from "./student-connection.js";
import { UserRuntimeAdmission } from "./user-runtime.js";
import { SessionFences } from "./session-fences.js";
import { LoginHandoffStore } from "./login-handoff-store.js";
import type { LoginHandoff } from "../../../../packages/contracts/src/login-handoff.js";
import type { HandoffStorePort } from "../login-handoff.js";
import type { TaskEnvelope } from "../../../../packages/contracts/src/task-envelope.js";
import type { ScheduleView } from "../../../../packages/core/src/task-scheduler.js";

const digestPattern = /^[0-9a-f]{64}$/;

// APP_SESSIONS implementor. Rows are keyed by the SHA-256 hex digest of
// the session cookie value; the stored JSON is the session record the
// browser-task handler validates on every read.
export class AppSessionStore {
  constructor(private readonly sql: SqlPort) {
    sql.run(
      "CREATE TABLE IF NOT EXISTS app_sessions (digest TEXT PRIMARY KEY, session_json TEXT NOT NULL) STRICT",
    );
  }

  async readSession(digest: string): Promise<unknown> { return this.current(digest); }

  current(digest: string): unknown {
    const [row] = this.sql.rows("SELECT session_json FROM app_sessions WHERE digest = ?", digest);
    return row === undefined ? null : (JSON.parse(row.session_json as string) as unknown);
  }

  async putSession(digest: string, session: unknown): Promise<void> {
    if (!digestPattern.test(digest)) {
      throw new TypeError("session key must be a lowercase SHA-256 hex digest");
    }
    this.sql.run(
      `INSERT INTO app_sessions (digest, session_json) VALUES (?, ?)
       ON CONFLICT(digest) DO UPDATE SET session_json = excluded.session_json`,
      digest,
      JSON.stringify(session),
    );
  }

  async deleteSession(digest: string): Promise<void> {
    this.sql.run("DELETE FROM app_sessions WHERE digest = ?", digest);
  }

  revokeOwnerSessions(tenantId: string, userId: string): void {
    this.sql.run(`DELETE FROM app_sessions WHERE CASE WHEN json_valid(session_json)
      THEN json_extract(session_json, '$.tenantId') = ? AND json_extract(session_json, '$.userId') = ?
      ELSE 0 END`, tenantId, userId);
  }
}

// BROWSER_TASKS implementor. A task is readable only under the exact
// tenant, user, parent run and task id it was stored with.
export class BrowserTaskStore {
  constructor(private readonly sql: SqlPort) {
    sql.run(
      `CREATE TABLE IF NOT EXISTS browser_tasks (
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        parent_run_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        task_json TEXT NOT NULL,
        PRIMARY KEY (tenant_id, user_id, parent_run_id, task_id)
      ) STRICT`,
    );
  }

  async readTask(tenantId: string, userId: string, parentRunId: string, taskId: string): Promise<unknown> {
    return this.current(tenantId, userId, parentRunId, taskId);
  }

  current(tenantId: string, userId: string, parentRunId: string, taskId: string): unknown {
    const [row] = this.sql.rows(
      `SELECT task_json FROM browser_tasks
       WHERE tenant_id = ? AND user_id = ? AND parent_run_id = ? AND task_id = ?`,
      tenantId,
      userId,
      parentRunId,
      taskId,
    );
    return row === undefined ? null : (JSON.parse(row.task_json as string) as unknown);
  }

  async putTask(task: BrowserTask): Promise<void> {
    const parsed = browserTaskSchema.parse(task);
    this.sql.run(
      `INSERT INTO browser_tasks (tenant_id, user_id, parent_run_id, task_id, task_json) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(tenant_id, user_id, parent_run_id, task_id) DO UPDATE SET task_json = excluded.task_json`,
      parsed.tenantId,
      parsed.userId,
      parsed.parentRunId,
      parsed.taskId,
      JSON.stringify(parsed),
    );
  }
}

export interface UserRuntimeStateLike {
  storage: DoStorageLike;
  id?: { toString(): string };
}

// The gateway state object. One instance holds the session store, the
// browser task store, the persistent audit and per-owner admission over
// a single DO SQLite database, so a browser task is admitted only after
// its audit row and its stored task live in the same durable place.
// Tenancy is logical: every row carries its tenant and user scope.
export class UserRuntimeDO {
  private readonly sql: SqlPort;
  private readonly feedback: FeedbackInbox;
  private readonly runs: TaskTelemetry;
  private readonly sessions: AppSessionStore;
  private readonly sessionFences: SessionFences;
  private readonly tasks: BrowserTaskStore;
  private readonly audit: SqliteAudit;
  private readonly admissions = new Map<string, UserRuntimeAdmission>();
  private readonly schedules: TaskScheduleStore;
  private readonly studentConnections: StudentConnectionStore;
  private readonly loginHandoffs: LoginHandoffStore;
  private readonly quizzes: QuizAttempts;
  private readonly instance: string | null;

  constructor(
    state: UserRuntimeStateLike,
    private readonly env: Readonly<Record<string, string | undefined>> = {},
    private readonly embedding?: Pick<CourseEmbeddingBindings, "assets" | "http"> & { knowledge: NotebookDensePort },
  ) {
    this.sql = doSqlPort(state.storage);
    const runs = this.runs = new TaskTelemetry(this.sql);
    this.feedback = new FeedbackInbox(this.sql, Date.now,
      new ExplicitFeedback(this.sql, (owner, runId) => runs.run(taskRunTenant(owner), runId)));
    this.sessions = new AppSessionStore(this.sql);
    this.sessionFences = new SessionFences(this.sql);
    this.tasks = new BrowserTaskStore(this.sql);
    this.audit = new SqliteAudit(this.sql);
    this.schedules = new TaskScheduleStore(this.sql);
    this.studentConnections = new StudentConnectionStore(this.sql, this.env);
    this.loginHandoffs = new LoginHandoffStore(this.sql);
    this.quizzes = new QuizAttempts(this.sql);
    prepareAdoption(this.sql);
    this.instance = state.id?.toString() ?? null;
    this.sql.run(`CREATE TABLE IF NOT EXISTS legacy_connection_epochs (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, epoch INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, user_id)) STRICT`);
  }

  // GW07 read-through: a tenant shard adopts its owner's rows from the shared instance once, in bounded batches.
  async runtimeOwnerAdopted(owner: Owner): Promise<boolean> { return ownerAdopted(this.sql, owner); }
  async runtimeExportOwner(owner: Owner, limit: number): Promise<OwnerRowBatch[]> {
    if (!isAppTenant(owner.tenantId)) throw new Error("only app tenants move to a runtime shard");
    return exportOwnerRows(this.sql, owner, limit);
  }
  async runtimeAdoptOwner(owner: Owner, batches: readonly OwnerRowBatch[], complete: boolean): Promise<{ present: number; instance: string | null }> {
    if (!isAppTenant(owner.tenantId)) throw new Error("only app tenants move to a runtime shard");
    return { present: adoptOwnerRows(this.sql, owner, batches, complete), instance: this.instance };
  }
  /** Deletes the exported rows once another, identified instance holds them; null when that cannot be shown. */
  async runtimeReleaseOwner(owner: Owner, batches: readonly OwnerRowBatch[], adopter: string | null): Promise<number | null> {
    if (!isAppTenant(owner.tenantId) || adopter === null || this.instance === null || adopter === this.instance) return null;
    return releaseOwnerRows(this.sql, owner, batches);
  }

  // Issue #833 handoff leases, one per owner key.
  async loginHandoffRead(key: string): Promise<LoginHandoff | null> { return this.loginHandoffs.read(key); }
  async loginHandoffWrite(key: string, handoff: LoginHandoff): Promise<void> { this.loginHandoffs.write(key, handoff); }

  async fetch(): Promise<Response> {
    return Response.json({ ok: false, error: { code: "rpc_only" } }, { status: 404 });
  }

  // TF01 run record for one student task, filed under that student; idempotent by attemptId.
  async recordTaskRun(owner: {tenantId: string; userId: string}, run: TaskRunInput): Promise<"recorded" | "already-recorded"> {
    return this.runs.record(taskRunTenant(owner), run);
  }

  // TF01.2: the owner's linked model requests not yet settled, and the ledger's answer appended as events.
  async taskRunPending(owner: {tenantId: string; userId: string}, sinceDay: string): Promise<string[]> {
    return this.runs.pendingRequests(taskRunTenant(owner), sinceDay);
  }
  async recordTaskSettlements(owner: {tenantId: string; userId: string}, events: readonly TaskRunSettlement[]): Promise<void> {
    const tenant = taskRunTenant(owner);
    for (const event of events) this.runs.recordSettlement(tenant, event);
  }

  // TF01.1: the owner's own recent attempts and today's rollup, read under that owner's key only.
  async taskRunHistory(owner: {tenantId: string; userId: string}, today: string, sinceDay: string, limit: number):
    Promise<{ attempts: TaskRunView[]; rollup: TaskRollup }> {
    const tenant = taskRunTenant(owner);
    return { attempts: this.runs.recent(tenant, sinceDay, limit), rollup: this.runs.dailyRollup(tenant, today) };
  }

  // SK05.3: a board quiz's validated items, its attempts and reveals, under that student's own key only.
  async quizSave(owner: {tenantId: string; userId: string}, quizId: string, items: readonly ExamItem[]): Promise<void> {
    this.quizzes.save(owner, quizId, items);
  }
  async quizAnswer(owner: {tenantId: string; userId: string}, input: QuizAttemptInput) { return this.quizzes.answer(owner, input); }
  // SK07.1: the owner's own provisional diagnosis, read only (no model call, no learner-memory write).
  async quizDiagnosis(owner: {tenantId: string; userId: string}) {
    const { responses, items } = this.quizzes.ownerResponses(owner);
    return diagnoseResponses(responses, items);
  }

  async studentFeedback(owner: {tenantId: string; userId: string}, command: FeedbackCommand): Promise<FeedbackReply> {
    return this.feedback.execute(owner, command);
  }

  async semanticNotebook(owner: CourseOwner, digest: string, input: NotebookSemanticInput): Promise<NotebookSemanticResult> {
    if (!this.embedding) {
      if (input.kind === "prepare") return { kind: "prepare", state: "unavailable" };
      return input.kind === "current" ? { kind: "current", current: false } : { kind: "query", receipt: null };
    }
    return semanticNotebook(owner, digest, input, { ...this.embedding, sql: this.sql, env: this.env,
      readSession: key => isAppTenant(owner.tenantId) ? this.sessionFences.current(key) : this.sessions.current(key) }, this.embedding.knowledge);
  }

  readSession(digest: string): Promise<unknown> {
    return this.sessions.readSession(digest);
  }

  async putSession(digest: string, session: unknown, expectedEpoch?: number): Promise<void> {
    if (expectedEpoch !== undefined) {
      const parsed = currentAppSession(session);
      if (!parsed) throw new TypeError("invalid legacy session");
      this.assertConnectionEpoch(parsed.tenantId, parsed.userId, expectedEpoch);
    }
    return this.sessions.putSession(digest, session);
  }

  deleteSession(digest: string): Promise<void> {
    return this.sessions.deleteSession(digest);
  }

  async revokeOwnerSessions(tenantId: string, userId: string): Promise<void> {
    this.sessions.revokeOwnerSessions(tenantId, userId);
  }

  async beginStudentConnection(tenantId: string, userId: string, sourceDigest: string): Promise<number> {
    return this.sql.transaction(() => {
      const session = currentAppSession(this.sessions.current(sourceDigest));
      if (!session || session.tenantId !== tenantId || session.userId !== userId || !session.studentMemoryVerified)
        throw new Error("legacy source session is no longer current");
      return this.advanceConnectionEpoch(tenantId, userId);
    });
  }

  async setSessionFence(digest: string, session: unknown): Promise<void> {
    this.sessionFences.grant(digest, session);
  }

  async revokeSessionFence(digest: string): Promise<void> {
    this.sessionFences.revokeDigest(digest);
  }

  async revokeSessionFences(tenantId: string, userId: string): Promise<void> {
    this.sessionFences.revoke(tenantId, userId);
  }

  readTask(tenantId: string, userId: string, parentRunId: string, taskId: string): Promise<unknown> {
    return this.tasks.readTask(tenantId, userId, parentRunId, taskId);
  }

  putTask(task: BrowserTask): Promise<void> {
    return this.tasks.putTask(task);
  }

  async admitCurrent(input: BrowserTask, authority: QueueAuthority): Promise<boolean> {
    const task = browserTaskSchema.parse(input);
    const digest = await hashValue([browserTaskActionId, "gateway", task.tenantId, [], task]);
    return this.admissionFor(task).admitIfCurrent(task, () => {
      const session = currentAppSession(task.tenantId.startsWith("app:")
        ? this.sessionFences.current(authority.sessionDigest) : this.sessions.current(authority.sessionDigest));
      if (!session || session.tenantId !== task.tenantId || session.userId !== task.userId
          || !session.enabledCapabilities.includes("read-source")) return false;
      const current = this.tasks.current(task.tenantId, task.userId, task.parentRunId, task.taskId);
      if (JSON.stringify(current) !== JSON.stringify(task)) return false;
      return this.sql.rows(`SELECT 1 FROM action_audit WHERE tenant_id=? AND user_id=? AND request_id=?
        AND action_id=? AND plugin_id='gateway' AND request_hash=? AND outcome='allowed' AND execution IS NULL`,
        task.tenantId, task.userId, authority.auditId, browserTaskActionId, digest).length === 1;
    });
  }

  recordAudit(record: AuditRecord): Promise<AuditEntry | null> {
    return this.audit.record(record);
  }

  completeAudit(tenantId: string, requestId: string, completion: AuditCompletion): Promise<void> {
    return this.audit.complete(tenantId, requestId, completion);
  }

  // The env-provider port (BE04): the deployment's secret inventory is
  // read from this object's own env (Worker secrets reach the Durable
  // Object of the same Worker), sealed into the BK02 vault over this
  // object's SQLite, and validated through the BK05.1 documented checks.
  // Secret values never cross the RPC boundary — only presence booleans,
  // fingerprints, registration states and nonsecret readbacks do.
  async providerPresence(): Promise<DeploymentSecretPresence> {
    return deploymentSecretPresence(this.env);
  }

  async providerRegister(tenantId: string, userId: string): Promise<DeploymentRegistrationReport> {
    return this.providerEnv().registerDeploymentConnections(tenantId, userId);
  }

  async providerStatus(tenantId: string, userId: string): Promise<DeploymentProviderStatus> {
    return this.providerEnv().status(tenantId, userId);
  }

  providerValidate(tenantId: string, userId: string, connectionId: string): Promise<DeploymentProviderValidation> {
    return this.providerEnv().validate(tenantId, userId, connectionId);
  }

  // The student connection port (BE07): the user's LMS credential is
  // sealed into this object's vault (U18 envelope under the deployment
  // master key, the BE04 pattern) and the nonsecret connection record
  // is kept beside it. Submitted material crosses this internal RPC
  // boundary exactly once, at submission, on its way into the vault;
  // nothing secret is ever read back across it — status reads return
  // presence, the submitted loginId and recorded outcomes only.
  async studentSealCredential(tenantId: string, userId: string, material: CredentialMaterial, expectedEpoch?: number): Promise<void> {
    this.assertConnectionEpoch(tenantId, userId, expectedEpoch);
    this.studentConnections.sealCredential(tenantId, userId, material);
  }

  async studentConnectionStatus(tenantId: string, userId: string): Promise<StudentConnectionState> {
    return { ...this.studentConnections.connectionState(tenantId, userId), generation: this.connectionEpoch(tenantId, userId) };
  }

  async studentRecordVerification(tenantId: string, userId: string, status: VerificationStatus, reason: string | null, expectedEpoch?: number): Promise<void> {
    this.assertConnectionEpoch(tenantId, userId, expectedEpoch);
    this.studentConnections.recordVerification(tenantId, userId, status, reason);
  }

  async studentRecordCollection(tenantId: string, userId: string, status: CollectionStatus, reason: string | null, expectedEpoch?: number, result?: StudentCollectionResult, fault?: CollectionFault, expectedResultSequence?: number | null): Promise<void> {
    this.assertConnectionEpoch(tenantId, userId, expectedEpoch);
    this.studentConnections.recordCollection(tenantId, userId, status, reason, result, fault, expectedResultSequence);
  }

  async studentRevokeCredential(tenantId: string, userId: string, expectedEpoch?: number): Promise<boolean> {
    this.sql.transaction(() => this.advanceConnectionEpoch(tenantId, userId, expectedEpoch));
    return this.studentConnections.revokeCredential(tenantId, userId);
  }

  async studentDisconnect(tenantId: string, userId: string, expectedEpoch?: number): Promise<boolean> {
    this.sql.transaction(() => this.advanceConnectionEpoch(tenantId, userId, expectedEpoch));
    return this.studentConnections.disconnect(tenantId, userId);
  }

  private connectionEpoch(tenantId: string, userId: string): number {
    const [row] = this.sql.rows("SELECT epoch FROM legacy_connection_epochs WHERE tenant_id = ? AND user_id = ?", tenantId, userId);
    return row ? Number(row.epoch) : 0;
  }

  private assertConnectionEpoch(tenantId: string, userId: string, expectedEpoch?: number): void {
    if (expectedEpoch !== undefined && (!Number.isSafeInteger(expectedEpoch) || expectedEpoch < 0
        || expectedEpoch !== this.connectionEpoch(tenantId, userId))) throw new Error("legacy connection epoch changed");
  }

  private advanceConnectionEpoch(tenantId: string, userId: string, expectedEpoch?: number): number {
    this.assertConnectionEpoch(tenantId, userId, expectedEpoch);
    const epoch = this.connectionEpoch(tenantId, userId) + 1;
    if (!Number.isSafeInteger(epoch)) throw new Error("legacy connection epoch exhausted");
    this.sql.run(`INSERT INTO legacy_connection_epochs VALUES (?, ?, ?)
      ON CONFLICT(tenant_id, user_id) DO UPDATE SET epoch = excluded.epoch`, tenantId, userId, epoch);
    this.sessions.revokeOwnerSessions(tenantId, userId);
    return epoch;
  }

  private providerEnv(): DeploymentProviderEnv {
    return new DeploymentProviderEnv(this.sql, this.env);
  }

  beginProposal(...args: Parameters<TaskScheduleStore["beginProposal"]>) { return this.schedules.beginProposal(...args); }
  finishProposalStage(...args: Parameters<TaskScheduleStore["finishProposalStage"]>) { return this.schedules.finishProposalStage(...args); }
  studentTasks(...args: Parameters<TaskScheduleStore["studentTasks"]>) { return this.schedules.studentTasks(...args); }

  schedule(tenantId: string, envelope: TaskEnvelope): ScheduleView {
    return this.schedules.schedule(tenantId, envelope);
  }

  recordStage(tenantId: string, envelope: TaskEnvelope, stageId: string, outcome: "succeeded" | "failed"): ScheduleView {
    return this.schedules.record(tenantId, envelope, stageId, outcome);
  }

  private admissionFor(task: BrowserTask): UserRuntimeAdmission {
    const key = task.tenantId + "\n" + task.userId;
    let admission = this.admissions.get(key);
    if (admission === undefined) {
      admission = new UserRuntimeAdmission(this.sql, { tenantId: task.tenantId, userId: task.userId });
      this.admissions.set(key, admission);
    }
    return admission;
  }
}

export interface UserRuntimeStubLike {
  beginProposal?(...args: Parameters<TaskScheduleStore["beginProposal"]>): Promise<ReturnType<TaskScheduleStore["beginProposal"]>> | ReturnType<TaskScheduleStore["beginProposal"]>;
  finishProposalStage?(...args: Parameters<TaskScheduleStore["finishProposalStage"]>): Promise<ReturnType<TaskScheduleStore["finishProposalStage"]>> | ReturnType<TaskScheduleStore["finishProposalStage"]>;
  studentTasks?(...args: Parameters<TaskScheduleStore["studentTasks"]>): Promise<ReturnType<TaskScheduleStore["studentTasks"]>> | ReturnType<TaskScheduleStore["studentTasks"]>;

  semanticNotebook?: UserRuntimeDO["semanticNotebook"];
  studentFeedback: UserRuntimeDO["studentFeedback"];
  recordTaskRun?: UserRuntimeDO["recordTaskRun"];
  taskRunHistory?: UserRuntimeDO["taskRunHistory"];
  taskRunPending?: UserRuntimeDO["taskRunPending"];
  recordTaskSettlements?: UserRuntimeDO["recordTaskSettlements"];
  quizSave?: UserRuntimeDO["quizSave"];
  quizAnswer?: UserRuntimeDO["quizAnswer"];
  quizDiagnosis?: UserRuntimeDO["quizDiagnosis"];
  runtimeOwnerAdopted?: UserRuntimeDO["runtimeOwnerAdopted"];
  runtimeExportOwner?: UserRuntimeDO["runtimeExportOwner"];
  runtimeAdoptOwner?: UserRuntimeDO["runtimeAdoptOwner"];
  runtimeReleaseOwner?: UserRuntimeDO["runtimeReleaseOwner"];
  setSessionFence(digest: string, session: unknown): Promise<void>;
  revokeSessionFences(tenantId: string, userId: string): Promise<void>;
  revokeSessionFence(digest: string): Promise<void>;
  revokeOwnerSessions(tenantId: string, userId: string): Promise<void>;
  beginStudentConnection(tenantId: string, userId: string, sourceDigest: string): Promise<number>;
  readSession(digest: string): Promise<unknown>;
  putSession(digest: string, session: unknown, expectedEpoch?: number): Promise<void>;
  readTask(tenantId: string, userId: string, parentRunId: string, taskId: string): Promise<unknown>;
  putTask(task: BrowserTask): Promise<void>;
  admitCurrent(task: BrowserTask, authority: QueueAuthority): Promise<boolean>;
  recordAudit(record: AuditRecord): Promise<AuditEntry | null>;
  completeAudit(tenantId: string, requestId: string, completion: AuditCompletion): Promise<void>;
  providerPresence(): Promise<DeploymentSecretPresence>;
  providerRegister(tenantId: string, userId: string): Promise<DeploymentRegistrationReport>;
  providerStatus(tenantId: string, userId: string): Promise<DeploymentProviderStatus>;
  providerValidate(tenantId: string, userId: string, connectionId: string): Promise<DeploymentProviderValidation>;
  deleteSession(digest: string): Promise<void>;
  studentSealCredential(tenantId: string, userId: string, material: CredentialMaterial, expectedEpoch?: number): Promise<void>;
  studentConnectionStatus(tenantId: string, userId: string): Promise<StudentConnectionState>;
  studentRecordVerification(tenantId: string, userId: string, status: VerificationStatus, reason: string | null, expectedEpoch?: number): Promise<void>;
  studentRecordCollection(tenantId: string, userId: string, status: CollectionStatus, reason: string | null, expectedEpoch?: number, result?: StudentCollectionResult, fault?: CollectionFault, expectedResultSequence?: number | null): Promise<void>;
  studentRevokeCredential(tenantId: string, userId: string, expectedEpoch?: number): Promise<boolean>;
  studentDisconnect(tenantId: string, userId: string, expectedEpoch?: number): Promise<boolean>;
  loginHandoffRead?(key: string): Promise<LoginHandoff | null>;
  loginHandoffWrite?(key: string, handoff: LoginHandoff): Promise<void>;
}

export interface UserRuntimeNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): UserRuntimeStubLike;
}

// Builds the full BrowserAuthEnv from the state-object namespace, so the
// deployed gateway resolves sessions, tasks, admission and audit from
// the durable object instead of failing closed with 503.
export function runtimeBrowserEnv(
  namespace: UserRuntimeNamespaceLike,
  instanceName = "gateway",
): Required<BrowserAuthEnv> {
  const stub = namespace.get(namespace.idFromName(instanceName));
  return {
    APP_SESSIONS: { readSession: (digest) => stub.readSession(digest) },
    BROWSER_TASKS: {
      readTask: (tenantId, userId, parentRunId, taskId) => stub.readTask(tenantId, userId, parentRunId, taskId),
    },
    BROWSER_ADMISSION: { admitCurrent: (task, authority) => stub.admitCurrent(task, authority) },
    BROWSER_AUDIT: {
      record: (record) => stub.recordAudit(record),
      complete: (tenantId, requestId, completion) => stub.completeAudit(tenantId, requestId, completion),
    },
  };
}

// The handoff lease store (issue #833) on the shared runtime object:
// pending owners have no tenant authority yet, so leases live here.
export function runtimeLoginHandoffs(namespace: UserRuntimeNamespaceLike, instanceName = "gateway"): HandoffStorePort {
  const stub = namespace.get(namespace.idFromName(instanceName));
  return {
    read: async key => {
      if (!stub.loginHandoffRead) throw new Error("handoff store unavailable");
      return stub.loginHandoffRead(key);
    },
    write: async (key, handoff) => {
      if (!stub.loginHandoffWrite) throw new Error("handoff store unavailable");
      await stub.loginHandoffWrite(key, handoff);
    },
  };
}

// The gateway-facing shape of the env-provider port (BE04): the two
// operations the gateway's provider actions dispatch, resolved through
// the state object instead of failing closed.
export interface ProviderEnvPorts {
  PROVIDER_STATUS?: (tenantId: string, userId: string) => Promise<DeploymentProviderStatus>;
  PROVIDER_VALIDATE?: (tenantId: string, userId: string, connectionId: string) => Promise<DeploymentProviderValidation>;
}

// The gateway-facing shape of the student connection port (BE07):
// every operation the connection handlers dispatch, resolved through
// the state object instead of failing closed. Handlers consume this
// port, never the object, so tests inject the same shape directly.
export interface StudentConnectionPorts {
  prepareIdentity?(tenantId: string, userId: string, sourceDigest?: string): Promise<number>;
  abortConnection?(tenantId: string, userId: string, expectedEpoch: number): Promise<void>;
  sealCredential(tenantId: string, userId: string, material: CredentialMaterial): Promise<void>;
  connectionStatus(tenantId: string, userId: string): Promise<StudentConnectionState>;
  recordVerification(tenantId: string, userId: string, status: VerificationStatus, reason: string | null): Promise<void>;
  recordCollection(tenantId: string, userId: string, status: CollectionStatus, reason: string | null, expectedEpoch?: number, result?: StudentCollectionResult, fault?: CollectionFault, expectedResultSequence?: number | null): Promise<void>;
  revokeCredential(tenantId: string, userId: string): Promise<boolean>;
  disconnect(tenantId: string, userId: string): Promise<boolean>;
  putSession(digest: string, session: unknown): Promise<void>;
  deleteSession(digest: string): Promise<void>;
}

export function runtimeStudentConnectionEnv(
  namespace: UserRuntimeNamespaceLike,
  instanceName = "gateway",
): StudentConnectionPorts {
  const stub = namespace.get(namespace.idFromName(instanceName));
  return {
    sealCredential: (tenantId, userId, material) => stub.studentSealCredential(tenantId, userId, material),
    connectionStatus: (tenantId, userId) => stub.studentConnectionStatus(tenantId, userId),
    recordVerification: (tenantId, userId, status, reason) => stub.studentRecordVerification(tenantId, userId, status, reason),
    recordCollection: (tenantId, userId, status, reason, expectedEpoch, result, fault, expectedResultSequence) => stub.studentRecordCollection(tenantId, userId, status, reason, expectedEpoch, result, fault, expectedResultSequence),
    revokeCredential: (tenantId, userId) => stub.studentRevokeCredential(tenantId, userId),
    disconnect: (tenantId, userId) => stub.studentDisconnect(tenantId, userId),
    putSession: (digest, session) => stub.putSession(digest, session),
    deleteSession: (digest) => stub.deleteSession(digest),
  };
}

export function runtimeProviderEnv(
  namespace: UserRuntimeNamespaceLike,
  instanceName = "gateway",
): Required<ProviderEnvPorts> {
  const stub = namespace.get(namespace.idFromName(instanceName));
  return {
    PROVIDER_STATUS: (tenantId, userId) => stub.providerStatus(tenantId, userId),
    PROVIDER_VALIDATE: (tenantId, userId, connectionId) => stub.providerValidate(tenantId, userId, connectionId),
  };
}
