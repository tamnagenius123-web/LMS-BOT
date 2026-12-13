import { DurableObject } from "cloudflare:workers";
import { authorityName } from "./authority-scope.js";
import type { UserIdentityNamespace } from "./user-identity.js";
import { currentAppSession } from "../browser-auth.js";
import { domainSpeechAudio } from "./domain-speech-audio.js";
import { r2ObjectStore, type R2BucketLike } from "../../../../packages/vault/src/r2-object-store.js";
import { doSqlPort, type DoStorageLike } from "./do-sql.js";
import { UserSecretAuthority, type UserSecretNamespace } from "./user-secret.js";

export class UserSecretDORuntime extends DurableObject {
  private readonly impl: UserSecretAuthority;
  constructor(
    ctx: { id: { toString(): string }; storage: DoStorageLike },
    env: { USER_SECRET: UserSecretNamespace; USER_IDENTITY?: UserIdentityNamespace; VAULT?: R2BucketLike } & Record<string, unknown>,
  ) {
    super(ctx, env);
    const strings: Record<string, string> = {};
    for (const [name, value] of Object.entries(env)) if (typeof value === "string") strings[name] = value;
    this.impl = new UserSecretAuthority(doSqlPort(ctx.storage), strings,
      async tenantId => env.USER_SECRET.idFromName(await authorityName("secret", tenantId)).toString() === ctx.id.toString(),
      undefined, {
        audio: env.VAULT && domainSpeechAudio(r2ObjectStore(env.VAULT)),
        async sessionCurrent(a) {
          if (!env.USER_IDENTITY) return false;
          const identity = env.USER_IDENTITY.get(env.USER_IDENTITY.idFromName(await authorityName("identity", a.tenantId)));
          const s = currentAppSession(await identity.readSession(a.tenantId, a.sessionDigest));
          return !!s && s.tenantId === a.tenantId && s.userId === a.userId && s.studentMemoryVerified === true
            && s.enabledCapabilities.includes("read-source");
        },
      }, { objects: env.VAULT && r2ObjectStore(env.VAULT) });
  }
  fetch() { return Response.json({ error: "rpc_only" }, { status: 404 }); }
  studentBeginConnection(...args: Parameters<UserSecretAuthority["studentBeginConnection"]>) { return this.impl.studentBeginConnection(...args); }
  studentSealCredential(...args: Parameters<UserSecretAuthority["studentSealCredential"]>) { return this.impl.studentSealCredential(...args); }
  studentConnectionStatus(...args: Parameters<UserSecretAuthority["studentConnectionStatus"]>) { return this.impl.studentConnectionStatus(...args); }
  studentRecordVerification(...args: Parameters<UserSecretAuthority["studentRecordVerification"]>) { return this.impl.studentRecordVerification(...args); }
  studentRecordCollection(...args: Parameters<UserSecretAuthority["studentRecordCollection"]>) { return this.impl.studentRecordCollection(...args); }
  studentRevokeCredential(...args: Parameters<UserSecretAuthority["studentRevokeCredential"]>) { return this.impl.studentRevokeCredential(...args); }
  studentDisconnect(...args: Parameters<UserSecretAuthority["studentDisconnect"]>) { return this.impl.studentDisconnect(...args); }
  workspaceBegin(...args: Parameters<UserSecretAuthority["workspaceBegin"]>) { return this.impl.workspaceBegin(...args); }
  workspaceComplete(...args: Parameters<UserSecretAuthority["workspaceComplete"]>) { return this.impl.workspaceComplete(...args); }
  workspaceRevoke(...args: Parameters<UserSecretAuthority["workspaceRevoke"]>) { return this.impl.workspaceRevoke(...args); }
  workspaceRecord(...args: Parameters<UserSecretAuthority["workspaceRecord"]>) { return this.impl.workspaceRecord(...args); }
  workspaceReadThread(...args: Parameters<UserSecretAuthority["workspaceReadThread"]>) { return this.impl.workspaceReadThread(...args); }
  workspaceCreateDraft(...args: Parameters<UserSecretAuthority["workspaceCreateDraft"]>) { return this.impl.workspaceCreateDraft(...args); }
  workspaceUploadRecording(...args: Parameters<UserSecretAuthority["workspaceUploadRecording"]>) { return this.impl.workspaceUploadRecording(...args); }
  workspaceCreateEvent(...args: Parameters<UserSecretAuthority["workspaceCreateEvent"]>) { return this.impl.workspaceCreateEvent(...args); }
  workspacePick(...args: Parameters<UserSecretAuthority["workspacePick"]>) { return this.impl.workspacePick(...args); }
  workspaceExportSlides(...args: Parameters<UserSecretAuthority["workspaceExportSlides"]>) { return this.impl.workspaceExportSlides(...args); }
  providerPresence() { return this.impl.providerPresence(); }
  domainPaidReady(...args: Parameters<UserSecretAuthority["domainPaidReady"]>) { return this.impl.domainPaidReady(...args); }
  domainGenerate(...args: Parameters<UserSecretAuthority["domainGenerate"]>) { return this.impl.domainGenerate(...args); }
  domainTranscribe(...args: Parameters<UserSecretAuthority["domainTranscribe"]>) { return this.impl.domainTranscribe(...args); }
  studentProposalReady(...args: Parameters<UserSecretAuthority["studentProposalReady"]>) { return this.impl.studentProposalReady(...args); }
  generateStudentProposal(...args: Parameters<UserSecretAuthority["generateStudentProposal"]>) { return this.impl.generateStudentProposal(...args); }
  notebookAnswerReady(...args: Parameters<UserSecretAuthority["notebookAnswerReady"]>) { return this.impl.notebookAnswerReady(...args); }
  generateNotebookAnswer(...args: Parameters<UserSecretAuthority["generateNotebookAnswer"]>) { return this.impl.generateNotebookAnswer(...args); }
  assignmentDraftReady(...args: Parameters<UserSecretAuthority["assignmentDraftReady"]>) { return this.impl.assignmentDraftReady(...args); }
  generateAssignmentDraft(...args: Parameters<UserSecretAuthority["generateAssignmentDraft"]>) { return this.impl.generateAssignmentDraft(...args); }
  studentAiKeyView(...args: Parameters<UserSecretAuthority["studentAiKeyView"]>) { return this.impl.studentAiKeyView(...args); }
  studentAiKeyConnect(...args: Parameters<UserSecretAuthority["studentAiKeyConnect"]>) { return this.impl.studentAiKeyConnect(...args); }
  studentAiKeyDisconnect(...args: Parameters<UserSecretAuthority["studentAiKeyDisconnect"]>) { return this.impl.studentAiKeyDisconnect(...args); }
  providerRegister(...args: Parameters<UserSecretAuthority["providerRegister"]>) { return this.impl.providerRegister(...args); }
  providerStatus(...args: Parameters<UserSecretAuthority["providerStatus"]>) { return this.impl.providerStatus(...args); }
  usage(...args: Parameters<UserSecretAuthority["usage"]>) { return this.impl.usage(...args); }
  paidRequestStates(...args: Parameters<UserSecretAuthority["paidRequestStates"]>) { return this.impl.paidRequestStates(...args); }
  providerValidate(...args: Parameters<UserSecretAuthority["providerValidate"]>) { return this.impl.providerValidate(...args); }
}
