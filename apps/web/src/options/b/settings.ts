// Option B 「스튜디오」 — 설정 (DP03.2). Core's one account panel moves in through ctx.ui.accountSlot (live: the student's
// real surfaces — connection, timetable, course notes, memory, recording — framed, not restyled; preview: core's honest
// not-connected note and the synthetic 연결 dialog). Beside it: 화면 (theme, motion; the A–D chooser stays core's chip),
// then on the normal URL what is real and what is not connected yet in core's own words, and in preview only the
// tool-access map and the rules the agent panel already showed. Reads ctx.model; changes prefs through ctx.actions.
// DP03.3: the 화면 card also asks core for the first-run guide again ('처음 안내 다시 보기') and for the landing's name
// tags ('이름표 다시 보기', shown on 오늘 where the tags sit), in preview and live.
import type { Area, Change, MotionPref, ThemePref, ViewModel } from "../../core/types.js";
import { isLive, liveAccountLine, liveRound, type AppB, type ViewMod } from "./app.js";
import { $, closest, esc, ICON, must } from "./kit.js";

/** What each area is called in the 'not connected yet' list (the reason itself is core's). */
const AREA_LABEL: Record<Area, string> = {
  inbox: "공지·과제", needs: "필요해요", run: "수집 기록", courses: "시간표", classes: "수업 시각", deadlines: "마감", calendar: "캘린더",
  board: "보드", notes: "노트", study: "복습 노트", usage: "사용량", agent: "에이전트",
};
const THEMES: [ThemePref, string][] = [["system", "시스템"], ["light", "라이트"], ["dark", "다크"]];

export function settingsHTML(): string {
  return `<div class="set" id="setRoot">
    <header class="set-top"><p class="kicker"><span>설정</span><span class="mono" id="setLabel"></span></p><h1 class="pg-title">설정</h1>
      <p class="set-lead dim" id="setLead"></p></header>
    <div class="set-grid">
      <section class="card set-acct" aria-labelledby="setAcctH">
        <header class="card-h"><h2 class="sec" id="setAcctH">학생 계정</h2><span id="setSess"></span></header>
        <p class="set-note dim" id="setAcctNote"></p>
        <div class="b-acct" id="setAcct"></div>
      </section>
      <aside class="set-side" id="setSide" aria-label="화면과 데이터"></aside>
    </div>
  </div>`;
}

export function initSettings(app: AppB): ViewMod {
  const { ctx, life } = app, m = () => app.m();
  const host = must("#v-settings");
  host.innerHTML = settingsHTML();
  const side = must("#setSide");

  function headHTML(vm: ViewModel) {
    const live = isLive(vm), s = vm.run.session;
    must("#setLabel").textContent = vm.demoLabel;
    must("#setLead").textContent = live ? "서버가 답한 것만 보여요 · 없는 정보는 ‘아직 연결 전’으로 남겨요" : "미리보기 · 여기 보이는 과목과 공지는 모두 합성 데이터예요";
    const cls = s.state === "valid" ? "done" : s.state === "expired" ? "auth" : "wait";
    must("#setSess").innerHTML = live ? `<span class="status ${cls}">${s.state === "valid" ? ICON("check") : s.state === "expired" ? ICON("lock") : ""}${esc(liveAccountLine(vm))}</span>` : `<span class="status wait">미리보기</span>`;
    const note = must("#setAcctNote");
    note.textContent = live ? "연결 상태, 시간표, 강의 노트, 기억, 녹음은 학생 계정의 실제 화면이에요." : "";
    note.hidden = !live;
  }
  function screenHTML(vm: ViewModel) {
    const theme = vm.prefs.theme, reducedOn = vm.prefs.motion === "reduced";
    return `<section class="card set-card" aria-labelledby="setScreenH"><header class="card-h"><h3 class="sec" id="setScreenH">화면</h3></header>
      <div class="set-row"><span class="set-k">테마</span><div class="tabs set-seg" role="group" aria-label="테마">${THEMES.map(([t, l]) => `<button type="button" data-theme-pick="${t}" aria-pressed="${theme === t}">${l}</button>`).join("")}</div></div>
      <div class="set-row"><span class="set-k">모션</span><label class="todo set-motion"><input type="checkbox" data-motion-pick ${reducedOn ? "checked" : ""}><span class="box" aria-hidden="true">${ICON("check")}</span><span class="tt">모션 줄이기</span></label></div>
      <p class="set-foot dim">화면 옵션 A–D는 오른쪽 아래 옵션 칩에서 바꿔요.</p>
      <div class="set-onb"><button class="btn quiet sm" type="button" data-onb="replay">${ICON("play")}처음 안내 다시 보기</button><button class="btn quiet sm" type="button" data-onb="tour">${ICON("eye")}이름표 다시 보기</button></div></section>`;
  }
  /** Live: one row per real source, then one row per missing source (areas sharing core's reason are listed together). */
  function dataHTML(vm: ViewModel) {
    const byReason = new Map<string, string[]>();
    for (const a of Object.keys(AREA_LABEL) as Area[]) {
      const av = vm.availability[a];
      if (a === "board" || av.state === "ok" || !av.reason) continue;
      byReason.set(av.reason, [...(byReason.get(av.reason) ?? []), AREA_LABEL[a]]);
    }
    const cs = vm.availability.courses.state, round = liveRound(vm.run);
    const real = [vm.availability.usage.state === "ok" ? "오늘 사용량 · " + vm.availability.usage.reason : "", cs === "ok" ? `시간표 ${vm.courses.length}과목` : cs === "empty" ? "시간표 과목 없음" : "", liveAccountLine(vm),
      vm.availability.run.state === "ok" ? `수집: ${vm.run.verdict}${round ? ` ${vm.run.ratio}` : ""}` : ""].filter(Boolean);
    return `<section class="card set-card" aria-labelledby="setDataH"><header class="card-h"><h3 class="sec" id="setDataH">데이터</h3></header>
      <p class="set-real"><span class="status done">${ICON("check")}실제</span><span>${real.map(esc).join(" · ")}</span></p>
      ${byReason.size ? `<ul class="set-missing" aria-label="아직 연결 전">${[...byReason].map(([reason, labels]) => `<li><b>${esc(labels.join(" · "))}</b><span>${esc(reason)}</span></li>`).join("")}</ul>` : ""}
      <p class="set-foot dim">보드, 내 자료, 노트 편집은 이 브라우저에만 저장돼요.</p></section>`;
  }
  /** Preview: the tool-access map and rules the agent panel already showed (synthetic, labelled as such). */
  function previewHTML(vm: ViewModel) {
    const allowed = vm.tools.filter(t => t.allowed), locked = vm.tools.filter(t => !t.allowed);
    return `<section class="card set-card" aria-labelledby="setToolsH"><header class="card-h"><h3 class="sec" id="setToolsH">권한</h3><span class="mono dim">${esc(vm.demoLabel)}</span></header>
        <div class="tool-map ap-map">
          <div class="tool-col">${allowed.map(t => `<div class="tool">${esc(t.name)}<div class="sub">${esc(t.detail)}</div></div>`).join("")}</div>
          <div class="center-agent"><b>에이전트</b><div class="sub">쓰기는 제안으로만</div></div>
          <div class="tool-col">${locked.map(t => `<div class="tool none">${ICON("lock")} ${esc(t.name)}<div class="sub">${esc(t.detail)} · 제출은 학생이 LMS에서</div></div>`).join("")}</div></div></section>
      <section class="card set-card" aria-labelledby="setRulesH"><header class="card-h"><h3 class="sec" id="setRulesH">규칙</h3></header>
        <ul class="set-rules"><li>${ICON("agent")}에이전트는 제안만 해요 · 학생이 수락하기 전엔 내 보드와 노트에 섞이지 않아요</li>
          <li>${ICON("lock")}과제·시험은 초안까지만 · 제출은 학생이 LMS에서 직접 해요</li>
          <li>${ICON("eye")}공지·과제는 제목이 아니라 본문을 읽고 판정해요 · 원문 줄을 함께 남겨요</li></ul></section>`;
  }
  function paint() {
    const vm = m(), live = isLive(vm);
    const focused = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>("[data-theme-pick], [data-motion-pick]");
    const key = focused?.dataset.themePick ?? (focused?.hasAttribute("data-motion-pick") ? "motion" : null);
    headHTML(vm);
    side.innerHTML = screenHTML(vm) + (live ? dataHTML(vm) : previewHTML(vm));
    // a repaint after a pref change keeps the student's place on the control they used
    if (key) $<HTMLElement>(key === "motion" ? "[data-motion-pick]" : `[data-theme-pick="${key}"]`, side)?.focus({ preventScroll: true });
  }
  life.on(side, "click", e => {
    const t = closest<HTMLElement>(e, "[data-theme-pick]");
    if (t) ctx.actions.prefs.setTheme(t.dataset.themePick as ThemePref);
    // The stage and the name tags are core's (core/onboarding/); this card only asks for them again. The tags sit on
    // 오늘's regions, so 오늘 is shown first (core offers the tour only after a landing; before one it changes nothing).
    const onb = closest<HTMLElement>(e, "[data-onb]");
    if (onb?.dataset.onb === "replay") ctx.actions.onboarding.replay();
    else if (onb) { app.go("today"); ctx.actions.onboarding.tour(); }
  });
  life.on(side, "change", e => {
    const inp = e.target as HTMLInputElement;
    if (!inp.hasAttribute("data-motion-pick")) return;
    const next: MotionPref = inp.checked ? "reduced" : "system";
    ctx.actions.prefs.setMotion(next);
  });

  return {
    enter() { paint(); app.account.claim(must("#setAcct")); },
    leave() { app.account.release(); },
    dispose() { app.account.release(); },
    onChange(_vm: ViewModel, c: Change) {
      if (app.view !== "settings") return;
      if (c.scopes.some(s => ["prefs", "run", "calendar", "board", "notes", "agent", "inbox", "review"].includes(s))) paint();
    },
  };
}
