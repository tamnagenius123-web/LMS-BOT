// Stylesheets are bundled by build.mjs (esbuild, @import and url() resolved) and imported as text.
declare module "*.css" {
  const css: string;
  export default css;
}
// Images are inlined by build.mjs as data URLs (the mascot art in core/mascot/).
declare module "*.webp" {
  const src: string;
  export default src;
}
