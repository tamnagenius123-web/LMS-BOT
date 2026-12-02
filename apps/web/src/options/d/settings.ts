// 설정 (#settings, DP03.2) — trial D's 연결 page (js/pages.js 'settings') in the playground language: the one account
// panel (ctx.ui.accountSlot) in a calm card, the account and timetable as core states them, the screen preferences
// (theme, motion; the option itself stays on core's chooser) and, in the preview only, the tool-access map, the
// automatic rules and the usage meter the story already had.
// Live: the panel is the student's real surfaces (connection, timetable, course notes, memory, recording), moved in and
// never re-mounted; D only frames it and lets it inherit spacing and type. The card that holds the slot is built once,
// so no repaint ever sets innerHTML over the panel; only the side column repaints.
// DP03.3: the 화면 card also asks core for the first-run guide again ('처음 안내 다시 보기') and for the landing's name
// tags ('이름표 다시 보기', on 오늘 where the tags sit), in preview and live.
import type { Availability, Change, ThemePref, ViewModel } from "../../core/types.js";
import type { AppD, ViewMod } from "./app.js";
import { $, cc, closest, esc, icon, liveCourseCount, measuredRatio, must, orb, stChip, toast } from "./kit.js";

const THEMES: [ThemePref, string][] = [["system", "시스템"], ["light", "라이트"], ["dark", "다크"]];

export function initSettings(app: AppD): ViewMod {
  const { ctx, life } = app;
  let host: HTMLElement;
  let park: (() => void) | null = null;
  const m = () => app.m();
  life.add(() => { park?.(); park = null; });

  // ---------- rows ----------
  const chip = (cls: string, ic: string, word: string) => `<span class="chip ${cls}">${icon(ic, "s")}${esc(word)}</span>`;
  const row = (ic: string, name: string, small: string, right: string, extra = "") =>
    `<div class="srow"><span class="s-ic">${icon(ic)}</span><div class="grow"><b>${esc(name)}</b>${small ? `<small>${esc(small)}</small>` : ""}${extra}</div>${right}</div>`;
  /** An availability as a status chip: ok · checking · empty · not available. Never '완료' for something unread. */
  const avChip = (a: Availability, word: string) => a.state === "ok" ? chip("st-ok", "done", word) : a.state === "loading" ? chip("st-run", "spin", word)
    : chip("st-wait", a.state === "empty" ? "queue" : "lock", word);
  /** Live: the run as a chip — done words only for a stored round that collected everything (core's phase 'complete'). */
  function runChip(vm: ViewModel): string {
    const r = vm.run, ratio = measuredRatio(r), word = ratio ? `${r.verdict} ${ratio}` : r.verdict, auth = r.counts["awaiting-auth"] > 0;
    if (r.phase === "complete") return chip("st-ok", "done", word);
    if (r.phase === "failed" || (r.phase === "partial" && r.counts.failed > 0)) return chip("st-fail", "x", word);
    if (r.phase === "collecting") return chip("st-run", "spin", word);
    return auth ? chip("st-auth", "lock", word) : chip("st-wait", "queue", word);
  }
  /** Live: the stored round per course, by name (the account panel lists the same round by course key). */
  function roundRows(vm: ViewModel): string {
    if (!vm.run.round) return "";
    return `<div class="set-round" aria-label="과목별 마지막 수집">${vm.courses.map(c => `<div class="set-rc ${cc(c)}"><span class="sw"></span><span class="grow"><b>${esc(c.name)}</b><small>${esc(c.caption)}</small></span>${stChip(c)}</div>`).join("")}</div>`;
  }
  function sessionChip(vm: ViewModel): string {
    switch (vm.run.session.state) {
      case "valid": return chip("st-ok", "done", vm.source === "live" ? "연결됨" : "유효");
      // live: expired because a stored round waits for the school login — say that, not the round's verdict
      case "expired": return chip("st-auth", "lock", vm.source === "live" ? (vm.run.counts["awaiting-auth"] ? "로그인 확인 필요" : vm.run.verdict) : "만료");
      case "checking": return chip("st-run", "spin", "확인 중");
      case "unknown": return chip("st-wait", "queue", "모름");
    }
  }

  function accountHTML(vm: ViewModel): string {
    if (vm.source === "live") {
      const c = vm.availability.courses, r = vm.availability.run, reason = vm.run.session.reason;
      return `<section class="sset"><h2 class="t-section">상태</h2>
        ${row("link", "학생 계정", vm.run.summary, sessionChip(vm), reason ? `<small class="set-verbatim">서버가 알려 준 사유 · ${esc(reason)}</small>` : "")}
        ${row("cal", "시간표", c.reason, avChip(c, liveCourseCount(vm)))}
        ${row("retry", "수집", r.reason, runChip(vm))}${roundRows(vm)}
      </section>`;
    }
    const waiting = vm.run.handoff.phase === "waiting";
    return `<section class="sset"><h2 class="t-section">세션 <span class="t-cap muted">미리보기 · 합성 이야기</span></h2>
      ${row("link", "LMS", vm.run.session.word, sessionChip(vm))}
      ${waiting ? `<div class="srow set-take"><span class="grow t-label soft">학교 로그인이 멈춰 있어요 · 서버 브라우저에서 이어받아요</span><button type="button" class="btn sm" data-take>이어받기</button></div>` : ""}
    </section>`;
  }
  function prefsHTML(vm: ViewModel): string {
    const reduced = vm.prefs.motion === "reduced";
    return `<section class="sset"><h2 class="t-section">화면</h2>
      <div class="srow"><span class="s-ic">${icon("moon")}</span><div class="grow"><b>테마</b><small>시스템을 고르면 기기 설정을 따라요</small></div>
        <div class="set-seg" role="group" aria-label="테마">${THEMES.map(([v, l]) => `<button type="button" class="btn sm ${vm.prefs.theme === v ? "" : "ghost"}" data-theme-pick="${v}" aria-pressed="${vm.prefs.theme === v}">${l}</button>`).join("")}</div></div>
      <div class="srow"><span class="s-ic">${icon("motion")}</span><div class="grow"><b>모션 줄이기</b><small>${reduced ? "켬 · 이동 없이 페이드만" : "끔 · 시스템 설정을 따라요"}</small></div>
        <button type="button" class="set-switch" role="switch" aria-checked="${reduced}" data-motion-pick aria-label="모션 줄이기"><i></i></button></div>
      <div class="srow set-onb"><span class="s-ic">${icon("play")}</span><div class="grow"><b>처음 안내</b><small>처음부터 다시 보거나, 오늘 화면의 이름표만 다시 봐요</small></div>
        <div class="set-onb-acts"><button type="button" class="btn sm ghost" data-onb="replay">처음 안내 다시 보기</button><button type="button" class="btn sm ghost" data-onb="tour">이름표 다시 보기</button></div></div>
      <p class="t-cap muted set-foot">화면 디자인(옵션)은 오른쪽 아래 옵션 칩에서 바꿔요.</p>
    </section>`;
  }
  /** The student's own local data, counted only when there is some (an empty board is said, not printed as 0개). */
  function localLine(vm: ViewModel): string {
    const parts = [vm.board.items.length ? `보드 항목 ${vm.board.items.length}개` : "", vm.materials.length ? `내 자료 ${vm.materials.length}개` : ""].filter(Boolean);
    return parts.length ? `${parts.join(" · ")}는 이 브라우저에만 저장돼요.` : "보드와 내 자료는 아직 비어 있어요 · 쓰면 이 브라우저에만 저장돼요.";
  }
  function agentHTML(vm: ViewModel): string {
    if (vm.source === "live") {
      return `<section class="sset"><h2 class="t-section">에이전트</h2>
        ${row("shield", "제안 · 요약 · 퀴즈", vm.availability.agent.reason, chip("st-wait", "lock", "연결 전"))}
        ${row("clock", "사용량", vm.availability.usage.reason, avChip(vm.availability.usage, vm.usage.spent))}
        <p class="t-cap muted set-foot">${localLine(vm)} 에이전트는 제출하지 않아요 · 초안까지만.</p>
      </section>`;
    }
    // preview: the story's tool map (read · suggest · never), its rules and its usage meter (trial D's 연결 page)
    const read = vm.tools.filter(t => t.allowed && t.detail !== "제안만"), rest = vm.tools.filter(t => !t.allowed || t.detail === "제안만");
    const tool = (t: ViewModel["tools"][number]) => `<div class="tool ${t.allowed ? "t-used" : "t-denied none"}"><b>${t.allowed ? "" : icon("lock", "s")}${esc(t.name)}</b><span class="sub">${t.allowed ? (t.detail === "제안만" ? "제안 → 수락해야 반영" : `허용 · ${esc(t.detail)}`) : "잠김 · 학생이 직접"}</span></div>`;
    return `<section class="sset"><h2 class="t-section">에이전트 권한 지도</h2><p class="t-label muted">읽을 수 있는 것, 제안만 할 수 있는 것, 절대 하지 않는 것.</p>
        <div class="tool-map"><div class="tool-col">${read.map(tool).join("")}</div>
          <div class="center-agent">${orb()}<b>에이전트</b><span class="t-cap">초안까지만 · 모든 요청은 실행 전에 기록</span></div>
          <div class="tool-col">${rest.map(tool).join("")}</div></div></section>
      <section class="sset"><h2 class="t-section">자동화 규칙</h2><div class="rules">
        <div class="rule"><span class="andor">언제</span><span class="token">날짜가 분명한 공지</span><span class="t-label">가 오면</span><span class="andor">그러면</span><span class="token">캘린더에 제안</span></div>
        <div class="rule"><span class="andor">언제</span><span class="token">영상에서만 나온 날짜</span><span class="andor">그러면</span><span class="token">후보로만 올리기</span></div>
        <div class="rule"><span class="andor">언제</span><span class="token">세션 만료</span><span class="andor">그러면</span><span class="token">자동 로그인 1회</span><span class="token">실패하면 사람에게</span></div></div></section>
      <section class="sset"><h2 class="t-section">사용량</h2><div class="usage"><div class="use-n"><span class="t-num-m">${esc(vm.usage.spent.replace("US$", ""))}</span><small>US$ / ${esc(vm.usage.limit.replace("US$", ""))} · 오늘</small></div>
        <div class="meter">${vm.usage.parts.map((x, i) => `<i class="${i ? "b" : "a"}" style="width:${Math.round(x.fraction * 100)}%"></i>`).join("")}</div>
        <p class="t-cap muted">${vm.usage.parts.map(x => `${esc(x.label)} ${esc(x.amount)}`).join(" · ")}</p></div></section>`;
  }

  function build() {
    const vm = m(), live = vm.source === "live";
    host.innerHTML = `<div class="pg set d-set">
      <header class="pg-h"><h1 class="t-page">설정</h1><span class="t-label muted">${live ? "학생 계정 · 화면 · 에이전트" : "연결 · 화면 · 에이전트 권한"}</span></header>
      <div class="set-grid">
        <section class="set-acct" aria-labelledby="d-set-acct-h">
          <header class="set-acct-h"><h2 class="t-section" id="d-set-acct-h">학생 계정</h2><span class="chip">${live ? "실제 데이터" : "미리보기 · 합성"}</span></header>
          ${live ? '<p class="t-label muted set-acct-note">연결 · 시간표 · 강의 노트 · 기억 · 녹음 — 학생 계정 화면을 그대로 보여 줘요. 비밀번호는 학교 연결에만 쓰이고 이 화면에 다시 나오지 않아요.</p>' : ""}
          <div class="d-acct-slot" id="d-set-slot"></div>
        </section>
        <div class="set-side" id="d-set-side"></div>
      </div>
      <div class="set-more" id="d-set-more"></div></div>`;
  }
  function paint() {
    // live: the agent's two honest rows sit in the side column; preview: the story's map, rules and usage take the
    // full width below (the trial's three-column map does not fit a side column)
    const vm = m(), side = $("#d-set-side", host), more = $("#d-set-more", host), live = vm.source === "live";
    if (side) side.innerHTML = accountHTML(vm) + prefsHTML(vm) + (live ? agentHTML(vm) : "");
    if (more) more.innerHTML = live ? "" : agentHTML(vm);
  }

  function onClick(e: MouseEvent) {
    const t = closest<HTMLElement>(e, "[data-theme-pick]");
    if (t) {
      const v = t.dataset.themePick as ThemePref;
      app.act("settings", () => ctx.actions.prefs.setTheme(v));
      if (new URLSearchParams(location.search).has("theme")) toast("주소의 ?theme= 값이 이번 화면에서는 우선이에요");
      return;
    }
    if (closest(e, "[data-motion-pick]")) {
      const next = m().prefs.motion === "reduced" ? "system" : "reduced";
      app.act("settings", () => ctx.actions.prefs.setMotion(next));
      return;
    }
    if (closest(e, "[data-take]")) { app.openTakeover(); return; }
    // the first-run stage and the landing's name tags are core's; this card only asks for them again. The tags sit on
    // 오늘's regions, so 오늘 is shown first (core offers the tour only after a landing; before one it changes nothing)
    const onb = closest<HTMLElement>(e, "[data-onb]");
    if (onb?.dataset.onb === "replay") ctx.actions.onboarding.replay();
    else if (onb?.dataset.onb === "tour") { app.go("today"); ctx.actions.onboarding.tour(); }
  }

  return {
    mount(el) {
      host = el;
      build();
      paint();
      host.addEventListener("click", onClick);
    },
    show() {
      paint();
      park ??= ctx.ui.accountSlot(must("#d-set-slot", host));
    },
    hide() { park?.(); park = null; },
    change(_vm: ViewModel, c: Change) {
      if (!host || !c.scopes.some(s => ["prefs", "run", "review", "board", "materials", "agent", "inbox", "calendar"].includes(s))) return;
      paint();
    },
  };
}
