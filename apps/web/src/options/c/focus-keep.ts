// Option C 「크롬」 — keeps keyboard focus across a view's re-render (DP04.12). A live refresh rebuilds a view's HTML;
// without this, the focused control is destroyed and focus falls to <body>, so a keyboard or screen-reader user loses
// their place. The element is found again by what identifies it in the markup: its id, else its data-* attributes and
// aria-label, else its position among the same kind of controls with the same text.

/** A selector-free description of the focused control inside `root`, or null when focus is elsewhere. */
function describe(root: Element): { id: string; attrs: [string, string][]; tag: string; text: string; nth: number } | null {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || a === document.body || !root.contains(a)) return null;
  const attrs = [...a.attributes].filter(x => x.name.startsWith("data-") || x.name === "aria-label" || x.name === "href" || x.name === "role")
    .map(x => [x.name, x.value] as [string, string]);
  const text = (a.textContent ?? "").trim();
  const same = [...root.querySelectorAll<HTMLElement>(a.tagName)].filter(x => (x.textContent ?? "").trim() === text);
  return { id: a.id, attrs, tag: a.tagName, text, nth: same.indexOf(a) };
}

function find(root: Element, d: NonNullable<ReturnType<typeof describe>>): HTMLElement | null {
  if (d.id) { const byId = document.getElementById(d.id); if (byId && root.contains(byId)) return byId; }
  const match = (x: HTMLElement) => d.attrs.every(([k, v]) => x.getAttribute(k) === v);
  const all = [...root.querySelectorAll<HTMLElement>(d.tag)];
  if (d.attrs.length) { const hit = all.filter(match); if (hit.length === 1) return hit[0]!; }
  const same = all.filter(x => (x.textContent ?? "").trim() === d.text);
  return same[d.nth] ?? same[0] ?? null;
}

/** Runs `render` (which may replace `root`'s content) and puts focus back on the same control if the render took it. */
export function keepFocus(root: Element, render: () => void): void {
  const d = describe(root);
  render();
  if (!d) return;
  const a = document.activeElement;
  if (a instanceof HTMLElement && a !== document.body && root.contains(a)) return;
  find(root, d)?.focus({ preventScroll: true });
}
