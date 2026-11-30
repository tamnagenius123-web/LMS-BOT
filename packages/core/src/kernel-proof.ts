import type { ArtifactRef } from "../../contracts/src/artifacts.js";
import { beginCell, finishCell, openKernel, type KernelSession } from "./kernel-session.js";

// PK05. A source-processing skill keeps the source in the kernel and
// returns its exact ref. Readback after a restart returns that same ref
// only when the package revision is approved.

function assertApproved(packageRevision: string, approved: ReadonlySet<string>): void {
  if (!packageRevision.trim() || !approved.has(packageRevision)) {
    throw new Error("package revision is not approved");
  }
}

function assertRef(ref: ArtifactRef): void {
  if (!ref.tenantId.trim() || !ref.artifactId.trim() || !ref.revisionId.trim()) {
    throw new Error("an artifact ref needs a tenant, artifact, and revision");
  }
}

export function runSourceSkill(
  session: KernelSession,
  cellId: string,
  source: ArtifactRef,
  packageRevision: string,
  approved: ReadonlySet<string>,
): { session: KernelSession; ref: ArtifactRef } {
  assertApproved(packageRevision, approved);
  assertRef(source);
  const finished = finishCell(beginCell(session, cellId), cellId, {}, source);
  return { session: finished.session, ref: source };
}

export function readKernelRef(
  ref: ArtifactRef,
  packageRevision: string,
  approved: ReadonlySet<string>,
): ArtifactRef {
  assertApproved(packageRevision, approved);
  assertRef(ref);
  return ref;
}

export function restartKernel(kernelId: string): KernelSession {
  return openKernel(kernelId);
}
