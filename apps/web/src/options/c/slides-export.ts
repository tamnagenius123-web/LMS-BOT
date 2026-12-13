// Option C 「크롬」 — SK03.7 "Google Slides로 내보내기" for an SK03 deck. The host is a single div where the deck lives;
// this module owns everything inside it. The result is shown as the gateway answered it: the Slides link, every named
// loss (grouped by kind, with the deck elements it touches), and the target readback. A FAILED readback says the
// presentation was made but does not match the plan, lists the mismatches, and never says "내보냈어요".
import type { ReportDeckSpec } from "../../../../../packages/core/src/slide-deck.js";
import { exportSlides, type SlidesExportResult, type SlidesLossView } from "../../live/workspace.js";
import { esc, statusTag } from "./kit.js";

const LOSS: Record<string, string> = {
  "tracking-dropped": "자간(글자 간격)은 Slides에 적용되지 않아요",
  "font-face-unspecified": "글꼴은 Slides 기본 글꼴로 바뀌어요",
  "korean-line-break-differs": "한글 줄바꿈 위치가 달라질 수 있어요",
  "text-clipping-not-enforced": "칸을 넘는 글자가 잘리지 않고 보여요",
  "bullet-marker-as-text": "글머리표가 기호 대신 글자(–)로 들어가요",
};

// The readback's mismatch lines (providers/workspace-slides-export.ts) in Korean, keeping the element id they name.
// Returns HTML; every part taken from the answer is escaped.
function mismatch(m: string): string {
  const t = /^(\S+) (text differs|is missing)$/.exec(m);
  if (t) return `<span class="t-mono">${esc(t[1])}</span> · ${t[2] === "is missing" ? "Slides에 없어요" : "글자가 계획과 달라요"}`;
  return m.startsWith("pages ") ? `페이지 구성이 계획과 달라요 · <span class="t-mono">${esc(m.slice(6))}</span>` : esc(m);
}

function losses(list: SlidesLossView[]): string {
  if (!list.length) return '<p class="t-cap muted set-why">기록된 손실이 없어요.</p>';
  const groups = new Map<string, string[]>();
  for (const l of list) groups.set(l.code, [...(groups.get(l.code) ?? []), l.element]);
  return `<details class="sx-loss"><summary class="t-cap">Slides에서 달라지는 점 ${groups.size}가지 · ${list.length}곳</summary><ul>`
    + [...groups].map(([code, elements]) => `<li><span class="t-cap">${esc(LOSS[code] ?? code)}</span>`
      + ` <span class="t-cap muted">(${elements.length}곳 · <span class="t-mono">${esc(elements.slice(0, 3).join(", "))}${elements.length > 3 ? " …" : ""}</span>)</span></li>`).join("")
    + "</ul></details>";
}

export function mountSlidesExport(host: HTMLElement, o: { deck: ReportDeckSpec | null; fetcher?: typeof fetch }) {
  let state: "idle" | "running" | SlidesExportResult = "idle";
  const id = `sx-${Math.random().toString(36).slice(2, 8)}`;

  function result(): string {
    if (state === "idle") return o.deck ? '<p class="t-cap muted set-why">내 Google Drive에 새 프레젠테이션을 만들어요. 이 발표 자료는 바뀌지 않아요.</p>'
      : '<p class="t-cap muted set-why">내보낼 발표 자료가 아직 없어요.</p>';
    if (state === "running") return `<p class="t-cap set-why" role="status">${statusTag("run", "만드는 중")} Slides에 만들고 다시 읽어 확인하고 있어요.</p>`;
    if (state.status === "failed") return `<p class="t-cap set-why sx-why" role="alert">${statusTag("fail", "실패")} ${esc(state.reason)}</p>`;
    const url = state.url;
    const open = (label: string) => `<a class="btn btn-ghost btn-xs" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
    if (state.readback.result === "FAILED")
      return `<div role="alert"><p class="t-cap set-why sx-why">${statusTag("fail", "확인 실패")} 프레젠테이션은 만들어졌지만, 다시 읽어 보니 계획과 달라요.</p>`
        + `<ul class="sx-mis">${state.readback.mismatches.map(m => `<li class="t-cap">${mismatch(m)}</li>`).join("")}</ul>`
        + `${open("Slides에서 열어 확인하기")}${losses(state.losses)}</div>`;
    return `<div role="status"><p class="t-cap set-why sx-why">${statusTag("ok", "확인됨")} Slides에 만들고 다시 읽어 모든 글자가 그대로인 것을 확인했어요.</p>`
      + `${open("Slides에서 열기")}${losses(state.losses)}</div>`;
  }

  function render() {
    const busy = state === "running";
    host.innerHTML = `<section class="sx" aria-labelledby="${id}-h"><h4 class="t-ui" id="${id}-h">Google Slides</h4>`
      + `<button class="btn btn-xs" type="button" data-sx-go${!o.deck || busy ? " disabled" : ""}${busy ? ' aria-busy="true"' : ""}>`
      + `${state === "idle" || busy ? "Google Slides로 내보내기" : "다시 내보내기"}</button>`
      + `<div class="sx-out" aria-live="polite">${result()}</div></section>`;
  }

  host.addEventListener("click", e => {
    if (!(e.target instanceof Element) || !e.target.closest("[data-sx-go]") || !o.deck || state === "running") return;
    state = "running"; render();
    host.querySelector<HTMLButtonElement>("[data-sx-go]")?.focus();
    void exportSlides(o.deck, o.fetcher).then(r => { state = r; render(); host.querySelector<HTMLButtonElement>("[data-sx-go]")?.focus(); });
  });
  render();
  return { setDeck(deck: ReportDeckSpec | null) { o.deck = deck; if (state !== "running") state = "idle"; render(); } };
}
