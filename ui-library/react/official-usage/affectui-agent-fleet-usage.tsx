/**
 * EXCERPT from public affectUI Agent Fleet docs, not original work
 * and not the Pro component source.
 * Source: https://www.affectui.com/components/agent-fleet
 * Context: liked post https://x.com/flohoeller/status/2117239965352427754
 *
 * Docs: “Part of affectUI Pro. Install: npx shadcn@latest add
 * https://www.affectui.com/r/agent-fleet.json”
 * Free affectUI items: MIT, https://github.com/flohoeller/affectui
 */
import { AgentFleet, type FleetAgent } from "@/components/ui/agent-fleet";

const fleet: FleetAgent[] = [
  {
    id: "launch",
    name: "Launch lead",
    model: "Opus 5.5",
    task: "Launch the new pricing page",
    status: "running",
    cost: 0.42,
    started: Date.now() - 840_000,
    children: [
      { id: "research", name: "Researcher", task: "Compare five competitors", status: "done", cost: 0.31, started: Date.now() - 780_000, ended: Date.now() - 360_000 },
      { id: "copy", name: "Writer", task: "Write the plan copy", status: "waiting", cost: 0.18, started: Date.now() - 720_000 },
    ],
  },
  { id: "support", name: "Support lead", task: "Answer the open tickets", status: "running", cost: 0.12, started: Date.now() - 1_560_000 },
];

export function Fleet() {
  return <AgentFleet agents={fleet} onSelect={(agent) => openLog(agent.id)} />;
}

// Placeholder so the excerpt type-checks as documentation, not as a running app.
declare function openLog(id: string): void;
