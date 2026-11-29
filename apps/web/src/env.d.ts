// Stylesheets are bundled by build.mjs (esbuild, @import and url() resolved) and imported as text.
declare module "*.css" {
  const css: string;
  export default css;
}
