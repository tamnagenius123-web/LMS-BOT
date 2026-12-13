// Regenerates docs/design/sk03-design/tokens.json from DESIGN.md through the SK03 profile (SK03.4). tokens.json is
// generated output: edit DESIGN.md (and the profile) instead. `--check` writes nothing and exits 1 when the file is stale.
//   node --import tsx scripts/sk03-tokens.ts [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { compileDesign, serializeTokens } from "../packages/core/src/slide-design.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";

const root = new URL("../", import.meta.url);
const out = new URL("docs/design/sk03-design/tokens.json", root);
const text = readFileSync(new URL(SK03_PROFILE.sources.design.path, root), "utf8");
const next = serializeTokens(compileDesign(text, SK03_PROFILE));
let current = "";
try { current = readFileSync(out, "utf8"); } catch { /* not generated yet */ }
if (process.argv.includes("--check")) {
  if (current !== next) { console.error("tokens.json is stale or hand-edited: run node --import tsx scripts/sk03-tokens.ts"); process.exit(1); }
  console.log("tokens.json matches DESIGN.md through the SK03 profile");
} else {
  writeFileSync(out, next);
  console.log(`wrote ${out.pathname} (${next.length} bytes)`);
}
