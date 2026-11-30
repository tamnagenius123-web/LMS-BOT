import { artifactRef, refKey, type Artifact, type ArtifactRef } from "../../../contracts/src/artifacts.js";
import type { RawItem } from "../../../contracts/src/collection.js";
import { hashValue } from "../../../core/src/collection.js";
import type { ObjectStorePort } from "../object-store.js";
import type { VaultStore } from "../vault-store.js";
import type { NotebookOwner, NotebookSourceAccess } from "./notebooks.js";

interface Observation { principal: string; ref: ArtifactRef; publication: string }
const principalKey = (owner: NotebookOwner) => hashValue(["notebook-original-owner-v1", owner.tenantId, owner.userId]);
const prefix = (tenantId: string, principal: string) => `memory/${encodeURIComponent(tenantId)}/observed-originals/${principal}/`;
const pathFor = async (principal: string, ref: ArtifactRef) => prefix(ref.tenantId, principal) + await hashValue(refKey(ref));

// An unchanged body can be seen in a later round. Observation time and run metadata differ across rounds.
const publicationHash = (a: Artifact<unknown>) => {
  const { observedAt: _time, producer, ...content } = a;
  return hashValue([producer.pluginId, producer.version, content]);
};

/** Immutable, content-free proof of which exact original a principal's authenticated source actually returned. */
export class ObservedNotebookOriginals implements NotebookSourceAccess {
  constructor(private readonly objects: ObjectStorePort, private readonly vault: VaultStore) {}

  async observe(owner: NotebookOwner, fresh: Artifact<RawItem>, current: () => Promise<boolean>): Promise<void> {
    if (!owner.tenantId || !owner.userId || fresh.tenantId !== owner.tenantId || fresh.kind !== "RawItem" ||
      fresh.state !== "complete" || fresh.provenance.state !== "original" || fresh.data.bodyFetched !== true ||
      fresh.producer.pluginId !== "lms-watch" || fresh.data.tenantId !== owner.tenantId || !await current())
      throw new Error("verified collection required");
    const ref = artifactRef(fresh), principal = await principalKey(owner);
    const committed = await this.vault.readRevision(ref), publication = await publicationHash(fresh);
    if (!committed || await publicationHash(committed) !== publication) throw new Error("observed original is not committed");
    const key = await pathFor(principal, ref);
    const evidence: Observation = { principal, ref, publication };
    const body = JSON.stringify(evidence);
    if (!await current()) throw new Error("collection authorization changed");
    if (!await this.objects.putIfMatch(key, new TextEncoder().encode(body), null)) {
      const existing = await this.objects.get(key);
      if (!existing || new TextDecoder().decode(existing.body) !== body) throw new Error("conflicting original observation");
    }
  }

  async canRead(owner: NotebookOwner, ref: ArtifactRef): Promise<boolean> {
    return !!await this.readObserved(owner, ref);
  }

  async readObserved(owner: NotebookOwner, ref: ArtifactRef): Promise<Artifact<RawItem> | null> {
    if (!owner.tenantId || !owner.userId || ref.tenantId !== owner.tenantId) return null;
    const principal = await principalKey(owner);
    const key = await pathFor(principal, ref);
    const row = await this.objects.get(key);
    if (!row) return null;
    const evidence = JSON.parse(new TextDecoder().decode(row.body)) as Observation;
    if (evidence.principal !== principal || refKey(evidence.ref) !== refKey(ref)) return null;
    const source = await this.vault.readStableRevision(ref, async artifact => artifact.kind === "RawItem" &&
      await publicationHash(artifact) === evidence.publication && (await this.objects.get(key))?.etag === row.etag);
    return source as Artifact<RawItem> | null;
  }

  /** Enumerate possible references in this owner's observations. Resolve each with readObserved before disclosure. */
  async listRefs(owner: NotebookOwner, cursor?: string, limit = 20) {
    if (!owner.tenantId || !owner.userId || !this.objects.listPage) throw new Error("source catalog unavailable");
    const principal = await principalKey(owner), directory = prefix(owner.tenantId, principal);
    const page = await this.objects.listPage(directory, cursor, limit);
    const candidates: ArtifactRef[] = [];
    for (const key of page.keys) {
      if (!key.startsWith(directory)) continue;
      const stored = await this.objects.get(key);
      if (!stored) continue;
      const row = JSON.parse(new TextDecoder().decode(stored.body)) as Observation;
      if (row.principal === principal && row.ref.tenantId === owner.tenantId && await pathFor(principal, row.ref) === key)
        candidates.push(artifactRef(row.ref));
    }
    return { refs: candidates, cursor: page.cursor };
  }

  async list(owner: NotebookOwner, cursor?: string) {
    const page = await this.listRefs(owner, cursor);
    const granted = await Promise.all(page.refs.map(ref => this.readObserved(owner, ref)));
    const sources = granted.flatMap(source => source ? [{ ...artifactRef(source),
      title: typeof source.data.title === "string" ? [...source.data.title.slice(0, 320)].slice(0, 160).join("") : "" }] : []);
    return { sources, cursor: page.cursor };
  }
}
