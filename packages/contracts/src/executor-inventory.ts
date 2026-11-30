// AR01: static vocabulary and evidence only. This module does not select an
// executor or grant, derive, or validate any runtime permission.
const ROUND4_SOURCE = "docs/design/astra-round4-original/ROUND4_DELTA.md";

export const EXECUTOR_IDS = [
  "main-agent", "subagent", "browser-agent", "python-kernel", "deterministic-plugin", "decider",
] as const;
export type ExecutorId = typeof EXECUTOR_IDS[number];

interface BaseProfile {
  readonly id: ExecutorId;
  readonly role: string;
  readonly designSource: string;
}
type ComponentProfile = BaseProfile & {
  readonly evidence: "component";
  readonly componentRefs: readonly [string, ...string[]];
  readonly boundaryRefs: readonly string[];
};
type DesignOnlyProfile = BaseProfile & {
  readonly evidence: "design-only";
  readonly componentRefs: readonly [];
  readonly boundaryRefs: readonly [];
};
export type ExecutorProfile = ComponentProfile | DesignOnlyProfile;

type Inventory = { readonly [K in ExecutorId]: ExecutorProfile & { readonly id: K } };

const INVENTORY = {
  "main-agent": {
    id: "main-agent",
    role: "Coordinate parent task stages and dependencies.",
    designSource: ROUND4_SOURCE,
    evidence: "component",
    componentRefs: ["tests/task-scheduler.test.ts"],
    boundaryRefs: ["packages/contracts/src/task-envelope.ts"],
  },
  subagent: {
    id: "subagent",
    role: "Handle a delegated child scope; inventory does not implement delegation or leases.",
    designSource: ROUND4_SOURCE,
    evidence: "design-only",
    componentRefs: [],
    boundaryRefs: [],
  },
  "browser-agent": {
    id: "browser-agent",
    role: "Handle a scoped browser task through the existing authenticated gateway.",
    designSource: ROUND4_SOURCE,
    evidence: "component",
    componentRefs: ["workers/gateway/src/browser-auth.ts"],
    boundaryRefs: ["workers/gateway/src/browser-auth.ts"],
  },
  "python-kernel": {
    id: "python-kernel",
    role: "Evaluate the kernel-bound cell contract and return an artifact reference.",
    designSource: ROUND4_SOURCE,
    evidence: "component",
    componentRefs: ["packages/core/src/kernel-session.ts"],
    boundaryRefs: ["packages/contracts/src/python.ts"],
  },
  "deterministic-plugin": {
    id: "deterministic-plugin",
    role: "Represent a registered deterministic operation.",
    designSource: ROUND4_SOURCE,
    evidence: "component",
    componentRefs: ["packages/core/src/plugin-registry.ts"],
    boundaryRefs: ["packages/core/src/action-gateway.ts"],
  },
  decider: {
    id: "decider",
    role: "Return a bounded choice; a choice is not authorization to perform it.",
    designSource: ROUND4_SOURCE,
    evidence: "component",
    componentRefs: ["packages/core/src/decider.ts"],
    boundaryRefs: ["docs/design/DECIDER_SKILL.md"],
  },
} as const satisfies Inventory;

// Match only this closed vocabulary; return descriptor, never a callable.
export function executorProfile(id: string): ExecutorProfile | undefined {
  const key = EXECUTOR_IDS.find(candidate => candidate === id);
  return key === undefined ? undefined : INVENTORY[key];
}
