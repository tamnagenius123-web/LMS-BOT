import type { ArtifactRef } from "./artifacts.js";
import type { CollectionFault, CollectionSnapshot, CourseResult } from "./collection.js";
import { z } from "zod";
import { browserRefSchema } from "./browser.js";

/** Private service-binding input, constructed from the gateway's verified session. */
export const studentCollectionAuthoritySchema = z.strictObject({
  tenantId: browserRefSchema, userId: browserRefSchema,
  sessionDigest: z.string().regex(/^[a-f0-9]{64}$/),
  generation: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
export type StudentCollectionAuthority = z.infer<typeof studentCollectionAuthoritySchema>;

/** This port exposes no credentials, connection records or general authority RPCs. */
export interface StudentCollectionAuthorityPort {
  current(input: StudentCollectionAuthority): Promise<boolean>;
}

/** A projection of a persisted snapshot, never an HTTP-success acknowledgement. */
export interface StudentCollectionResult {
  roundId: string;
  sequence?: number;
  startedAt?: string;
  finishedAt?: string;
  baselineRoundId?: string;
  snapshotRef: ArtifactRef;
  status: CollectionSnapshot["status"];
  courses: readonly {
    courseKey: string;
    status: CourseResult["status"];
    fault?: CollectionFault;
    added?: number | null;
    changed?: number | null;
  }[];
}

export type StudentCollectionOutcome =
  | { ok: true; result: StudentCollectionResult }
  | { ok: false; reason: string; fault?: CollectionFault };
