// Option host + the A·B·C·D chooser. The chooser sits in the same place over every option (fixed, bottom
// right, lifted by --lms-switcher-lift where an option has a bottom tab bar), is keyboard accessible (radio
// group with arrow keys, Esc closes), and switching runs unmount → CSS swap → mount without a reload.
// DP04.5: in live mode on a phone the closed chip shrinks to its option letter (base.css .lms-switcher--live); the rest of
// its words stay in the button, visually hidden, so its accessible name and its place in the Tab order are unchanged.
import type { AppContext, DataSource, OptionId, OptionUI, ReviewState } from "./types.js";

const REVIEW_LABEL: Record<ReviewState, string> = { live: "기본", auth: "인증 대기", empty: "오늘 끝", loading: "불러오는 중", error: "수집 실패" };

export interface Switcher { readonly current: OptionId; switchTo(id: OptionId): void; refresh(): void }

/** The normal URL contacts only its own origin (the student page never tells a third party it was opened): web fonts and
 *  stylesheets hosted elsewhere are dropped from an option's CSS, so each option's own fallback stack draws the text.
 *  Inlined (data:) fonts and every other rule stay. Preview keeps the remote fonts. */
export function withoutRemoteFonts(css: string): string {
  const remote = /url\(\s*['"]?(?:[a-z][a-z0-9+.-]*:)?\/\//i;
  return css
    .replace(/@font-face\s*\{[^}]*\}/g, rule => remote.test(rule) ? "" : rule)
    .replace(/@import\s+(?:url\(\s*)?['"]?(?:[a-z][a-z0-9+.-]*:)?\/\/[^;]*;/gi, "");
}

/** `source`: live hides the review-state select (the normal URL has no synthetic stories) and says the data is real.
 *  `beforeSwap`: runs after the old option unmounts and before #app is replaced (core parks the account panel). */
export function createSwitcher(doc: Document, options: OptionUI[], ctx: AppContext, initial: OptionId,
  opts: { source?: DataSource; beforeSwap?: () => void } = {}): Switcher {
  const live = opts.source === "live";
  const host: HTMLElement | null = doc.querySelector<HTMLElement>("#app");
  if (!host) throw new Error("Missing #app");
  const first: HTMLElement = host;
  const style = doc.createElement("style");
  style.id = "lms-option-css";
  doc.head.append(style);
  let current: OptionUI | null = null;

  function mount(id: OptionId) {
    const next = options.find(o => o.id === id) ?? options[0]!;
    if (current) { try { current.unmount(); } catch (e) { console.error(e); } }
    opts.beforeSwap?.();
    const fresh = doc.createElement("div");
    fresh.id = "app"; fresh.className = "lms-app";
    (doc.querySelector("#app") ?? first).replaceWith(fresh);
    style.dataset.option = next.id; style.textContent = live ? withoutRemoteFonts(next.css) : next.css;
    doc.documentElement.dataset.option = next.id;
    // An option with its own 연결 entry hides main's floating button; any other option keeps it.
    if (next.connectionsEntry) doc.documentElement.dataset.connections = "docked";
    else delete doc.documentElement.dataset.connections;
    current = next;
    next.mount(fresh, ctx);
    paint();
  }

  // ---------- chooser UI ----------
  const wrap = doc.createElement("div");
  wrap.className = live ? "lms-switcher lms-switcher--live" : "lms-switcher"; wrap.setAttribute("role", "region"); wrap.setAttribute("aria-label", "화면 옵션 고르기");
  wrap.innerHTML = `<div class="lms-switcher__panel" id="lms-switcher-panel" hidden>
      <p class="lms-switcher__label" id="lms-switcher-label">화면 옵션 · 소유자 선택 전</p>
      <div class="lms-switcher__options" role="radiogroup" aria-labelledby="lms-switcher-label"></div>
      <label class="lms-switcher__row"><input type="checkbox" data-lms-motion> 모션 줄이기</label>
      <label class="lms-switcher__row"${live ? " hidden" : ""}>검토 상태 <select data-lms-review>${(Object.keys(REVIEW_LABEL) as ReviewState[]).map(s => `<option value="${s}">${REVIEW_LABEL[s]}</option>`).join("")}</select></label>
      <p class="lms-switcher__note">${live ? "실제 학생 데이터 · 없는 정보는 ‘아직 연결 전’으로 보여요" : "데모 데이터 · 합성 · 실제 계정과 연결되지 않아요"}</p>
    </div>
    <button type="button" class="lms-switcher__toggle" aria-expanded="false" aria-controls="lms-switcher-panel"><span class="lms-switcher__kicker">옵션 </span><b><span class="lms-switcher__id"></span><span class="lms-switcher__name"></span></b></button>`;
  doc.body.append(wrap);
  const toggle = wrap.querySelector<HTMLButtonElement>(".lms-switcher__toggle")!;
  const panel = wrap.querySelector<HTMLElement>(".lms-switcher__panel")!;
  const group = wrap.querySelector<HTMLElement>("[role=radiogroup]")!;
  const motion = wrap.querySelector<HTMLInputElement>("[data-lms-motion]")!;
  const review = wrap.querySelector<HTMLSelectElement>("[data-lms-review]")!;
  for (const o of options) {
    const b = doc.createElement("button");
    b.type = "button"; b.className = "lms-switcher__opt"; b.dataset.option = o.id; b.setAttribute("role", "radio");
    b.innerHTML = `<b>${o.id.toUpperCase()}</b><span>${o.name}</span>`;
    b.addEventListener("click", () => choose(o.id));
    group.append(b);
  }
  function radios() { return [...group.querySelectorAll<HTMLButtonElement>("[role=radio]")]; }
  function paint() {
    const id = current?.id ?? initial;
    toggle.querySelector(".lms-switcher__id")!.textContent = id.toUpperCase();
    toggle.querySelector(".lms-switcher__name")!.textContent = ` · ${current?.name ?? ""}`;
    for (const r of radios()) {
      const on = r.dataset.option === id;
      r.setAttribute("aria-checked", String(on)); r.tabIndex = on ? 0 : -1;
    }
    motion.checked = ctx.model.prefs.motion === "reduced";
    review.value = ctx.model.review;
  }
  function setOpen(open: boolean, focus = true) {
    panel.hidden = !open; toggle.setAttribute("aria-expanded", String(open));
    wrap.classList.toggle("is-open", open);
    if (open && focus) radios().find(r => r.tabIndex === 0)?.focus();
  }
  function choose(id: OptionId) {
    if (current?.id === id) return;
    const url = new URL(location.href);
    if (url.searchParams.has("ui")) { url.searchParams.set("ui", id); history.replaceState(history.state, "", url); }
    mount(id);
    ctx.actions.prefs.setOption(id);
    radios().find(r => r.dataset.option === id)?.focus();
    ctx.ui.announce(`옵션 ${id.toUpperCase()}로 바꿨어요`);
  }
  toggle.addEventListener("click", () => setOpen(Boolean(panel.hidden)));
  group.addEventListener("keydown", e => {
    const list = radios(), i = list.findIndex(r => r === doc.activeElement);
    if (i < 0) return;
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (step) { e.preventDefault(); const next = list[(i + step + list.length) % list.length]!; choose(next.dataset.option as OptionId); }
  });
  wrap.addEventListener("keydown", e => { if (e.key === "Escape" && !panel.hidden) { e.stopPropagation(); setOpen(false); toggle.focus(); } });
  doc.addEventListener("pointerdown", e => { if (!panel.hidden && !wrap.contains(e.target as Node)) setOpen(false, false); });
  motion.addEventListener("change", () => ctx.actions.prefs.setMotion(motion.checked ? "reduced" : "system"));
  review.addEventListener("change", () => ctx.actions.setReview(review.value as ReviewState));

  mount(initial);
  return {
    get current() { return current?.id ?? initial; },
    switchTo(id) { if (current?.id !== id) mount(id); },
    refresh: paint,
  };
}
