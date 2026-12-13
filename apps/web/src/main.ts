// Bootstrap only: storage → option resolution → CSS injection → mount (see core/context.ts).
// ?mode=preview and file: open the synthetic story; the normal URL opens the same workspace over the student's real
// data (live/boot.ts, DP03.2), with student-live's surfaces in the settings view.
import "./zod-jitless.js"; // first: no eval probe under the CSP (DP04.24)
import baseCss from "./core/base.css";
import { boot, readReadback } from "./core/context.js";
import { resolveReadback } from "./live-readback.js";
import { demoFixtures } from "./core/fixtures.js";
import { optionA } from "./options/a/index.js";
import { optionB } from "./options/b/index.js";
import { optionC } from "./options/c/index.js";
import { optionD } from "./options/d/index.js";

import { mountConnections } from "./connections-shell.js";
import { bootLive } from "./live/boot.js";
import { isPreview } from "./student-live.js";

const options = [optionA, optionB, optionC, optionD];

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
