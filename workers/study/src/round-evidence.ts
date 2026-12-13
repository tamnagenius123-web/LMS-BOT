import { artifactRef, refKey, sameTenantRef, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot } from "../../../packages/contracts/src/collection.js";
import { timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { TimetableStore } from "../../collector/src/timetable.js";
import { isAppTenant } from "../../gateway/src/durable/authority-scope.js";

type Owner = { tenantId: string; userId: string };

export async function studyIntentKey(owner: Owner, courseKey: string, weekKey: string) {
  return "study-round/latest/" + await hashValue([owner.tenantId, owner.userId, courseKey, weekKey]);
}

export async function currentStudyIntent(objects: ObjectStorePort, key: string) {
  const stored = await objects.get(key);
  if (!stored) return null;
  const row = JSON.parse(new TextDecoder().decode(stored.body)) as { sequence: number; runId: string };
  if (!Number.isSafeInteger(row.sequence) || typeof row.runId !== "string") throw new Error("invalid study intent");
  return { ...row, etag: stored.etag };
}

// A calendar week named by its Monday in Korea, distinct from a school's stated teaching week.
export function kstCollectionWeek(instant: string): string {
  const date = new Date(new Date(instant).valueOf() + 9 * 60 * 60 * 1000);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return "수집주-" + date.toISOString().slice(0, 10);
}

// U78 (F5-R1): the finished lecture transcript of one of the course's own listed video items, or null. Only what the
// lecture pipeline stored for this student (media-stitch, derived from that item's bundle, at its current head) and only
// a complete or partial one; a partial transcript has no text in its gaps, so nothing there can be quoted (F5-R6).
async function finishedTranscript(vault: VaultStore, owner: Owner, courseKey: string, itemId: string): Promise<ArtifactRef | null> {
  const stored = await vault.readHead(owner.tenantId, `transcript/${courseKey}/${itemId}`);
  const data = stored?.data as { itemId?: unknown; courseKey?: unknown; status?: unknown; text?: unknown } | undefined;
  const bundle = stored?.inputRefs[0];
  if (!stored || stored.kind !== "Transcript" || stored.tenantId !== owner.tenantId || stored.courseKey !== courseKey
    || stored.producer.pluginId !== "media-stitch" || stored.provenance.state !== "derived"
    || (stored.state !== "complete" && stored.state !== "partial") || data?.status !== stored.state
    || data.itemId !== itemId || data.courseKey !== courseKey || typeof data.text !== "string" || !data.text.trim()
    || !bundle || !sameTenantRef(bundle, owner.tenantId) || bundle.artifactId !== `media-bundle/${courseKey}/${itemId}`) return null;
  // U89 (ARCHITECTURE §4.4): only the transcript of the recording the course serves now, as the lecture row requires
  // (student-lectures.ts): built from the bundle's current head, and that head is not a failed record. A replaced
  // recording moves the head on, so its old words are never quoted as this lecture's.
  const head = await vault.readHead(owner.tenantId, bundle.artifactId);
  if (!head || head.revisionId !== bundle.revisionId || head.kind !== "MediaBundle" || head.state === "failed") return null;
  return artifactRef(stored);
}

export async function roundStudyPacks(objects: ObjectStorePort, owner: Owner, ref: ArtifactRef, onlyCourse?: string) {
  const packs: { courseKey: string; weekKey: string; members: ArtifactRef[] }[] = [];
  if (!isAppTenant(owner.tenantId) || owner.tenantId !== owner.userId || !sameTenantRef(ref, owner.tenantId)) return packs;
  const vault = new VaultStore(objects), namespace = await collectionNamespace(owner);
  const stored = await vault.readHead(owner.tenantId, ref.artifactId);
  if (stored?.kind !== "CollectionSnapshot" || stored.revisionId !== ref.revisionId || stored.producer.pluginId !== "lms-watch") return packs;
  const snapshot = stored.data as CollectionSnapshot;
  if (stored.state !== "complete" || snapshot.status !== "collected" ||
    ref.artifactId !== namespace + "/collection/" + encodeURIComponent(snapshot.roundId)) return packs;
  const fallback = kstCollectionWeek(stored.observedAt);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const timetable = new TimetableStore(vault, { now: () => stored.observedAt, release: "study-round" });
  for (const { target, status, snapshot: course } of snapshot.results) {
    const { courseKey } = target;
    // A course with no new collected revision is still read: a transcript finished since the last round can change a pack.
    if (status !== "collected" || (onlyCourse && onlyCourse !== courseKey)) continue;
    const term = timetableTermFromKey(courseKey);
    if (!term) continue;
    const scope = await timetable.collectionScope({ ...owner, term });
    if (!scope?.targets.some(row => row.courseKey === courseKey && row.tenantId === owner.tenantId
      && row.sourceId === target.sourceId && row.service === target.service)) continue;
    const changed = new Set(course.newRevisionRefs.map(refKey));
    const groups = new Map<string, ArtifactRef[]>(), lectures = new Set<string>();
    for (const source of course.artifactRefs) {
      if (!sameTenantRef(source, owner.tenantId) || !source.artifactId.startsWith(namespace + "/raw/" + encodeURIComponent(target.sourceId) + "/")) continue;
      const observed = await originals.readObserved(owner, source);
      if (!observed || await vault.headRevision(owner.tenantId, source.artifactId) !== source.revisionId ||
        observed.courseKey !== courseKey || observed.data.courseKey !== courseKey || observed.data.sourceId !== target.sourceId) continue;
      const weekKey = observed.weekKey ?? fallback;
      if (!weekKey.trim() || weekKey.includes("/") || weekKey.length > 160) continue;
      // A lecture item is not a study source itself; its finished transcript joins the week the item is grouped in.
      const member = observed.data.kind === "video" ? await finishedTranscript(vault, owner, courseKey, observed.data.itemId)
        : ["notice", "assignment", "material"].includes(observed.data.kind) && observed.data.body?.trim() ? artifactRef(source) : null;
      // A week holding a lecture is offered even when its transcript is not quotable (U89): a quote that dropped out
      // rebuilds the week once, and an unchanged member set is skipped by its run key.
      if (observed.data.kind === "video") lectures.add(weekKey);
      if (!member) continue;
      const members = groups.get(weekKey) ?? [];
      members.push(member); groups.set(weekKey, members);
    }
    const current = await timetable.collectionScope({ ...owner, term });
    if (!current || refKey(current.timetableRef) !== refKey(scope.timetableRef) || refKey(current.bindingsRef) !== refKey(scope.bindingsRef)) continue;
    for (const [weekKey, members] of groups) {
      // A week is offered when a collected member changed in this round, or when it holds a transcript: the build's run
      // key is its exact member set, so a pack already built is skipped there and only a new transcript revision rebuilds.
      if (members.length <= 64 && (lectures.has(weekKey) || members.some(member => changed.has(refKey(member))))) {
        members.sort((a, b) => refKey(a) < refKey(b) ? -1 : 1);
        packs.push({ courseKey, weekKey, members });
      }
    }
  }
  return packs;
}
