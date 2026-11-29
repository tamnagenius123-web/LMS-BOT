// Placeholder until trial B 「스튜디오」 is ported here (only src/options/b/ belongs to that author).
import css from "./style.css";
import type { AppContext, OptionUI } from "../../core/types.js";

let stop: (() => void) | null = null;

export const optionB: OptionUI = {
  id: "b", name: "스튜디오", css,
  mount(root: HTMLElement, ctx: AppContext) {
    const main = document.createElement("main");
    main.className = "ph";
    const paint = () => {
      const m = ctx.model;
      main.innerHTML = `<p class="ph-kicker">옵션 B · 스튜디오</p><h1>옵션 B 이식 중</h1>
        <p>시안 B를 실제 앱으로 옮기는 중이에요. 그동안 오른쪽 아래에서 다른 옵션을 고를 수 있어요.</p>
        <p class="ph-meta">${m.demoLabel} · ${m.clock.stamp} · ${m.run.label} ${m.run.verdict} ${m.run.ratio} · 화면 #${ctx.route.view}</p>`;
    };
    paint();
    const offModel = ctx.subscribe(paint), offRoute = ctx.onRoute(paint);
    stop = () => { offModel(); offRoute(); };
    root.append(main);
  },
  unmount() { stop?.(); stop = null; },
};
