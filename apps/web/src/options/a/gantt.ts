// Plan Gantt shared by 오늘 (dark room) and 캘린더 → 플랜: bars snap to days with a spring, the dependency
// chain lights up while dragging, LMS milestones ◆ never move, and a bar pushed past its milestone gets a
// dashed "마감 뒤로 밀림" connector (never the alert colour). Ported from trial A js/today.js (Gantt).
import type { PlanRowView } from "../../core/types.js";
import type { AppA } from "./app.js";
import { $, $$, E, esc, icon, M, must, reduced, roundedPath, svgEl, toast } from "./kit.js";

const ROW = 36;
interface Host { host: HTMLElement; title: string; dw: number; days: number; dragging: boolean; dragDx: number; hi: Set<string> | null; ro: ResizeObserver }

export function initGantt(app: AppA) {
  const hosts: Host[] = [];
  const rows = () => app.m().plan.rows;
  const byId = (id: string) => rows().find(r => r.kind !== "group" && r.id === id) as Exclude<PlanRowView, { kind: "group" }> | undefined;
  function chainOf(id: string) {
    const pre = new Set<string>(), post = new Set<string>();
    const up = (x: string) => (byId(x)?.deps ?? []).forEach(d => { if (!pre.has(d)) { pre.add(d); up(d); } });
    const down = (x: string) => rows().forEach(p => { if (p.kind !== "group" && p.deps.includes(x) && !post.has(p.id)) { post.add(p.id); down(p.id); } });
    up(id); down(id); return { pre, post };
  }
  function render(h: Host) {
    const plan = app.m().plan;
    h.host.innerHTML = `<div class="gantt">
      <div class="gantt-head"><b>${esc(h.title)}</b><span class="t-cap">${esc(plan.range)} · 공부 블록은 LMS 마감(◆)에 묶여 있어요</span><span class="sp"></span>
        <div class="g-legend"><span><i class="lb-me"></i>내 블록</span><span><i class="lb-ai"></i>에이전트 제안</span><span><i class="lb-ms"></i>LMS 마감 · 고정</span></div></div>
      <div class="g-scroll"><div class="gantt-grid">
        <div class="gantt-lanes"><div class="group" style="height:36px;border-bottom:1px solid var(--room-line)">단계</div>${plan.rows.map(p => p.kind === "group" ? `<div class="group">${esc(p.label)}</div>`
          : `<div class="lane" data-id="${p.id}"><span class="sw sw-${app.course(p.courseId).swatch}"></span>${p.kind === "milestone" ? "◆ " : ""}${esc(p.name)}<span class="who ${p.kind === "task" && p.who === "agent" ? "ai" : ""}">${p.kind === "milestone" ? "LMS" : p.who === "agent" ? "AI 제안" : "나"}</span></div>`).join("")}</div>
        <div class="gantt-chart">
          <div class="gantt-days">${plan.days.map((d, i) => `<span class="${i % 7 >= 5 ? "wknd" : ""} ${i === plan.todayIndex ? "on" : ""}">${plan.dows[i]} ${d}</span>`).join("")}</div>
          <div class="g-body">
            <div class="g-cols">${plan.days.map((_, i) => `<i class="${i % 7 >= 5 ? "wknd" : ""}"></i>`).join("")}</div>
            ${plan.rows.map(() => `<div class="g-rowline"></div>`).join("")}
            <svg class="g-wires"></svg>
            ${plan.rows.map(p => p.kind === "group" ? "" : p.kind === "milestone"
              ? `<span class="ms" data-id="${p.id}" title="${esc(p.name)} · 고정"></span><span class="ms-lab" data-id="${p.id}">${esc(p.name.split(" · ")[0])} <span class="lock">· ${esc(p.lock)} 고정</span></span>`
              : `<button class="bar ${p.who === "agent" ? "ai" : ""}" type="button" data-id="${p.id}" aria-label="${esc(p.name)} — 끌거나 ←→로 날짜 이동"><span class="fillp"></span><span class="lb">${esc(p.name)}</span><span class="pct t-num">${Math.round(p.progress * 100)}%</span></button>`).join("")}
            <span class="today"><b>오늘 · ${plan.dows[plan.todayIndex]} ${plan.days[plan.todayIndex]} · ${esc(app.m().clock.time)}</b></span>
          </div>
        </div>
      </div></div>
      <div class="g-foot"><span>막대를 끌면 앞·뒤 단계가 같이 밝아져요 · LMS 마감은 움직이지 않아요</span><span style="display:flex;gap:14px">${plan.agentCount ? `<button type="button" data-accept>${icon("check")}에이전트 제안 ${plan.agentCount}개 수락</button>` : ""}<button type="button" data-reset>${icon("undo")}처음 배치로</button></span></div>
    </div>`;
    h.days = plan.days.length;
    must(".gantt-days", h.host).style.gridTemplateColumns = `repeat(${h.days}, 1fr)`;
    must(".g-cols", h.host).style.gridTemplateColumns = `repeat(${h.days}, 1fr)`;
    wire(h); layout(h);
  }
  function layout(h: Host) {
    const chart = $(".gantt-chart", h.host); if (!chart) return;
    const w = chart.clientWidth; if (!w) return;
    h.dw = w / h.days;
    rows().forEach((p, r) => {
      if (p.kind === "group") return;
      const y = r * ROW + 6;
      if (p.kind === "milestone") {
        const mEl = $(`.ms[data-id="${p.id}"]`, h.host), l = $(`.ms-lab[data-id="${p.id}"]`, h.host);
        if (mEl) { mEl.style.left = p.at * h.dw + "px"; mEl.style.top = y + 5 + "px"; }
        if (l) { l.style.left = p.at * h.dw + 14 + "px"; l.style.top = y + 3 + "px"; }
      } else {
        const b = $(`.bar[data-id="${p.id}"]`, h.host); if (!b) return;
        if (!b.classList.contains("drag")) { b.style.left = p.start * h.dw + 3 + "px"; b.style.transform = ""; }
        b.style.top = y + "px"; b.style.width = p.span * h.dw - 6 + "px";
        const f = $(".fillp", b); if (f) f.style.width = p.progress * 100 + "%";
        b.classList.remove("narrow");
        const lb = $(".lb", b), pct = $(".pct", b);
        if (lb && lb.scrollWidth + (pct?.offsetWidth ?? 0) + 22 > b.clientWidth) b.classList.add("narrow");
      }
    });
    const today = $(".today", h.host), [hh = 9, mm = 41] = app.m().clock.time.split(":").map(Number);
    if (today) today.style.left = (app.m().plan.todayIndex + (hh + mm / 60) / 24) * h.dw + "px";
    wires(h, h.hi);
  }
  function xOf(h: Host, p: Exclude<PlanRowView, { kind: "group" }>) {
    if (p.kind === "milestone") return { l: p.at * h.dw, r: p.at * h.dw };
    const b = $(`.bar[data-id="${p.id}"]`, h.host);
    const left = b?.classList.contains("drag") ? parseFloat(b.style.left) + h.dragDx : p.start * h.dw + 3;
    return { l: left, r: left + p.span * h.dw - 6 };
  }
  function wires(h: Host, hi: Set<string> | null) {
    const svg = $(".g-wires", h.host); if (!svg) return;
    svg.innerHTML = ""; $$(".late-lab", h.host).forEach(x => x.remove());
    const list = rows(), rowOf = (id: string) => list.findIndex(p => p.kind !== "group" && p.id === id);
    for (const p of list) {
      if (p.kind === "group") continue;
      for (const d of p.deps) {
        const a = byId(d); if (!a) continue;
        const ra = rowOf(d), rb = rowOf(p.id), xa = xOf(h, a), xb = xOf(h, p);
        const y1 = ra * ROW + 18, y2 = rb * ROW + 18, x1 = xa.r, x2 = p.kind === "milestone" ? xb.l - 8 : xb.l;
        const pts: [number, number][] = x2 - x1 >= 18 ? [[x1, y1], [x1 + 9, y1], [x1 + 9, y2], [x2, y2]]
          : (() => { const ym = Math.max(ra, rb) * ROW; return [[x1, y1], [x1 + 9, y1], [x1 + 9, ym], [x2 - 12, ym], [x2 - 12, y2], [x2, y2]] as [number, number][]; })();
        const late = p.kind === "milestone" && x1 > p.at * h.dw, isHi = !!hi && hi.has(d) && hi.has(p.id);
        svgEl("path", { d: roundedPath(pts, 6), class: (late ? "late " : "") + (isHi ? "hi" : hi ? "dim" : "") }, svg);
        if (!late) svgEl("path", { d: `M${x2 - 6},${y2 - 4} L${x2},${y2} L${x2 - 6},${y2 + 4}`, class: "head" + (isHi ? " hi" : ""), fill: "none", stroke: isHi ? "#fff" : "#4a4c53", "stroke-width": 1.5 }, svg);
        else {
          const lab = document.createElement("span"); lab.className = "late-lab"; lab.innerHTML = `${icon("clock")}마감 뒤로 밀림`;
          lab.style.left = p.at * h.dw + 14 + "px"; lab.style.top = y2 + 12 + "px"; $(".g-body", h.host)?.append(lab);
        }
      }
    }
  }
  function highlight(h: Host, id: string | null) {
    if (id) {
      const { pre, post } = chainOf(id), all = new Set([...pre, ...post, id]);
      $$(".bar, .lane", h.host).forEach(b => { const k = b.dataset.id ?? ""; b.classList.toggle("pre", pre.has(k)); b.classList.toggle("post", post.has(k)); b.classList.toggle("dim", !all.has(k)); });
      $$(".ms, .ms-lab", h.host).forEach(x => (x.style.opacity = all.has(x.dataset.id ?? "") ? "1" : "0.3"));
      h.hi = all;
    } else {
      $$(".bar, .lane", h.host).forEach(b => b.classList.remove("pre", "post", "dim"));
      $$(".ms, .ms-lab", h.host).forEach(x => (x.style.opacity = ""));
      h.hi = null;
    }
    wires(h, h.hi);
  }
  const move = (id: string, start: number) => app.act("gantt", () => app.ctx.actions.plan.move(id, start));
  function wire(h: Host) {
    $$<HTMLButtonElement>(".bar", h.host).forEach(b => {
      const id = b.dataset.id ?? "";
      b.addEventListener("pointerenter", () => { if (!h.dragging) highlight(h, id); });
      b.addEventListener("pointerleave", () => { if (!h.dragging) highlight(h, null); });
      b.addEventListener("focus", () => highlight(h, id));
      b.addEventListener("blur", () => highlight(h, null));
      b.addEventListener("keydown", e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const p = byId(id); if (!p || p.kind !== "task") return;
        move(id, p.start + (e.key === "ArrowRight" ? 1 : -1)); hosts.forEach(layout); highlight(h, id);
      });
      b.addEventListener("pointerdown", e => {
        const p = byId(id); if (!p || p.kind !== "task") return;
        const x0 = e.clientX, left0 = p.start * h.dw + 3;
        b.setPointerCapture(e.pointerId); h.dragging = true; h.dragDx = 0; b.classList.add("drag"); b.style.left = left0 + "px";
        highlight(h, id);
        const onMove = (ev: PointerEvent) => { h.dragDx = Math.max(-left0, Math.min((h.days - p.span) * h.dw - left0, ev.clientX - x0)); b.style.transform = `translateX(${h.dragDx}px)`; wires(h, h.hi); };
        const up = () => {
          b.removeEventListener("pointermove", onMove); b.removeEventListener("pointerup", up); b.removeEventListener("pointercancel", up);
          const ns = Math.max(0, Math.min(h.days - p.span, Math.round((left0 + h.dragDx - 3) / h.dw)));
          const target = ns * h.dw + 3, from = left0 + h.dragDx, moved = ns !== p.start;
          b.style.left = target + "px"; b.style.transform = "";
          if (moved) move(id, ns);
          if (!reduced()) {
            // snap with the core spring; the connectors follow it every frame
            const a = b.animate([{ transform: `translateX(${from - target}px)` }, { transform: "none" }], { duration: M.snap, easing: E.snap });
            const t0 = performance.now();
            const follow = () => { if (performance.now() - t0 < M.snap) { h.dragDx = new DOMMatrixReadOnly(getComputedStyle(b).transform).m41; wires(h, h.hi); requestAnimationFrame(follow); } };
            h.dragDx = from - target; requestAnimationFrame(follow);
            a.finished.then(() => { h.dragDx = 0; b.classList.remove("drag"); h.dragging = false; wires(h, h.hi); }, () => {});
          } else { h.dragDx = 0; b.classList.remove("drag"); h.dragging = false; }
          if (moved) hosts.filter(x => x !== h).forEach(layout);
          setTimeout(() => { if (!b.matches(":hover")) highlight(h, null); else wires(h, h.hi); }, M.snap + 20);
        };
        b.addEventListener("pointermove", onMove); b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
      });
    });
    const acc = $<HTMLButtonElement>("[data-accept]", h.host);
    if (acc) acc.onclick = () => {
      const ids = app.ctx.actions.plan.acceptAgent();
      toast(`<span class="ok">${icon("check")}</span>에이전트 제안을 내 블록으로 확정했어요`, { undo: () => app.ctx.actions.plan.restoreAgent(ids) });
    };
    const rs = $<HTMLButtonElement>("[data-reset]", h.host);
    if (rs) rs.onclick = () => app.ctx.actions.plan.reset();
  }
  app.gantt = {
    mount(host, opt) {
      const h: Host = { host, title: opt.title, dw: 64, days: 12, dragging: false, dragDx: 0, hi: null, ro: new ResizeObserver(() => layout(h)) };
      hosts.push(h); render(h); h.ro.observe(host);
    },
    unmount(host) { const i = hosts.findIndex(h => h.host === host); if (i >= 0) { hosts[i]!.ro.disconnect(); hosts.splice(i, 1); } },
    sync(full) { hosts.filter(h => h.host.isConnected).forEach(h => (full ? render(h) : layout(h))); },
  };
  app.life.add(() => hosts.splice(0).forEach(h => h.ro.disconnect()));
}
