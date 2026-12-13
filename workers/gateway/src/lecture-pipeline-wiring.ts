import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import type { StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import { LectureMediaPipeline, type MediaHostPort } from "./lecture-pipeline.js";
import type { StudentConnectionPorts } from "./durable/user-runtime-do.js";

// LV09 — builds the F3 lecture pipeline driver for one request from the
// gateway's bindings. It needs the vault, the MEDIA Worker binding and the
// connection port (the latest verified collection receipt bounds the queue).
// No runtime host is bound in production yet (LV04/LV05), so host steps
// stop at blocked_source "runtime host not bound".
export interface LecturePipelineBindings {
  VAULT?: R2BucketLike;
  MEDIA?: CollectorBindingLike;
  LECTURE_MEDIA_HOST?: MediaHostPort;
}

export function lecturePipelineFor(env: LecturePipelineBindings, connection: StudentConnectionPorts | undefined): LectureMediaPipeline | undefined {
  if (!env.VAULT || !env.MEDIA || !connection) return undefined;
  const latestReceipt = async (owner: { tenantId: string; userId: string }): Promise<StudentCollectionResult | null> => {
    const state = await connection.connectionStatus(owner.tenantId, owner.userId);
    return state.sealed && state.record?.verificationStatus === "verified" ? state.record.collectionResult ?? null : null;
  };
  return new LectureMediaPipeline(r2ObjectStore(env.VAULT), env.MEDIA, latestReceipt,
    env.LECTURE_MEDIA_HOST ? { host: env.LECTURE_MEDIA_HOST } : {});
}
