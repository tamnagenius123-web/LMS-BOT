import { KOREAN_ANALYZER, KOREAN_MORPH_ANALYZER, koreanQueryTerms, koreanTerms } from "../../core/src/retrieval/korean-terms.js";
import { readTokenizerRequest } from "./tokenizer-request.js";

/** One local request per invocation. Only the calling tenant process receives terms; diagnostics never echo input. */
export async function runKoreanAnalysis(): Promise<void> {
  try {
    const request = await readTokenizerRequest();
    const { mode, revision, text } = request;
    if (Object.keys(request).some(k => !["mode", "revision", "text"].includes(k)) ||
        (mode !== "source" && mode !== "query") || typeof text !== "string" ||
        (revision !== KOREAN_ANALYZER && revision !== KOREAN_MORPH_ANALYZER)) throw new Error();
    const terms = mode === "query" ? koreanQueryTerms(text, revision) : koreanTerms(text, revision);
    process.stdout.write(JSON.stringify({ revision, terms }) + "\n");
  } catch {
    process.stderr.write("Invalid Korean analysis request.\n");
    process.exitCode = 2;
  }
}
