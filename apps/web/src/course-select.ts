/**
 * U114: a course select stays inside its panel however long a course name is. The label is a bounded flex row and the
 * select shrinks to it, so the closed select cuts the name instead of widening the view; its title then names the chosen
 * course. Option values are untouched. Returns the title sync, to call whenever the value changes.
 */
export function boundCourseSelect(label: HTMLLabelElement, select: HTMLSelectElement): () => void {
  Object.assign(label.style, { display: "flex", alignItems: "center", gap: ".5rem", minWidth: "0", maxWidth: "100%" });
  Object.assign(select.style, { flex: "1 1 auto", width: "100%", minWidth: "0", maxWidth: "100%", textOverflow: "ellipsis" });
  return () => {
    const chosen = select.value ? Array.from(select.children).find(option => (option as HTMLOptionElement).value === select.value) : undefined;
    select.title = chosen?.textContent ?? "";
  };
}
