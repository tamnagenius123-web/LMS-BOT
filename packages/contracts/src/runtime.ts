import { z } from "zod";
import { browserRefSchema, browserScopeSchema, MAX_BROWSER_ACTIONS, MAX_BROWSER_DECISIONS } from "./browser.js";

// What a fixed runtime command may touch (DESIGN §2.2: the runtime allows no
// arbitrary URL fetch or filesystem operation). The caller supplies it; the
// dispatcher holds every URL and path argument to it.
export interface CommandSandbox {
  // Every path argument must resolve inside this existing directory.
  scratchDir: string;
  // Exact hostnames an https URL argument may name. Deployment configuration, never request data.
  allowedHosts: readonly string[];
}

// A scheduler-issued slice resumes the same task counters. A computer
// holds the lease only until the admitted deadline and checks it at use.
export const runtimeSliceSchema = browserScopeSchema.extend({
  attemptId: browserRefSchema, leaseId: browserRefSchema, checkpointRef: browserRefSchema.nullable(),
  deadline: z.iso.datetime({ offset: true }),
  remainingActions: z.number().int().min(0).max(MAX_BROWSER_ACTIONS),
  remainingDecisionCalls: z.number().int().min(0).max(MAX_BROWSER_DECISIONS),
});
export type RuntimeSlice = z.infer<typeof runtimeSliceSchema>;
