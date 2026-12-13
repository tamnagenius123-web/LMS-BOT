import { refKey, type Artifact } from "../../../packages/contracts/src/artifacts.js";
import type { RawItem } from "../../../packages/contracts/src/collection.js";
import type { CourseMaterialStatus, MaterialDownloadPort } from "../../../packages/contracts/src/course-materials.js";
import type { DocumentFileType, DocumentParsePort } from "../../../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors } from "../../../packages/contracts/src/material-anchors.js";
import { DocumentParseService } from "../../../packages/providers/src/document-parse.js";
import { CourseMaterialLedger, type CourseMaterialOwner } from "../../../packages/vault/src/course-materials.js";
import { MaterialAnchorStore } from "../../../packages/vault/src/material-anchors.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// U46.1: the material anchoring step. For each attachment of a collected item whose course is on the student's
// timetable (F2-R1: a dropped course is never fetched), fetch the bytes once per item revision, store them
// content-addressed, publish the CourseMaterial revision, parse it with the SK08.2 adapter, cut U46 anchors and
// commit them. Every attachment ends in a named CourseMaterialState. No model or paid call is made.

export interface MaterialAnchoringDeps {
  vault: VaultStore; objects: ObjectStorePort; parser: DocumentParsePort; download: MaterialDownloadPort; now: () => string;
}
export interface MaterialAnchoringInput {
  owner: CourseMaterialOwner;
  timetableCourseKeys: readonly string[]; // the courses the student holds now
  items: readonly Artifact<RawItem>[]; // collected item revisions
}
export interface MaterialAnchoringOutcome {
  courseKey: string; name: string; sourceLocator: string; status: CourseMaterialStatus["status"]; fetched: boolean;
}

const TYPES: Record<string, DocumentFileType> = { pdf: "pdf", hwpx: "hwpx", hwp: "hwp", docx: "docx", pptx: "pptx", xlsx: "xlsx", xls: "xls" };
// A state reached from this item revision's bytes; only a download that did not happen is tried again.
const SETTLED = new Set<CourseMaterialStatus["status"]>(["anchored", "unsupported-format", "unparsable", "no-text"]);
const fileTypeOf = (name: string): DocumentFileType | null => TYPES[/\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? ""] ?? null;

export async function anchorCourseMaterials(deps: MaterialAnchoringDeps, input: MaterialAnchoringInput): Promise<MaterialAnchoringOutcome[]> {
  const { owner } = input, onTimetable = new Set(input.timetableCourseKeys);
  const ledger = new CourseMaterialLedger(deps.vault, deps.objects, owner, deps.now);
  const anchors = new MaterialAnchorStore(deps.objects, owner.tenantId);
  const parses = new DocumentParseService(deps.objects, deps.vault, deps.parser);
  const outcomes: MaterialAnchoringOutcome[] = [];
  for (const item of input.items) {
    if (item.kind !== "RawItem" || item.tenantId !== owner.tenantId || item.data.tenantId !== owner.tenantId
      || item.courseKey !== item.data.courseKey) throw new Error("collected item is outside the owner's scope");
    const courseKey = item.data.courseKey;
    if (!onTimetable.has(courseKey)) continue; // F2-R1
    const rawItem = { tenantId: item.tenantId, artifactId: item.artifactId, revisionId: item.revisionId };
    for (const { name, sourceLocator } of item.data.attachments) {
      const record = async (state: CourseMaterialStatus, fetched: boolean) => {
        await ledger.recordState({ courseKey, name, sourceLocator, rawItem, state });
        outcomes.push({ courseKey, name, sourceLocator, status: state.status, fetched });
      };
      const prior = await ledger.state(courseKey, sourceLocator);
      if (prior && refKey(prior.rawItem) === refKey(rawItem) && SETTLED.has(prior.state.status)) {
        outcomes.push({ courseKey, name, sourceLocator, status: prior.state.status, fetched: false });
        continue;
      }
      const fileType = fileTypeOf(name);
      if (!fileType) { await record({ status: "unsupported-format" }, false); continue; }
      const download = await deps.download.download({ tenantId: owner.tenantId, courseKey, sourceLocator });
      if (download.status === "awaiting-school-session") { await record({ status: "awaiting-school-session" }, true); continue; }
      if (download.status === "failed") { await record({ status: "download-failed", reason: download.reason }, true); continue; }
      const stored = await ledger.storeBytes(download.bytes);
      const edition = `sha256:${stored.sha256.slice(0, 12)}`;
      const { ref: material } = await ledger.publishMaterial({ courseKey, name, sourceLocator, ...stored, fileType, edition }, rawItem);
      const parsed = await parses.parseAndStore({ source: material, ...stored, fileType, origin: "collected-course-file" });
      if (parsed.status === "failed") { await record({ status: "unparsable", material, reason: parsed.reason }, true); continue; }
      const parse = { tenantId: parsed.artifact.tenantId, artifactId: parsed.artifact.artifactId, revisionId: parsed.artifact.revisionId };
      const cut = await cutMaterialAnchors({ edition, parse: parsed.artifact.data });
      if (cut.length === 0) { await record({ status: "no-text", material, parse }, true); continue; }
      await anchors.commit(cut);
      await record({ status: "anchored", material, parse, anchorCount: cut.length }, true);
    }
  }
  return outcomes;
}
