import type { Cell, Table } from "./scorer.ts";

export function normalizeGrid(table: Table): Table {
  const { rows, cols } = table;
  const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
  if (!positive(rows) || !positive(cols) || rows > 1000 || cols > 1000)
    throw new Error("invalid or excessive evaluation grid");
  const key = (row: number, col: number) => row * cols + col;
  const input = new Set<number>();
  for (const c of table.cells) {
    if (!Number.isSafeInteger(c.row) || !Number.isSafeInteger(c.col) ||
        c.row < 0 || c.col < 0 || !positive(c.rowSpan) || !positive(c.colSpan) ||
        c.rowSpan > rows - c.row || c.colSpan > cols - c.col ||
        typeof c.text !== "string" || typeof c.header !== "boolean")
      throw new Error("invalid raw grid cell");
    const id = key(c.row, c.col);
    if (input.has(id)) throw new Error("duplicate raw grid cell");
    input.add(id);
  }
  const occupied = new Set<number>(), result: Cell[] = [];
  const ordered = [...table.cells].sort((a, b) => key(a.row, a.col) - key(b.row, b.col));
  for (const c of ordered) {
    if (occupied.has(key(c.row, c.col))) {
      if (c.text !== "" || c.header || c.rowSpan !== 1 || c.colSpan !== 1)
        throw new Error("non-placeholder cell inside an earlier span");
      continue;
    }
    for (let r = c.row; r < c.row + c.rowSpan; r++) {
      for (let k = c.col; k < c.col + c.colSpan; k++) {
        const id = key(r, k);
        if (occupied.has(id)) throw new Error("overlapping origin cell spans");
        occupied.add(id);
      }
    }
    result.push(c);
  }
  return { rows, cols, cells: result };
}
