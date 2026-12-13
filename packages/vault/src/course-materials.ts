import type { Artifact, ArtifactRef } from "../../contracts/src/artifacts.js";
import { refKey } from "../../contracts/src/artifacts.js";
import {
  COURSE_MATERIAL_KIND, COURSE_MATERIAL_STATE_KIND, type AnchoredCourseMaterial, type CourseMaterialData,
  type CourseMaterialStateData,
} from "../../contracts/src/course-materials.js";
import { hashValue } from "../../core/src/collection.js";
import type { ObjectStorePort } from "./object-store.js";
import { publishRevision, type PublishedRevision } from "./publish-revision.js";
import type { VaultStore } from "./vault-store.js";

// U46.1: the student's course-material ledger. Per attachment there are two artifacts under one owner and course
// scope: CourseMaterial (one revision per distinct bytes, so the same bytes publish nothing new and changed bytes
// publish a new edition beside the old) and CourseMaterialState (how far that attachment got). Ids hash the owner,
// the courseKey and the attachment locator, so two courses whose materials share a name never share an artifact.

export interface CourseMaterialOwner { tenantId: string; userId: string }
const MAX_PAGES = 10; // 200 attachments for one course

async function scope(owner: CourseMaterialOwner, courseKey: string): Promise<string> {
  return `${await hashValue(["course-material-owner", owner.tenantId, owner.userId])}/${await hashValue(["course", courseKey])}/`;
}
async function ids(owner: CourseMaterialOwner, courseKey: string, sourceLocator: string) {
  const base = (await scope(owner, courseKey)) + await hashValue(["attachment", sourceLocator]);
  return { material: "course-material/" + base, state: "course-material-state/" + base };
}

export class CourseMaterialLedger {
  constructor(private readonly vault: VaultStore, private readonly objects: ObjectStorePort,
    private readonly owner: CourseMaterialOwner, private readonly now: () => string) {}

  // Content-addressed: the same bytes are one object, written once.
  async storeBytes(bytes: Uint8Array): Promise<Pick<CourseMaterialData, "objectKey" | "sha256" | "byteSize">> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
    const sha256 = [...digest].map(v => v.toString(16).padStart(2, "0")).join("");
    const objectKey = `course-material-bytes/${await hashValue(["course-material-owner", this.owner.tenantId, this.owner.userId])}/${sha256}`;
    if (!await this.objects.putIfMatch(objectKey, bytes, null)) {
      const stored = await this.objects.get(objectKey);
      if (!stored || stored.body.length !== bytes.length) throw new Error("stored material bytes differ from their address");
    }
    return { objectKey, sha256, byteSize: bytes.length };
  }

  async publishMaterial(data: CourseMaterialData, rawItem: ArtifactRef): Promise<PublishedRevision> {
    if (rawItem.tenantId !== this.owner.tenantId) throw new Error("material source belongs to another tenant");
    const { material } = await ids(this.owner, data.courseKey, data.sourceLocator);
    return publishRevision(this.vault, { schemaVersion: "1", tenantId: this.owner.tenantId, artifactId: material,
      kind: COURSE_MATERIAL_KIND, courseKey: data.courseKey, provenance: { state: "original", sourceLocator: data.sourceLocator },
      state: "complete", producer: { pluginId: "material-anchoring", version: "1", runId: rawItem.revisionId, release: "1" },
      inputRefs: [rawItem], evidenceRefs: [], data }, this.now);
  }

  async recordState(data: CourseMaterialStateData): Promise<PublishedRevision> {
    if (data.rawItem.tenantId !== this.owner.tenantId) throw new Error("material source belongs to another tenant");
    const { state } = await ids(this.owner, data.courseKey, data.sourceLocator);
    const material = "material" in data.state ? [data.state.material] : [];
    return publishRevision(this.vault, { schemaVersion: "1", tenantId: this.owner.tenantId, artifactId: state,
      kind: COURSE_MATERIAL_STATE_KIND, courseKey: data.courseKey, provenance: { state: "derived", method: "material-anchoring/v1" },
      state: "complete", producer: { pluginId: "material-anchoring", version: "1", runId: data.rawItem.revisionId, release: "1" },
      inputRefs: [data.rawItem, ...material], evidenceRefs: [], data }, this.now);
  }

  async state(courseKey: string, sourceLocator: string): Promise<CourseMaterialStateData | null> {
    const head = await this.vault.readHead(this.owner.tenantId, (await ids(this.owner, courseKey, sourceLocator)).state);
    return head?.kind === COURSE_MATERIAL_STATE_KIND ? head.data as CourseMaterialStateData : null;
  }
}

// U48.1's read: for one course of one student, each material whose current state is anchored, at the exact material
// revision that is still the material's head. A material whose newest bytes are not anchored is left out rather than
// served from an older edition.
export async function latestAnchoredMaterials(vault: VaultStore, owner: CourseMaterialOwner, courseKey: string): Promise<AnchoredCourseMaterial[]> {
  const prefix = "course-material-state/" + await scope(owner, courseKey);
  const found: AnchoredCourseMaterial[] = [];
  let cursor: string | undefined;
  for (let page = 0; ; page++) {
    if (page === MAX_PAGES) throw new Error("course material listing exceeds its bound");
    const listed = await vault.listHeadRefsPage(owner.tenantId, prefix, cursor, 20);
    for (const ref of listed.refs) {
      const stateArtifact = await vault.readRevision(ref);
      if (stateArtifact?.kind !== COURSE_MATERIAL_STATE_KIND || stateArtifact.courseKey !== courseKey) continue;
      const data = stateArtifact.data as CourseMaterialStateData;
      if (data.courseKey !== courseKey || data.state.status !== "anchored" || data.state.anchorCount < 1) continue;
      const head = await vault.readHead(owner.tenantId, (await ids(owner, courseKey, data.sourceLocator)).material);
      if (!head || head.kind !== COURSE_MATERIAL_KIND || refKey(head) !== refKey(data.state.material)) continue;
      const material = (head as Artifact<CourseMaterialData>).data;
      if (material.courseKey !== courseKey || head.courseKey !== courseKey) continue;
      found.push({ material: data.state.material, courseKey, name: material.name, sourceLocator: material.sourceLocator,
        edition: material.edition, anchorCount: data.state.anchorCount });
    }
    if (listed.cursor === null) break;
    cursor = listed.cursor;
  }
  return found.sort((a, b) => a.name.localeCompare(b.name) || a.material.artifactId.localeCompare(b.material.artifactId));
}
