// Option C 「크롬」 — 설정 (DP03.2, #settings): the one account panel (ctx.ui.accountSlot) in a calm chrome pane,
// beside the LMS session as core states it, the screen preferences (theme, motion; the option itself stays on core's
// chooser) and, in the preview only, the trial's tool-access map and automatic rules (the ⌘J 설정 panel's content).
// Live: the panel is the student's real account surfaces (connection, timetable, course notes, memory, recording),
// moved in, never re-mounted; nothing here restyles their insides beyond spacing and type. The pane that holds the
// slot is built once, so no repaint ever replaces it while it holds the panel. DP03.3: the 화면 card also offers the
// first-run guide again ('처음 안내 다시 보기') and the landing's name tags ('이름표 다시 보기'), in preview and live.
import type { Availability, Change, ViewModel } from "../../core/types.js";
import type { AppC, ViewMod } from "./app.js";
import { closest, esc, I, keepFocus, must, statusTag } from "./kit.js";
import { disconnectAiKey, readAiKey, sendAiKey } from "../../live/ai-key.js";
import { mountAiKey, settleSend, type AiKeyState } from "./ai-key.js";
import { mountAttendanceSettings } from "./attendance.js";
import { mountBrowserStatus } from "./browser-status.js";
import { mountRunHistory } from "./run-history.js";
import { accountState, agentState, lmsSession, measuredRatio, schoolSilent, usageHTML } from "./shell.js";
import { mountWorkspace } from "./workspace.js";

const THEMES = [["system", "시스템"], ["light", "라이트"], ["dark", "다크"]] as const;

export function initSettings(app: AppC): ViewMod {
  const { ctx } = app;
  const m = () => app.m();
  const sec = must("#v-settings");
  let built = false, ai: ReturnType<typeof mountAiKey> | null = null, refreshAi = () => { /* set on build */ };
  let workspace: ReturnType<typeof mountWorkspace> | null = null, runs: ReturnType<typeof mountRunHistory> | null = null;
  let attend: ReturnType<typeof mountAttendanceSettings> | null = null;

  function build() {
    const live = app.live();
    sec.innerHTML = `<div class="view-inner set" id="c-set">
      <div class="sec-h"><h2 class="t-section">설정</h2><span class="t-cap muted" id="c-set-sub"></span></div>
      <div class="set-grid">
        <section class="pane set-acct" aria-labelledby="c-set-acct-h">
          <div class="set-acct-h"><h3 class="t-ui" id="c-set-acct-h">학생 계정</h3>${live ? '<span class="tag line">실제 데이터</span>' : '<span class="tag dashed">미리보기 · 합성</span>'}</div>
          ${live ? '<p class="t-cap muted set-note">연결 · 시간표 · 강의 노트 · 기억 · 녹음 — 실제 학생 계정 화면을 그대로 보여 줘요</p>' : ""}
          <div class="acct-slot" id="c-set-slot"></div>
        </section>
        <aside class="set-side" aria-label="연결 · 화면 · AI"><div id="c-set-conn"></div><div id="c-set-prefs"></div><div id="c-set-ai"></div><div id="c-set-ws"></div><div id="c-set-attend"></div><div id="c-set-runs"></div><div id="c-set-browser"></div><div id="c-set-side"></div></aside>
      </div></div>`;
    built = true;
    // its own host, mounted once: a repaint never wipes a key the student is typing. Live state is pane-local: read on
    // open and after each action (the key goes out once in the POST body and is never kept or shown again).
    const run = (p: Promise<AiKeyState>) => { ai?.set({ status: "checking" }); void p.then(s => { if (built) ai?.set(s); }); };
    // U112: a sent key settles against the stored key (a refused or unanswered one re-reads it), so the pane names it
    const send = (key: string) => {
      const had = ai?.hasKey() ?? false;
      ai?.set({ status: "checking" });
      void sendAiKey(key).then(sent => settleSend(sent, () => readAiKey(), had)).then(r => { if (built) ai?.set(r.state, r.note); });
    };
    ai = mountAiKey(must("#c-set-ai"), live ? { preview: false, send, act: (a, from) => {
      if (a === "signin") ctx.ui.openConnect(from); else if (a === "recheck") run(readAiKey()); else run(disconnectAiKey()); } } : { preview: true });
    refreshAi = live ? () => run(readAiKey()) : () => undefined;
    // GW06.2: the Google Workspace pane, after the AI key, in its own persistent host (state is pane-local).
    workspace = mountWorkspace(must("#c-set-ws"), { live });
    mountBrowserStatus(must("#c-set-browser"), { live }); // BA10: browser status from the #833 handoff, in its own host
    runs = mountRunHistory(must("#c-set-runs"), { live }); // TF01.1: the student's own runs, read on each open
    attend = mountAttendanceSettings(must("#c-set-attend"), { live }); // U34.1: per-course attendance opt-in (F3-R11)
  }

  /** A state word in c's tags (glyph + word): ok · run (checking) · line for anything not known. */
  const avTag = (a: Availability, ok: string) => a.state === "ok" ? statusTag("ok", ok) : a.state === "loading" ? statusTag("run", "확인 중")
    : `<span class="tag line">${a.state === "empty" ? "비어 있음" : "볼 수 없음"}</span>`;
  const sessTag = (x: { tone: string; word: string }) => x.tone === "ok" ? statusTag("ok", x.word) : x.tone === "need" ? statusTag("need", x.word)
    : x.tone === "run" ? statusTag("run", x.word) : `<span class="tag line">${esc(x.word)}</span>`;

  function sessionHTML(vm: ViewModel): string {
    const sess = lmsSession(vm);
    if (vm.source === "live") {
      const c = vm.availability.courses, run = vm.availability.run, reason = vm.run.session.reason, ratio = measuredRatio(vm);
      // green only for a stored round that collected every course; a blocked or failed one in c's fail tone; anything
      // else (수집 전 · 요청됨 · 결과 모름 · 일부 수집) stays a plain line tag beside the measured ratio
      const runTag = vm.run.phase === "complete" ? statusTag("ok", vm.run.verdict) : vm.run.phase === "failed" ? statusTag("fail", vm.run.verdict)
        : `<span class="tag line">${esc(vm.run.verdict)}</span>`;
      const acct = accountState(vm);
      const acctTag = acct.tone === "ok" ? statusTag("ok", acct.word) : acct.tone === "need" ? statusTag("need", acct.word) : acct.tone === "checking" ? statusTag("run", acct.word) : `<span class="tag line">${esc(acct.word)}</span>`;
      // the one control centre of the real flow: the account outcome, what to do about it, and a button only where one works
      const act = acct.action === "connect" ? `<button class="btn btn-xs set-act" type="button" data-set-act="connect" aria-describedby="c-set-guide">${esc(acct.label)}</button>`
        : acct.action === "settings" ? `<button class="btn btn-ghost btn-xs set-act" type="button" data-set-act="slot" aria-describedby="c-set-guide">${esc(acct.label)}</button>` : "";
      return `<div class="pane set-pane set-conn" data-tone="${acct.tone}"><h3 class="t-ui">연결</h3>
        <div class="sess-row"><span class="grow">학생 계정</span>${acctTag}</div>
        <p class="t-cap muted set-why" id="c-set-guide">${esc(acct.guide)}</p>${act}
        <div class="sess-row"><span class="grow">LMS 세션</span>${sessTag(sess)}</div>
        ${reason ? `<p class="t-cap muted set-why">서버가 알려 준 사유 · <span class="set-verbatim">${esc(reason)}</span></p>` : ""}
        <div class="sess-row"><span class="grow">시간표</span>${avTag(c, `${vm.courses.length}과목`)}</div>
        ${c.reason ? `<p class="t-cap muted set-why">${esc(c.reason)}</p>` : ""}
        <div class="sess-row"><span class="grow">수집${ratio ? `<span class="run-ratio">${esc(ratio)}</span>` : ""}</span>${runTag}</div>
        ${run.reason ? `<p class="t-cap muted set-why">${esc(run.reason)}</p>` : ""}</div>`;
    }
    const silent = schoolSilent(vm);
    return `<div class="pane set-pane"><h3 class="t-ui">세션</h3>
      <div class="sess-row"><span class="grow">LMS</span>${sess.tone === "need" ? statusTag("need", `${sess.word} · 이어받기`) : sessTag(sess)}</div>
      <div class="sess-row"><span class="grow">유세인트 시간표</span>${sessTag(silent ? { tone: "unknown", word: "확인 못 함" } : vm.run.session.state === "valid" ? { tone: "ok", word: "유효" } : { tone: "unknown", word: "확인 전" })}</div>
      ${silent ? '<p class="t-cap muted set-why">학교 서버가 응답하지 않아 이번 수집으로는 세션을 확인하지 못했어요.</p>' : ""}</div>`;
  }
  function prefsHTML(vm: ViewModel): string {
    return `<div class="pane set-pane"><h3 class="t-ui">화면</h3>
      <label class="sess-row"><span class="grow">테마</span><select data-pref="theme">${THEMES.map(([v, l]) => `<option value="${v}" ${vm.prefs.theme === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="sess-row"><span class="grow">모션 줄이기</span><input type="checkbox" data-pref="motion" ${vm.prefs.motion === "reduced" ? "checked" : ""}></label>
      <p class="t-cap muted set-why">화면 디자인(옵션)은 옵션 칩에서 바꿔요.</p>
      <div class="set-onb"><button class="btn-link" type="button" data-onb="replay">처음 안내 다시 보기</button><button class="btn-link" type="button" data-onb="tour">이름표 다시 보기</button></div></div>`;
  }
  function agentHTML(vm: ViewModel): string {
    if (vm.source === "live") {
      const ag = agentState(vm);
      return `<div class="pane set-pane"><h3 class="t-ui">에이전트</h3>
        <div class="sess-row"><span class="grow">제안 요청</span>${ag.tone === "ok" ? statusTag("ok", ag.word) : ag.tone === "checking" ? statusTag("run", ag.word) : `<span class="tag line">${esc(ag.word)}</span>`}</div>
        ${ag.reason ? `<p class="t-cap muted set-why">${esc(ag.reason)}</p>` : ""}
        <p class="t-cap muted set-why">제출은 언제나 내가 해요 · 에이전트는 초안과 제안까지만 만들어요.</p></div>
      <div class="pane set-pane"><h3 class="t-ui">오늘 사용량</h3>${usageHTML(vm)}
        <p class="t-cap muted set-why">보드 ${vm.board.items.length}개 · 내 자료 ${vm.materials.length}개는 이 브라우저에만 저장돼요.</p></div>`;
    }
    // preview: the trial's map and rules, the same as the ⌘J 설정 panel
    return `<div class="pane set-pane"><h3 class="t-ui">에이전트가 할 수 있는 것</h3><div class="tool-map"><div class="tool-col">
        ${vm.tools.map(t => `<div class="tool ${t.allowed ? "" : "none"}">${t.allowed ? "" : I.lock + " "}${esc(t.name)}<span class="sub tag ${t.allowed ? (t.detail === "제안만" ? "line" : "ok") : "ink"}">${t.allowed ? (t.detail === "제안만" ? "제안" : I.ok + "허용 · " + esc(t.detail)) : I.x + "금지 · 잠김"}</span></div>`).join("")}</div></div></div>
      <div class="pane set-pane"><h3 class="t-ui">자동 규칙</h3><div class="rules">
        <div class="rule"><span class="andor">언제</span><span class="token">공지 본문</span>에 <span class="token">휴강</span> → <span class="andor">그러면</span> 캘린더 수업을 휴강으로</div>
        <div class="rule"><span class="andor">언제</span><span class="token">영상에서만</span> 나온 날짜 → <span class="andor">그러면</span> 후보로만 올리기</div></div></div>`;
  }

  function paint() {
    if (!built) return;
    const vm = m();
    must("#c-set-sub").textContent = vm.source === "live" ? vm.demoLabel : "세션 · 권한 · 화면";
    must("#c-set-conn").innerHTML = sessionHTML(vm);
    // the settings the student changes come first (연결, then 화면); what only reports state stays below them: 실행 기록,
    // 브라우저 상태, 에이전트 and 오늘 사용량 (the 1440 E2E's finding #7: the 화면 card sat under five panes of diagnostics)
    must("#c-set-prefs").innerHTML = prefsHTML(vm);
    must("#c-set-side").innerHTML = agentHTML(vm);
  }
  /** A preference change only moves the two controls (the select keeps its focus). */
  function syncPrefs() {
    const vm = m(), t = sec.querySelector<HTMLSelectElement>('[data-pref="theme"]'), mo = sec.querySelector<HTMLInputElement>('[data-pref="motion"]');
    if (t) t.value = vm.prefs.theme;
    if (mo) mo.checked = vm.prefs.motion === "reduced";
  }

  // DP03.3: the first-run stage and the landing's name tags are core's; this card only asks for them again. The tags sit on
  // 오늘's regions, so 오늘 is shown first (core offers the tour only after a landing; before one it changes nothing).
  sec.addEventListener("click", e => {
    const a = closest(e, "[data-set-act]");
    if (a) {
      e.preventDefault();
      if (a.dataset.setAct === "connect") ctx.ui.openConnect(a);
      else { const slot = must("#c-set-slot"); slot.scrollIntoView({ block: "start" }); slot.querySelector<HTMLElement>("#live-retry, button")?.focus({ preventScroll: true }); }
      return;
    }
    const b = closest(e, "[data-onb]"); if (!b) return;
    if (b.dataset.onb === "replay") ctx.actions.onboarding.replay();
    else { ctx.go("today"); ctx.actions.onboarding.tour(); }
  });
  sec.addEventListener("change", e => {
    const t = e.target;
    if (t instanceof HTMLSelectElement && t.dataset.pref === "theme") ctx.actions.prefs.setTheme(t.value === "dark" ? "dark" : t.value === "light" ? "light" : "system");
    if (t instanceof HTMLInputElement && t.dataset.pref === "motion") ctx.actions.prefs.setMotion(t.checked ? "reduced" : "system");
  });
  return {
    show() {
      const first = !built;
      if (!built) build();
      paint();
      refreshAi();
      void workspace?.refresh();
      if (!first) { runs?.refresh(); attend?.refresh(); }
      app.account.show(must("#c-set-slot"));
    },
    hide() { if (built) app.account.hide(must("#c-set-slot")); },
    onChange(_vm: ViewModel, c: Change) {
      if (!built) return;
      if (c.scopes.length === 1 && c.scopes[0] === "prefs") { syncPrefs(); return; }
      if (c.scopes.some(s => ["prefs", "run", "review", "board", "materials", "agent"].includes(s))) keepFocus(sec, paint);
    },
  };
}
