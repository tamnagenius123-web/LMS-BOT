/**
 * EXCERPT from Arc UI public Gantt docs (truncated), not original work
 * and not the Pro component source.
 * Source: https://uiarc.dev/components/screens/gantt-timeline
 * Context: liked post https://x.com/eliakuratli/status/2118356180452159719
 *
 * The docs state: “Pro source and install commands unlock with a Pro plan.”
 * Free Arc items install with:
 *   npx shadcn@latest add https://uiarc.dev/r/arc-foundation.json
 *   npx shadcn@latest add https://uiarc.dev/r/button.json
 * License for the free set: MIT (kuratlielia/arc-library).
 */
"use client";

import { useState } from "react";
import { GanttTimeline } from "@/components/arc/blocks/gantt-timeline/gantt-timeline";
import type { GanttGroup, GanttTask, GanttTeam } from "@/components/arc/blocks/gantt-timeline/gantt-timeline";

const groups: GanttGroup[] = [
  { id: "design", name: "Design" },
  { id: "build", name: "Build" },
];

const teams: GanttTeam[] = [
  { id: "web", name: "Web", tone: "sky" },
  { id: "api", name: "API", tone: "teal" },
];

const initial: GanttTask[] = [
  { id: "wires", name: "Wireframes", group: "design", team: "web", start: "2026-11-02", end: "2026-11-06", progress: 1, assignee: "emma-collins" },
  { id: "ui", name: "Visual design", group: "design", team: "web", start: "2026-11-09", end: "2026-11-20", progress: 0.4, dependsOn: ["wires"] },
  { id: "api", name: "API", group: "build", team: "api", start: "2026-11-09", end: "2026-11-27", progress: 0.2, assignee: "daniel-kim" },
  { id: "beta", name: "Beta", group: "build", team: "web", start: "2026-11-30", end: "2026-11-30", milestone: true, dependsOn: ["ui", "api"] },
];

export function RoadmapPage() {
  const [tasks, setTasks] = useState(initial);
  return (
    <div style={{ height: "100dvh" }}>
      <GanttTimeline title="Q4 roadmap" workspace="Acme" groups={groups} teams={teams} tasks={tasks} onTasksChange={setTasks} />
    </div>
  );
}
