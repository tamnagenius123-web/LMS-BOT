// HTML slide renderer (SK03.1). Tokens stay CSS variables. A slide
// whose meaning depends on motion is refused. Slides and PPTX export
// are the next slice.

export interface SlideSpec {
  id: string;
  title: string;
  body: string;
  motionRequired: boolean;
}

export interface SlideColor {
  cssVar: string;
  value: string;
}

export interface SlideTheme {
  name: "paper" | "ink";
  colors: Readonly<Record<string, SlideColor>>;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export function renderSlidesHtml(slides: readonly SlideSpec[], theme: SlideTheme): string {
  if (!slides.length) throw new Error("a deck needs a slide");
  if (new Set(slides.map(slide => slide.id)).size !== slides.length) throw new Error("slide ids must be unique");
  if (slides.some(slide => slide.motionRequired)) throw new Error("a slide cannot depend on motion");
  const required = ["bg", "text", "accent"];
  for (const key of required) {
    const color = theme.colors[key];
    if (!color?.cssVar.startsWith("--slide-") || !/^#[0-9A-Fa-f]{6}$/.test(color.value)) {
      throw new Error("slide theme is missing a token color");
    }
  }
  const variables = Object.values(theme.colors).map(color => `${color.cssVar}:${color.value}`).join(";");
  const sections = slides.map(slide =>
    `<section class="slide" data-slide="${escapeHtml(slide.id)}"><h1>${escapeHtml(slide.title)}</h1><p>${escapeHtml(slide.body)}</p></section>`,
  ).join("");
  return `<!doctype html><html data-theme="${theme.name}"><head><style>:root{${variables}}</style></head><body>${sections}</body></html>`;
}
