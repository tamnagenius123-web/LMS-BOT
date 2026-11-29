/**
 * EXCERPT from public affectUI Tool Access Map docs, not original work
 * and not the Pro component source.
 * Source: https://www.affectui.com/components/tool-access-map
 * Context: liked post https://x.com/flohoeller/status/2118057282915176655
 *
 * Docs: “Part of affectUI Pro.”
 */
import { ToolAccessMap, type MapAgent } from "@/components/ui/tool-access-map";

const agents: MapAgent[] = [
  {
    id: "coder",
    name: "Coder",
    model: "GPT-6 Sol",
    status: "running",
    task: "Build the pricing page",
    tools: [
      { id: "github", name: "GitHub", calls: [{ id: "c1", status: "done", input: { branch: "pricing-page" }, output: { ref: "refs/heads/pricing-page" }, duration: 450 }] },
      { id: "terminal", name: "Terminal", calls: [{ id: "c2", status: "running", input: { cmd: "npm test" } }] },
      { id: "stripe", name: "Stripe" },
    ],
  },
];

const tools = [
  { id: "github", name: "GitHub" },
  { id: "terminal", name: "Terminal" },
  { id: "stripe", name: "Stripe" },
  { id: "slack", name: "Slack" },
];

export function Tools() {
  return <ToolAccessMap agents={agents} tools={tools} onReplay={(call, input, tool) => agent.call(tool.id, input)} />;
}

declare const agent: { call: (id: string, input: unknown) => void };
