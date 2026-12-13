// DP04.40: the Chromium a script drives outside Playwright's own launch (agent-browser): LMS_CHROMIUM_BIN when set,
// else the browser of the Playwright version pinned in the lockfile, which resolves on the CI runner and in the
// managed container alike (it honours PLAYWRIGHT_BROWSERS_PATH). No hard-coded install path.
import { createRequire } from "node:module";

export const chromiumPath = () => process.env.LMS_CHROMIUM_BIN ?? createRequire(import.meta.url)("playwright").chromium.executablePath();
