import { z } from "zod";
import { browserRefSchema } from "./browser.js";

export const MAX_NOTEBOOK_SELECTION = 20;
// Collector artifact IDs contain encoded upstream components, including punctuation left by encodeURIComponent.
export const studentNotebookPinSchema = z.strictObject({
  artifactId: z.string().min(1).max(1024),
  revisionId: browserRefSchema,
});
