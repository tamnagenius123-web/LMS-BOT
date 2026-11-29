export type AccessTool = {
  id: string;
  name: string;
  state: "used" | "running" | "failed" | "unused" | "denied";
  lastCall?: string;
};

/**
 * Original tool-access map for a tutor agent.
 * Inspired by the public affectUI Tool Access Map docs
 * https://www.affectui.com/components/tool-access-map
 * liked via https://x.com/flohoeller/status/2118057282915176655
 *
 * That component is affectUI Pro; source is not included.
 */
export function ToolAccessMap({
  agentName,
  task,
  tools,
}: {
  agentName: string;
  task: string;
  tools: AccessTool[];
}) {
  const left = tools.filter((_, i) => i % 2 === 0);
  const right = tools.filter((_, i) => i % 2 === 1);
  return (
    <div className="lms-tool-map">
      <ToolCol tools={left} />
      <div className="lms-tool-center">
        <h3>{agentName}</h3>
        <p>{task}</p>
      </div>
      <ToolCol tools={right} />
    </div>
  );
}

function ToolCol({ tools }: { tools: AccessTool[] }) {
  return (
    <ul>
      {tools.map((t) => (
        <li key={t.id} data-state={t.state}>
          <strong>{t.name}</strong>
          <span>{t.lastCall ?? t.state}</span>
        </li>
      ))}
    </ul>
  );
}
