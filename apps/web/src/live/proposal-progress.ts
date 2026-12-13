import { z } from "zod";

const responseSchema = z.object({
  generationReady: z.boolean(),
  tasks: z.array(z.object({ taskId: z.string().min(1), completed: z.int().nonnegative(), total: z.int().positive() })).max(50),
});
export interface ProposalProgress { generationReady: boolean; count: number; completed: number; total: number }

export async function readProposalProgress(fetcher: typeof fetch = fetch): Promise<ProposalProgress | undefined> {
  try {
    const response = await fetcher("/api/student/tasks", { credentials: "same-origin", cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return;
    const { generationReady, tasks } = responseSchema.parse(await response.json());
    if (tasks.some(t => t.completed > t.total)) return;
    return { generationReady, count: tasks.length, completed: tasks.reduce((n, t) => n + t.completed, 0),
      total: tasks.reduce((n, t) => n + t.total, 0) };
  } catch { return; }
}
