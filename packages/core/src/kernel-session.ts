import type { ArtifactRef } from "../../contracts/src/artifacts.js";

// Sequential kernel session (PK02.1). One cell runs at a time.
// Variables stay in the living session. A durable artifact is a ref,
// not the bytes. The container lifecycle is PK02.2.

export interface KernelSession {
  kernelId: string;
  status: "ready" | "busy" | "destroyed";
  cellId: string | null;
  variables: Readonly<Record<string, string>>;
}

export function openKernel(kernelId: string): KernelSession {
  if (!kernelId.trim()) throw new Error("a kernel needs an id");
  return { kernelId, status: "ready", cellId: null, variables: {} };
}

export function beginCell(session: KernelSession, cellId: string): KernelSession {
  if (session.status !== "ready") throw new Error(`kernel is not ready: ${session.status}`);
  if (!cellId.trim()) throw new Error("a cell needs an id");
  return { ...session, status: "busy", cellId };
}

export function finishCell(
  session: KernelSession,
  cellId: string,
  assignments: Readonly<Record<string, string>>,
  artifact: ArtifactRef | null,
): { session: KernelSession; artifact: ArtifactRef | null } {
  if (session.status !== "busy" || session.cellId !== cellId) throw new Error("that cell is not the running cell");
  if (artifact && !artifact.tenantId) throw new Error("an artifact ref needs a tenant");
  return {
    session: {
      kernelId: session.kernelId,
      status: "ready",
      cellId: null,
      variables: { ...session.variables, ...assignments },
    },
    artifact,
  };
}
