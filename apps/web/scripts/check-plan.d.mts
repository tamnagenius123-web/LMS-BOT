// Types for check-plan.mjs (a plain Node module shared by check.mjs and tests/web-check-plan.test.ts).
export declare const ONBOARDING_GROUPS: readonly string[];
export declare function parseShard(value?: string): { k: number; n: number };
export declare function parseJobs(value?: string): number;
export declare function shardRows<T>(rows: readonly T[], shard: { k: number; n: number }): T[];
export declare function onboardingPlan(requested: readonly string[] | null, shard: { k: number; n: number }): { corpus: boolean; groups: string[] | null };
