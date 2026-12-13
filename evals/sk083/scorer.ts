export interface Cell {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  header: boolean;
  text: string;
}

export interface Table {
  rows: number;
  cols: number;
  cells: readonly Cell[];
}

const position = (c: Cell) => `${c.row}:${c.col}`;
const structure = (c: Cell) =>
  `${position(c)}:${c.rowSpan}:${c.colSpan}:${c.header}`;

function validate(table: Table): void {
  const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
  if (!positive(table.rows) || !positive(table.cols))
    throw new Error("Invalid table dimensions");
  const occupied = new Set<string>();
  for (const c of table.cells) {
    if (!Number.isSafeInteger(c.row) || c.row < 0 ||
        !Number.isSafeInteger(c.col) || c.col < 0 ||
        !positive(c.rowSpan) || !positive(c.colSpan) ||
        c.row + c.rowSpan > table.rows ||
        c.col + c.colSpan > table.cols)
      throw new Error("Invalid cell coordinates or spans");
    for (let r = c.row; r < c.row + c.rowSpan; r++) {
      for (let k = c.col; k < c.col + c.colSpan; k++) {
        const key = `${r}:${k}`;
        if (occupied.has(key)) throw new Error("Overlapping cells");
        occupied.add(key);
      }
    }
  }
}

export function scoreTable(expected: Table, actual: Table) {
  validate(expected);
  validate(actual);
  const expectedKeys = new Set(expected.cells.map(structure));
  const actualKeys = new Set(actual.cells.map(structure));
  const matched = [...expectedKeys].filter(k => actualKeys.has(k)).length;
  const precision = actualKeys.size ? matched / actualKeys.size : 0;
  const recall = expectedKeys.size ? matched / expectedKeys.size : 0;
  const actualByPosition = new Map(
    actual.cells.map(c => [position(c), c.text]),
  );
  const exactCellText = expected.cells.filter(c =>
    actualByPosition.get(position(c)) === c.text,
  ).length;
  const dimensionsMatch =
    expected.rows === actual.rows && expected.cols === actual.cols;

  return {
    dimensionsMatch,
    matchedStructuralCells: matched,
    structuralPrecision: precision,
    structuralRecall: recall,
    structuralF1: precision + recall
      ? 2 * precision * recall / (precision + recall)
      : 0,
    exactCellTextRecall: expected.cells.length
      ? exactCellText / expected.cells.length
      : 0,
    exactStructure: dimensionsMatch &&
      matched === expectedKeys.size &&
      matched === actualKeys.size,
  };
}
