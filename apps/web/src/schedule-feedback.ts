import { FeedbackSession } from "./feedback-session.js";

interface Preference { binding: string; generation: number; enabled: boolean; canCollect: boolean }
const pauseKey = (binding: string) => "lms.feedback.withdrawal." + binding;
const isPreference = (v: unknown): v is Preference => {
  if (!v || typeof v !== "object") return false;
  const p = v as Partial<Preference>;
  return typeof p.binding === "string" && /^[a-f0-9-]{36}$/i.test(p.binding) && Number.isSafeInteger(p.generation)
    && typeof p.enabled === "boolean" && typeof p.canCollect === "boolean";
};

export function mountScheduleFeedback(panel: HTMLElement) {
  panel.innerHTML = '<label><input type="checkbox"> 시간표의 ‘다시 확인’ 사용 횟수 저장에 동의</label> <button type="button" hidden>수집 해제 다시 시도</button><p role="status"></p>';
  const toggle = panel.querySelector("input")!;
  const retry = panel.querySelector("button")!;
  const message = panel.querySelector("p")!;
  let preference: Preference | null = null;
  let epoch = 0;
  const pendingOff = new Set<string>();

  async function request(payload: object) {
    const response = await fetch("/api/student/feedback", { method: "POST", credentials: "same-origin",
      cache: "no-store", redirect: "error", keepalive: true, headers: {"content-type":"application/json"},
      body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error("feedback unavailable");
    return response.json() as Promise<unknown>;
  }
  const capture = new FeedbackSession(payload => request("kind" in payload && payload.kind === "exposure"
    ? {...payload, binding: preference?.binding, generation: preference?.generation} : payload));
  let exposure: Promise<boolean> | null = null;
  function collect(enabled: boolean) {
    exposure = null;
    capture.enable(enabled);
  }
  function pause(binding: string, stopped: boolean) {
    if (stopped) pendingOff.add(binding); else pendingOff.delete(binding);
    try {
      if (stopped) localStorage.setItem(pauseKey(binding), "1"); else localStorage.removeItem(pauseKey(binding));
    } catch { /* in-memory fallback */ }
  }
  function render(value: unknown) {
    if (!isPreference(value)) throw new Error("invalid feedback preference");
    preference = value;
    try {
      if (localStorage.getItem(pauseKey(value.binding))) pendingOff.add(value.binding);
      else pendingOff.delete(value.binding);
    } catch { /* in-memory fallback */ }
    if (!value.enabled && pendingOff.has(value.binding)) pause(value.binding, false);
    const paused = pendingOff.has(value.binding);
    toggle.checked = value.enabled && !paused;
    toggle.disabled = !value.canCollect && !value.enabled;
    retry.hidden = !(paused && value.enabled);
    panel.hidden = false;
    collect(toggle.checked && value.canCollect);
  }
  async function refresh() {
    const current = ++epoch;
    collect(false);
    preference = null;
    panel.hidden = true;
    try {
      const value = await request({kind:"status"});
      if (current === epoch) render(value);
    } catch { /* No authenticated preference available. */ }
  }
  async function change(enabled: boolean) {
    if (!preference) return;
    const current = ++epoch;
    const { binding, generation } = preference;
    collect(false);
    if (!enabled) pause(binding, true);
    toggle.disabled = retry.disabled = true;
    message.textContent = "";
    try {
      const value = await request({kind:"preference", binding, generation, enabled});
      if (current !== epoch) return;
      if (enabled && pendingOff.has(binding)) pause(binding, false);
      render(value);
    } catch {
      if (current !== epoch) return;
      toggle.checked = false;
      toggle.disabled = false;
      retry.hidden = enabled;
      message.textContent = enabled ? "설정을 저장하지 못했어요. 다시 확인해 주세요." : "이 브라우저의 수집을 멈췄어요. 서버에서 해제하려면 다시 시도해 주세요.";
      if (enabled) void refresh();
    } finally { retry.disabled = false; }
  }
  toggle.addEventListener("change", () => void change(toggle.checked));
  retry.addEventListener("click", () => void change(false));
  window.addEventListener("storage", event => {
    if (!preference || event.key !== pauseKey(preference.binding)) return;
    if (event.newValue !== null) {
      pendingOff.add(preference.binding);
      ++epoch; collect(false); toggle.checked = false; retry.hidden = false;
    }
    else void refresh();
  });
  window.addEventListener("pagehide", () => { ++epoch; capture.leave(); collect(false); });
  window.addEventListener("pageshow", event => { if (event.persisted) void refresh(); });
  void refresh();
  function manualRefresh() {
    if (!preference?.canCollect || !toggle.checked || toggle.disabled) return;
    const current = exposure ??= capture.enter("schedule");
    void current.then(issued => {
      if (current !== exposure) return;
      if (issued) capture.observe("schedule", "refresh", "activate");
      else exposure = null;
    });
  }
  return { refresh, manualRefresh };
}
