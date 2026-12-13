// SK03.6: the faces DESIGN.md's type stacks name, from vendored OFL-1.1 packages pinned in the lockfile
// (@fontsource-variable/*, devDependencies). The package CSS is reused with its unicode-range subsets; only the family
// name is changed to the DESIGN.md stack name and file URLs are pointed at the deliverer's local copies. The font
// files themselves are not modified, and no CDN is contacted at render time.

export interface DeckFont { family: string; package: string; version: string; css: string; packageFamily: string }
export const DECK_FONTS: readonly DeckFont[] = [
  { family: "Pretendard", package: "@fontsource-variable/pretendard", version: "5.2.2", css: "dynamic-subset.css", packageFamily: "Pretendard Variable" },
  { family: "Inter", package: "@fontsource-variable/inter", version: "5.3.2", css: "index.css", packageFamily: "Inter Variable" },
  { family: "JetBrains Mono", package: "@fontsource-variable/jetbrains-mono", version: "5.3.1", css: "index.css", packageFamily: "JetBrains Mono Variable" },
];

/** @font-face rules for every deck face. `read` returns a package file's text; `urlFor` maps a package file to its served URL. */
export function deckFontFaceCss(read: (pkg: string, file: string) => string, urlFor: (pkg: string, file: string) => string): string {
  return DECK_FONTS.map(font => {
    const css = read(font.package, font.css);
    const renamed = css.split(`font-family: '${font.packageFamily}';`);
    if (renamed.length < 2) throw new Error(`${font.package}/${font.css} declares no '${font.packageFamily}' face`);
    return renamed.join(`font-family: '${font.family}';`).replace(/url\(\.\/(files\/[\w.-]+\.woff2)\)/g, (_, file: string) => {
      if (!/^files\/[\w.-]+\.woff2$/.test(file)) throw new Error("unexpected font file path");
      return `url(${urlFor(font.package, file)})`;
    });
  }).join("\n");
}
