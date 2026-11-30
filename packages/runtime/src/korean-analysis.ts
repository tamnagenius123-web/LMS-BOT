import { KOREAN_ANALYZER, KOREAN_MORPH_ANALYZER, koreanQueryTerms, koreanTerms } from "../../core/src/retrieval/korean-terms.js";

/** One local request per invocation. Only the calling tenant process receives terms; diagnostics never echo input. */
export async function runKoreanAnalysis(): Promise<void> {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const part of process.stdin) {
      const chunk = Buffer.from(part);
      size += chunk.length;
      if (size > 65536) throw new Error();
      chunks.push(chunk);
    }
    const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
    const request = raw as Record<string, unknown>;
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
