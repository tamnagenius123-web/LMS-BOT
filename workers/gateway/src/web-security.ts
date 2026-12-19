// DP04.24: the production header set for the served student app document.
//
// Scripts run only when their exact text is in the policy: the sha256 of every inline <script> the document can run,
// computed from the served HTML (once per revision by the caller). No 'unsafe-inline', 'unsafe-eval', host, blob:,
// data: or 'strict-dynamic' source, so an injected script or a constructed one is blocked and reported
// (securitypolicyviolation). A block marked `data-lms-option` is an inert option payload (DP04.18 2a, typed text/plain
// or text/x-lms-option so the browser never runs it); its loader (apps/web/src/options/lazy.ts) activates it by
// inserting a <script> with byte-identical text, which this hash allows. An unmarked non-JS block is never trusted.
// Styles keep 'unsafe-inline' (the app writes style attributes); fonts come from the one CDN the CSS names; requests
// go to this origin only; nothing may frame the page. The slide preview is a sandboxed, script-less srcdoc frame,
// which inherits this policy and needs no frame-src.

const RUNNABLE = new Set(["", "text/javascript", "application/javascript", "module", "text/x-lms-option"]);
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const TYPE = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

/** The inline script texts of `html` that a browser could run, or that an option loader may activate. */
export function runnableScripts(html: string): string[] {
  const texts: string[] = [];
  for (const [, attributes = "", text = ""] of html.matchAll(SCRIPT)) {
    if (/\bsrc\s*=/i.test(attributes)) continue; // an external script is not allowed by any source here
    const type = TYPE.exec(attributes), value = (type?.[1] ?? type?.[2] ?? type?.[3] ?? "").trim().toLowerCase();
    if (RUNNABLE.has(value) || /\sdata-lms-option\s*=/i.test(attributes)) texts.push(text);
  }
  return texts;
}

async function sha256(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let binary = ""; for (const byte of digest) binary += String.fromCharCode(byte);
  return `'sha256-${btoa(binary)}'`;
}

/** Every header the app document is served with, for the given HTML. */
export async function appDocumentHeaders(html: string): Promise<Record<string, string>> {
  const hashes = [...new Set(await Promise.all(runnableScripts(html).map(sha256)))];
  const policy = [
    "default-src 'none'",
    `script-src ${hashes.join(" ") || "'none'"}`,
    "style-src 'self' 'unsafe-inline'",
    // data: carries option C's own faces, inlined by the web build; jsDelivr serves the other options' preview fonts.
    "font-src data: https://cdn.jsdelivr.net",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
  return {
    "content-security-policy": policy,
    "referrer-policy": "no-referrer",
    "permissions-policy": "microphone=(self), camera=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), display-capture=()",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  };
}
