import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { normalizeGrid } from "./normalize-grid.mts";
import { scoreTable, type Table } from "./scorer.ts";

const engine = process.argv[2];
assert(engine === "kordoc" || engine === "rhwp", "choose kordoc or rhwp");
const corpus = JSON.parse(readFileSync(new URL("./fixtures/corpus.json", import.meta.url), "utf8"));
const modulePath = process.env.SK083_ENGINE_PATH;
const mod = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : engine === "kordoc" ? "kordoc" : "@rhwp/core");
if (engine === "rhwp") {
  assert(modulePath, "give SK083_ENGINE_PATH pointing to the pinned rhwp.js");
  mod.initSync({ module: readFileSync(resolve(dirname(modulePath), "rhwp_bg.wasm")) });
}

for (const c of corpus) {
  const file = readFileSync(new URL("./fixtures/" + c.file, import.meta.url));
  assert.equal(createHash("sha256").update(file).digest("hex"), c.sha256);
  if (engine === "rhwp" && c.format === "pdf") {
    console.log(JSON.stringify({ engine, file: c.file, disposition: "NOT_RUN" }));
    continue;
  }
  let table: Table;
  if (engine === "kordoc") {
    const parsed = await mod.parse(file);
    assert.equal(parsed.success, true);
    if (c.format === "pdf") {
      assert(parsed.isImageBased && !parsed.blocks.some((b: { type: string }) => b.type === "table"));
      assert(parsed.warnings.some((w: { code: string }) => w.code === "NEEDS_OCR"));
      console.log(JSON.stringify({ engine, file: c.file, disposition: "NEEDS_OCR" }));
      continue;
    }
    const t = parsed.blocks.find((b: { type: string }) => b.type === "table")?.table;
    assert(t);
    table = normalizeGrid({
      rows: t.rows, cols: t.cols, cells: t.cells.flatMap((
        line: Array<{ rowSpan: number; colSpan: number; isHeader?: boolean; text: string }>, row: number,
      ) => line.map((v, col) => ({ row, col, rowSpan: v.rowSpan, colSpan: v.colSpan, header: v.isHeader === true, text: v.text }))),
    });
  } else {
    const doc = new mod.HwpDocument(file);
    try {
      assert.equal(doc.getSectionCount(), 1);
      const controls = JSON.parse(doc.getControls()).filter((x: { ctrlId: string }) => x.ctrlId === "tbl");
      assert.equal(controls.length, 1);
      const { para, controlIndex } = controls[0];
      const { rowCount: rows, colCount: cols, cellCount } = JSON.parse(doc.getTableDimensions(0, para, controlIndex));
      assert(cellCount > 0 && cellCount <= 1000);
      const cells = Array.from({ length: cellCount }, (_, i) => {
        const { row, col, rowSpan, colSpan } = JSON.parse(doc.getCellInfo(0, para, controlIndex, i));
        const { isHeader: header } = JSON.parse(doc.getCellOwnProperties(0, para, controlIndex, i));
        assert.equal(typeof header, "boolean");
        const text = Array.from({ length: doc.getCellParagraphCount(0, para, controlIndex, i) }, (_, j) =>
          doc.getTextInCell(0, para, controlIndex, i, j, 0, doc.getCellParagraphLength(0, para, controlIndex, i, j))).join("\n");
        return { row, col, rowSpan, colSpan, header, text };
      });
      table = normalizeGrid({ rows, cols, cells });
    } finally { doc.free(); }
  }
  const score = scoreTable(c, table);
  console.log(JSON.stringify({ engine, file: c.file, ...score }));
  assert(score.exactStructure && score.exactCellTextRecall === 1, "preliminary result regressed");
}
