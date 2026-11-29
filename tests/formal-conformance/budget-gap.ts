export function requireListedGap(
  label: string, lean: unknown, sqlite: unknown, gap: string | undefined,
): "match" | "listed" {
  const same = JSON.stringify(lean) === JSON.stringify(sqlite);
  if (gap === undefined) {
    if (!same) throw new Error("unlisted SQLite/Lean disagreement: " + label);
    return "match";
  }
  if (!gap.trim()) throw new Error("empty gap: " + label);
  if (same) throw new Error("listed gap does not differ: " + label);
  return "listed";
}
