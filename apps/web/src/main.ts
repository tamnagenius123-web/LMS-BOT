import { analyzeMaterial, type MaterialAnalysis, type MaterialInput } from "./material.js";
import { renderDemo } from "./demo.js";
import {
  applyLocalSwitch, connectionsView, demoConnectionReadback, renderConnections, type UiRouteId,
} from "./connections.js";

type View = "home" | "schedule" | "study" | "library" | "demo" | "connections";
interface RecordEntry { id: string; material: MaterialInput; created: number }
const demo: RecordEntry = {
  id: "example", created: 0,
  material: { course: "자료구조", kind: "notice", sourceDate: "2026-11-29", title: "트리 순회와 기말 프로젝트",
    body: "트리의 전위·중위·후위 순회를 비교합니다. 같은 트리라도 노드를 방문하는 순서에 따라 다른 결과가 나옵니다.\n\n프로젝트 계획서는 2026년 12월 3일 오후 6시까지 제출하세요. 구현할 순회 방법과 선택 이유를 함께 적습니다.\n\n프로젝트 발표는 2026년 12월 10일에 진행합니다. 예시 트리 하나를 골라 각 순회의 방문 순서를 설명할 수 있도록 준비하세요." },
};
const prefix = "lms-bot.v1.";
// Keys written before 2026-11-29 use the retired 「조간」 prefix; they are migrated
// on load (see the storage init below) so existing records and progress survive.
const legacyPrefix = "lms-bot.edition.v1.";
const records = new Map<string, RecordEntry>();
const analyses = new Map<string, MaterialAnalysis>();
const readMarks = new Map<string, Set<string>>();
const unsaved = new Set<string>();
const publications = new Set<string>([demo.id]);
const pageSize = 20;
let current = demo, view: View = "home", page = 1;
// Connections surface (BK05.2): a synthetic readback until the gateway
// serves BK05.1's status readback to this app; switches apply locally
// with the service's own refusal semantics (see connections.ts).
let connectionReadback = demoConnectionReadback();
let storage: Storage | undefined;

function required<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error("Missing element " + selector);
  return found;
}
const content = required<HTMLElement>("#reading");
const form = required<HTMLFormElement>("#import-form");
const editor = required<HTMLDialogElement>("#import-dialog");
const viewer = required<HTMLDialogElement>("#source-dialog");
function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", value = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = value;
  return node;
}
function button(label: string, click: () => void, cls = "link") {
  const node = element("button", cls, label);
  node.type = "button";
  node.addEventListener("click", click);
  return node;
}
function say(message: string) { required("#announce").textContent = message; }
function warn(message: string) {
  const node = required<HTMLElement>("#storage-warning");
  node.textContent = message; node.hidden = false;
}
function write(key: string, value: string | null): boolean {
  try {
    if (!storage) throw new Error("storage");
    if (value === null) storage.removeItem(prefix + key);
    else storage.setItem(prefix + key, value);
    return true;
  } catch {
    warn("브라우저에 저장할 수 없습니다. 현재 탭에서만 이용할 수 있으며 새로고침하면 변경 내용이 사라집니다.");
    return false;
  }
}
function restoreRecord(id: string, value: string) {
  const entry = JSON.parse(value) as RecordEntry;
  if (!entry || entry.id !== id || !entry.material || !Number.isFinite(entry.created)) throw new Error("record");
  analyses.set(id, analyzeMaterial(entry.material));
  records.set(id, entry);
}
try {
  storage = window.localStorage;
  // One-time migration off the retired prefix: copy each legacy key to the new
  // prefix when the new key is absent, then drop the legacy key. Idempotent —
  // a second load finds no legacy keys.
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (!key?.startsWith(legacyPrefix)) continue;
    const next = prefix + key.slice(legacyPrefix.length);
    if (storage.getItem(next) === null) {
      const value = storage.getItem(key);
      if (value !== null) storage.setItem(next, value);
    }
    storage.removeItem(key);
  }
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix + "record.")) continue;
    try { restoreRecord(key.slice((prefix + "record.").length), storage.getItem(key)!); }
    catch { warn("일부 저장 자료를 읽지 못했습니다. 해당 자료는 브라우저 저장소에 보존했습니다."); }
  }
  for (const id of records.keys()) if (storage.getItem(prefix + "published." + id) === id) publications.add(id);
  const selected = storage.getItem(prefix + "current");
  current = records.get(selected ?? "") ?? (selected === demo.id ? demo : newest()[0] ?? demo);
} catch { warn("브라우저가 로컬 저장을 제한하고 있습니다. 자료는 현재 탭에서만 유지됩니다."); }
function newest() { return [...records.values()].sort((a,b) => b.created - a.created); }
function analysis() {
  const cached = analyses.get(current.id);
  if (cached) return cached;
  const result = analyzeMaterial(current.material);
  analyses.set(current.id,result);
  return result;
}
function marks() {
  let saved = readMarks.get(current.id);
  if (!saved) {
    saved = new Set<string>();
    try {
      const raw = storage?.getItem(prefix + "marks." + current.id);
      const ids: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(ids)) for (const item of ids) if (typeof item === "string") saved.add(item);
    } catch { warn("읽음 진도를 불러오지 못했습니다."); }
    readMarks.set(current.id,saved);
  }
  return saved;
}
function openRecord(entry: RecordEntry) {
  current = entry;
  if (!unsaved.has(entry.id)) write("current",entry.id);
  show("home");
}
function show(next: View) {
  view = next; page = 1; render();
  content.focus({preventScroll:true});
  content.scrollIntoView({block:"start"});
}
function provenance() {
  const row = element("div","dateline");
  row.append(element("span","source-type",current.id === demo.id ? "예시 자료" : "직접 추가한 자료"),
    element("span","",current.material.course),element("span","",current.material.kind === "notice" ? "공지" : "강의노트·전사"));
  if (current.material.sourceDate) row.append(element("span","",current.material.sourceDate));
  return row;
}
function source(start?: number, end?: number) {
  const body = current.material.body, article = required<HTMLElement>("#source-content");
  article.replaceChildren();
  let marked: HTMLElement | undefined;
  if (start !== undefined && end !== undefined) {
    marked = element("mark","",body.slice(start,end));
    article.append(document.createTextNode(body.slice(0,start)),marked,document.createTextNode(body.slice(end)));
  } else article.textContent = body;
  required("#source-meta").textContent = current.material.course + " · " + current.material.title;
  viewer.showModal();
  if (marked) marked.scrollIntoView({block:"nearest"});
}
function panel(label: string, action?: HTMLElement) {
  const wrap = element("section","panel"), head = element("div","panel-head");
  head.append(element("h3","",label)); if (action) head.append(action); wrap.append(head); return wrap;
}
function pages(root: HTMLElement, count: number) {
  if (count <= pageSize) return;
  const line = element("div","card-actions");
  const turn = (next: number) => { page = next; render(); content.focus(); };
  const prev = button("← 이전",()=>turn(page-1)), next = button("다음 →",()=>turn(page+1));
  prev.disabled = page === 1; next.disabled = page * pageSize >= count;
  line.append(prev,element("span","nums",page + " / " + Math.ceil(count/pageSize)),next);
  root.append(line);
}
function eventPanel(preview: boolean) {
  const dates = analysis().dates;
  const wrap = panel("일정 " + dates.length + "건",preview ? button("편성표 열기 ↗",()=>show("schedule")) : undefined);
  if (!dates.length) wrap.append(element("p","empty","이 원문에서 날짜 표현을 찾지 못했습니다."));
  const offset = preview ? 0 : (page - 1) * pageSize;
  for (const d of dates.slice(offset,offset + (preview ? 2 : pageSize))) {
    const row = element("article","event"), top = element("div","event-top");
    const range = d.date ? d.date + (d.endDate ? " ~ " + d.endDate : "") : "날짜 미정";
    top.append(element("strong","event-date",range + (d.time ? " " + d.time : "")));
    if (d.needsReview) top.append(element("span","needs-review","확인 필요"));
    const unit = analysis().units.find(u => u.start <= d.start && u.end >= d.end);
    row.append(top,element("p","event-snippet" + (preview ? " preview" : ""),unit?.text ?? d.text));
    if (d.reason) row.append(element("p","subtle",d.reason));
    row.append(button("날짜 근거 보기 ↗",()=>source(d.start,d.end))); wrap.append(row);
  }
  if (!preview) pages(wrap,dates.length);
  return wrap;
}
function progressInfo() {
  const line = element("div","progress-info"), track = element("progress");
  track.max = analysis().units.length || 1;
  const tally = analysis().units.reduce((n,u)=> n + Number(marks().has(u.id)),0);
  track.value = tally; track.setAttribute("aria-label","읽음 진도");
  line.append(track,element("span","",tally + " / " + analysis().units.length + " 문단 읽음"));
  return line;
}
function studyPanel(preview: boolean) {
  const units = analysis().units;
  const wrap = panel("원문 복습",preview ? button("복습 열기 ↗",()=>show("study")) : undefined);
  const published = publications.has(current.id);
  let progress = progressInfo();
  if (published) wrap.append(progress);
  else {
    const bar = element("div","publish-bar");
    bar.append(element("p","subtle","복습 초안 · 원문을 확인한 뒤 개인 자료함에 게시하면 읽음 진도를 기록할 수 있습니다."),
      button(preview ? "복습 초안 검토 →" : "이 버전 게시",()=>{
        if (preview) { show("study"); return; }
        const persisted = !unsaved.has(current.id) && write("published." + current.id,current.id);
        publications.add(current.id); render(); content.focus();
        say(persisted ? "이 버전을 개인 자료함에 게시했습니다." : "현재 탭의 자료함에 게시했습니다.");
      }, "secondary"));
    wrap.append(bar);
  }
  const start = preview ? 0 : (page - 1) * pageSize;
  for (const [index,u] of units.slice(start, start + (preview ? 2 : pageSize)).entries()) {
    const row = element("article","unit"), top = element("div","unit-top");
    const position = start + index + 1;
    top.append(element("span","","문단 " + String(position).padStart(2,"0")));
    const label = element("label","read-toggle"), check = element("input");
    check.type = "checkbox"; check.checked = marks().has(u.id);
    check.setAttribute("aria-label","문단 " + position + " 읽음");
    check.addEventListener("change",()=>{
      const ids = marks();
      if (check.checked) ids.add(u.id); else ids.delete(u.id);
      if (!unsaved.has(current.id)) write("marks." + current.id,JSON.stringify([...ids]));
      const next = progressInfo(); progress.replaceWith(next); progress = next;
      say("문단 " + position + (check.checked ? " 읽음" : " 읽음 취소"));
    });
    label.append(check,"읽음"); if (published) top.append(label);
    row.append(top,element("p","unit-text" + (preview ? " preview" : ""),u.text),button("원문 위치 ↗",()=>source(u.start,u.end)));
    wrap.append(row);
  }
  if (!preview) pages(wrap,units.length);
  return wrap;
}
function front() {
  const lead = element("section","front"), words = element("div");
  words.append(provenance(),element("h2","",current.material.title));
  const first = analysis().units[0]?.text ?? "";
  words.append(element("p","deck",first.length > 130 ? first.slice(0,130) + "…" : first),
    button("원문 전체 보기 ↗",()=>source(),"link paper-shortcut"));
  lead.append(words,required<HTMLTemplateElement>("#illustration").content.cloneNode(true));
  const columns = element("div","columns"); columns.append(eventPanel(true),studyPanel(true));
  content.append(lead,columns);
}
function intro(name: string) {
  const hero = element("div","section-intro");
  hero.append(provenance(),element("h2","section-title",name),element("p","subtle",current.material.title));
  return hero;
}
function library() {
  const heading = element("div","section-intro");
  heading.append(element("h2","section-title","자료함"),element("p","subtle","이 브라우저에 저장한 공지와 강의노트"));
  const items = newest(), wrap = panel("내 자료 " + items.length + "건");
  if (!items.length) wrap.append(element("p","empty","저장한 자료가 없습니다. ‘자료 추가’에서 첫 공지나 강의노트를 붙여넣으세요."));
  for (const entry of items) {
    const row = element("article","archive-item"), block = element("div");
    block.append(button(entry.material.title,()=>openRecord(entry),"record-title"),element("small","",entry.material.course + " · " + (entry.material.kind === "notice" ? "공지" : "강의노트·전사") + " · " + (publications.has(entry.id) ? "복습본 게시됨" : "복습 초안")));
    row.append(block,button("삭제",()=>{
      if (!window.confirm("‘" + entry.material.title + "’ 자료와 읽음 진도를 삭제할까요?")) return;
      if (!unsaved.has(entry.id)) {
        if (!write("record." + entry.id,null)) return;
        write("marks." + entry.id,null); write("published." + entry.id,null);
      }
      unsaved.delete(entry.id); publications.delete(entry.id);
      records.delete(entry.id); analyses.delete(entry.id); readMarks.delete(entry.id);
      if (current.id === entry.id) { current = newest()[0] ?? demo; write("current",current.id); }
      render(); say("자료를 삭제했습니다.");
    },"trash")); wrap.append(row);
  }
  content.append(heading,wrap,button("예시 자료 열기 ↗",()=>openRecord(demo),"link paper-shortcut"));
}
function switchConnection(route: UiRouteId, connectionId: string) {
  const result = applyLocalSwitch(connectionReadback, route, connectionId);
  if (result.status === "refused") {
    say("경로를 전환할 수 없습니다. " + result.reason);
    return;
  }
  connectionReadback = result.readback;
  render();
  say("다음 호출부터 새 경로를 사용합니다.");
}
function render() {
  content.replaceChildren();
  for (const item of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
    if (item.dataset.view === view) item.setAttribute("aria-current","page");
    else item.removeAttribute("aria-current");
  }
  if (view === "home") front();
  else if (view === "demo") renderDemo(content);
  else if (view === "connections") renderConnections(content, connectionsView(connectionReadback), switchConnection);
  else if (view === "library") library();
  else if (view === "schedule") content.append(intro("편성표"),eventPanel(false));
  else content.append(intro("복습"),studyPanel(false));
}
for (const item of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
  item.addEventListener("click",()=>show(item.dataset.view as View));
}
required("#add").addEventListener("click",()=>{ editor.showModal(); form.querySelector("input")?.focus(); });
for (const closer of document.querySelectorAll("[data-close]")) closer.addEventListener("click",()=>closer.closest("dialog")?.close());
form.addEventListener("submit",event=>{
  event.preventDefault();
  const values = new FormData(form), field = (key: string) => String(values.get(key) ?? "");
  const body = field("body");
  const material: MaterialInput = {course:field("course").trim(), title:field("title").trim() || (body.trim().split(/\r?\n/)[0] ?? "").slice(0,200), kind:field("kind") as MaterialInput["kind"], body, sourceDate:field("sourceDate")};
  try {
    const result = analyzeMaterial(material);
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = [...bytes].map(byte=>byte.toString(16).padStart(2,"0")).join("");
    const entry = {id,material,created:Date.now()};
    const saved = write("record." + id,JSON.stringify(entry));
    if (!saved) unsaved.add(id);
    records.set(id,entry); analyses.set(id,result);
    form.reset(); required("#form-error").textContent = ""; editor.close(); openRecord(entry);
    say(saved ? "자료를 저장했습니다." : "현재 탭에 자료를 추가했습니다.");
  } catch (error) { required("#form-error").textContent = error instanceof Error ? error.message : "자료를 읽을 수 없습니다."; }
});
window.addEventListener("storage",event=>{
  const key = event.key;
  if (key === null) {
    for (const id of records.keys()) if (!unsaved.has(id)) {
      records.delete(id); analyses.delete(id); readMarks.delete(id); publications.delete(id);
    }
    readMarks.delete(demo.id);
    if (!records.has(current.id)) current = demo;
    if (viewer.open) viewer.close();
    page = 1; render(); return;
  }
  if (!key.startsWith(prefix)) return;
  if (key.startsWith(prefix + "marks.")) readMarks.delete(key.slice((prefix + "marks.").length));
  else if (key.startsWith(prefix + "published.")) {
    const id = key.slice((prefix + "published.").length);
    if (id === event.newValue) publications.add(id); else publications.delete(id);
  }
  else if (key.startsWith(prefix + "record.")) {
    const id = key.slice((prefix + "record.").length);
    if (event.newValue) {
      try {restoreRecord(id,event.newValue);} catch {return;}
    } else {
      records.delete(id); analyses.delete(id); readMarks.delete(id); publications.delete(id);
      if (current.id === id) {
        current = newest()[0] ?? demo; page = 1;
        if (viewer.open) viewer.close();
      }
    }
  } else return;
  render();
});
required("#today").textContent = new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit",weekday:"short"}).format(new Date());
render();
