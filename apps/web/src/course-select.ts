/**
 * U114: a course select stays inside its panel however long a course name is. The label is a bounded flex row and the
 * select shrinks to it, so the closed select cuts the name instead of widening the view; its title then names the chosen
 * course. Option values are untouched.
 */
export const COURSE_LABEL_STYLE = "display:flex;align-items:center;gap:.5rem;min-width:0;max-width:100%";
export const COURSE_SELECT_STYLE = "flex:1 1 auto;width:100%;min-width:0;max-width:100%;text-overflow:ellipsis";

/** Names the chosen course in the select's title (empty on the placeholder); call whenever the value changes. */
export function nameChosenCourse(select: HTMLSelectElement): void {
  const chosen = select.value ? Array.from(select.children).find(option => (option as HTMLOptionElement).value === select.value) : undefined;
  select.title = chosen?.textContent ?? "";
}
