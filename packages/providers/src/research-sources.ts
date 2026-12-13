import { artifactRef, refKey, sameTenantRef, type Artifact, type ArtifactRef } from "../../contracts/src/artifacts.js";
import { AuthorityChanged } from "../../core/src/action-gateway.js";
import { hashValue } from "../../core/src/collection.js";
import type { NotebookOwner, NotebookSourceSetRepository } from "../../vault/src/learner-memory/notebooks.js";
import type { SqlitePaidCounter } from "../../vault/src/paid-counter.js";
import { publishRevision } from "../../vault/src/publish-revision.js";
import type { VaultStore } from "../../vault/src/vault-store.js";
import { PAPER_DOMAINS, searchPapers, type PaperCard, type PaperSearchPorts } from "./paper-search.js";

export interface ResearchSourceDeps {
  vault: VaultStore;
  notebooks: Pick<NotebookSourceSetRepository, "readCurrentSourceSet" | "retrieve">;
  ports: PaperSearchPorts;
  counter: SqlitePaidCounter;
  boundUSD: number;
  settledUSD: number;
  modelProfileRevision: string;
  policyRevision: string;
  release: string;
  now(): string;
}

export interface ResearchSourceReadback {
  cacheKey: string;
  notebookId: string;
  snapshot: ArtifactRef;
  retrievedAt: string;
  sources: readonly { source: ArtifactRef; sourceHash: string; card: PaperCard }[];
}

export class ResearchSourceChanged extends Error {
  constructor() { super("research sources changed"); }
}

type SourcePin = { source: ArtifactRef; sourceHash: string; url: string };
type Selection = { key: string; artifactId: string; pins: SourcePin[] };
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
function publicUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.search && !url.hash
      && PAPER_DOMAINS.some(domain => domain === url.hostname) ? url.href : null;
  } catch { return null; }
}
function cardOf(value: unknown, urls: ReadonlySet<string>): PaperCard | null {
  const card = record(value), url = publicUrl(card?.url);
  if (!card || !url || !urls.has(url) || typeof card.title !== "string" || !card.title.trim()
    || (card.year !== null && !Number.isSafeInteger(card.year))
    || !Array.isArray(card.highlights) || !card.highlights.every(h => typeof h === "string")) return null;
  return { url, title: card.title, year: card.year as number | null, highlights: [...card.highlights] };
}

export class ResearchSourceStore {
  readonly owner: Readonly<NotebookOwner>;
  constructor(owner: NotebookOwner, private readonly deps: ResearchSourceDeps) {
    if (!owner.tenantId || !owner.userId || !deps.modelProfileRevision.trim() || !deps.policyRevision.trim())
      throw new Error("research source owner and trusted revisions required");
    this.owner = Object.freeze({ tenantId: owner.tenantId, userId: owner.userId });
  }

  async read(notebookId: string, refresh: boolean, currentAuthority: () => Promise<boolean>):
    Promise<ResearchSourceReadback | null> {
    const selection = await this.selection(notebookId, currentAuthority);
    if (!selection) return null;
    const guard = () => this.guard(notebookId, selection.key, currentAuthority);
    if (!refresh) {
      const head = await this.deps.vault.readHead(this.owner.tenantId, selection.artifactId);
      const cached = head && this.decode(head, notebookId, selection);
      if (cached) {
        if (!await this.isCurrent(cached, currentAuthority)) throw new ResearchSourceChanged();
        return cached;
      }
    }
    await guard();
    const urls = new Set(selection.pins.map(pin => pin.url));
    const request = [...urls].join("\n");
    const query = { query: request, category: "research paper" as const,
      domains: [...new Set([...urls].map(url => new URL(url).hostname))], yearFrom: null, yearTo: null };
    const ports: PaperSearchPorts = {
      interpret: async () => {
        await guard();
        // Exact selected URLs need no model-generated query.
        return query;
      },
      search: async () => {
        await guard();
        const hits = await this.deps.ports.search(query);
        await guard();
        const selected = hits.flatMap(hit => { const card = cardOf(hit, urls); return card ? [card] : []; });
        return [...new Map(selected.map(card => [card.url, card])).values()];
      },
      rerank: async (_query, hits) => {
        await guard();
        const result = await this.deps.ports.rerank(query, hits);
        await guard();
        return result;
      },
    };
    const result = await searchPapers(request, ports, this.deps.counter, this.deps.boundUSD, this.deps.settledUSD);
    await guard();
    const byUrl = new Map(selection.pins.map(pin => [pin.url, pin]));
    const sources = [...new Map(result.cards.map(card => [card.url, card])).values()].map(card => {
      const pin = byUrl.get(card.url)!;
      return { source: pin.source, sourceHash: pin.sourceHash, card };
    });
    const capturedAt = this.deps.now();
    const { ref } = await publishRevision(this.deps.vault, { schemaVersion: "1", tenantId: this.owner.tenantId,
      artifactId: selection.artifactId, kind: "ResearchSourceSnapshot", state: "complete",
      provenance: { state: "derived", method: "public research metadata for current selected originals" },
      producer: { pluginId: "research-sources", version: "1", runId: selection.key, release: this.deps.release },
      inputRefs: selection.pins.map(pin => pin.source), evidenceRefs: [],
      data: { cacheKey: selection.key, notebookId, capturedAt, sources } }, this.deps.now);
    const readback = { cacheKey: selection.key, notebookId, snapshot: ref, retrievedAt: capturedAt, sources };
    if (!await this.isCurrent(readback, currentAuthority)) throw new ResearchSourceChanged();
    return readback;
  }

  async isCurrent(readback: ResearchSourceReadback, currentAuthority: () => Promise<boolean>): Promise<boolean> {
    const selection = await this.selection(readback.notebookId, currentAuthority);
    if (!selection || selection.key !== readback.cacheKey || readback.snapshot.tenantId !== this.owner.tenantId
      || readback.snapshot.artifactId !== selection.artifactId) return false;
    const head = await this.deps.vault.readHead(this.owner.tenantId, selection.artifactId);
    const stored = head && refKey(head) === refKey(readback.snapshot) && this.decode(head, readback.notebookId, selection);
    if (!stored || JSON.stringify(stored) !== JSON.stringify(readback)) return false;
    try {
      await this.guard(readback.notebookId, selection.key, currentAuthority);
      return await this.deps.vault.headRevision(this.owner.tenantId, selection.artifactId) === readback.snapshot.revisionId;
    }
    catch (error) { if (error instanceof ResearchSourceChanged) return false; throw error; }
  }

  private async guard(notebookId: string, key: string, currentAuthority: () => Promise<boolean>): Promise<void> {
    if ((await this.selection(notebookId, currentAuthority))?.key !== key) throw new ResearchSourceChanged();
  }

  private async selection(notebookId: string, currentAuthority: () => Promise<boolean>): Promise<Selection | null> {
    if (!await currentAuthority()) throw new AuthorityChanged();
    const { notebooks, vault } = this.deps;
    const set = await notebooks.readCurrentSourceSet(this.owner.tenantId, notebookId);
    if (!set || set.tenantId !== this.owner.tenantId || set.notebookId !== notebookId) return null;
    let retrieved;
    try { retrieved = await notebooks.retrieve(set); } catch { return null; }
    if (!retrieved.complete || retrieved.sourceSetRevisionId !== set.revisionId) return null;
    const pins: SourcePin[] = [];
    for (const member of retrieved.members) {
      const source = member.artifact;
      if (!source || source.provenance.state !== "original") continue;
      const url = publicUrl(source.provenance.sourceLocator);
      if (!url) continue;
      if (member.stale || source.state !== "complete" || source.inputRefs.length || !source.contentHash
        || source.tenantId !== this.owner.tenantId || refKey(source) !== refKey(member.ref)
        || !set.sources.some(ref => refKey(ref) === refKey(source))) return null;
      if (pins.some(pin => pin.url === url)) return null;
      pins.push({ source: artifactRef(source), sourceHash: source.contentHash, url });
    }
    if (!pins.length) return null;
    const key = await hashValue({ ...this.owner, notebookId, sourceSetRevision: set.revisionId, sources: pins,
      task: "research-sources", skill: "paper-search/v1", modelProfileRevision: this.deps.modelProfileRevision,
      policyRevision: this.deps.policyRevision, release: this.deps.release });
    const artifactId = "research-sources/" + await hashValue([this.owner.userId, notebookId]);
    if (!await currentAuthority()) throw new AuthorityChanged();
    if ((await notebooks.readCurrentSourceSet(this.owner.tenantId, notebookId))?.revisionId !== set.revisionId) return null;
    for (const pin of pins)
      if (await vault.headRevision(this.owner.tenantId, pin.source.artifactId) !== pin.source.revisionId) return null;
    return { key, artifactId, pins };
  }

  private decode(artifact: Artifact<unknown>, notebookId: string, selection: Selection): ResearchSourceReadback | null {
    const data = record(artifact.data);
    if (artifact.kind !== "ResearchSourceSnapshot" || artifact.state !== "complete"
      || artifact.producer.pluginId !== "research-sources" || data?.cacheKey !== selection.key || data.notebookId !== notebookId
      || typeof data.capturedAt !== "string" || !Number.isFinite(Date.parse(data.capturedAt)) || !Array.isArray(data.sources)
      || JSON.stringify(artifact.inputRefs) !== JSON.stringify(selection.pins.map(pin => pin.source))) return null;
    const urls = new Set(selection.pins.map(pin => pin.url)), seen = new Set<string>();
    const sources: ResearchSourceReadback["sources"][number][] = [];
    for (const item of data.sources) {
      const entry = record(item), card = cardOf(entry?.card, urls);
      if (!entry || !card || !sameTenantRef(entry.source, this.owner.tenantId) || seen.has(card.url)) return null;
      const pin = selection.pins.find(pin => pin.url === card.url);
      if (!pin || refKey(pin.source) !== refKey(entry.source) || pin.sourceHash !== entry.sourceHash) return null;
      seen.add(card.url);
      sources.push({ source: artifactRef(entry.source), sourceHash: pin.sourceHash, card });
    }
    return { cacheKey: selection.key, notebookId, snapshot: artifactRef(artifact), retrievedAt: data.capturedAt, sources };
  }
}
