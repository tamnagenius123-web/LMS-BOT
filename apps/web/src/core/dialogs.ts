// Shared dialogs every option uses: 자료 추가 (paste a notice or lecture note), 원문 보기 (source with the
// evidence span highlighted at its original offsets), and 자료함 / 자료 읽기 (paged library, dates that need
// review, reading units with read progress after publishing). Markup lives in index.html; options style the
// stable class hooks (.lms-dialog, .lms-field, .lms-btn, mark.lms-mark, .lms-mat__…).
import type { Actions, MaterialInput, MaterialView, SourceRef, ViewModel } from "./types.js";
import { dialogHistory } from "./back.js";
import { mountAssignmentDraft, type SavedAssignmentNote } from "../live/assignment-draft.js";
import { loadStudentInboxBody, type StudentInboxRef } from "../student-inbox.js";
import { parseNoticeClassification } from "../../../../packages/contracts/src/notice-classification.js";
import { classificationLabels } from "../live/classification-labels.js";
import { displayRange, hasReadableText, htmlText, renderHtmlText, unreadableBodyKind } from "./html-text.js";

const UNREADABLE_BODY = { image: "본문이 이미지로만 되어 있어요 · LMS에서 확인해 주세요",
  media: "본문이 영상이나 첨부 미디어로만 되어 있어요 · LMS에서 확인해 주세요", none: "본문이 비어 있어요" } as const;

const PAGE = 20;
export interface Dialogs { openAdd(): void; openMaterial(id: string | null): void; openSource(ref: SourceRef): void; refresh(): void }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function btn(label: string, click: () => void, cls = "lms-link"): HTMLButtonElement {
  const b = el("button", cls, label);
  b.type = "button"; b.addEventListener("click", click);
  return b;
}
function need<T extends Element>(root: ParentNode, sel: string): T {
  const found = root.querySelector<T>(sel);
  if (!found) throw new Error("Missing element " + sel);
  return found;
}

/** DP04.58: where a dialog's opener stood. A live update while the dialog is open (since #1562 a usage re-read after a
 *  paid draft; also a new inbox page or calendar read) can re-render the view and replace the opener with a new element.
 *  Its key is what it opens: its id, or its data-* attributes (data-student-inbox-source, data-src, ...), never its text. */
export interface OpenerPlace { tag: string; id: string; data: [string, string][]; regionId: string; viewId: string }
const dataOf = (el: Element) => el.getAttributeNames().filter(name => name.startsWith("data-")).map(name => [name, el.getAttribute(name) ?? ""] as [string, string]);
const shown = (el: Element) => el.getClientRects().length > 0;
export function openerPlace(el: HTMLElement): OpenerPlace {
  return { tag: el.tagName, id: el.id, data: dataOf(el), regionId: el.parentElement?.closest<HTMLElement>("[id]")?.id ?? "",
    viewId: el.closest<HTMLElement>(".view[id]")?.id ?? "" };
}
/** Where focus goes when a dialog closes and its opener was replaced: the element now standing in its place (the same key,
 *  in its old region, then in its view), else the current view's heading, so focus is never left on <body>. */
export function standIn(doc: Document, place: OpenerPlace): HTMLElement | null {
  const byId = place.id ? doc.getElementById(place.id) : null;
  if (byId && !byId.closest("dialog")) return byId;
  const same = (el: Element): el is HTMLElement => el instanceof HTMLElement && el.tagName === place.tag && !el.closest("dialog")
    && dataOf(el).length === place.data.length && place.data.every(([name, value]) => el.getAttribute(name) === value);
  const region = place.regionId ? doc.getElementById(place.regionId) : null, view = place.viewId ? doc.getElementById(place.viewId) : null;
  if (place.data.length) for (const root of [region, view]) {
    const found = root ? [...root.querySelectorAll(place.tag)].filter(same) : [];
    const pick = found.find(shown) ?? found[0];
    if (pick) return pick;
  }
  const root = view?.isConnected && shown(view) ? view : [...doc.querySelectorAll<HTMLElement>(".view")].find(shown);
  const heading = root?.querySelector<HTMLElement>("h1, h2, h3, [role=heading]");
  if (heading && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  return heading ?? null;
}

export function createDialogs(doc: Document, getModel: () => ViewModel, getActions: () => Actions, fetcher: typeof fetch = fetch,
  openSavedNote?: (ref: SavedAssignmentNote) => void,
  continuity?: (epoch: number) => "same" | "held" | "changed"): Dialogs {
  const add = need<HTMLDialogElement>(doc, "#lms-add-dialog"), form = need<HTMLFormElement>(add, "form");
  const source = need<HTMLDialogElement>(doc, "#lms-source-dialog");
  const material = need<HTMLDialogElement>(doc, "#lms-material-dialog"), matBody = need<HTMLElement>(material, ".lms-dialog__body");
  const matTitle = need<HTMLElement>(material, ".lms-dialog__title");
  let openId: string | null = null, page = 1, returnFocus: HTMLElement | null = null;
  let bodyRead: { controller: AbortController; sourceId: string; ref: StudentInboxRef } | null = null;
  let closeDraft: (() => void) | undefined, origin: HTMLElement | null = null;
  const cancelBody = () => { closeDraft?.(); closeDraft = undefined; origin?.remove(); origin = null; bodyRead?.controller.abort(); bodyRead = null; };
  /** The body on screen: 'current' while the read it came from still lists it; 'held' (U110) after a hide, until the
   *  live source confirms the same account and the re-read lists the same revision again (then it is re-keyed to the new
   *  read); 'gone' otherwise. */
  const bodyState = (): "current" | "held" | "gone" => {
    if (!bodyRead) return "gone";
    const model = getModel(), current = model.sources[bodyRead.sourceId]?.readRef, ref = bodyRead.ref;
    const same = !!current && current.courseKey === ref.courseKey && current.artifactId === ref.artifactId && current.revisionId === ref.revisionId;
    if (current?.epoch === ref.epoch) return same ? "current" : "gone";
    const since = continuity?.(ref.epoch) ?? "changed";
    if (since !== "same") return since === "held" ? "held" : "gone";
    if (!current) return model.availability.inbox?.state === "ok" ? "gone" : "held";
    if (!same) return "gone";
    bodyRead.ref = current;
    return "current";
  };
  const currentBody = () => bodyState() !== "gone";
  // U110: while held, everything but the heading is hidden and inert, and one status line (made on first use) says why
  let held: HTMLElement | null = null, heldFocus: HTMLElement | null = null;
  function mask(on: boolean) {
    if (!on && !held) return;
    if (!held) {
      held = doc.createElement("p");
      held.className = "lms-source__note"; held.dataset.sourceHeld = ""; held.setAttribute("role", "status"); held.tabIndex = -1;
      held.hidden = true;
      source.querySelector(".lms-dialog__head")?.after(held);
    }
    if (on) held.textContent = doc.defaultView?.navigator.onLine === false
      ? "오프라인이에요 · 다시 연결되면 새로 읽어요" : "같은 계정인지 확인하고 있어요 · 확인되면 원문을 다시 보여 줘요";
    if (on === source.hasAttribute("data-held")) return;
    const content = [...source.children].filter(child => child !== held && !child.classList.contains("lms-dialog__head")) as HTMLElement[];
    if (on) {
      const active = doc.activeElement;
      heldFocus = active instanceof HTMLElement && content.some(child => child.contains(active)) ? active : null;
      source.setAttribute("data-held", "");
      for (const child of content) child.inert = true;
      held.hidden = false;
      if (heldFocus) held.focus();
    } else {
      source.removeAttribute("data-held");
      for (const child of content) child.inert = false;
      held.hidden = true;
      if (heldFocus?.isConnected && source.open) heldFocus.focus();
      heldFocus = null;
    }
  }
  source.addEventListener("close", cancelBody);
  source.addEventListener("close", () => mask(false));

  // DP04.17: each dialog takes a history entry while an option takes part (core/back.ts): Back closes it
  const entries = new Map([add, source, material].map(d => [d, dialogHistory(d)] as const));
  let returnPlace: OpenerPlace | null = null;
  const show = (d: HTMLDialogElement) => {
    returnFocus = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    returnPlace = returnFocus && returnFocus !== doc.body ? openerPlace(returnFocus) : null;
    if (!d.open) { d.showModal(); entries.get(d)?.opened(); }
  };
  for (const d of [add, source, material]) {
    d.addEventListener("close", () => {
      const target = returnFocus?.isConnected ? returnFocus : returnPlace && standIn(doc, returnPlace);
      target?.focus({ preventScroll: true });
    });
    d.addEventListener("click", e => { if (e.target === d) d.close(); });
  }
  for (const closer of doc.querySelectorAll<HTMLElement>("[data-lms-close]")) closer.addEventListener("click", () => closer.closest("dialog")?.close());

  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = new FormData(form), field = (key: string) => String(values.get(key) ?? "");
    const input: MaterialInput = { course: field("course"), title: field("title"), kind: field("kind") as MaterialInput["kind"], body: field("body"), sourceDate: field("sourceDate") };
    const error = need<HTMLElement>(form, ".lms-form__error");
    try {
      const { id } = getActions().materials.add(input);
      form.reset(); error.textContent = ""; add.close();
      openMaterial(id);
    } catch (e) { error.textContent = e instanceof Error ? e.message : "자료를 읽을 수 없습니다."; }
  });

  function openSource(ref: SourceRef) {
    cancelBody();
    const meta = need<HTMLElement>(source, ".lms-source__meta"), text = need<HTMLElement>(source, ".lms-source__text"), note = need<HTMLElement>(source, ".lms-source__note");
    let body = "", start: number | undefined, end: number | undefined, label = "", why = "";
    function highlight(original: string, from: number, to: number) {
      const mark = el("mark", "lms-mark", original.slice(from, to));
      text.replaceChildren(doc.createTextNode(original.slice(0, from)), mark, doc.createTextNode(original.slice(to)));
      return mark;
    }
    if ("sourceId" in ref) {
      const s = getModel().sources[ref.sourceId];
      if (!s) return;
      if (s.readRef) {
        const request = { controller: new AbortController(), sourceId: ref.sourceId, ref: s.readRef };
        const classification = ref.inboxEvidence ? getModel().inbox.find(item => item.sourceId === ref.sourceId)?.classification : null;
        bodyRead = request;
        meta.textContent = s.title + " · " + s.label;
        text.textContent = "저장된 본문을 확인하고 있어요.";
        note.textContent = "본문을 읽기 전에는 휴강·마감을 판정하지 않아요."; note.hidden = false;
        show(source);
        void loadStudentInboxBody(s.readRef, request.controller.signal, fetcher).then(read => {
          if (bodyRead !== request || request.controller.signal.aborted || !source.open || !currentBody()) return;
          if (read.kind === "ready") {
            meta.textContent = read.title + " · " + s.label;
            // U56: a notice of attachments only is not shown blank, and a body without text offers no draft.
            // U59: the stored body may be HTML; the student reads its text projection. A body of markup alone is empty.
            // U108: a body whose only text is generated (an image's [그림: alt]) is still a body of markup alone.
            const view = htmlText(read.body), empty = !view.text.trim() || !hasReadableText(read.body), files = read.attachmentCount;
            if (!empty) renderHtmlText(doc, text, view);
            // U91: an image or embed alone is not an empty notice; it is read in the LMS (link below).
            else text.textContent = files ? `본문 없이 첨부파일 ${files}개` : UNREADABLE_BODY[unreadableBodyKind(read.body) ?? "none"];
            const lines = [files && !empty ? `첨부파일 ${files}개` : "",
              empty && s.kind === "assignment" ? "본문이 없는 과제라 초안을 만들 수 없어요 · LMS에서 과제 원문과 첨부파일을 확인해 주세요" : ""]
              .filter(Boolean);
            if (lines.length || read.sourceUrl) {
              origin = el("p", "lms-source__origin", lines.join(" · "));
              if (read.sourceUrl) {
                const link = el("a", "lms-link", "LMS에서 원문 열기 ↗");
                link.href = read.sourceUrl; link.target = "_blank"; link.rel = "noopener noreferrer";
                origin.append(lines.length ? " · " : "", link);
              }
              text.after(origin);
            }
            if (s.kind === "assignment" && openSavedNote && !empty) {
              closeDraft = mountAssignmentDraft(source, request.ref, read.body,
                () => bodyRead === request && source.open && currentBody(), pin => {
                  entries.get(source)?.close(() => openSavedNote(pin));
                }, fetcher);
            }
            note.textContent = "저장된 원문이에요.";
            if (ref.inboxEvidence) {
              const checked = parseNoticeClassification(classification, read.body);
              const label = checked && classificationLabels(checked).find(item => item.key === ref.inboxEvidence);
              if (label) {
                note.textContent = label.label + " · 강조한 구간이 원문 근거예요.";
                // The span was judged on the stored body; it marks the same words in the projection.
                renderHtmlText(doc, text, view, displayRange(view, label.evidence.start, label.evidence.end))
                  ?.scrollIntoView({ block: "nearest" });
              } else {
                note.textContent = "분류 근거가 현재 원문과 일치하지 않아요. 목록을 다시 확인해 주세요.";
              }
            }
          } else text.textContent = read.kind === "unauthorized" ? "학생 계정 연결과 조회 권한을 다시 확인해 주세요."
            : read.kind === "changed" ? "수집이나 과목 연결이 바뀌었어요. 목록을 다시 확인해 주세요."
            : "본문을 읽지 못했어요. 잠시 후 다시 열어 주세요.";
        });
        return;
      }
      const span = ref.span ?? s.highlight;
      body = s.body; start = span?.start; end = span?.end; label = s.title + " · " + s.label; why = s.note ?? "";
    } else {
      const m = getModel().materials.find(x => x.id === ref.materialId);
      if (!m) return;
      body = m.material.body; start = ref.start; end = ref.end; label = m.material.course + " · " + m.material.title;
    }
    text.replaceChildren();
    let mark: HTMLElement | null = null;
    if (start !== undefined && end !== undefined) {
      mark = highlight(body, start, end);
    } else text.textContent = body;
    meta.textContent = label; note.textContent = why; note.hidden = !why;
    show(source);
    mark?.scrollIntoView({ block: "nearest" });
  }

  function progress(m: MaterialView): HTMLElement {
    const line = el("div", "lms-mat__progress"), bar = el("progress");
    bar.max = m.analysis.units.length || 1;
    const tally = m.analysis.units.filter(u => m.read.includes(u.id)).length;
    bar.value = tally; bar.setAttribute("aria-label", "읽음 진도");
    line.append(bar, el("span", "", `${tally} / ${m.analysis.units.length} 문단 읽음`));
    return line;
  }
  function pager(count: number, host: HTMLElement) {
    if (count <= PAGE) return;
    const line = el("div", "lms-pager");
    const prev = btn("← 이전", () => { page--; render(); }), next = btn("다음 →", () => { page++; render(); });
    prev.disabled = page === 1; next.disabled = page * PAGE >= count;
    line.append(prev, el("span", "lms-pager__n", `${page} / ${Math.ceil(count / PAGE)}`), next);
    host.append(line);
  }
  function library() {
    const items = getModel().materials;
    matTitle.textContent = "자료함";
    const head = el("div", "lms-mat__head");
    head.append(el("p", "lms-dialog__note", "이 브라우저에 저장한 공지와 강의노트예요. 데모 데이터와 섞이지 않아요."),
      btn("＋ 자료 추가", () => { entries.get(material)?.close(openAdd); }, "lms-btn lms-btn--primary"));
    const list = el("div", "lms-mat__list");
    if (!items.length) list.append(el("p", "lms-empty", "저장한 자료가 없습니다. ‘자료 추가’에서 첫 공지나 강의노트를 붙여넣으세요."));
    for (const m of items.slice((page - 1) * PAGE, page * PAGE)) {
      const row = el("article", "lms-mat__item"), block = el("div");
      block.append(btn(m.material.title, () => openMaterial(m.id), "lms-mat__title"),
        el("small", "", `${m.material.course} · ${m.material.kind === "notice" ? "공지" : "강의노트·전사"} · ${m.published ? "복습본 게시됨" : "복습 초안"} · 날짜 ${m.analysis.dates.length}`));
      row.append(block, btn("삭제", () => getActions().materials.remove(m.id), "lms-btn lms-btn--ghost lms-mat__delete"));
      list.append(row);
    }
    matBody.replaceChildren(head, list);
    pager(items.length, matBody);
  }
  function reader(m: MaterialView) {
    matTitle.textContent = m.material.title;
    const meta = el("p", "lms-dialog__note", `직접 추가한 자료 · ${m.material.course} · ${m.material.kind === "notice" ? "공지" : "강의노트·전사"}${m.material.sourceDate ? " · " + m.material.sourceDate : ""}`);
    const back = btn("← 자료함", () => { openId = null; page = 1; render(); }, "lms-link");
    const dates = el("section", "lms-mat__dates");
    dates.append(el("h3", "", `일정 ${m.analysis.dates.length}건`));
    if (!m.analysis.dates.length) dates.append(el("p", "lms-empty", "이 원문에서 날짜 표현을 찾지 못했습니다."));
    const start = (page - 1) * PAGE;
    for (const d of m.analysis.dates.slice(start, start + PAGE)) {
      const row = el("article", "lms-mat__date"), top = el("div", "lms-mat__date-top");
      const range = d.date ? d.date + (d.endDate ? " ~ " + d.endDate : "") : "날짜 미정";
      top.append(el("strong", "lms-num", range + (d.time ? " " + d.time : "")));
      if (d.needsReview) top.append(el("span", "lms-badge lms-badge--review", "확인 필요"));
      const unit = m.analysis.units.find(u => u.start <= d.start && u.end >= d.end);
      row.append(top, el("p", "lms-mat__text", unit?.text ?? d.text));
      if (d.reason) row.append(el("p", "lms-dialog__note", d.reason));
      row.append(btn("날짜 근거 보기 ↗", () => openSource({ materialId: m.id, start: d.start, end: d.end })));
      dates.append(row);
    }
    const study = el("section", "lms-mat__units");
    study.append(el("h3", "", "원문 복습"));
    if (m.published) study.append(progress(m));
    else {
      const bar = el("div", "lms-mat__publish");
      bar.append(el("p", "lms-dialog__note", "복습 초안 · 원문을 확인한 뒤 개인 자료함에 게시하면 읽음 진도를 기록할 수 있습니다."),
        btn("이 버전 게시", () => getActions().materials.publish(m.id), "lms-btn"));
      study.append(bar);
    }
    m.analysis.units.slice(start, start + PAGE).forEach((u, i) => {
      const row = el("article", "lms-mat__unit"), top = el("div", "lms-mat__unit-top"), n = start + i + 1;
      top.append(el("span", "lms-num", "문단 " + String(n).padStart(2, "0")));
      if (m.published) {
        const label = el("label", "lms-read"), check = el("input");
        check.type = "checkbox"; check.checked = m.read.includes(u.id); check.setAttribute("aria-label", `문단 ${n} 읽음`);
        check.addEventListener("change", () => {
          getActions().materials.setRead(m.id, u.id, check.checked);
          announce(`문단 ${n}` + (check.checked ? " 읽음" : " 읽음 취소"));
        });
        label.append(check, "읽음"); top.append(label);
      }
      row.append(top, el("p", "lms-mat__text", u.text), btn("원문 위치 ↗", () => openSource({ materialId: m.id, start: u.start, end: u.end })));
      study.append(row);
    });
    matBody.replaceChildren(back, meta, dates, study);
    pager(Math.max(m.analysis.units.length, m.analysis.dates.length), matBody);
  }
  function announce(message: string) { const a = doc.querySelector("#lms-announce"); if (a) a.textContent = message; }
  function render() {
    const m = openId ? getModel().materials.find(x => x.id === openId) : undefined;
    if (openId && !m) openId = null;
    if (m) reader(m); else library();
  }
  function openMaterial(id: string | null) { openId = id; page = 1; render(); show(material); }
  function openAdd() { show(add); form.querySelector<HTMLInputElement>("input")?.focus(); }
  // DP04.39: a successful sign-in is an account change (lms-account-changed, live/account-signal.ts): the original of
  // the earlier account does not stay on screen, even when the sign-in started from inside this dialog.
  doc.addEventListener?.("lms-account-changed", () => {
    if (!source.open) return;
    cancelBody();
    for (const field of [".lms-source__meta", ".lms-source__text", ".lms-source__note"]) need<HTMLElement>(source, field).textContent = "";
    source.close();
  });
  return {
    openAdd, openMaterial, openSource,
    refresh() {
      // DP04.39: while the student signs in from this dialog (the connect gate is mounted inside it), a read that finds
      // the session ended does not close it: a cancelled or refused sign-in leaves the dialog and their work as they were.
      const signingIn = source.open && !!source.querySelector("#lms-onboarding:not([hidden])");
      const state = bodyRead && !signingIn ? bodyState() : null;
      if (state === "gone") {
        cancelBody();
        for (const field of [".lms-source__meta", ".lms-source__text", ".lms-source__note"]) need<HTMLElement>(source, field).textContent = "";
        if (source.open) source.close();
      } else if (state) mask(state === "held");
      if (!material.open) return;
      const focused = doc.activeElement?.getAttribute("aria-label");
      render();
      if (focused) material.querySelector<HTMLElement>(`[aria-label="${CSS.escape(focused)}"]`)?.focus();
    },
  };
}
