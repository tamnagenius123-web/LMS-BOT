// Bootstrap only: storage → option resolution → CSS injection → mount (see core/context.ts).
// ?mode=preview and file: open the synthetic story; the normal URL opens the same workspace over the student's real
// data (live/boot.ts, DP03.2), with student-live's surfaces in the settings view.
import "./zod-jitless.js"; // first: no eval probe under the CSP (DP04.24)
import baseCss from "./core/base.css";
import { boot, readReadback } from "./core/context.js";
import { resolveReadback } from "./live-readback.js";
import { demoFixtures } from "./core/fixtures.js";
import { optionC } from "./options/c/index.js";
import { LAZY_OPTIONS, lazyOption } from "./options/lazy.js";

import { mountConnections } from "./connections-shell.js";
import { bootLive } from "./live/boot.js";
import { isPreview } from "./student-live.js";

// DP04.18: option C (the default) is in the executable script; A, B and D are carried inert in the document and
// evaluated only when the student chooses one (options/lazy.ts, apps/web/build.mjs).
const lazy = Object.fromEntries(LAZY_OPTIONS.map(([id, name]) => [id, lazyOption(id, name)]));
const options = [lazy.a!, lazy.b!, optionC, lazy.d!];

if (isPreview(new URL(location.href))) {
  void (async () => {
    const gateway = document.querySelector('meta[name="lms-gateway"]')?.getAttribute("content") ?? null;
    const resolved = await resolveReadback(gateway, readReadback(document), async url => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("live readback failed");
      return response.json() as unknown;
    });
    boot({ mode: "preview", fixtures: demoFixtures, options, baseCss, readback: resolved.readback });
  })();

  mountConnections(document);
} else {
  bootLive(document, { options, baseCss }).catch(error => console.error(error));
}
