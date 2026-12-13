// Types for post-deploy-readback.mjs (DEP01), so the typed test can import it.
export interface ReadbackTargets { gateway: string; health: { worker: string; origin: string | null }[] }
export interface ReadbackRow { check: string; target: string; expected: string; observed: string; result: "pass" | "fail" | "skip" }
export type ReadbackFetch = (url: string, init: RequestInit) => Promise<Response>;
export function targetsFor(gatewayOrigin: string, overrides: Partial<Record<string, string>>): ReadbackTargets;
export function readback(targets: ReadbackTargets, fetchImpl: ReadbackFetch): Promise<ReadbackRow[]>;
