import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import type { StudentCollectionAuthority, StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import type { TaskRunInput } from "../../../packages/vault/src/task-telemetry.js";
import { MAI_TRANSCRIBE_PROFILE } from "../../../packages/providers/src/openrouter-speech.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import { domainPaidReady } from "./domain-paid.js";
import { LectureMediaPipeline, type MediaHostPort } from "./lecture-pipeline.js";
import type { StudentCollectionAuthorityEnv } from "./student-collection-authority.js";
import type { GatewayEnv as OverviewEnv } from "./student-overview.js";
import type { StudentConnectionPorts } from "./durable/user-runtime-do.js";

// LV09 — builds the F3 lecture pipeline driver for one request from the
// gateway's bindings. It needs the vault, the MEDIA Worker binding and the
// connection port (the latest verified collection receipt bounds the queue).
// No runtime host is bound in production yet (LV04/LV05), so host steps
// stop at blocked_source "runtime host not bound".
export interface LecturePipelineBindings extends Omit<StudentCollectionAuthorityEnv, "STUDENT_CONNECTION"> {
  VAULT?: R2BucketLike;
  MEDIA?: CollectorBindingLike;
  LECTURE_MEDIA_HOST?: MediaHostPort;
}

// LV10: `overview` is the request's timetable read model; without it the pipeline dispatches no step.
export function lecturePipelineFor(env: LecturePipelineBindings, connection: StudentConnectionPorts | undefined,
  overview?: NonNullable<OverviewEnv["STUDENT_OVERVIEW"]>): LectureMediaPipeline | undefined {
  if (!env.VAULT || !env.MEDIA || !connection) return undefined;
  const latestReceipt = async (owner: { tenantId: string; userId: string }): Promise<StudentCollectionResult | null> => {
    const state = await connection.connectionStatus(owner.tenantId, owner.userId);
    return state.sealed && state.record?.verificationStatus === "verified" ? state.record.collectionResult ?? null : null;
  };
  // LV02.1: transcription uses the student's own speech route, the one recordings use (VX04): their OpenRouter
  // connection selected for 강의 전사, inside its funding window, with the pinned MAI profile. Nothing here reads an
  // operator key; without the student's route the transcribe step parks with a reason the lecture view shows.
  const authorityEnv = { ...env, STUDENT_CONNECTION: connection };
  const speechProfile = async (authority: StudentCollectionAuthority) =>
    await domainPaidReady(authorityEnv, authority, "media-transcribe.transcribe") ? MAI_TRANSCRIBE_PROFILE : null;
  return new LectureMediaPipeline(r2ObjectStore(env.VAULT), env.MEDIA, latestReceipt,
    { ...(env.LECTURE_MEDIA_HOST ? { host: env.LECTURE_MEDIA_HOST } : {}), ...(overview ? { overview } : {}), speechProfile });
}

const koreanDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" });

// Runs the pipeline after a committed collection. A failure never changes
// the committed receipt, but it is not invisible: a step failure is on its
// cursor (blocked_source / failed), and a failure before any cursor exists
// (vault or receipt unreadable) becomes one TF01 run record under the
// student, with no source content or reason text in it.
export async function runLecturePipeline(
  pipeline: Pick<LectureMediaPipeline, "run">, authority: StudentCollectionAuthority, authorize: () => Promise<void>,
  receipt: StudentCollectionResult, recordRun?: (run: TaskRunInput) => Promise<unknown>,
): Promise<void> {
  const started = Date.now();
  try {
    await pipeline.run(authority, authorize, receipt);
  } catch {
    try {
      await recordRun?.({ attemptId: `lecture-media:${receipt.roundId}:${receipt.sequence ?? 0}`, taskType: "lecture-media",
        outcome: "failure", failureCause: "unknown_outcome", route: null, model: null, settledUSD: null,
        durationMs: Date.now() - started, day: koreanDay.format(new Date()) });
    } catch { /* A telemetry fault never changes the collection round. */ }
  }
}
