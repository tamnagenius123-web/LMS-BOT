import { RunnableLambda } from "@langchain/core/runnables";
import type { ModelPort, ModelRequest, ModelResult } from "../../contracts/src/model.js";
// LangChain composition cannot bypass the tenant-bound ModelPort or its shared meter.
export function modelRunnable(model: ModelPort) {
  return RunnableLambda.from<ModelRequest, ModelResult>(request => model.generate(request));
}
