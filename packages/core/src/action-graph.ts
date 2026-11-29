import { END, START, StateGraph, StateSchema } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { z } from "zod";
import type { ActionRegistration, ActionRequest, AuditPort, AuthContext, GatewayResult } from "../../contracts/src/gateway.js";
import { dispatchAction } from "./action-gateway.js";

// Admission has already bound auth and action. Persistent callers supply the SQLite-backed saver.
// No credentials/session cookies are included in graph state.
// The compiled graph is not exposed: every checkpoint thread is namespaced by auth.tenantId,
// so a caller-chosen thread name can only ever address its own tenant's checkpoints.
export function actionGraph<I, O>(auth: AuthContext, action: ActionRegistration<I, O>,
  audit: AuditPort, now: () => string, checkpointer?: BaseCheckpointSaver): {
    invoke(request: ActionRequest<I>, threadName: string): Promise<GatewayResult<O>>;
    stored(threadName: string): Promise<GatewayResult<O> | undefined>;
  } {
  const State = new StateSchema({ request: z.custom<ActionRequest<I>>(),
    result: z.custom<GatewayResult<O>>().optional() });
  const graph = new StateGraph(State)
    .addNode("dispatch", async state => ({ result: await dispatchAction(auth, state.request, action, audit, now) }))
    .addEdge(START, "dispatch").addEdge("dispatch", END).compile({ checkpointer });
  const thread = (threadName: string) => {
    if (!auth.tenantId) throw new Error("graph thread requires an authenticated tenant");
    return { configurable: { thread_id: JSON.stringify([auth.tenantId, threadName]) } };
  };
  return {
    invoke: async (request, threadName) => {
      const { result } = await graph.invoke({ request }, thread(threadName));
      if (!result) throw new Error("graph ended without a gateway result");
      return result;
    },
    stored: async threadName => (await graph.getState(thread(threadName))).values.result,
  };
}
