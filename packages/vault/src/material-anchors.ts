import { refKey, type ArtifactRef } from "../../contracts/src/artifacts.js";
import { verifyMaterialAnchor, type MaterialAnchor } from "../../contracts/src/material-anchors.js";
import { hashValue } from "../../core/src/collection.js";
import type { ObjectStorePort } from "./object-store.js";

// Material anchor store (U46). Anchors are immutable vault objects keyed by
// tenant scope, material revision and anchor identity; the in-memory index is
// a projection that rebuild() replays from those objects, so losing it loses
// nothing. Commits are idempotent and never overwrite a different anchor, and
// anchors of an earlier material revision are never removed by a later one.

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export class MaterialAnchorStore {
  private index: Map<string, MaterialAnchor> | null = null;

  constructor(private readonly objects: ObjectStorePort, private readonly tenantId: string) {}

  private async prefix(): Promise<string> {
    return `material-anchors/${await hashValue(["material-anchors", this.tenantId])}/`;
  }

  private async materialPrefix(material: ArtifactRef): Promise<string> {
    return (await this.prefix()) + (await hashValue(refKey(material))) + "/";
  }

  async commit(anchors: readonly MaterialAnchor[]): Promise<void> {
    for (const anchor of anchors) {
      if (anchor.material.tenantId !== this.tenantId) throw new Error("anchor belongs to another tenant");
      await verifyMaterialAnchor(anchor);
    }
    for (const anchor of anchors) {
      const key = (await this.materialPrefix(anchor.material)) + anchor.anchorId;
      const body = encoder.encode(JSON.stringify(anchor));
      if (!await this.objects.putIfMatch(key, body, null)) {
        const existing = await this.objects.get(key);
        if (!existing || decoder.decode(existing.body) !== decoder.decode(body)) throw new Error("conflicting stored anchor");
      }
      this.index?.set(anchor.anchorId, anchor);
    }
  }

  // Replays the projection from the stored objects, verifying every anchor.
  async rebuild(): Promise<void> {
    const prefix = await this.prefix();
    const index = new Map<string, MaterialAnchor>();
    for (const key of await this.objects.list(prefix)) {
      const stored = await this.objects.get(key);
      if (!stored) throw new Error("anchor listing changed");
      const anchor = JSON.parse(decoder.decode(stored.body)) as MaterialAnchor;
      await verifyMaterialAnchor(anchor);
      if (anchor.material.tenantId !== this.tenantId || key !== (await this.materialPrefix(anchor.material)) + anchor.anchorId) {
        throw new Error("stored anchor is outside its key scope");
      }
      index.set(anchor.anchorId, anchor);
    }
    this.index = index;
  }

  private async loaded(): Promise<Map<string, MaterialAnchor>> {
    if (!this.index) await this.rebuild();
    return this.index!;
  }

  async resolve(anchorId: string): Promise<MaterialAnchor | null> {
    return (await this.loaded()).get(anchorId) ?? null;
  }

  // Every material revision that has anchors, distinct, ordered by refKey.
  async materials(): Promise<ArtifactRef[]> {
    const byKey = new Map<string, ArtifactRef>();
    for (const anchor of (await this.loaded()).values()) byKey.set(refKey(anchor.material), anchor.material);
    return [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, ref]) => ref);
  }

  // Anchors of one exact material revision, in reading order.
  async forMaterial(material: ArtifactRef): Promise<MaterialAnchor[]> {
    const key = refKey(material);
    return [...(await this.loaded()).values()]
      .filter(anchor => refKey(anchor.material) === key)
      .sort((a, b) => a.block.index - b.block.index);
  }
}
