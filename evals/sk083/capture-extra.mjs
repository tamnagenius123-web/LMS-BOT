import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const engine = process.argv[2];
const source = (name) => read(new URL("fixtures/" + name + ".hwpx", import.meta.url));
function rows(table) {
  return table.cells.map(row => row.map(c => c.text));
}

if (engine === "kordoc") {
  const { parse, blocksToMarkdown } = await import("kordoc");
  const nested = await parse(source("nested"));
  assert(nested.success);
  const table = nested.blocks.filter(x => x.type === "table");
  assert.equal(table.length, 1);
  const dual = await parse(source("dual-table"));
  assert(dual.success);
  const order = dual.blocks.map(x => x.type === "table" ? rows(x.table) : x.text);
  console.log(JSON.stringify({ nestedHtml: blocksToMarkdown(table), nestedRaw: rows(table[0].table), order }));
} else {
  assert.equal(engine, "rhwp");
  const path = resolve(process.env.SK083_ENGINE_PATH ?? "");
  const { HwpDocument, initSync } = await import(pathToFileURL(path).href);
  initSync({ module: read(resolve(dirname(path), "rhwp_bg.wasm")) });
  const tables = doc => JSON.parse(doc.getControls()).filter(c => c.list === 0 && c.ctrlId === "tbl");
  const nested = new HwpDocument(source("nested"));
  const dual = new HwpDocument(source("dual-table"));
  try {
    const [first, ...extra] = tables(nested);
    assert(first && !extra.length);
    const nestedHtml = nested.exportControlHtml(0, first.para, "[]", first.controlIndex);
    const order = [];
    const controls = tables(dual);
    for (let para = 0; para < dual.getParagraphCount(0); para++) {
      const text = dual.getTextRange(0, para, 0, dual.getParagraphLength(0, para));
      if (text.trim()) order.push(text);
      for (const {controlIndex} of controls.filter(c => c.para === para)) {
        const { rowCount, colCount, cellCount } = JSON.parse(dual.getTableDimensions(0, para, controlIndex));
        const grid = Array.from({length: rowCount}, () => Array(colCount));
        for (let i = 0; i < cellCount; i++) {
          const {row, col} = JSON.parse(dual.getCellInfo(0, para, controlIndex, i));
          const n = dual.getCellParagraphLength(0, para, controlIndex, i, 0);
          grid[row][col] = dual.getTextInCell(0, para, controlIndex, i, 0, 0, n);
        }
        order.push(grid);
      }
    }
    console.log(JSON.stringify({ nestedHtml, order }));
  } finally { nested.free(); dual.free(); }
}
