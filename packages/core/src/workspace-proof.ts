// Workspace proof (GW06.1). Four package-side operations run for one
// tenant. A revoked grant does no work. The web surface is GW06.2.

export interface WorkspaceProofPorts {
  uploadDrive(tenantId: string): Promise<string>;
  readGmailThread(tenantId: string): Promise<string>;
  createProfessorDraft(tenantId: string): Promise<string>;
  createCalendarEvent(tenantId: string): Promise<string>;
}

export interface WorkspaceProof {
  driveId: string;
  threadId: string;
  draftId: string;
  eventId: string;
}

export async function proveWorkspace(
  tenantId: string,
  revoked: boolean,
  ports: WorkspaceProofPorts,
): Promise<WorkspaceProof> {
  if (!tenantId.trim()) throw new Error("workspace proof needs a tenant");
  if (revoked) throw new Error("revoked workspace grant");
  const [driveId, threadId, draftId, eventId] = await Promise.all([
    ports.uploadDrive(tenantId),
    ports.readGmailThread(tenantId),
    ports.createProfessorDraft(tenantId),
    ports.createCalendarEvent(tenantId),
  ]);
  for (const id of [driveId, threadId, draftId, eventId]) {
    if (!id.trim()) throw new Error("workspace proof is missing a result");
  }
  return { driveId, threadId, draftId, eventId };
}
