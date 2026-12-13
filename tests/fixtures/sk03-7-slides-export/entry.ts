// SK03.7 Chromium fixture (tests only, no product surface): option C's real stylesheet and the Slides export control,
// mounted once per scenario. Each mount's fetcher prefixes its scenario so the test routes it to a real gateway route
// handler backed by a synthetic Slides port. The deck is the synthetic course deck, injected as window.__DECK.
import css from "../../../apps/web/src/options/c/style.css";
import { mountSlidesExport } from "../../../apps/web/src/options/c/slides-export.js";
import type { ReportDeckSpec } from "../../../packages/core/src/slide-deck.js";

const style = document.createElement("style"); style.textContent = css; document.head.append(style);
const deck = (window as unknown as { __DECK: ReportDeckSpec }).__DECK;
const via = (scenario: string): typeof fetch => (input, init) => fetch(`/${scenario}${String(input)}`, init);
for (const scenario of ["passed", "lossy", "nodrive", "unconfigured"])
  mountSlidesExport(document.getElementById(scenario)!, { deck, fetcher: via(scenario) });
mountSlidesExport(document.getElementById("nodeck")!, { deck: null, fetcher: via("nodeck") });
