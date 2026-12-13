import { z } from "zod";
import type { LearnerScope } from "../../../../packages/contracts/src/learner-memory.js";

const episode = z.object({ corpus: z.literal("episode"), ref: z.object({ sessionId: z.string().min(1), turnRevision: z.string().min(1) }),
  recordedAt: z.iso.datetime({ offset: true }), text: z.string().min(1).max(4000) });
const page = z.object({ status: z.literal(200), episodes: z.array(episode).max(20), canErase: z.boolean() });
const errorStates = { "signed-out": "로그인이 필요해요.", forbidden: "이 세션에는 기록을 열 권한이 없어요.",
  invalid: "검색어는 1~8개 단어로 입력하고 범위 ID를 확인해 주세요.", unavailable: "지금은 기록을 확인할 수 없어요." };
type HistoryPage = { status: "ready"; episodes: z.infer<typeof episode>[]; canErase: boolean } | { status: keyof typeof errorStates };
const post = (body: object, fetcher: typeof fetch) => fetcher("/memory/episodes", { method: "POST", credentials: "same-origin",
  cache: "no-store", redirect: "error", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(12_000),
  body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }) });

export async function loadEpisodeHistory(scope: LearnerScope, query: string, fetcher: typeof fetch = fetch): Promise<HistoryPage> {
  try {
    const response = await post({ action: "search", scope, query, limit: 20 }, fetcher);
    if (!response.ok) return { status: response.status === 401 ? "signed-out" : response.status === 403 ? "forbidden"
      : response.status === 400 ? "invalid" : "unavailable" };
    const { episodes, canErase } = page.parse(await response.json());
    return { status: "ready", episodes, canErase };
  } catch { return { status: "unavailable" }; }
}

export function mountEpisodeHistory(section: HTMLElement, fetcher: typeof fetch = fetch): () => void {
  const doc = section.ownerDocument;
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  }
  const panel = el("details"), form = el("form"), results = el("div"), status = el("p");
  const kind = el("select"), query = el("input"), first = el("input"), second = el("input");
  form.className = "live-connect-form";
  form.autocomplete = "off";
  status.setAttribute("role", "status");
  const label = (text: string, input: HTMLElement) => { const label = el("label", text); label.append(input); return label; };
  for (const [value, text] of [["user", "내 학습 전반"], ["course", "과목"], ["notebook", "노트북"], ["concept", "과목 안의 개념"]] as const) {
    const option = el("option", text); option.value = value; kind.append(option);
  }
  const firstTitle = el("span"), firstLabel = label("", first), secondLabel = label("개념 ID", second);
  firstLabel.prepend(firstTitle);
  query.type = "search"; query.required = true; query.maxLength = 128;
  first.maxLength = second.maxLength = 256;
  const submit = el("button", "기록 검색"); submit.type = "submit";
  form.append(label("검색 범위", kind), firstLabel, secondLabel, label("검색어", query), submit);
  panel.append(el("summary", "대화 기록 검색"), el("p", "기록은 최대 10,000개까지 보관해요. 고정하지 않은 기록은 30일 뒤 삭제해요."), form, status, results);
  section.append(panel);
  let generation = 0;
  function clearResults() { generation++; status.textContent = ""; results.replaceChildren(); }
  function updateScope() {
    firstTitle.textContent = kind.value === "notebook" ? "노트북 ID" : "과목 ID";
    firstLabel.hidden = kind.value === "user"; first.required = !firstLabel.hidden;
    secondLabel.hidden = kind.value !== "concept"; second.required = !secondLabel.hidden;
    first.value = second.value = "";
    clearResults();
  }
  function selectedScope(): LearnerScope {
    switch (kind.value) {
      case "course": return { kind: "course", courseKey: first.value.trim() };
      case "notebook": return { kind: "notebook", notebookId: first.value.trim() };
      case "concept": return { kind: "concept", courseKey: first.value.trim(), conceptId: second.value.trim() };
      default: return { kind: "user" };
    }
  }
  function reset() { query.value = ""; kind.value = "user"; updateScope(); }
  async function search() {
    clearResults();
    if (!panel.open || doc.hidden) return;
    const version = generation;
    status.textContent = "기록을 찾고 있어요.";
    const page = await loadEpisodeHistory(selectedScope(), query.value.trim(), fetcher);
    if (version !== generation) return;
    if (page.status !== "ready") { status.textContent = errorStates[page.status]; return; }
    status.textContent = page.episodes.length ? "최근 검색 결과 " + page.episodes.length + "개" : "일치하는 기록이 없어요.";
    for (const record of page.episodes) {
      const item = el("article");
      const date = el("time", new Date(record.recordedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })); date.dateTime = record.recordedAt;
      item.append(date, el("p", record.text));
      if (page.canErase) {
        const erase = el("button", "이 기록 삭제"), confirm = el("button", "삭제 확인"), cancel = el("button", "취소");
        const confirmation = el("div");
        confirmation.append(el("p", "이 대화 기록을 삭제할까요?"), confirm, cancel); confirmation.hidden = true;
        erase.onclick = () => { confirmation.hidden = false; erase.hidden = true; cancel.focus(); };
        cancel.onclick = () => { confirmation.hidden = true; erase.hidden = false; erase.focus(); };
        confirm.onclick = async () => {
          if (version !== generation) return;
          clearResults();
          const pending = generation;
          status.textContent = "삭제 결과를 확인하고 있어요.";
          try {
            const res = await post({ action: "erase", ...record.ref }, fetcher);
            const data = await res.json();
            if (pending !== generation) return;
            status.textContent = res.ok && data?.state === "deleted" ? "대화 기록을 삭제했어요." : "삭제 완료를 확인할 수 없어요. 다시 검색해 주세요.";
          } catch { if (pending === generation) status.textContent = "삭제 완료를 확인할 수 없어요. 다시 검색해 주세요."; }
        };
        item.append(erase, confirmation);
      }
      results.append(item);
    }
  }
  form.onsubmit = event => { event.preventDefault(); void search(); };
  form.addEventListener("input", clearResults);
  kind.onchange = updateScope;
  panel.addEventListener("toggle", () => { if (!panel.open) reset(); });
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) reset(); });
  doc.defaultView?.addEventListener("pagehide", reset);
  doc.defaultView?.addEventListener("pageshow", event => { if (event.persisted) reset(); });
  reset();
  return reset;
}
