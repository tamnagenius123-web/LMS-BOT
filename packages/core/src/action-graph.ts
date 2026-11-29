import { END, START, StateGraph, StateSchema } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { z } from "zod";
import type { ActionRegistration, ActionRequest, AuditPort, AuthContext, GatewayResult } from "../../contracts/src/gateway.js";
import { dispatchAction } from "./action-gateway.js";

// Admission has already bound auth and action. Persistent callers supply the SQLite-backed saver.
// No credentials/session cookies are included in graph state.
export function actionGraph<I, O>(auth: AuthContext, action: ActionRegistration<I, O>,
  audit: AuditPort, now: () => string, checkpointer?: BaseCheckpointSaver) {
  const State = new StateSchema({ request: z.custom<ActionRequest<I>>(),
    result: z.custom<GatewayResult<O>>().optional() });
  return new StateGraph(State)
    .addNode("dispatch", async state => ({ result: await dispatchAction(auth, state.request, action, audit, now) }))
    .addEdge(START, "dispatch").addEdge("dispatch", END).compile({ checkpointer });
}
