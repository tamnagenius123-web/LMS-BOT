import assert from "node:assert/strict";
import test from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { CourseMaterialLedger, latestAnchoredMaterials } from "../packages/vault/src/course-materials.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";

// U46.1: the per-student course-material ledger and the read U48.1 consumes. Synthetic owners, courses and bytes only.
const owner = { tenantId: "app:" + "a".repeat(32), userId: "app:" + "a".repeat(32) };
const peer = { tenantId: owner.tenantId, userId: "app:" + "c".repeat(32) };
const A = courseKeyOf("2026-2", "SYN-101", "01"), B = courseKeyOf("2026-2", "SYN-202", "01");
const raw = (n: number): ArtifactRef => ({ tenantId: owner.tenantId, artifactId: "raw/synthetic/item-1", revisionId: `r${n}` });
const bytes = (text: string) => new TextEncoder().encode(text);

function fixture() {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  let clock = 0;
  const ledger = (who = owner) => new CourseMaterialLedger(vault, objects, who, () => new Date(Date.UTC(2026, 11, 1, 0, clock++)).toISOString());
  return { objects, vault, ledger };
}

async function anchor(ledger: CourseMaterialLedger, courseKey: string, name: string, content: string, rawItem = raw(1)) {
  const stored = await ledger.storeBytes(bytes(content));
  const material = await ledger.publishMaterial({ courseKey, name, sourceLocator: `https://lms.invalid/${encodeURIComponent(courseKey)}/files/${name}`,
    ...stored, fileType: "pdf", edition: `sha256:${stored.sha256.slice(0, 12)}` }, rawItem);
  const parse = { ...material.ref, artifactId: "parses/" + material.ref.artifactId };
  await ledger.recordState({ courseKey, name, sourceLocator: `https://lms.invalid/${encodeURIComponent(courseKey)}/files/${name}`, rawItem,
    state: { status: "anchored", material: material.ref, parse, anchorCount: 3 } });
  return material;
}

test("bytes are content-addressed: storing the same bytes twice writes one object", async () => {
  const { objects, ledger } = fixture();
  const first = await ledger().storeBytes(bytes("synthetic slide deck"));
  const keys = await objects.list("");
  assert.deepEqual(await ledger().storeBytes(bytes("synthetic slide deck")), first);
  assert.deepEqual(await objects.list(""), keys);
  assert.equal(first.byteSize, 20);
  assert.match(first.sha256, /^[0-9a-f]{64}$/);
});

test("same bytes publish no new material revision; changed bytes publish a new one on the same artifact", async () => {
  const { vault, ledger } = fixture();
  const first = await anchor(ledger(), A, "week1.pdf", "edition one");
  assert.equal(first.status, "committed");
  const again = await anchor(ledger(), A, "week1.pdf", "edition one", raw(2));
  assert.deepEqual([again.status, again.ref], ["already-committed", first.ref]);
  const changed = await anchor(ledger(), A, "week1.pdf", "edition two", raw(3));
  assert.equal(changed.status, "committed");
  assert.equal(changed.ref.artifactId, first.ref.artifactId);
  assert.notEqual(changed.ref.revisionId, first.ref.revisionId);
  assert.ok(await vault.readRevision(first.ref), "the earlier edition stays readable");
});

test("the read returns the current anchored revision per material of exactly that course and owner", async () => {
  const { ledger, vault } = fixture();
  await anchor(ledger(), A, "week1.pdf", "edition one");
  const latest = await anchor(ledger(), A, "week1.pdf", "edition two");
  await anchor(ledger(), A, "syllabus.pdf", "syllabus");
  await anchor(ledger(), B, "week1.pdf", "course B, same file name");
  const read = await latestAnchoredMaterials(vault, owner, A);
  assert.deepEqual(read.map(m => [m.name, m.courseKey, m.anchorCount]), [["syllabus.pdf", A, 3], ["week1.pdf", A, 3]]);
  assert.deepEqual(read[1]!.material, latest.ref, "only the newest edition is returned");
  assert.match(read[1]!.edition, /^sha256:[0-9a-f]{12}$/);
  assert.deepEqual((await latestAnchoredMaterials(vault, owner, B)).map(m => m.name), ["week1.pdf"]);
  assert.deepEqual(await latestAnchoredMaterials(vault, peer, A), [], "a peer in the same tenant reads nothing");
});

test("a material whose current state is not anchored is left out, never served from an older edition", async () => {
  const { ledger, vault } = fixture();
  const first = await anchor(ledger(), A, "week1.pdf", "edition one");
  const stored = await ledger().storeBytes(bytes("broken edition"));
  const broken = await ledger().publishMaterial({ courseKey: A, name: "week1.pdf", sourceLocator: `https://lms.invalid/${encodeURIComponent(A)}/files/week1.pdf`,
    ...stored, fileType: "pdf", edition: `sha256:${stored.sha256.slice(0, 12)}` }, raw(2));
  assert.notDeepEqual(broken.ref, first.ref);
  await ledger().recordState({ courseKey: A, name: "week1.pdf", sourceLocator: `https://lms.invalid/${encodeURIComponent(A)}/files/week1.pdf`,
    rawItem: raw(2), state: { status: "unparsable", material: broken.ref, reason: "synthetic refusal" } });
  await ledger().recordState({ courseKey: A, name: "clip.mp4", sourceLocator: "https://lms.invalid/clip.mp4", rawItem: raw(1),
    state: { status: "unsupported-format" } });
  assert.deepEqual(await latestAnchoredMaterials(vault, owner, A), []);
  const state = await ledger().state(A, `https://lms.invalid/${encodeURIComponent(A)}/files/week1.pdf`);
  assert.deepEqual(state?.state, { status: "unparsable", material: broken.ref, reason: "synthetic refusal" });
  assert.equal((await ledger().state(A, "https://lms.invalid/clip.mp4"))?.state.status, "unsupported-format");
});

test("a state that is recorded again unchanged writes nothing new", async () => {
  const { ledger } = fixture();
  const record = { courseKey: A, name: "clip.mp4", sourceLocator: "https://lms.invalid/clip.mp4", rawItem: raw(1),
    state: { status: "awaiting-school-session" as const } };
  assert.equal((await ledger().recordState(record)).status, "committed");
  assert.equal((await ledger().recordState(record)).status, "already-committed");
});
