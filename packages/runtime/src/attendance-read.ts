import type { AttendanceStatus } from "../../contracts/src/attendance.js";
import { readAttendanceTable } from "../../core/src/plugins/attendance-status.js";
import type { AgentBrowserRunner, BrowserDriver } from "./browser-driver.js";

// U128 part 2/4: reads the observed 출결현황 table (BA11 register: LTI tool 73, form#tool_form into iframe#tool_content,
// table.xnlaltas-table) in the runtime browser, under the student's BA06 auth state loaded beforehand.
// - A rendering browser is needed: the tool page a plain GET returns holds only the LTI form and an empty iframe, and
//   the launched document fills its client mount (div#root) from the LearningX JSON routes after load. Those JSON values
//   were never observed, so they are not read; only the rendered table is.
// - Trusted runtime work, never a model operation: it runs in the driver's exclusive queue (like the BA06 auth bridge),
//   so DRIVER_OPERATIONS is unchanged and a model can neither start it nor pass it a selector. It consumes the current
//   observation.
// - It opens the tool page and only reads. Nothing is typed, clicked or submitted. A page that left the tool page (a
//   login hop) answers reauth_required and the read stops there (F1-R5: no automatic login submit).
// - Only table.xnlaltas-table's markup is taken, by the fixed register selector, and judged by readAttendanceTable.
//   Nothing else from the page is returned. Tool 79 (대면수업출결) is unobserved and never opened.
// - agent-browser 0.45.0 takes no "--" before a wait or get-html selector (it would read "--" as the selector), so the
//   two fixed selectors follow the subcommand directly; open and frame take "--" (tests/attendance-read-chromium.mjs).
// Running this against the school in production is an owner decision (cost and deployment); it is built with fakes.

export const CANVAS_ORIGIN = "https://canvas.ssu.ac.kr";
const TOOL_FRAME = "iframe#tool_content";
const TABLE = "table.xnlaltas-table";
const CANVAS_ID = /^\d{1,20}$/;

export type AttendanceRead =
  | { ok: true; statuses: AttendanceStatus[] }
  | { ok: false; reason: "reauth_required" | "source_unavailable" | "backend_failed" };

const field = (data: unknown, key: string): unknown =>
  typeof data === "object" && data !== null ? (data as Record<string, unknown>)[key] : undefined;

// `origin` is the Canvas origin; tests point it at a loopback fixture server.
export function readAttendanceStatus(driver: BrowserDriver, canvasCourseId: string, now: () => string,
  origin: string = CANVAS_ORIGIN): Promise<AttendanceRead> {
  if (!CANVAS_ID.test(canvasCourseId)) return Promise.reject(new Error("invalid canvas course id"));
  const tool = new URL(`/courses/${canvasCourseId}/external_tools/73`, origin);
  return driver.exclusive(async (run: AgentBrowserRunner): Promise<AttendanceRead> => {
    if (!(await run(["open", "--", tool.href])).success) return { ok: false, reason: "backend_failed" };
    const at = await run(["get", "url"]);
    const url = field(at.data, "url");
    if (!at.success || typeof url !== "string") return { ok: false, reason: "backend_failed" };
    let landed: URL;
    try { landed = new URL(url); } catch { return { ok: false, reason: "backend_failed" }; }
    if (landed.origin !== tool.origin || landed.pathname !== tool.pathname) return { ok: false, reason: "reauth_required" };
    try {
      if (!(await run(["frame", "--", TOOL_FRAME])).success) return { ok: false, reason: "source_unavailable" };
      if (!(await run(["wait", TABLE])).success) return { ok: false, reason: "source_unavailable" };
      const got = await run(["get", "html", TABLE]);
      const html = field(got.data, "html");
      if (!got.success || typeof html !== "string") return { ok: false, reason: "source_unavailable" };
      return { ok: true, statuses: readAttendanceTable(`<table class="xnlaltas-table">${html}</table>`, now()) };
    } finally {
      await run(["frame", "main"]).catch(() => undefined);
    }
  });
}
