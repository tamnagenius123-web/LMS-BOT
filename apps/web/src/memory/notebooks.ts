import { z } from "zod";
import { expiredBlock, isSessionExpired } from "../live/session-expired.js";
import { browserRefSchema as id } from "../../../../packages/contracts/src/browser.js";
import { MAX_NOTEBOOK_SELECTION, studentNotebookPinSchema } from "../../../../packages/contracts/src/student-notebooks.js";

const pin = z.object(studentNotebookPinSchema.shape);
type Pin = z.infer<typeof pin>;
const pageCursor = z.string().max(2048).nullable();
const notebookPage = z.object({ notebooks: z.array(id).max(20), cursor: pageCursor });
const sourcePage = z.object({ sources: z.array(pin.extend({ title: z.string().max(320) })).max(20), cursor: pageCursor });
const setReply = z.object({ sourceSet: z.object({ notebookId: id, revisionId: id, sources: z.array(pin) }) });
const editableReply = z.union([setReply, z.object({ reselection: z.object({
  notebookId: id, expectedRevisionId: id, sources: z.array(pin),
}) })]);
const key = (ref: Pin) => JSON.stringify([ref.artifactId, ref.revisionId]);
export const NOTEBOOK_SELECTION_EVENT = "student-notebook-change";

export function mountNotebookSources(section: HTMLElement, fetcher: typeof fetch = fetch) {
  const doc = section.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const button = (text: string) => { const node = el("button", text); node.type = "button"; return node; };
  const panel = el("details"), summary = el("summary", "노트북 자료 선택"), form = el("form"), label = el("label", "노트북 ID"), name = el("input"), names = el("datalist");
  const moreBooks = button("노트북 더 보기"), open = button("노트북 열기"), choices = el("fieldset"), status = el("p");
  const moreSources = button("자료 더 보기"), save = button("선택 저장"), theirs = button("다른 곳에서 저장한 선택 불러오기");
  names.id = "student-notebook-choices"; name.setAttribute("list", names.id); name.required = true; name.maxLength = 256;
  choices.className = "notebook-source-list";
  label.append(name); open.type = "submit"; status.setAttribute("role", "status");
  form.className = "live-connect-form"; form.autocomplete = "off"; form.append(label, names, moreBooks, open);
  panel.append(summary, form, choices, moreSources, save, status, theirs); section.append(panel);
  theirs.hidden = true;
  let generation = 0, bookCursor: string | null = null, sourceCursor: string | null = null;
  let current: { notebookId: string; revisionId: string | null } | null = null;
  const sources = new Map<string, Pin & { title: string }>(), selected = new Map<string, Pin>();
  const emit = (notebookId: string | null, sourceSetRevisionId: string | null) =>
    section.dispatchEvent(new CustomEvent(NOTEBOOK_SELECTION_EVENT, { bubbles: true, detail: { notebookId, sourceSetRevisionId } }));
  function clearEditor() {
    generation++; current = null; sources.clear(); selected.clear(); sourceCursor = null;
    status.textContent = ""; choices.replaceChildren(); choices.disabled = false; choices.hidden = moreSources.hidden = save.hidden = theirs.hidden = true;
  }
  function clearPanel() {
    clearEditor(); name.value = ""; names.replaceChildren(); bookCursor = null; moreBooks.hidden = true;
    emit(null, null);
  }
  function reset() { clearPanel(); panel.open = false; }
  const request = (body: object) => fetcher("/api/student/notebooks", { method: "POST", credentials: "same-origin", cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(12_000), headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }) });
  function fail(version: number, code = 503) {
    if (version !== generation) return;
    clearPanel();
    status.textContent = code === 401 || code === 403 ? "학생 계정을 다시 확인해 주세요."
      : code === 409 ? "노트북이 변경됐어요. 다시 열어 현재 자료를 확인해 주세요."
      : code === 404 ? "선택한 자료를 지금 읽을 수 없어요. 노트북을 다시 열어 주세요." : "노트북 자료를 불러올 수 없어요. 다시 시도해 주세요.";
  }
  async function loadNames(version: number) {
    moreBooks.hidden = true;
    try {
      const response = await request({ action: "list-notebooks", ...(bookCursor && { cursor: bookCursor }) });
      if (!response.ok) return fail(version, response.status);
      const page = notebookPage.parse(await response.json());
      if (version !== generation) return;
      for (const id of page.notebooks) { const option = el("option"); option.value = id; names.append(option); }
      bookCursor = page.cursor; moreBooks.hidden = !bookCursor;
    } catch { fail(version); }
  }
  function renderChoices() {
    choices.replaceChildren(el("legend", "노트북에 넣을 자료"));
    for (const [k, source] of sources) {
      const item = el("label"), box = el("input"); box.type = "checkbox"; box.checked = selected.has(k);
      item.append(box, doc.createTextNode(source.title || source.artifactId), el("small", source.artifactId + " · " + source.revisionId.slice(0, 12)));
      box.onchange = () => {
        if (!box.checked) selected.delete(k);
        else if (selected.size < MAX_NOTEBOOK_SELECTION) selected.set(k, { artifactId: source.artifactId, revisionId: source.revisionId });
        else { box.checked = false; status.textContent = "자료는 " + MAX_NOTEBOOK_SELECTION + "개까지 선택할 수 있어요."; return; }
        emit(null, null);
      };
      choices.append(item);
    }
    if (!sources.size) choices.append(el("p", "선택할 수 있는 수집 자료가 없어요."));
    choices.hidden = save.hidden = false; save.disabled = false; moreSources.hidden = !sourceCursor;
  }
  async function loadSources(version: number) {
    moreSources.hidden = true;
    const response = await request({ action: "list-sources", ...(sourceCursor && { cursor: sourceCursor }) });
    if (!response.ok) return fail(version, response.status);
    const page = sourcePage.parse(await response.json());
    if (version !== generation) return;
    for (const source of page.sources) sources.set(key(source), source);
    sourceCursor = page.cursor; renderChoices();
  }
  async function openBook() {
    clearEditor(); emit(null, null);
    const notebookId = name.value.trim(), version = generation;
    if (!id.safeParse(notebookId).success) { status.textContent = "노트북 ID에는 한글, 영문, 숫자 또는 하이픈을 입력해 주세요."; return; }
    try {
      const response = await request({ action: "read", notebookId });
      if (!response.ok && response.status !== 404) return fail(version, response.status);
      const reply = response.ok ? editableReply.parse(await response.json()) : null;
      const record = reply && ("sourceSet" in reply ? reply.sourceSet : reply.reselection);
      if (version !== generation) return;
      if (record && record.notebookId !== notebookId) return fail(version);
      current = { notebookId, revisionId: record && ("revisionId" in record ? record.revisionId : record.expectedRevisionId) };
      for (const ref of record?.sources ?? []) { selected.set(key(ref), ref); sources.set(key(ref), { ...ref, title: "" }); }
      if (!record) status.textContent = "선택을 저장하면 이 ID로 노트북이 만들어져요.";
      else if ("revisionId" in record) emit(notebookId, record.revisionId);
      else status.textContent = "일부 자료를 더 이상 읽을 수 없어요. 현재 이용할 자료를 확인하고 다시 저장해 주세요.";
      await loadSources(version);
    } catch { fail(version); }
  }
  /** DP04.33: the select was refused (409) because another tab or device saved this notebook's selection since it was
   *  opened. The student's ticks stay; the editor moves to the selection now stored, so saving again replaces it only by
   *  the student's choice (a select from the new revision), or the stored selection can be loaded instead. */
  async function selectionChanged(version: number, notebookId: string) {
    const response = await request({ action: "read", notebookId });
    if (!response.ok) return fail(version, response.status);
    const { sourceSet: stored } = setReply.parse(await response.json());
    if (version !== generation) return;
    if (stored.notebookId !== notebookId) return fail(version);
    current = { notebookId, revisionId: stored.revisionId };
    for (const ref of stored.sources) if (!sources.has(key(ref))) sources.set(key(ref), { ...ref, title: "" });
    choices.disabled = false; renderChoices();
    status.textContent = "다른 곳에서 이 노트북의 자료 선택이 바뀌었어요 (저장된 자료 " + stored.sources.length + "개). "
      + "내가 고른 자료는 그대로 체크해 두었어요 · 선택 저장을 누르면 내 선택으로 바꾸고, 아래 버튼으로 저장된 선택을 불러올 수 있어요.";
    theirs.hidden = false;
    theirs.onclick = () => {
      if (version !== generation) return;
      selected.clear(); for (const ref of stored.sources) selected.set(key(ref), ref);
      theirs.hidden = true; renderChoices(); emit(notebookId, stored.revisionId);
      status.textContent = "다른 곳에서 저장한 선택을 불러왔어요.";
    };
  }
  async function saveBook() {
    if (!current) return;
    if (selected.size > MAX_NOTEBOOK_SELECTION) {
      status.textContent = "저장하려면 자료를 " + MAX_NOTEBOOK_SELECTION + "개 이하로 선택해 주세요.";
      return;
    }
    const version = ++generation, { notebookId, revisionId } = current;
    save.disabled = choices.disabled = true; moreSources.hidden = true; theirs.hidden = true;
    try {
      const response = await request({ action: "select", notebookId, expectedRevisionId: revisionId, sources: [...selected.values()] });
      if (response.status === 409) return await selectionChanged(version, notebookId);
      // DP04.27: an expired session keeps the notebook and the ticks (like DP04.33's 409); saving again after sign-in
      // sends the same selection against the same revision.
      if (isSessionExpired(response)) {
        if (version !== generation) return;
        status.replaceChildren(expiredBlock(doc)); save.disabled = choices.disabled = false; moreSources.hidden = !sourceCursor;
        return;
      }
      if (!response.ok) return fail(version, response.status);
      const { sourceSet } = setReply.parse(await response.json());
      if (version !== generation) return;
      if (sourceSet.notebookId !== notebookId || sourceSet.sources.length !== selected.size ||
        sourceSet.sources.some(ref => !selected.has(key(ref)))) return fail(version);
      current = { notebookId, revisionId: sourceSet.revisionId };
      emit(notebookId, sourceSet.revisionId); save.disabled = choices.disabled = false; moreSources.hidden = !sourceCursor;
      status.textContent = "자료 선택을 저장했어요.";
    } catch { fail(version); }
  }
  form.onsubmit = event => { event.preventDefault(); void openBook(); };
  name.oninput = () => { clearEditor(); emit(null, null); };
  moreBooks.onclick = () => { void loadNames(generation); };
  moreSources.onclick = () => { const version = generation; void loadSources(version).catch(() => fail(version)); };
  save.onclick = () => { void saveBook(); };
  summary.addEventListener("click", clearPanel);
  panel.addEventListener("toggle", () => { if (panel.open && !panel.hidden && !doc.hidden) void loadNames(generation); else clearPanel(); });
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) reset(); });
  doc.defaultView?.addEventListener("pagehide", reset);
  doc.defaultView?.addEventListener("pageshow", event => { if (event.persisted) reset(); });
  clearPanel();
  return {
    changing() { reset(); panel.hidden = true; },
    changed() { reset(); panel.hidden = false; },
  };
}
