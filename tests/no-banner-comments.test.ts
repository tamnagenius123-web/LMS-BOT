import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const banned = /Design source:|\(unit [A-Z0-9.]+\)/;

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...tsFiles(full));
    else if (name.endsWith(".ts")) out.push(full);
  }
  return out;
}

test("packages do not carry design-source or unit-id comment banners", () => {
  const hits: string[] = [];
  for (const file of tsFiles("packages")) {
    readFileSync(file, "utf8").split("\n").forEach((line, index) => {
      if (banned.test(line)) hits.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(hits, []);
});
