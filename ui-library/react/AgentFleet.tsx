export type FleetAgent = {
  id: string;
  name: string;
  model?: string;
  task: string;
  status: "queued" | "running" | "waiting" | "done" | "failed";
  children?: FleetAgent[];
};

/**
 * Original tutor-fleet overview.
 * Inspired by the public affectUI Agent Fleet docs and screenshot
 * https://www.affectui.com/components/agent-fleet
 * liked via https://x.com/flohoeller/status/2117239965352427754
 *
 * Agent Fleet is an affectUI Pro component; its source is not included.
 * Official usage excerpt: react/official-usage/affectui-agent-fleet-usage.tsx
 */
export function AgentFleet({
  agents,
  onResolve,
}: {
  agents: FleetAgent[];
  onResolve?: (id: string, action: "approve" | "reject") => void;
}) {
  return (
    <div className="lms-fleet">
      {agents.map((a) => (
        <article key={a.id} data-status={a.status}>
          <header>
            <h3>{a.name}</h3>
            <span>{label(a.status)}</span>
          </header>
          <p>{a.model}</p>
          <p>{a.task}</p>
          {a.status === "waiting" && onResolve && (
            <button type="button" onClick={() => onResolve(a.id, "approve")}>
              Answer
            </button>
          )}
          {a.children && a.children.length > 0 && (
            <div className="lms-fleet-children">
              <AgentFleet agents={a.children} onResolve={onResolve} />
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

function label(s: FleetAgent["status"]) {
  if (s === "waiting") return "Needs you";
  return s[0].toUpperCase() + s.slice(1);
}
