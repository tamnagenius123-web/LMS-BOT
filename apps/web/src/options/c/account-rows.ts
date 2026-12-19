// Option C 「크롬」 · the account panel's 내 시간표 rows. Core's student-live.ts draws them (one <li data-course> per
// timetable course, its 수집된 공지 key at the end); c only dresses them, on 오늘 and 설정 alike: each row carries core's
// word for its course as a c tag, the rows that need the student (로그인 확인 필요, 수집 실패) come first and collected rows
// compress (kit ORDER: need, fail, run, wait, ok). A word every row shares is said once above the list, not on each row.
import type { ViewModel } from "../../core/types.js";
import type { AppC } from "./app.js";
import { cState, ORDER, statusTag, type CState } from "./kit.js";
import { courseWord } from "./shell.js";

export interface RowWord { state: CState; word: string }
export interface RowPlan {
  /** The listed ids in the order the rows show; a course the model does not know keeps its place after the known ones. */
  order: string[];
  words: Map<string, RowWord>;
  /** Every listed row says the same word: said once above the list instead (two rows or more). */
  shared: RowWord | null;
}

export function courseRowPlan(vm: ViewModel, ids: readonly string[]): RowPlan {
  const words = new Map<string, RowWord>();
  for (const id of ids) {
    const c = vm.courses.find(x => x.id === id);
    if (c) words.set(id, { state: cState(c), word: courseWord(vm, c) });
  }
  const rank = (id: string) => { const w = words.get(id); return w ? ORDER[w.state] : 5; };
  const order = ids.map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map(x => x.id);
  const all = [...words.values()], first = all[0];
  const shared = ids.length > 1 && first && all.length === ids.length && all.every(w => w.state === first.state && w.word === first.word) ? first : null;
  return { order, words, shared };
}

const node = (html: string) => { const t = document.createElement("template"); t.innerHTML = html; return t.content.firstElementChild as HTMLElement; };

/** Dresses the rows whenever core redraws the list (a read, a retry, an account change) or the model's words change. */
export function mountAccountRows(app: AppC): void {
  let host: HTMLElement | null = null;
  const done = new WeakMap<HTMLElement, string>();
  const watch = new MutationObserver(() => paint());
  function paint() {
    const list = document.getElementById("live-course-list");
    if (list !== host) { watch.disconnect(); host = list; if (list) watch.observe(list, { childList: true }); }
    const ul = list?.querySelector<HTMLElement>(":scope > ul");
    if (!list || !ul) return;
    const rows = [...ul.querySelectorAll<HTMLLIElement>(":scope > li[data-course]")];
    const plan = courseRowPlan(app.m(), rows.map(r => r.dataset.course ?? ""));
    const sig = JSON.stringify([plan.order, [...plan.words], plan.shared]);
    if (done.get(ul) === sig) return;
    done.set(ul, sig);
    watch.disconnect(); // c's own edits never call this back
    list.querySelector(":scope > .c-rows-cap")?.remove();
    if (plan.shared) {
      const cap = node(`<p class="c-rows-cap"><span>${rows.length}과목 모두</span>${statusTag(plan.shared.state, plan.shared.word)}</p>`);
      ul.before(cap);
    }
    const byId = new Map(rows.map(r => [r.dataset.course ?? "", r]));
    for (const r of rows) {
      const w = plan.words.get(r.dataset.course ?? "");
      if (w) r.dataset.state = w.state; else delete r.dataset.state;
      r.querySelector(":scope > .c-row-tag")?.remove();
      if (w && !plan.shared) {
        const tag = node(statusTag(w.state, w.word)); tag.classList.add("c-row-tag");
        r.insertBefore(tag, r.querySelector(":scope > button"));
      }
    }
    // the rows move only when the order changed; the key the student is on keeps its focus
    if (plan.order.some((id, i) => rows[i] !== byId.get(id))) {
      const active = document.activeElement instanceof HTMLElement && ul.contains(document.activeElement) ? document.activeElement : null;
      for (const id of plan.order) { const r = byId.get(id); if (r) ul.append(r); }
      active?.focus({ preventScroll: true });
    }
    watch.observe(list, { childList: true });
  }
  const off = app.ctx.subscribe((_m, c) => { if (!(c.scopes.length && c.scopes.every(s => s === "clock"))) paint(); });
  app.life.add(() => { off(); watch.disconnect(); });
  paint();
}
