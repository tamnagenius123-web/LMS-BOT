import assert from "node:assert/strict";
import test from "node:test";
import { markdownToHwpx } from "kordoc";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { MaterialDownloadPort, MaterialDownloadRequest } from "../packages/contracts/src/course-materials.js";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { KordocDocumentParser } from "../packages/providers/src/document-parse.js";
import { CourseMaterialLedger, latestAnchoredMaterials } from "../packages/vault/src/course-materials.js";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { anchorCourseMaterials } from "../workers/study/src/material-anchoring.js";
import { awaitingSchoolSession } from "../workers/study/src/material-anchoring-production.js";
import { syntheticPdf } from "./fixtures/synthetic-pdf.js";

// U46.1: collected attachments → stored bytes → CourseMaterial revision → SK08.2 parse → U46 anchors. Synthetic
// course files only: a hand-built two-page PDF (layout pages) and a kordoc-written HWPX (approximate pages only).
const owner = { tenantId: "app:" + "a".repeat(32), userId: "app:" + "a".repeat(32) };
const A = courseKeyOf("2026-2", "SYN-101", "01"), B = courseKeyOf("2026-2", "SYN-202", "01"), DROPPED = courseKeyOf("2026-2", "SYN-909", "01");
const PDF = syntheticPdf([["Week one: supply and demand.", "Demand curves slope downward."], ["Week two: elasticity.", "Elasticity measures responsiveness."]]);
const locator = (courseKey: string, name: string) => `https://lms.invalid/courses/${encodeURIComponent(courseKey)}/files/${name}`;

function item(courseKey: string, revision: string, attachments: { name: string }[]): Artifact<RawItem> {
  const data: RawItem = { itemId: "material-1", modifiedAt: "2026-12-01T00:00:00Z", kind: "material", tenantId: owner.tenantId,
    sourceId: "synthetic-source", courseKey, body: "synthetic body", title: "synthetic", sourceLocator: "https://lms.invalid/item/1",
    bodyFetched: true, attachments: attachments.map(a => ({ name: a.name, sourceLocator: locator(courseKey, a.name) })) };
  return { schemaVersion: "1", tenantId: owner.tenantId, artifactId: `raw/synthetic/${encodeURIComponent(courseKey)}`, revisionId: revision,
    kind: "RawItem", courseKey, observedAt: "2026-12-01T00:00:00Z", contentHash: revision,
    provenance: { state: "original", sourceLocator: data.sourceLocator }, state: "complete",
    producer: { pluginId: "lms-watch", version: "1.0.0", runId: "round-1", release: "test" }, inputRefs: [], evidenceRefs: [], data };
}

async function fixture(files: Record<string, Uint8Array>) {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects), calls: MaterialDownloadRequest[] = [];
  const download: MaterialDownloadPort = { async download(request) {
    calls.push(request);
    const name = request.sourceLocator.split("/").at(-1)!;
    const bytes = files[`${request.courseKey}|${name}`];
    return bytes ? { status: "fetched", bytes } : { status: "failed", reason: "synthetic: no such file" };
  } };
  const deps = { vault, objects, download, parser: new KordocDocumentParser(), now: () => "2026-12-05T00:00:00Z" };
  const run = (items: Artifact<RawItem>[], timetable = [A, B]) => anchorCourseMaterials(deps, { owner, timetableCourseKeys: timetable, items });
  return { objects, vault, calls, run, files, deps };
}

test("a dropped course is never fetched; a PDF with pages and an HWPX without both become anchors with their precision", async () => {
  const hwpx = new Uint8Array(await markdownToHwpx("# 3주차 강의 노트\n\n수요의 가격 탄력성을 다룬다.\n"));
  const f = await fixture({ [`${A}|week1.pdf`]: PDF, [`${A}|notes.hwpx`]: hwpx, [`${DROPPED}|week1.pdf`]: PDF });
  const outcomes = await f.run([item(A, "r1", [{ name: "week1.pdf" }, { name: "notes.hwpx" }]), item(DROPPED, "r1", [{ name: "week1.pdf" }])]);
  assert.deepEqual(f.calls.map(c => c.courseKey), [A, A], "F2-R1: nothing is fetched for a course off the timetable");
  assert.deepEqual(outcomes.map(o => [o.name, o.status]), [["week1.pdf", "anchored"], ["notes.hwpx", "anchored"]]);
  const read = await latestAnchoredMaterials(f.vault, owner, A);
  assert.deepEqual(read.map(m => m.name), ["notes.hwpx", "week1.pdf"]);
  const anchors = new MaterialAnchorStore(f.objects, owner.tenantId);
  const pdfAnchors = await anchors.forMaterial(read[1]!.material), hwpxAnchors = await anchors.forMaterial(read[0]!.material);
  assert.equal(pdfAnchors.length, read[1]!.anchorCount);
  assert.deepEqual([...new Set(pdfAnchors.map(a => a.page))], [1, 2]);
  assert.ok(pdfAnchors.every(a => a.pagePrecision === "layout" && a.edition === read[1]!.edition));
  // kordoc gives an HWPX only section-level pages, so SK08.2 marks its boundaries approximate (never layout).
  assert.ok(hwpxAnchors.length > 0 && hwpxAnchors.every(a => a.pagePrecision === "approximate"));
  const material = await f.vault.readRevision(read[1]!.material);
  assert.deepEqual([material?.courseKey, material?.provenance], [A, { state: "original", sourceLocator: locator(A, "week1.pdf") }]);
  assert.deepEqual(await latestAnchoredMaterials(f.vault, owner, DROPPED), []);
});

test("rerunning the same item fetches nothing; a new item revision with the same bytes writes no new material or anchors", async () => {
  const f = await fixture({ [`${A}|week1.pdf`]: PDF });
  await f.run([item(A, "r1", [{ name: "week1.pdf" }])]);
  const [first] = await latestAnchoredMaterials(f.vault, owner, A);
  const keys = await f.objects.list("");
  const again = await f.run([item(A, "r1", [{ name: "week1.pdf" }])]);
  assert.deepEqual([f.calls.length, again[0]!.fetched, again[0]!.status], [1, false, "anchored"]);
  assert.deepEqual(await f.objects.list(""), keys, "the same item revision writes nothing");
  await f.run([item(A, "r2", [{ name: "week1.pdf" }])]);
  assert.equal(f.calls.length, 2, "a new item revision may list changed bytes, so it is fetched once");
  assert.deepEqual((await latestAnchoredMaterials(f.vault, owner, A))[0]!.material, first!.material);
  const material = (k: string) => k.startsWith("material-anchors/") || k.startsWith("course-material-bytes/") || k.includes("course-material%2F");
  assert.deepEqual((await f.objects.list("")).filter(material), keys.filter(material), "same bytes: no new bytes, material or anchors");
});

test("changed bytes publish a new edition whose anchors sit beside the earlier edition's", async () => {
  const f = await fixture({ [`${A}|week1.pdf`]: PDF });
  await f.run([item(A, "r1", [{ name: "week1.pdf" }])]);
  const [first] = await latestAnchoredMaterials(f.vault, owner, A);
  f.files[`${A}|week1.pdf`] = syntheticPdf([["Week one, revised: supply and demand.", "Supply curves slope upward."]]);
  await f.run([item(A, "r2", [{ name: "week1.pdf" }])]);
  const [second] = await latestAnchoredMaterials(f.vault, owner, A);
  assert.equal(second!.material.artifactId, first!.material.artifactId);
  assert.notEqual(second!.material.revisionId, first!.material.revisionId);
  assert.notEqual(second!.edition, first!.edition);
  const anchors = new MaterialAnchorStore(f.objects, owner.tenantId);
  assert.equal((await anchors.forMaterial(first!.material)).length, first!.anchorCount, "the earlier edition's anchors remain");
  assert.ok((await anchors.forMaterial(second!.material)).length > 0);
});

test("an unsupported type, an unparsable file and a failed download are named states with no anchors", async () => {
  const f = await fixture({ [`${A}|broken.pdf`]: new TextEncoder().encode("not a pdf at all") });
  const outcomes = await f.run([item(A, "r1", [{ name: "clip.mp4" }, { name: "broken.pdf" }, { name: "missing.pdf" }])]);
  assert.deepEqual(outcomes.map(o => [o.name, o.status, o.fetched]),
    [["clip.mp4", "unsupported-format", false], ["broken.pdf", "unparsable", true], ["missing.pdf", "download-failed", true]]);
  assert.deepEqual(await latestAnchoredMaterials(f.vault, owner, A), []);
  const ledger = new CourseMaterialLedger(f.vault, f.objects, owner, f.deps.now);
  assert.equal((await ledger.state(A, locator(A, "broken.pdf")))?.state.status, "unparsable");
  assert.equal((await f.objects.list("material-anchors/")).length, 0);
  await f.run([item(A, "r1", [{ name: "clip.mp4" }, { name: "broken.pdf" }, { name: "missing.pdf" }])]);
  assert.deepEqual(f.calls.map(c => c.sourceLocator.split("/").at(-1)), ["broken.pdf", "missing.pdf", "missing.pdf"],
    "only a failed download is fetched again for the same item revision");
});

test("the production download port is fail-closed: awaiting the school session, retried later, never anchored", async () => {
  const f = await fixture({});
  const deps = { ...f.deps, download: awaitingSchoolSession };
  const outcomes = await anchorCourseMaterials(deps, { owner, timetableCourseKeys: [A], items: [item(A, "r1", [{ name: "week1.pdf" }])] });
  assert.deepEqual(outcomes.map(o => o.status), ["awaiting-school-session"]);
  assert.deepEqual(await latestAnchoredMaterials(f.vault, owner, A), []);
  const ledger = new CourseMaterialLedger(f.vault, f.objects, owner, f.deps.now);
  assert.deepEqual((await ledger.state(A, locator(A, "week1.pdf")))?.state, { status: "awaiting-school-session" });
});

test("two courses whose materials share a name never cross", async () => {
  const other = syntheticPdf([["Course B week one: thermodynamics."]]);
  const f = await fixture({ [`${A}|week1.pdf`]: PDF, [`${B}|week1.pdf`]: other });
  await f.run([item(A, "r1", [{ name: "week1.pdf" }]), item(B, "r1", [{ name: "week1.pdf" }])]);
  const [a] = await latestAnchoredMaterials(f.vault, owner, A), [b] = await latestAnchoredMaterials(f.vault, owner, B);
  assert.notEqual(a!.material.artifactId, b!.material.artifactId);
  const anchors = new MaterialAnchorStore(f.objects, owner.tenantId);
  assert.ok((await anchors.forMaterial(b!.material)).every(x => /thermodynamics/.test(x.block.text)));
  assert.ok((await anchors.forMaterial(a!.material)).every(x => !/thermodynamics/.test(x.block.text)));
});
