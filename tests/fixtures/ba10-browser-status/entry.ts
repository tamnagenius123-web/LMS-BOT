// BA10 Chromium fixture (tests only, no product surface): option C's real stylesheet, the browser status pane in preview
// mode (every BrowserUiState variant from labelled fixtures) and in live mode over a stub fetcher serving an open
// #833 handoff. Rendered in a settings-aside-width column.
import css from "../../../apps/web/src/options/c/style.css";
import { mountBrowserStatus } from "../../../apps/web/src/options/c/browser-status.js";

const style = document.createElement("style"); style.textContent = css; document.head.append(style);
const now = Date.parse("2026-12-13T15:00:00.000Z");
const handoff = { state: "open", handoffId: "h-fixture", reason: "needs_user_action", detail: "synthetic", openedAt: new Date(now).toISOString(),
  deadline: new Date(now + 12 * 60_000).toISOString(), browserAttached: false };
const stub = (async () => new Response(JSON.stringify(handoff), { headers: { "content-type": "application/json" } })) as typeof fetch;
mountBrowserStatus(document.getElementById("preview")!, { live: false });
mountBrowserStatus(document.getElementById("live")!, { live: true, fetcher: stub, now: () => now });
