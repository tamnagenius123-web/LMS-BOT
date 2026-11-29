// Bootstrap only: storage → option resolution → CSS injection → mount (see core/context.ts).
import baseCss from "./core/base.css";
import { boot, readReadback } from "./core/context.js";
import { resolveReadback } from "./live-readback.js";
import { demoFixtures } from "./core/fixtures.js";
import { optionA } from "./options/a/index.js";
import { optionB } from "./options/b/index.js";
import { optionC } from "./options/c/index.js";
import { optionD } from "./options/d/index.js";

import { mountConnections } from "./connections-shell.js";
import { isPreview, mountStudentLive } from "./student-live.js";

if (isPreview(new URL(location.href))) {
  void (async () => {
    const gateway = document.querySelector('meta[name="lms-gateway"]')?.getAttribute("content") ?? null;
    const resolved = await resolveReadback(gateway, readReadback(document), async url => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("live readback failed");
      return response.json() as unknown;
    });
    boot({ fixtures: demoFixtures, options: [optionA, optionB, optionC, optionD], baseCss, readback: resolved.readback });
  })();

  mountConnections(document);
} else {
  mountStudentLive(document);
}
