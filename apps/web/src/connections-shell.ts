import css from "./connections-shell.css";
import { dialogHistory } from "./core/back.js";
import { applyLocalSwitch, connectionsView, demoConnectionReadback, renderConnections, type UiRouteId } from "./connections.js";

/** Keep the existing synthetic Connections renderer outside the remounted option host. */
export function mountConnections(doc: Document): void {
  const open = doc.querySelector<HTMLButtonElement>("#lms-open-connections");
  const dialog = doc.querySelector<HTMLDialogElement>("#lms-connections-dialog");
  const content = doc.querySelector<HTMLElement>("#lms-connections-content");
  const status = doc.querySelector<HTMLElement>("#lms-connections-status");
  if (!open || !dialog || !content || !status) throw new Error("Missing Connections shell");
  const style = doc.createElement("style");
  style.textContent = css;
  doc.head.append(style);

  let readback = demoConnectionReadback();
  const paint = (): void => {
    content.replaceChildren();
    renderConnections(content, connectionsView(readback), switchRoute);
  };
  const switchRoute = (route: UiRouteId, connectionId: string): void => {
    const result = applyLocalSwitch(readback, route, connectionId);
    if (result.status === "refused") {
      status.textContent = `경로를 전환할 수 없습니다. ${result.reason}`;
      return;
    }
    readback = result.readback;
    status.textContent = "미리보기 경로를 바꿨습니다.";
    status.focus();
    paint();
  };

  const entry = dialogHistory(dialog);
  open.addEventListener("click", () => {
    status.textContent = "";
    paint();
    dialog.showModal();
    entry.opened();
  });
  dialog.addEventListener("close", () => open.focus());
  open.hidden = false;
}
