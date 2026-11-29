// Web app skeleton (README: apps/web, 사용자 사이트). Static entry only —
// framework/bundling wiring lands with the web units. This file exists so the
// package is part of the workspace and the root typecheck from day one.
const WORKERS = ["gateway", "collector", "media", "digest", "study"] as const;

export function renderWorkerList(root: HTMLElement): void {
  const list = document.createElement("ul");
  for (const name of WORKERS) {
    const item = document.createElement("li");
    item.textContent = `${name}: skeleton`;
    list.append(item);
  }
  root.replaceChildren(list);
}

const root = document.querySelector<HTMLElement>("#app");
if (root) renderWorkerList(root);
