// 설정: the student account (core's one account panel, moved in through ctx.ui.accountSlot — live: the student's
// real surfaces; preview: an honest not-connected note and the synthetic 연결 dialog), 화면 (theme, motion; the A–D
// chooser stays core's chip), what is real and what is not connected yet (live), and in preview only the tool-access
// map and the automation rule the agent panel already showed. Reads ctx.model, changes prefs through ctx.actions.
// DP03.3: the 화면 card also asks core for the first-run guide again ('처음 안내 다시 보기') and for the landing's name
// tags ('이름표 다시 보기', shown on 오늘 where the tags sit), in preview and live.
import type { Area, Change, MotionPref, ThemePref, ViewModel } from "../../core/types.js";
import type { AppA } from "./app.js";
import { $$, esc, hasRound, icon, must } from "./kit.js";

/** What each live area is called in the 'not connected yet' list (the reason itself comes from core). */
const AREA_LABEL: Record<Area, string> = {
  inbox: "공지·과제", needs: "필요해요", run: "수집", courses: "시간표", classes: "수업 시각", deadlines: "마감", calendar: "캘린더",
  board: "보드", notes: "노트", study: "복습 노트", usage: "사용량", agent: "에이전트",
};
const THEMES: [ThemePref, string][] = [["system", "시스템"], ["light", "라이트"], ["dark", "다크"]];

export function initSettings(app: AppA) {
  const { ctx } = app;
  const host = must("#v-settings");
  host.innerHTML = `<div class="wrap set-wrap">
    <div class="set-head"><h1 class="t-page">설정</h1><span class="t-cap muted" id="set-sub"></span></div>
    <div class="set-grid">
      <section class="set-main" aria-labelledby="set-acct-h">
        <div class="sec-h"><span class="t-section" id="set-acct-h">학생 계정</span><span id="set-acct-tag"></span></div>
        <p class="set-lead" id="set-acct-lead"></p>
        <div class="a-acct" id="set-acct"></div>
      </section>
      <aside class="set-side" id="set-side" aria-label="화면과 데이터"></aside>
    </div>
  </div>`;

  function paintHead(m: ViewModel) {
    const live = app.live(), s = m.run.session;
    must("#set-sub").textContent = live ? `${m.demoLabel} · 없는 정보는 ‘아직 연결 전’으로 보여요` : "미리보기 · 합성 데이터";
    must("#set-acct-tag").innerHTML = live
      ? `<span class="tag ${s.state === "valid" ? "ok" : s.state === "expired" ? "need" : "line"}">${esc(s.word)}</span>`
      : `<span class="tag line">미리보기</span>`;
    // Preview: core's panel already says it is not a real account, so no second sentence here.
    const lead = must("#set-acct-lead");
    lead.textContent = live ? "연결 상태, 시간표, 강의 노트, 기억, 녹음은 학생 계정의 실제 화면이에요. 서버가 답한 것만 보여요." : "";
    lead.hidden = !live;
  }

  function sideHTML(m: ViewModel) {
    const live = app.live(), theme = m.prefs.theme, reducedOn = m.prefs.motion === "reduced";
    const screen = `<section class="rcard set-card" aria-labelledby="set-screen-h"><h4 id="set-screen-h">화면</h4>
      <div class="set-row"><span class="set-k">테마</span><div class="a-seg" role="group" aria-label="테마">${THEMES.map(([t, l]) => `<button type="button" data-theme-pick="${t}" aria-pressed="${theme === t}">${l}</button>`).join("")}</div></div>
      <div class="set-row"><span class="set-k">모션</span><button type="button" class="switch" role="switch" id="set-motion" aria-checked="${reducedOn}"><span class="knob" aria-hidden="true"></span><span>모션 줄이기</span></button></div>
      <p class="t-cap muted set-note">화면 옵션 A–D는 오른쪽 아래 옵션 칩에서 바꿔요.</p>
      <div class="set-onb"><button class="btn btn-ghost btn-sm" type="button" data-onb="replay">${icon("play")}처음 안내 다시 보기</button><button class="btn btn-ghost btn-sm" type="button" data-onb="tour">${icon("eye")}이름표 다시 보기</button></div></section>`;
    if (live) {
      // One line per missing source: areas that share core's reason are listed together; the board is the student's own.
      const byReason = new Map<string, string[]>();
      for (const a of Object.keys(AREA_LABEL) as Area[]) {
        const av = m.availability[a];
        if (a === "board" || av.state === "ok" || !av.reason) continue;
        byReason.set(av.reason, [...(byReason.get(av.reason) ?? []), AREA_LABEL[a]]);
      }
      const missing = [...byReason];
      // A stored round (collection.result) is real too: its verdict and measured n/t (core's ratio) — never a count without one.
      const real = [m.availability.usage.state === "ok" ? "오늘 사용량 · " + m.availability.usage.reason : "", m.availability.courses.state === "ok" ? `시간표 ${m.courses.length}과목` : "", `학생 계정 상태 · ${m.run.session.word}`,
        hasRound(m.run) ? `마지막 수집 · ${m.run.verdict} ${m.run.ratio}` : ""].filter(Boolean);
      return `${screen}<section class="rcard set-card" aria-labelledby="set-data-h"><h4 id="set-data-h">데이터</h4>
        <div class="set-real"><span class="tag ok">${icon("check")}실제</span><ul aria-label="학생 계정에서 읽은 것">${real.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>
        ${missing.length ? `<ul class="set-missing" aria-label="아직 없는 것">${missing.map(([reason, labels]) => `<li><b>${labels.join(" · ")}</b><span>${esc(reason)}</span></li>`).join("")}</ul>` : ""}</section>`;
    }
    return `${screen}<section class="rcard set-card" aria-labelledby="set-data-h"><h4 id="set-data-h">데이터</h4>
        <p class="t-sm set-note" style="margin:0">${esc(m.demoLabel)} · 과목, 공지, 에이전트 기록은 모두 시연용이에요. 직접 붙여넣은 자료만 이 브라우저에 저장돼요.</p></section>
      <section class="rcard set-card" aria-labelledby="set-tools-h"><h4 id="set-tools-h">권한</h4><div class="tool-map">${m.tools.map(t => `<span class="tool ${t.allowed ? "" : "none"}">${icon(t.allowed ? "check" : "lock")}${esc(t.name)}<span class="sub">${esc(t.detail)}</span></span>`).join("")}</div>
        <p class="t-cap muted set-note">과제 제출은 잠겨 있어요 · 초안까지만 에이전트, 제출은 학생</p></section>
      <section class="rcard set-card" aria-labelledby="set-rule-h"><h4 id="set-rule-h">자동 규칙</h4><div class="rule"><span class="andor">만약</span><span class="token">공지 본문</span>에<span class="token">휴강</span><span class="andor">이면</span><span class="token">캘린더 휴강 표시</span><span class="token">오늘에 알림</span></div></section>`;
  }
  function paintSide() {
    const side = must("#set-side");
    side.innerHTML = sideHTML(app.m());
    $$<HTMLButtonElement>("[data-theme-pick]", side).forEach(b => (b.onclick = () => app.act("shell", () => ctx.actions.prefs.setTheme(b.dataset.themePick as ThemePref))));
    must("#set-motion", side).onclick = () => {
      const next: MotionPref = app.m().prefs.motion === "reduced" ? "system" : "reduced";
      app.act("shell", () => ctx.actions.prefs.setMotion(next));
    };
    // The stage and the name tags are core's (core/onboarding/); this card only asks for them again.
    $$<HTMLButtonElement>("[data-onb]", side).forEach(b => (b.onclick = () => {
      if (b.dataset.onb === "replay") ctx.actions.onboarding.replay();
      else { app.go("today"); ctx.actions.onboarding.tour(); }
    }));
  }
  function paint() { const m = app.m(); paintHead(m); paintSide(); }

  app.settings = {
    onShow() { paint(); app.account.claim(must("#set-acct")); },
    onChange(_m: ViewModel, c: Change) {
      if (app.view !== "settings") return;
      if (c.scopes.some(s => s === "prefs" || s === "run" || s === "calendar" || s === "board" || s === "notes")) paint();
    },
  };
}
