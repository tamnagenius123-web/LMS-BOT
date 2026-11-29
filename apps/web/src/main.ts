// Bootstrap only: storage → option resolution → CSS injection → mount (see core/context.ts).
import baseCss from "./core/base.css";
import { boot, readReadback } from "./core/context.js";
import { demoFixtures } from "./core/fixtures.js";
import { optionA } from "./options/a/index.js";
import { optionB } from "./options/b/index.js";
import { optionC } from "./options/c/index.js";
import { optionD } from "./options/d/index.js";

import { isPreview, mountStudentLive } from "./student-live.js";
import { mountConnections } from "./connections-shell.js";

if (isPreview(new URL(location.href))) {
  boot({ fixtures: demoFixtures, options: [optionA, optionB, optionC, optionD], baseCss, readback: readReadback(document) });

  mountConnections(document);
} else {
  mountStudentLive(document);
}
