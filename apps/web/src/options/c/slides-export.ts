// Option C 「크롬」 — SK03.7 "Google Slides로 내보내기" for an SK03 deck. The host is a single div where the deck lives;
// this module owns everything inside it. The result is shown as the gateway answered it: the Slides link, every named
// loss (grouped by kind, with the deck elements it touches), and the target readback. A FAILED readback says the
// presentation was made but does not match the plan, lists the mismatches, and never says "내보냈어요".
// U102: each export intent has an attempt key, kept in sessionStorage under the deck's hash until a definite answer, so a
// lost answer (or a reload) never makes a second presentation: 다시 확인 sends the same key; only 새로 내보내기, which says
// it may make a second copy, mints a new one. Only the key and the deck hash are stored, never the deck.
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

const ATTEMPT = "lms.c.slides-attempt:";
async function deckId(deck: ReportDeckSpec): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(deck)));
  return [...new Uint8Array(digest)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}
const stored = (deck: string): string | null => { try { return sessionStorage.getItem(ATTEMPT + deck); } catch { return null; } };
const keep = (deck: string, key: string | null) => {
  try { if (key) sessionStorage.setItem(ATTEMPT + deck, key); else sessionStorage.removeItem(ATTEMPT + deck); } catch { /* per-tab only */ }
};

const RUNNING = "Slides에 만들고 다시 읽어 확인하고 있어요.", PASSED = "Slides에 만들고 다시 읽어 모든 글자가 그대로인 것을 확인했어요.";
const MISMATCH = "프레젠테이션은 만들어졌지만, 다시 읽어 보니 계획과 달라요.";
const unknownSentence = (url: string | null | undefined) => url
  ? "Slides에 만들다가 멈췄어요. 만들어진 프레젠테이션을 열어 확인해 주세요."
  : "Slides 결과를 확인하지 못했어요. 이미 만들어졌을 수 있으니 Google Drive에서 먼저 확인해 주세요.";

export function mountSlidesExport(host: HTMLElement, o: { deck: ReportDeckSpec | null; fetcher?: typeof fetch }) {
  let state: "idle" | "running" | SlidesExportResult = "idle";
  const id = `sx-${Math.random().toString(36).slice(2, 8)}`;
  // U104 (WCAG 4.1.3, ARIA22): the section and its one live region are made once, before any answer; render() repaints
  // only the view inside, and the region is set once per answer (U102's unknown state included).
  host.innerHTML = `<section class="sx" aria-labelledby="${id}-h"><div class="sx-view"></div>`
    + '<p class="lms-sr" role="status" aria-live="polite" aria-atomic="true"></p></section>';
  const view = host.querySelector<HTMLElement>(".sx-view")!, live = host.querySelector<HTMLElement>('[role="status"]')!;
  let said = "";
  /** What the region says for the current state; idle says nothing. */
  function sentence(): string {
    if (state === "idle") return "";
    if (state === "running") return "Google Slides · " + RUNNING;
    if (state.status === "failed") return "Google Slides · " + state.reason;
    if (state.status === "unknown") return "Google Slides · " + unknownSentence(state.url);
    return "Google Slides · " + (state.readback.result === "FAILED" ? MISMATCH : PASSED);
  }

  function result(): string {
    if (state === "idle") return o.deck ? '<p class="t-cap muted set-why">내 Google Drive에 새 프레젠테이션을 만들어요. 이 발표 자료는 바뀌지 않아요.</p>'
      : '<p class="t-cap muted set-why">내보낼 발표 자료가 아직 없어요.</p>';
    if (state === "running") return `<p class="t-cap set-why">${statusTag("run", "만드는 중")} ${RUNNING}</p>`;
    if (state.status === "failed") return `<p class="t-cap set-why sx-why">${statusTag("fail", "실패")} ${esc(state.reason)}</p>`;
    if (state.status === "unknown") return `<div><p class="t-cap set-why sx-why">${statusTag("need", "확인 못 함")} ${unknownSentence(state.url)}</p>`
      + (state.url ? `<a class="btn btn-ghost btn-xs" href="${esc(state.url)}" target="_blank" rel="noopener noreferrer">만들다 만 Slides 열기</a>` : "")
      + `<button class="btn btn-xs" type="button" data-sx-check>다시 확인</button>`
      + `<p class="t-cap muted set-why">다시 확인은 같은 내보내기의 결과만 물어봐요. 새로 내보내면 Slides 사본이 하나 더 생길 수 있어요.</p>`
      + `<button class="btn btn-ghost btn-xs" type="button" data-sx-new>새로 내보내기</button></div>`;
    const url = state.url;
    const open = (label: string) => `<a class="btn btn-ghost btn-xs" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
    if (state.readback.result === "FAILED")
      return `<div><p class="t-cap set-why sx-why">${statusTag("fail", "확인 실패")} ${MISMATCH}</p>`
        + `<ul class="sx-mis">${state.readback.mismatches.map(m => `<li class="t-cap">${mismatch(m)}</li>`).join("")}</ul>`
        + `${open("Slides에서 열어 확인하기")}${losses(state.losses)}</div>`;
    return `<div><p class="t-cap set-why sx-why">${statusTag("ok", "확인됨")} ${PASSED}</p>`
      + `${open("Slides에서 열기")}${losses(state.losses)}</div>`;
  }

  function render() {
    const busy = state === "running", unknown = typeof state === "object" && state.status === "unknown";
    // while an attempt's outcome is unknown the only ways on are 다시 확인 (same attempt) or 새로 내보내기 (said to copy)
    view.innerHTML = `<h4 class="t-ui" id="${id}-h">Google Slides</h4>`
      + (unknown ? "" : `<button class="btn btn-xs" type="button" data-sx-go${!o.deck || busy ? " disabled" : ""}${busy ? ' aria-busy="true"' : ""}>`
        + `${state === "idle" || busy ? "Google Slides로 내보내기" : "다시 내보내기"}</button>`)
      + `<div class="sx-out">${result()}</div>`;
    const next = sentence();
    if (next !== said) { said = next; if (next) live.textContent = next; }
  }

  /** `fresh`: a new export intent (a new key); otherwise the deck's pending attempt is reused when there is one. */
  async function run(fresh: boolean) {
    const deck = o.deck;
    if (!deck || state === "running") return;
    state = "running"; render();
    host.querySelector<HTMLButtonElement>("[data-sx-go]")?.focus();
    const hash = await deckId(deck);
    const key = (!fresh && stored(hash)) || "slides-" + crypto.randomUUID();
    keep(hash, key);
    const r = await exportSlides(deck, key, o.fetcher);
    if (r.status !== "unknown") keep(hash, null);
    state = r; render();
    host.querySelector<HTMLButtonElement>(r.status === "unknown" ? "[data-sx-check]" : "[data-sx-go]")?.focus();
  }

  host.addEventListener("click", e => {
    if (!(e.target instanceof Element)) return;
    // after a definite answer, 다시 내보내기 is a new intent; the first press reuses a pending attempt (a reload after a
    // lost answer); 다시 확인 asks about the same attempt
    if (e.target.closest("[data-sx-go]")) void run(state !== "idle");
    else if (e.target.closest("[data-sx-check]")) void run(false);
    else if (e.target.closest("[data-sx-new]")) void run(true);
  });
  render();
  return { setDeck(deck: ReportDeckSpec | null) { o.deck = deck; if (state !== "running") state = "idle"; render(); } };
}
