import type { Artifact } from "../../../contracts/src/artifacts.js";
import type { CollectionPorts, CollectionRound, CollectionSnapshot } from "../../../contracts/src/collection.js";
import type { ActionRegistration } from "../../../contracts/src/gateway.js";
import type { PluginModule } from "../../../contracts/src/plugin.js";
import { collectRound } from "../collection.js";

// Bundled lms-watch plugin (DESIGN §3.1): one course set in, body-bearing RawItem
// artifacts and a CollectionSnapshot out. Housed in core until it earns its own
// package; the registry treats it like any other bundled registration.
export const lmsWatch: PluginModule<CollectionRound, Artifact<CollectionSnapshot>, CollectionPorts> = {
  manifest: { id: "lms-watch", version: "1.0.0", contractVersion: "1", inputs: ["CollectionRound"],
    outputs: ["RawItem", "CollectionSnapshot"], capabilities: ["read-source", "write-internal"],
    stages: { collect: { kind: "code" }, reconcile: { kind: "code" } } },
  create: ports => ({ execute: input => collectRound(input, ports) }),
};
const ROUND_KEYS: ReadonlySet<string> = new Set(["tenantId", "roundId", "day", "targetCourses", "previousRoundId", "mode", "resumeCourseKeys"]);
const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
// Exact shape only: an unknown key (for example a client-supplied snapshot) is a refusal, not something to ignore.
export function isCollectionRound(value: unknown): value is CollectionRound {
  const round = fields(value);
  return !!round && Object.keys(round).every(key => ROUND_KEYS.has(key))
    && text(round.tenantId) && text(round.roundId) && text(round.day)
    && Array.isArray(round.targetCourses) && round.targetCourses.every(item => {
      const target = fields(item);
      return !!target && text(target.tenantId) && text(target.courseKey) && text(target.sourceId)
        && (target.service === "canvas" || target.service === "learningx");
    })
    && (round.previousRoundId === undefined || text(round.previousRoundId))
    && (round.mode === undefined || round.mode === "retry-failed" || round.mode === "resume-auth")
    && (round.resumeCourseKeys === undefined || (Array.isArray(round.resumeCourseKeys) && round.resumeCourseKeys.every(text)));
}
export function lmsWatchAction(ports: CollectionPorts): ActionRegistration<CollectionRound, Artifact<CollectionSnapshot>> {
  return { id: "lms-watch.collect", manifest: lmsWatch.manifest, capabilities: lmsWatch.manifest.capabilities,
    validateInput: isCollectionRound, inputTenant: input => input.tenantId, execute: lmsWatch.create(ports).execute };
}
