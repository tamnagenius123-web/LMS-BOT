import { refKey, sameTenantRef, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { StudentCollectionAuthority, StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import type { TaskRunInput } from "../../../packages/vault/src/task-telemetry.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { currentStudyIntent, roundStudyPacks, studyIntentKey } from "../../study/src/round-evidence.js";
import { isAppTenant } from "./durable/authority-scope.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import { readbackSchema, type GatewayEnv } from "./student-overview.js";

interface StudyCollectionContext {
  bucket: R2BucketLike;
  study: CollectorBindingLike;
  overview: NonNullable<GatewayEnv["STUDENT_OVERVIEW"]>;
  owner: { tenantId: string; userId: string };
  receipt: StudentCollectionResult;
  authorize(): Promise<void>;
  authority: StudentCollectionAuthority;
  ready(): Promise<boolean>;
  // TF01: one run record per study build attempt, under the build run id the draft carries.
  recordRun?(run: TaskRunInput): Promise<unknown>;
}

const korean = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" });
async function record(context: StudyCollectionContext, run: Omit<TaskRunInput, "taskType" | "day">): Promise<void> {
  // A telemetry fault never changes the study round.
  try { await context.recordRun?.({ ...run, taskType: "study-page", day: korean.format(new Date()) }); } catch {}
}

export async function runStudyDraftsAfterCollection(context: StudyCollectionContext): Promise<void> {
  const { bucket, owner, receipt, authority, authorize, ready } = context;
  if (!isAppTenant(owner.tenantId) || owner.tenantId !== owner.userId || authority.tenantId !== owner.tenantId ||
    authority.userId !== owner.userId || receipt.status !== "collected" || !await ready()) return;
  const namespace = await collectionNamespace(owner);
  if (!Number.isSafeInteger(receipt.sequence) || !sameTenantRef(receipt.snapshotRef, owner.tenantId) ||
    receipt.snapshotRef.artifactId !== namespace + "/collection/" + encodeURIComponent(receipt.roundId)) return;
  await authorize();
  const objects = r2ObjectStore(bucket);
  const queue = "study-round/pending/" + namespace + "/";
  const key = queue + encodeURIComponent(receipt.roundId);
  await objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ ref: receipt.snapshotRef, sequence: receipt.sequence })), null);
  const page = await objects.listPage!(queue, undefined, 4);
  // The current collection is processed even when an older delivery is waiting for a service.
  for (const pending of new Set([key, ...page.keys])) {
    const item = await objects.get(pending);
    if (!item) continue;
    const { ref, sequence } = JSON.parse(new TextDecoder().decode(item.body)) as { ref: unknown; sequence: number };
    if (!Number.isSafeInteger(sequence) || !sameTenantRef(ref, owner.tenantId) || ref.artifactId !== namespace + "/collection/" + pending.slice(queue.length)) continue;
    await authorize();
    if (await buildSnapshot(context, objects, ref, sequence)) await objects.delete(pending);
  }
}

async function buildSnapshot(context: StudyCollectionContext, objects: ObjectStorePort, ref: ArtifactRef, sequence: number) {
  const { study, overview, owner, authority, authorize } = context;
  const packs = await roundStudyPacks(objects, owner, ref);
  let complete = true;
  for (const pack of packs) {
    const runId = "study-round:" + await hashValue([owner.tenantId, owner.userId, pack.courseKey, pack.weekKey, pack.members.map(refKey)]);
    const latest = await studyIntentKey(owner, pack.courseKey, pack.weekKey);
    const current = await currentStudyIntent(objects, latest);
    const key = "study-round/completed/" + runId;
    // U78: a week offered again with the same members (a transcript week in a later round) was already built: no write.
    if (current?.runId === runId && await objects.get(key)) continue;
    if (current && (current.sequence > sequence || (current.sequence === sequence && current.runId !== runId))) continue;
    if (current?.sequence !== sequence && !await objects.putIfMatch(latest,
      new TextEncoder().encode(JSON.stringify({ sequence, runId })), current?.etag ?? null)) { complete = false; continue; }
    if (await objects.get(key)) continue;
    const view = readbackSchema.safeParse(await overview.readOverview(owner.tenantId, owner.userId));
    if (!view.success || view.data.status !== "ready") { complete = false; continue; }
    if (view.data.tenantId !== owner.tenantId || view.data.userId !== owner.userId ||
      !view.data.courses.some(c => c.id === pack.courseKey)) continue;
    // A budget wait is a known outcome. A later Korean day can resume the same model request IDs.
    const budgetKey = "study-round/budget/" + runId;
    const wait = await objects.get(budgetKey);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
    if (wait && new TextDecoder().decode(wait.body) === day) { complete = false; continue; }
    const requestId = wait ? runId + "/" + day : runId;
    await authorize();
    const started = Date.now();
    const response = await study.fetch(new Request("https://study.internal/actions", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...owner, authority, requestId, actionId: "study-page-builder.build", pluginId: "study-page-builder",
        input: { ...owner, ...pack, runId, collectionSnapshot: ref }, resourceRefs: pack.members }),
    }));
    // The action audit reserves the stable key before any model use, including across concurrent deliveries.
    const durationMs = Math.max(0, Date.now() - started);
    // TF01.3: an attempt that may have dispatched claims the receipts of every model request this action request made
    // that were opened today (the secret DO links them by run, the model request ids stay as they are); a wait or
    // refusal claims none.
    const paid = { logicalRun: runId, paidRequests: [requestId + "/*@" + day] };
    const failure = (attemptId: string, failureCause: TaskRunInput["failureCause"], dispatched = true) =>
      record(context, { attemptId, outcome: "failure", failureCause, route: null, model: null,
        settledUSD: failureCause === "unknown_outcome" ? null : 0, durationMs, ...dispatched ? paid : { logicalRun: runId } });
    if (!response.ok) { await failure(`${runId}#unknown/${day}`, "unknown_outcome"); complete = false; continue; }
    const result = await response.json() as { ok?: boolean; value?: { status?: string; draft?: { tenantId?: string; artifactId?: string };
      cost?: { route?: unknown; model?: unknown; accountedUSD?: unknown } } };
    // MR05 summary: a settled total, or null when a receipt is missing (모름, never recorded as zero).
    const status = result.ok ? result.value?.status : undefined, cost = result.value?.cost;
    if (status === "draft" || status === "failed") {
      const settledUSD = typeof cost?.accountedUSD === "number" && Number.isFinite(cost.accountedUSD) && cost.accountedUSD >= 0 ? cost.accountedUSD : null;
      await record(context, { attemptId: runId, outcome: status === "draft" ? "success" : "failure",
        failureCause: status === "draft" ? null : "parse_error", route: typeof cost?.route === "string" ? cost.route : null,
        model: typeof cost?.model === "string" ? cost.model : null, settledUSD, durationMs, ...paid });
    } else if (status === "waiting_budget") await failure(`${runId}#wait/${day}`, "policy_refusal", false);
    else if (status === "refused") await failure(runId, "policy_refusal", false);
    else await failure(`${runId}#unknown/${day}`, "unknown_outcome");
    if (result.ok && result.value?.status === "waiting_budget") {
      await objects.putIfMatch(budgetKey, new TextEncoder().encode(day), wait?.etag ?? null);
      complete = false; continue;
    }
    if (result.ok && (result.value?.status === "draft" || result.value?.status === "failed") && result.value.draft?.tenantId === owner.tenantId &&
      result.value.draft.artifactId === "study-page/" + pack.courseKey + "/" + pack.weekKey) {
      await authorize();
      await objects.putIfMatch(key, new TextEncoder().encode(runId), null);
    } else if (!result.ok || result.value?.status !== "refused") complete = false;
  }
  return complete;
}
