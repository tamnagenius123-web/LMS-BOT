import { writeFile } from "node:fs/promises";
import { runDemoReadback } from "../tests/demo-readback.js";

// With no destination, write one JSON document to stdout for the web build.
const args = process.argv.slice(2);
if (args.length > 1) throw new Error("Usage: node --import tsx scripts/export-demo-readback.ts [output.json]");
const json = JSON.stringify(await runDemoReadback(), null, 2) + "\n";
if (args[0]) await writeFile(args[0], json, "utf8");
else process.stdout.write(json);
