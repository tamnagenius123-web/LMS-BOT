// Kernel container lifecycle (PK02.2). The image is pinned by digest.
// A container may start only on that digest. This does not launch a
// process or a Durable Object.

const DIGEST = /^sha256:[0-9a-f]{64}$/;

export type ContainerStatus = "stopped" | "starting" | "ready" | "destroyed";

export interface KernelContainer {
  kernelId: string;
  imageDigest: string;
  status: ContainerStatus;
}

export function startContainer(kernelId: string, pinnedDigest: string, offeredDigest: string): KernelContainer {
  if (!kernelId.trim()) throw new Error("a kernel container needs an id");
  if (!DIGEST.test(pinnedDigest) || !DIGEST.test(offeredDigest)) throw new Error("image pin must be a sha256 digest");
  if (pinnedDigest !== offeredDigest) throw new Error("offered image does not match the pin");
  return { kernelId, imageDigest: pinnedDigest, status: "starting" };
}

export function advanceContainer(container: KernelContainer, next: ContainerStatus): KernelContainer {
  const allowed: Record<ContainerStatus, readonly ContainerStatus[]> = {
    stopped: ["starting"],
    starting: ["ready", "stopped"],
    ready: ["stopped", "destroyed"],
    destroyed: [],
  };
  if (!allowed[container.status].includes(next)) throw new Error(`cannot move a ${container.status} container to ${next}`);
  return { ...container, status: next };
}
