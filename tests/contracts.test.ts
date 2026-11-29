import test from "node:test";
import assert from "node:assert/strict";
import { artifactRef, assertEvidencePack, refKey } from "../packages/contracts/src/artifacts.js";
import type { Artifact, EvidencePack, EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { PluginManifest } from "../packages/contracts/src/plugin.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const TENANT = "synthetic-a";

const rawBody: RawItem = {
  itemId: "item-1", modifiedAt: "2026-01-01T00:00:00Z", kind: "notice",
  tenantId: TENANT, sourceId: "canvas/c1", courseKey: "c1",
  body: "Synthetic class notice body", title: "Fixture notice",
  sourceLocator: "fixture://canvas/c1/item-1", bodyFetched: true, weekKey: "w1",
  attachments: [],
};

const original: Artifact<RawItem> = {
  tenantId: TENANT, artifactId: "art-raw-1", revisionId: "rev-1",
  schemaVersion: "1", kind: "RawItem", courseKey: "c1", weekKey: "w1",
  observedAt: "2026-01-01T00:00:00Z", contentHash: "sha256:fixture-original",
  provenance: { state: "original", sourceLocator: "fixture://canvas/c1/item-1" },
  state: "complete",
  producer: { pluginId: "lms-watch", version: "0.1.0", runId: "run-1", release: "synthetic-release" },
  inputRefs: [], evidenceRefs: [], data: rawBody,
};

const derived: Artifact<{ summary: string }> = {
  tenantId: TENANT, artifactId: "art-digest-1", revisionId: "rev-1",
  schemaVersion: "1", kind: "NoticeDigestDraft", courseKey: "c1", weekKey: "w1",
  observedAt: "2026-01-01T00:01:00Z", contentHash: "sha256:fixture-derived",
  provenance: { state: "derived", method: "fixture-summary" },
  state: "complete",
  producer: { pluginId: "lms-watch", version: "0.1.0", runId: "run-1", release: "synthetic-release" },
  inputRefs: [artifactRef(original)],
  evidenceRefs: [{ ...artifactRef(original), anchor: { kind: "span", start: 0, end: 9 } }],
  data: { summary: "Synthetic summary" },
};

const claimRef: EvidenceRef = { ...artifactRef(derived), anchor: { kind: "body" } };

const pack: EvidencePack = {
  tenantId: TENANT, courseKey: "c1", weekKey: "w1",
  members: [original, derived],
  claims: [{ text: "A notice was posted", provenance: { state: "derived", method: "fixture-summary" },
    evidenceRefs: [claimRef] }],
};

// A manifest is the in-repo consumer that forces model.ts into this unit:
// its llm stage is typed by ReasoningEffort from the model contract.
const manifest: PluginManifest = {
  id: "lms-watch", version: "0.1.0", contractVersion: "1",
  inputs: ["CollectionRound"], outputs: ["CollectionSnapshot"],
  capabilities: ["read-source"],
  stages: { collect: { kind: "code" }, summarize: { kind: "llm", effort: "medium" } },
};

test("contracts survive a JSON serialization round-trip unchanged", () => {
  const revived = JSON.parse(JSON.stringify(pack)) as EvidencePack;
  assert.deepEqual(revived, pack);
  assert.equal(refKey(revived.members[0]!), refKey(original));
  // The revived pack still satisfies the evidence invariants.
  assertEvidencePack(revived);
  assert.equal(manifest.stages["summarize"]!.kind, "llm");
});

test("assertEvidencePack rejects references that do not resolve to a member", () => {
  const missing: EvidencePack = {
    ...pack,
    claims: [{ text: "Unsourced", provenance: { state: "derived", method: "fixture-summary" },
      evidenceRefs: [{ tenantId: TENANT, artifactId: "art-digest-1", revisionId: "rev-missing",
        anchor: { kind: "body" } }] }],
  };
  assert.throws(() => assertEvidencePack(missing), /missing or cyclic evidence/);

  const duplicated: EvidencePack = { ...pack, members: [original, derived, original] };
  assert.throws(() => assertEvidencePack(duplicated), /duplicate pack revision/);
});
