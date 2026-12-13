// DP04.24: the app runs under a CSP without 'unsafe-eval'. zod v4 otherwise probes `new Function("")` on its first
// object parse to decide whether to compile parsers, which the policy blocks and reports as a violation. jitless makes
// zod parse without that probe or any generated code. build.mjs imports it first in the app entry, before the shared-module
// registry and main.ts, so it runs before any module parses.
import { z } from "zod";

z.config({ jitless: true });
