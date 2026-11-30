import type { ArtifactRef } from "./artifacts.js";
import type { CollectionFault, CollectionSnapshot, CourseResult } from "./collection.js";

/** Private service-binding input, constructed from the gateway's verified session. */
export interface StudentCollectionAuthority {
  tenantId: string;
  userId: string;
  sessionDigest: string;
  generation: number;
}

/** This port exposes no credentials, connection records or general authority RPCs. */
export interface StudentCollectionAuthorityPort {
  current(input: StudentCollectionAuthority): Promise<boolean>;
}

/** A projection of a persisted snapshot, never an HTTP-success acknowledgement. */
export interface StudentCollectionResult {
  roundId: string;
  sequence?: number;
  snapshotRef: ArtifactRef;
  status: CollectionSnapshot["status"];
  courses: readonly {
    courseKey: string;
    status: CourseResult["status"];
    fault?: CollectionFault;
  }[];
}

export type StudentCollectionOutcome =
  | { ok: true; result: StudentCollectionResult }
  | { ok: false; reason: string };
