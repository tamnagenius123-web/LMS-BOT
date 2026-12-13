// SK03.7 Chromium fixture (tests only, no product surface): option C's real stylesheet and the Slides export control,
// mounted once per scenario. Each mount's fetcher prefixes its scenario so the test routes it to a real gateway route
// handler backed by a synthetic Slides port. The deck is the synthetic course deck, injected as window.__DECK.
import baseCss from "../../../apps/web/src/core/base.css"; // U104: the app-wide .lms-sr (visually hidden live region)
import css from "../../../apps/web/src/options/c/style.css";
import { mountSlidesExport } from "../../../apps/web/src/options/c/slides-export.js";
import type { ReportDeckSpec } from "../../../packages/core/src/slide-deck.js";

const style = document.createElement("style"); style.textContent = baseCss + css; document.head.append(style);
const deck = (window as unknown as { __DECK: ReportDeckSpec }).__DECK;
const via = (scenario: string): typeof fetch => (input, init) => fetch(`/${scenario}${String(input)}`, init);
// The U102 page (u102.html) holds only the lost-answer scenarios; each page mounts the scenarios it has.
for (const scenario of ["passed", "lossy", "nodrive", "unconfigured", "lost", "stalled", "reload"]) {
  const host = document.getElementById(scenario);
  // a scenario may carry its own deck (window.__DECKS): the pending attempt is kept per deck identity
  const own = (window as unknown as { __DECKS?: Record<string, ReportDeckSpec> }).__DECKS?.[scenario];
  if (host) mountSlidesExport(host, { deck: own ?? deck, fetcher: via(scenario) });
}
const none = document.getElementById("nodeck");
if (none) mountSlidesExport(none, { deck: null, fetcher: via("nodeck") });
