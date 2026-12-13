import { expiredBlock, SESSION_EXPIRED } from "./session-expired.js";
import type { LiveSource, ViewModel } from "../core/types.js";

export function studyPageLink(vm: ViewModel): string {
  return vm.source === "live" && vm.availability.study.state !== "unavailable"
    ? '<a href="#notes/study">복습 노트 보기</a>' : "";
}

/** The same source-backed study page is available in every live notes layout. */
export function renderStudentDrafts(host: HTMLElement, source: LiveSource, announce: (value: string) => void, available: boolean) {
  const doc = host.ownerDocument, page = available ? source.snapshot().studyDrafts : undefined;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string) => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const box = el("article", ""); box.className = "lms-study-drafts";
  box.append(el("h1", "복습 노트"));
  host.replaceChildren(box);
  if (!page) {
    box.append(el("p", "지금은 복습 노트 초안을 확인할 수 없어요."));
  } else if (!page.drafts.length) {
    box.append(el("p", page.cursor ? "이 페이지에는 초안이 없어요." : "이 페이지에 표시할 복습 노트 초안이 없어요."));
  }
  for (const row of page?.drafts ?? []) {
    const card = el("section", "");
    card.append(el("h2", row.title), el("p", row.courseKey + " · " + row.weekKey),
      el("p", row.overview), el("small", "초안 " + row.draft.revisionId));
    for (const unit of row.units) {
      const section = el("section", "");
      section.append(el("h3", unit.header), el("p", unit.summary));
      for (const point of unit.checkpoints) section.append(el("p", point.text));
      for (const quiz of unit.selfTest) {
        const detail = el("details", ""); detail.append(el("summary", quiz.question), el("p", quiz.answer)); section.append(detail);
      }
      card.append(section);
    }
    if (row.publication) card.append(el("p", "확정됨 · 이 초안의 복습 노트를 저장했어요."));
    else if (row.state === "failed" || row.violations.length) {
      card.append(el("p", "검토가 필요한 초안이에요."), ...row.violations.map(text => el("p", text)));
    } else {
      const button = el("button", "길게 눌러 확정"); button.type = "button";
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => { clearTimeout(timer); timer = undefined; };
      const start = (event: Event) => {
        event.preventDefault();
        if (timer !== undefined || button.disabled) return;
        timer = setTimeout(async () => {
          timer = undefined;
          if (!button.isConnected || doc.hidden || !source.confirmStudy) return;
          button.disabled = true;
          const ok = await source.confirmStudy(row.draft);
          button.disabled = false;
          card.querySelector(":scope > .lms-expired")?.remove();
          if (ok === "session_expired") { card.append(expiredBlock(doc)); announce(SESSION_EXPIRED.headline); return; }
          announce(ok ? "복습 노트를 확정했어요." : "확정 상태를 확인하지 못했어요. 현재 초안을 다시 확인해 주세요.");
        }, 900);
      };
      button.addEventListener("pointerdown", event => { if (event.button === 0) start(event); });
      for (const name of ["pointerup", "pointercancel", "pointerleave", "blur"]) button.addEventListener(name, stop);
      button.addEventListener("keydown", event => { if (!event.repeat && (event.key === " " || event.key === "Enter")) start(event); });
      button.addEventListener("keyup", stop);
      card.append(button);
    }
    box.append(card);
  }
  const first = el("button", "목록 처음부터 다시 읽기"); first.type = "button";
  first.onclick = () => { void source.pageStudy?.(); }; box.append(first);
  if (page?.cursor) {
    const more = el("button", "다음 초안 보기"); more.type = "button";
    more.onclick = () => { void source.pageStudy?.(page.cursor!); }; box.append(more);
  }
}
