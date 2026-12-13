// Independent artifact verification (AR04). The manifest is a claim.
// The tree is the readback. A missing file, a different hash, or a
// source the manifest does not cover is reported, not repaired.

export interface ArtifactEntry {
  path: string;
  sha256: string;
}

export interface ArtifactVerification {
  missing: readonly string[];
  hashMismatch: readonly string[];
  uncoveredSources: readonly string[];
  ok: boolean;
}

const HEX = /^[0-9a-f]{64}$/;

export function verifyArtifacts(
  manifest: readonly ArtifactEntry[],
  tree: readonly ArtifactEntry[],
  sources: readonly string[],
): ArtifactVerification {
  if (manifest.some(entry => !entry.path || !HEX.test(entry.sha256))) throw new Error("manifest entry needs a path and a sha256");
  if (tree.some(entry => !entry.path || !HEX.test(entry.sha256))) throw new Error("tree entry needs a path and a sha256");
  const seen = new Map<string, string>();
  for (const entry of tree) {
    if (seen.has(entry.path)) throw new Error("tree lists a path twice");
    seen.set(entry.path, entry.sha256);
  }
  const missing: string[] = [];
  const hashMismatch: string[] = [];
  const covered = new Set<string>();
  for (const entry of manifest) {
    covered.add(entry.path);
    const actual = seen.get(entry.path);
    if (actual === undefined) missing.push(entry.path);
    else if (actual !== entry.sha256) hashMismatch.push(entry.path);
  }
  const uncoveredSources = sources.filter(path => !covered.has(path));
  return {
    missing, hashMismatch, uncoveredSources,
    ok: missing.length === 0 && hashMismatch.length === 0 && uncoveredSources.length === 0,
  };
}
