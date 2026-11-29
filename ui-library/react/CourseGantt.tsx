import { useState } from "react";

export type GanttItem = {
  id: string;
  name: string;
  group: string;
  start: number; // column index
  span: number;
  progress?: number;
};

/**
 * Original compact Gantt for a semester plan.
 * Inspired by the public Arc UI Gantt preview and docs
 * (https://uiarc.dev/components/screens/gantt-timeline), liked via
 * https://x.com/eliakuratli/status/2118356180452159719
 *
 * This is not Arc Pro source. To install the official component you need
 * an Arc Pro plan; see react/official-usage/arc-gantt-usage.tsx.
 */
export function CourseGantt({ items }: { items: GanttItem[] }) {
  const [rows, setRows] = useState(items);
  return (
    <div className="lms-gantt">
      {rows.map((row) => (
        <div key={row.id} className="lms-gantt-row">
          <span>{row.name}</span>
          <button
            type="button"
            className="lms-gantt-bar"
            style={{ marginLeft: row.start * 24, width: row.span * 24 }}
            aria-label={`${row.name}, ${Math.round((row.progress ?? 0) * 100)} percent`}
            onClick={() =>
              setRows((cur) =>
                cur.map((r) => (r.id === row.id ? { ...r, start: Math.max(0, r.start - 1) } : r))
              )
            }
          >
            {Math.round((row.progress ?? 0) * 100)}%
          </button>
        </div>
      ))}
    </div>
  );
}
