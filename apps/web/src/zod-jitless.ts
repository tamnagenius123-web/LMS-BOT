// DP04.24: the app runs under a CSP without 'unsafe-eval'. zod v4 otherwise probes `new Function("")` on its first
// object parse to decide whether to compile parsers, which the policy blocks and reports as a violation. jitless makes
// zod parse without that probe or any generated code. Imported first by main.ts, so it runs before any schema parses.
import { z } from "zod";

z.config({ jitless: true });
