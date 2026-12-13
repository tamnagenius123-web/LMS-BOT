// check.mjs --modes onboarding (DP03.3 U7): the first-run stage, its gate and its landings, rules O1–O18, K1–K2,
// R3C1–R3C6, R5A–R5E, R7A–R7D, R8A–R8E and overview of docs/design/ui/v3/ONBOARDING.md §13 (SPEC §8.2) with decision 1
// on O8(a) (and 'run': a journey that throws fails its row). Groups (--groups; every one of them without it): main, dark,
// reduced, exits (O6, O13, the rising dock's O12; overview, repair r8), drop (O15), gate (O8 a–c, O13), needs (O17,
// O13) and the repair groups gate2 (O8 d–f), gate3 (O12, O3), gate4 (O8 g1–g6), keys (K1), connected (K2), r3c
// (R3C1–R3C6), r5 (R5A–R5E), r7 (R7A–R7D), r8 (R8A–R8E); every journey row also carries the frame and record rules
// (O3–O5, O7, O9, O10, O12, O14, O16, O18) of the frames it walked. Loaded by check.mjs only for this mode, so the
// preview and live modes run exactly as before.
// Every journey is a fresh browser context (empty storage), options a–d × 1440 · 390 (r7 also 360×740, and c at
// 1366×768; r8 1366×768, 1280×720, 1280×732, 1536×738, 390×560, 360×740 and 390×844), preview
// (?mode=preview) and the normal URL over the mocked signed-out gateway; a load carries ?onboarding=0 only where a journey
// needs the page without the stage (O15's control, O17, gate2 (f), gate4 g2·g5, r5's and r7's sheet and 설정 journeys).
// The rules read only the DOM contract (§4: #lms-onboarding[data-mode][data-step], [data-lms-example], html[data-lms-onb],
// [data-lms-region], [data-lms-item], [data-lms-slot="example"], [data-lms-mascot] / [data-lms-mascot-flight],
// #live-connection) plus the visible words of §9–§10 and the stage's own buttons ([data-command] in 00–03); the gate and
// the landings are found by their words, so the standalone gate sheet (U2/U3) and the stage's own gate (U5) are judged alike.
//   O1  first visit: #lms-onboarding[data-step="arrive"] shown, #app inert, no visible text in #app
//   O2  first five seconds: visible text elements on screen ≤ 30 (1440) / 24 (390), targets ≤ 6, text ≥ 16px names
//       '숭실' and 'LMS', and with no input the proof card's title turns to the verdict within 3.0 s of the load event
//   O3  every visible [data-lms-example] holds a visible '예시' chip; from 01 through 04 a visible '예시 화면' chip
//   O4  (live) [data-lms-example] only inside #lms-onboarding or [data-lms-slot="example"]; no fixture marker in the page
//       (check.mjs leak) at any frame; at start, the stage corpus (example, 00, beats, stage words) × markers = 0
//   O5  while the stage or gate is up, no visible reachable input/textarea outside #live-connection; ≤ 1 password field
//       anywhere; no storage key or value holds test-student or the typed password; a password typed at the stage's
//       gate and left there (나중에 연결) is gone from the field once the section is home
//   O6  the main path reaches the gate in ≤ 6 clicks; 00 건너뛰기 and 00 Esc each land on today with no stage and
//       completed:true, and a reload shows no stage; 00 바로 학교 계정 연결 → data-step="gate"; 02 pick + reload → the
//       same step's end state, the resume toast, and 300 ms after load no running transform animation; the gate's
//       나중에 연결 (live) lands on today, completed:true; the preview gate's primary lands on 착지 C
//   O7  the record sits under the mode's own key only (lms-bot.v1.onboarding / lms-bot.v1.live.onboarding), passes
//       core's guard (flow.ts isOnboardingRecord, bundled) and has exactly §3's fields
//   O8  (live mocks, the gateway's real shapes) (a) verified + not_started: 0 POST /api/student/collect before
//       [첫 읽기 시작], exactly 1 after (answered by a committed view with its stored round), then 착지 A with the strip's
//       [data-lms-item] words = the test course names; (b) the unverified submission's answer (state unconnected,
//       credential absent: nothing is stored), then no session (GET connection 200 unconnected, overview 401): the gate
//       says '이번 연결은 아직 확인되지 않았어요', [오늘로 가기] → 착지 B ('아직 아무것도 읽지 않았어요'), no collect,
//       never '저장했어요'; (c) the rejected answer (state failed, credential absent), then no session: still at the gate,
//       the refusal shown, password empty; group gate2 (repair r2, block at the end): (d) the section's own [수집 시작]
//       held at the stage's gate — no consent line, no lit [첫 읽기 시작]; (e) a verified answer, then 503 for the
//       collect and every read — the gate leaves '학교 로그인을 확인했어요'; (f) the standalone sheet reopened after an
//       unverified answer paints the current connection (the form, not the old verdict)
//   O9  exactly one visible [data-lms-mascot] in every frame; a flight copy carries data-lms-mascot-flight only
//   O10 no console/page error, no horizontal scroll, no visible Hangul under 12px (skip path, gate sheet, dark included)
//   O11 reduced motion along the main path: no transform/translate/scale/rotate keyframes outside #app (the stage, gate
//       and landing are core's; the option's own motion is logged as a note, not judged), no infinite animation, and
//       the gate's words equal the unreduced run's
//   O16 (below) composites translucent layers up to the first opaque one; a gradient highlight counts as its first colour
//   O12 each step's key elements (card titles, candidate chips, board button, gate h2, form submit) hit-test to
//       themselves once scrolled to centre; at the stage's full scroll no scene text sits under the dock; the mascot's
//       box overlaps no text box; after an example choice (02 pick, 03 board) the chosen control and the toast's button
//       hit-test to themselves where they stand (no scroll); while the landing's dock is up, with today's scrollers at
//       their full scroll no #app text sits under it; the landing dock rises without moving sideways
//   O13 after each move focus is on the step's h2 (#lms-onb-step-title), at the gate on the id field (live) or the
//       gate's heading (preview), after an exit inside #app; at 390 Tab never leaves the gate sheet; (repair r6, groups
//       gate and gate2 (f)) while a gate holds the section the id field's computed description (CDP Accessibility)
//       carries the gate's trust line, and given back its aria-describedby is what it was before the gate borrowed it
//   O14 at most one visible 나중에 연결 at the gate; no toast once the step has moved
//   O15 while the first-visit stage is up, no option's morning-drop curtain plays (?drop=1) and the day key is unspent;
//       the control (?drop=1&onboarding=0, preview) must see the curtain, or the rule cannot be trusted
//   O16 stage text under 18px has 4.5:1 against its nearest opaque background
//   W42 (DP04.42, main) what the stage says a connection reads is what the gateway composes: 00 names 마감 날짜 후보 as
//       readable now; the live gate's first-read line lists 마감 날짜 후보(확인 전); no line names a bare 마감 or 준비 중 · 마감
//   O17 live signed-out and unverified with ?onboarding=0: a real mouse click on today's needs button opens
//       #lms-onboarding[data-mode="gate"] holding #live-connection, and the hash never becomes #settings
//   K1  (group keys, repair r2, r6) while the stage is up, at 00 and at its gate with focus on <body>, Ctrl+K, '/',
//       Ctrl+J, 'g c' and '[' never reach the hidden option (same step, hash and record); 'g c' and Ctrl+K ~100 ms into
//       a landing (the stage still on screen, #app inert) reach nothing; after a landing no option palette or panel is
//       open in #app and 'g c' reaches the option again; the stage's own keys still work (Enter and Space cut 00's proof
//       card; live: typing in the gate's id field, Esc there keeps the gate and the record, Enter in the password field
//       submits once; Esc outside the form is 나중에 연결)
//   K2  (group connected, repair r2) a verified student with a stored round on the default URL: sampled every 100 ms
//       from navigation the stage never shows, #app is never inert and the hash stays ''; the record ends exit 'returning'
//   R3C1–R3C6 (group r3c, repair r3 lane C) 00's identity line from the first frame; the dock's n/3 counter agrees with
//       its bar and the last cell says 연결; 00's skip names what it skips; the proof card's '원래 제목' label and ↻ row;
//       (> 640 px) 03's board toast covers no scene text or dock content; the LCD's tiles padded alike, D-n's D in the UI face
//   gate4 (repair r4, O8 g1–g6): the page's one gate memory — a fresh account after 연결 해제 hears no old first read;
//       the section's own [수집 시작] during the re-read counts; the stage's lost first read is the sheet's too; 04 after
//       the sheet's verdict paints the current connection; a double-click on the sheet's [첫 읽기 시작] keeps it open; the
//       section's retry running is said as such (block at the end of runOnboarding)
//   gate3 (r3 lane D, O12): at 390, normal and reduced motion, the stage gate's [연결하기] and [취소] (and the focused
//       field) hit-test to themselves, between the top bar and the dock (r5: a button below the folded dock, where the
//       tabbar stepped away, does not count), once the student taps the id field the gate focused (repair r5: before that the
//       gate shows its title and trust block first, R5A) — after the form opens, after a reload at the gate — and with
//       the viewport at 508; (O3) the preview gate has no button that opens the synthetic developer dialog
//   r5 (repair r5, block at the end): R5A the gate's arrival view, R5B its view after a refusal, R5C no line said twice
//       (the section's status inside a gate, the dock beside the gate's title; 설정 unchanged), R5D (main path) 03's board
//       button says '보드에 올렸어요' and is pressed once the dock boarded it, R5E (03 boarded and 04) the example menu's
//       visible badges read '예시 n', with '예시' drawn over 640 px. O12's open-form rule on
//       a stage frame where the gate arrives or answers (expect.arrival) judges the whole form when it fits under the
//       gate's title in the band, else the focused field only
//   O18 (§12) every visible target of core's layers (the stage, the gate, the landing's dock, the live example slot) is
//       at least 32×32 px wide (> 640px) and 44×44 px narrow
//   overview (group exits, live; repair r8 merge-1) 00 → 바로 학교 계정 연결 on a fresh load sends GET
//       /api/student/overview once before 04 and exactly twice once 04 has opened (LiveSource.refresh, repair R15): the
//       one exception to LIVE.md §5's one read per load, which check.mjs's live 'overview' row keeps with ?onboarding=0
//   r7 (repair r7, block at the end): R7A the gate's arrival keeps the focused id field and the first trust line in
//       the band at 360×740 and 390×844 (WCAG 2.2 2.4.11), R7B the landing dock steps aside under an option's palette or
//       panel and comes back (c's in-flow panel at 1366×768 too; b's sticky panel as the page scrolls, repair r9b),
//       R7C the example menu reads '캘린더 · 예시 1', R7D the id field is described by the trust block's first two lines
//   r8 (repair r8 A, block at the end): R8A the gate's arrival at 1366×768, 1280×720 and 390×560 (the focused id row,
//       the [연결하기] row KEEP_GAP above the dock when it fits, no sliver at the top bar), R8B no scroll on the first
//       touch after it, R8C the stage's scroll goes one way while the gate arrives and answers, R8D a key after the
//       student scrolled the stage back up brings [연결하기] KEEP_GAP above the dock with no sliver at the top bar, R8E
//       03 → 04 in normal motion only glides (the click itself moves nothing, 03 scrolled down too)
// Rows land in check.mjs's report.json with mode "onboarding"; screenshots as onb-<journey>-<frame>.png.
import { join } from "node:path";
import { markerHits } from "./fixture-markers.mjs";

const PASSWORD = "onb-check-secret-pw";
const NAV_MS = { settle: 6000 };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** In-page: everything one stable frame is judged on (no field value is read but the password's emptiness). */
const frameProbe = () => {
  const root = document.querySelector("#lms-onboarding"), app = document.querySelector("#app");
  const seen = el => !!el && el.isConnected && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    && !el.closest("[hidden], dialog:not([open])") && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
  const ownText = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim();
  const desc = el => !el ? null : el === document.body ? "body" : el.id ? "#" + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  const leaves = scope => [...(scope?.querySelectorAll("*") ?? [])].filter(el => !el.closest("script, style, template") && ownText(el) && seen(el));
  const onScreen = el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  const stageUp = !!root && !root.hidden && seen(root) && !!root.dataset.mode;
  const step = stageUp ? root.dataset.step ?? null : null, mode = stageUp ? root.dataset.mode : null;
  // examples
  const examples = [...document.querySelectorAll("[data-lms-example]")];
  const chipless = examples.filter(seen).filter(ex => ![...ex.querySelectorAll("*")].some(c => /^예시(\s|$)/.test(ownText(c)) && seen(c))).map(desc);
  const stray = examples.filter(ex => !ex.closest("#lms-onboarding, [data-lms-slot='example']")).map(desc);
  const screenChip = stageUp && [...root.querySelectorAll("*")].some(c => ownText(c) === "예시 화면" && seen(c));
  // fields
  const fields = [...document.querySelectorAll("input:not([type=hidden]), textarea")].filter(el => seen(el) && !el.closest("#live-connection") && !el.closest("[inert]")).map(desc);
  const pw = document.querySelector('#live-connection input[type="password"]');
  // mascots
  const mascots = [...document.querySelectorAll("[data-lms-mascot]")].filter(seen);
  const badFlight = document.querySelectorAll("[data-lms-mascot-flight][data-lms-mascot]").length;
  const textRects = [];
  for (const el of leaves(document.body)) for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) {
    const rg = document.createRange(); rg.selectNodeContents(n);
    for (const r of rg.getClientRects()) if (r.width > 1 && r.height > 1) textRects.push({ r, el, t: n.textContent.trim().slice(0, 16) });
  }
  // A real overlap: at the overlap's centre both the mascot and the text are painted, i.e. no opaque layer (or other image)
  // lies over either one there. The fixed dock over the scrolled scene, or the gate sheet over the option's mascot,
  // hides one of them: not an overlap (the dock rule judges the first). pointer-events are lifted for the probe only.
  const opaque = e => { const m = getComputedStyle(e).backgroundColor.match(/rgba?\(([^)]+)\)/); const p = m ? m[1].split(/[ ,/]+/).filter(Boolean).map(Number) : [0, 0, 0, 0]; return (p[3] ?? 1) >= 0.99; };
  const covered = (x, other, stack) => {
    const i = stack.indexOf(x);
    return i < 0 || stack.slice(0, i).some(e => e !== other && !e.contains(x) && !x.contains(e) && !other.contains(e) && (opaque(e) || e.tagName === "IMG"));
  };
  const overlaps = [];
  for (const m of mascots) {
    const a = m.getBoundingClientRect();
    for (const { r, el, t } of textRects) {
      const x0 = Math.max(a.left, r.left), x1 = Math.min(a.right, r.right), y0 = Math.max(a.top, r.top), y1 = Math.min(a.bottom, r.bottom);
      if (x1 - x0 <= 2 || y1 - y0 <= 2) continue;
      const pe = [m.style.pointerEvents, el.style.pointerEvents];
      m.style.pointerEvents = "auto"; el.style.pointerEvents = "auto";
      const stack = document.elementsFromPoint((x0 + x1) / 2, (y0 + y1) / 2);
      m.style.pointerEvents = pe[0]; el.style.pointerEvents = pe[1];
      if (!covered(m, el, stack) && !covered(el, m, stack)) overlaps.push(t);
    }
  }
  // contrast (stage text under 18px against the nearest opaque background; semi-transparent layers composited)
  const rgba = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const over = (top, bottom) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + bottom[i] * (1 - a)).concat(1); };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  // a highlight drawn as a gradient (the verdict span's mark) is that element's background too: its first colour stop
  const paint = e => { const cs = getComputedStyle(e), g = /gradient/.test(cs.backgroundImage) && cs.backgroundImage.match(/rgba?\([^)]+\)/); return g ? rgba(g[0]) : rgba(cs.backgroundColor); };
  const bgOf = el => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = paint(e); if (c[3] > 0) layers.push(c); if (c[3] >= 0.99) break; }
    let base = layers.length && layers[layers.length - 1][3] >= 0.99 ? layers.pop() : [255, 255, 255, 1];
    for (const l of layers.reverse()) base = over(l, base);
    return base;
  };
  const lowContrast = [];
  if (stageUp) for (const el of leaves(root)) {
    const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
    if (fs >= 18 || !/[가-힣A-Za-z0-9]/.test(ownText(el))) continue;
    const bg = bgOf(el), fg = over(rgba(cs.color), bg), L1 = lum(fg), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (ratio < 4.5) lowContrast.push(`${ratio.toFixed(2)} «${ownText(el).slice(0, 18)}» ${fs}px`);
  }
  // O1 / O2
  const appText = app ? leaves(app).filter(onScreen).length : 0;
  const stageLeaves = stageUp ? leaves(root).filter(onScreen) : [];
  const targets = stageUp ? [...root.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])")].filter(el => seen(el) && onScreen(el) && !el.closest("[inert]")).length : 0;
  const large = stageLeaves.filter(el => parseFloat(getComputedStyle(el).fontSize) >= 16).map(el => el.textContent).join(" ");
  const toasts = stageUp ? [...root.querySelectorAll(".lms-onb-toast")].filter(seen).length : 0;
  // O18: core's targets (§12): 32 px wide, 44 px at 640 px and under, both sides
  const minTarget = innerWidth <= 640 ? 44 : 32;
  const smallTargets = [...document.querySelectorAll("#lms-onboarding, #lms-onb-land, #app [data-lms-slot='example']")]
    .flatMap(s => [...s.querySelectorAll("button, summary, a[href], [role=button], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])")])
    .filter(el => seen(el) && onScreen(el) && !el.closest("[inert]"))
    .map(el => [el, el.getBoundingClientRect()]).filter(([, r]) => r.width < minTarget - 0.5 || r.height < minTarget - 0.5)
    .map(([el, r]) => `${(el.textContent || el.getAttribute("aria-label") || el.getAttribute("name") || el.tagName).trim().slice(0, 14)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  const buttons = word => [...document.querySelectorAll("#lms-onboarding button")].filter(b => seen(b) && b.textContent.trim() === word).length;
  const a = document.activeElement;
  return {
    stageUp, step, mode, onb: document.documentElement.dataset.lmsOnb ?? null, hash: location.hash,
    appInert: !!app?.inert, appText, textElements: stageLeaves.length, targets, large,
    chipless: chipless.slice(0, 4), stray: stray.slice(0, 4), examples: examples.filter(seen).length, screenChip,
    fields: fields.slice(0, 4), passwords: document.querySelectorAll('input[type="password"]').length, passwordEmpty: pw ? pw.value === "" : null,
    mascots: mascots.length, badFlight, overlaps: [...new Set(overlaps)].slice(0, 4), lowContrast: lowContrast.slice(0, 6),
    toasts, smallTargets: [...new Set(smallTargets)].slice(0, 4), later: buttons("나중에 연결"), active: desc(a), activeIn: { stage: !!(root && a && root.contains(a)), app: !!(app && a && app.contains(a)),
      stepTitle: a?.id === "lms-onb-step-title", loginId: a?.getAttribute?.("name") === "loginId", heading: /^H[1-3]$/.test(a?.tagName ?? "") },
    text: stageUp ? root.innerText : "", proofTitle: root?.querySelector(".lms-onb-proof__title")?.textContent ?? null,
    hscroll: document.documentElement.scrollWidth - innerWidth,
  };
};

/** In-page, run after frameProbe (it scrolls): key elements hit-test to themselves once centred; at the stage's full
 *  scroll no scene text sits under the dock. Scroll positions are restored. */
const hitProbe = () => {
  const root = document.querySelector("#lms-onboarding");
  const seen = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[hidden]") && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
  if (!root || root.hidden) return { unhit: [], covered: [] };
  // this step's key elements (SPEC §8.2 O12); what the step has made inert (the workspace behind the gate) is not a target
  const KEYS = { arrive: ".lms-onb-proof__title", body: ".lms-onb-proof__title, .lms-onb-card__title",
    video: ".lms-onb-proof__title, .lms-onb-card__title, .lms-onb-cand", board: ".lms-onb-proof__title, .lms-onb-card__title, .lms-onb-cand, .lms-onb-act--board",
    gate: "h2, #live-connection form:not([hidden]) button[type=submit]" };
  const keys = [...root.querySelectorAll(KEYS[root.dataset.step] ?? "h2")].filter(el => seen(el) && !el.closest("[inert]"));
  const saved = [root.scrollTop, scrollY], unhit = [];
  for (const el of keys) {
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const r = el.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (!h || !(h === el || el.contains(h))) unhit.push(`${el.className || el.tagName} «${el.textContent.trim().slice(0, 16)}» under ${h ? h.className || h.tagName : "nothing"}`);
  }
  const covered = [], scene = root.querySelector(".lms-onb__scene"), dock = root.querySelector(".lms-onb__dockwrap");
  if (root.dataset.mode === "stage" && scene && dock) {
    root.scrollTop = root.scrollHeight;
    const boxes = [...dock.children].filter(seen).map(c => c.getBoundingClientRect());
    const fixedUp = el => { for (let e = el; e && e !== root; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return true; return false; };
    for (const el of scene.querySelectorAll("*")) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || !seen(el) || fixedUp(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= innerHeight) continue;
      if (boxes.some(b => Math.min(b.right, r.right) - Math.max(b.left, r.left) > 2 && Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > 2)) covered.push(el.textContent.trim().slice(0, 18));
    }
  }
  root.scrollTop = saved[0]; scrollTo(0, saved[1]);
  return { unhit: unhit.slice(0, 4), covered: [...new Set(covered)].slice(0, 4) };
};

/** In-page: while the landing's dock is up, every #app text that sits under it with today's scrollers (the document and
 *  every vertical scroll container in #app) at their full scroll, i.e. what the student can never scroll clear of it.
 *  A text counts only where it is painted on top with the dock lifted (an opaque layer of the option over it does not).
 *  Scroll positions are restored. */
const landProbe = () => {
  const dock = document.querySelector("#lms-onb-land .lms-onb-landdock"), app = document.querySelector("#app");
  if (!dock || !app || !dock.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  const seen = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[hidden]") && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
  const scrollers = [document.scrollingElement, ...[...app.querySelectorAll("*")].filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1)];
  const saved = scrollers.map(s => s.scrollTop);
  for (const s of scrollers) s.scrollTop = s.scrollHeight;
  const d = dock.getBoundingClientRect(), covered = [];
  dock.style.visibility = "hidden";
  for (const el of app.querySelectorAll("*")) {
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || !seen(el)) continue;
    const r = el.getBoundingClientRect();
    const x0 = Math.max(d.left, r.left), x1 = Math.min(d.right, r.right), y0 = Math.max(d.top, r.top), y1 = Math.min(d.bottom, r.bottom);
    if (x1 - x0 <= 2 || y1 - y0 <= 2) continue;
    const pe = el.style.pointerEvents; el.style.pointerEvents = "auto";
    const h = document.elementFromPoint((x0 + x1) / 2, (y0 + y1) / 2);
    el.style.pointerEvents = pe;
    if (h && (h === el || el.contains(h) || h.contains(el))) covered.push(el.textContent.trim().slice(0, 18));
  }
  dock.style.visibility = "";
  scrollers.forEach((s, i) => { s.scrollTop = saved[i]; });
  return { covered: [...new Set(covered)].slice(0, 4), dock: [d.left, d.top, d.right, d.bottom].map(Math.round) };
};

/** In-page: the controls given (a selector, the first visible match) and every visible toast button hit-test to
 *  themselves where they stand now: nothing is scrolled first (O12 after an example choice). */
const inPlaceProbe = sel => {
  const seen = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[hidden]") && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
  const els = [[...document.querySelectorAll(`#lms-onboarding ${sel}`)].find(seen), ...document.querySelectorAll("#lms-onboarding .lms-onb-toast button")].filter(el => el && seen(el));
  if (!els.length) return [`no visible ${sel}`];
  const bad = [];
  for (const el of els) {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const h = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
    if (!h || !(h === el || el.contains(h))) bad.push(`${el.className || el.tagName} «${el.textContent.trim().slice(0, 14)}» ${h ? "under " + (h.className || h.tagName) : "out of view"}`);
  }
  return bad;
};

/** In-page: the section's form, when it is open inside core's layer (the gate opened it and gave the id field focus),
 *  stands clear where it is: each visible field and button of the form hit-tests to itself at its centre, nothing
 *  scrolled first (O12 at 04 and in the gate sheet). null when no form is open there. `arrival` (the stage's gate as it
 *  arrives or answers, before the student touches the form; repair r5 M1, ONBOARDING.md §10): the gate shows its title
 *  first, so the whole form is judged when it fits under the title between the top bar and the dock, else the field the
 *  gate focused only — the buttons come clear once the student touches the form (group gate3). */
const formInPlaceProbe = arrival => {
  const root = document.querySelector("#lms-onboarding"), form = document.querySelector("#lms-onboarding #live-connection form:not([hidden])");
  const seen = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[hidden]") && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
  if (!form || !seen(form)) return null;
  let els = [...form.querySelectorAll("input, button")].filter(seen);
  if (arrival && root?.dataset.mode === "stage") {
    const top = root.querySelector(".lms-onb-top"), wrap = root.querySelector(".lms-onb__dockwrap"), nav = root.querySelector(".lms-onb-nav");
    const navTop = nav && seen(nav) && nav.getBoundingClientRect().top > innerHeight / 2 ? nav.getBoundingClientRect().top : innerHeight;
    const lo = top && seen(top) ? top.getBoundingClientRect().bottom : 0, hi = Math.min(innerHeight, wrap && seen(wrap) ? wrap.getBoundingClientRect().top : innerHeight, navTop);
    const title = root.querySelector(".lms-gate__title"), row = form.querySelector(":scope > .live-actions");
    if (!(title && row && row.getBoundingClientRect().bottom - title.getBoundingClientRect().top <= hi - lo)) els = els.filter(el => el === document.activeElement);
  }
  const bad = [];
  for (const el of els) {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const h = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
    if (!h || !(h === el || el.contains(h))) bad.push(`${el.getAttribute("name") ?? el.textContent.trim().slice(0, 10)} ${h ? "under " + (String(h.className) || h.tagName).split(" ")[0] : "out of view"} (y ${Math.round(y)})`);
  }
  return bad;
};

/** Init script: every animation the page starts (WAAPI or CSS) that moves, scales or turns something; the drop curtains. */
const recorderInit = () => {
  const moved = new Set(), log = window.__onbMoves = [];
  const moves = kfs => kfs.some(k => ["transform", "translate", "scale", "rotate"].some(p => k[p] !== undefined && k[p] !== "none"));
  const note = a => {
    if (moved.has(a)) return; moved.add(a);
    try {
      const t = a.effect?.target;
      if (moves(a.effect?.getKeyframes?.() ?? [])) log.push({ on: String(t?.className || t?.tagName || "?").slice(0, 40), option: !!t?.closest?.("#app") });
    } catch { /* detached */ }
  };
  const orig = Element.prototype.animate;
  Element.prototype.animate = function (...args) { const a = orig.apply(this, args); note(a); return a; };
  setInterval(() => document.getAnimations?.().forEach(note), 40);
  window.__onbDrop = { curtain: false };
  const look = () => {
    if (document.getElementById("drop-curtain") || document.querySelector(".dropping") || document.getElementById("curtain")?.style.opacity === "1"
      || (document.getElementById("d-curtain") && !document.getElementById("d-curtain").hidden)) window.__onbDrop.curtain = true;
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
};

export async function runOnboarding(env) {
  const { browser, port, outDir, options, results, markers, probe, liveProbe, view, TEST_COURSES, COVERING, BLOCKED_REASON, LIVE_NOW, web, groups, corpus: withCorpus = true } = env;
  const origin = `http://127.0.0.1:${port}`;
  const want = g => !groups || groups.includes(g);
  const SIGNED_OUT = { connection: [200, { state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null }],
    overview: [401, { status: "sign_in_required" }], other: [401, { status: "sign_in_required" }] };
  const UNVERIFIED = { connection: [200, view({ verification: { status: "unavailable", reason: BLOCKED_REASON }, collection: { status: "not_started", reason: null } })],
    overview: [403, { status: "forbidden" }], other: [403, { status: "forbidden" }] };
  // What POST /api/student/connect answers for a submission it could not verify or that the school refused
  // (workers/gateway/src/student-connection.ts): it describes the attempt and stores nothing (credential absent, no
  // session), so every read after it is the signed-out visitor's again.
  const attempt = (state, verification) => [200, { state, loginId: "test-student", credential: "absent", verification,
    collection: { status: "not_started", reason: null }, updatedAt: "2026-09-15T01:17:30.000Z" }];

  // ---------- core, bundled: the guard and the stage corpus ----------
  const { build } = await import("esbuild");
  const entry = ["export { isOnboardingRecord } from './src/core/onboarding/flow.ts';", "export { exampleStrings } from './src/core/onboarding/example.ts';",
    "export { arriveStrings } from './src/core/onboarding/stage-arrive.ts';", "export { beatStrings } from './src/core/onboarding/stage-beats.ts';",
    "export { stageStrings } from './src/core/onboarding/stage.ts';"].join("\n");
  const out = await build({ stdin: { contents: entry, resolveDir: web, loader: "ts" }, bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent" });
  const core = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
  const corpus = [...core.exampleStrings(), ...core.arriveStrings(), ...core.beatStrings(), ...core.stageStrings()];
  const corpusHits = markerHits(corpus.join("\n"), markers);
  if (withCorpus) report({ name: "onb-corpus", checks: { O4: corpusHits.length ? "FAIL" : "ok" } }, { O4: corpusHits.length ? [`corpus × markers: ${corpusHits.join(", ")}`] : [] }, `${corpus.length} strings × ${markers.length} markers`);
  const FIELDS = "completed,example,exit,skipped,step,tour,updatedAt,v";

  function report(row, notes, extra = "") {
    results.push({ ...row, mode: "onboarding", notes });
    const bad = Object.entries(row.checks).filter(([, v]) => v === "FAIL").map(([k]) => k);
    const why = bad.map(k => `${k}: ${(notes[k] ?? []).slice(0, 2).join(" | ")}`).join(" ;; ");
    console.log(`${bad.length ? "FAIL" : " ok "} ${row.name.padEnd(34)} ${Object.entries(row.checks).map(([k, v]) => k + ":" + v).join(" ")}${extra ? "  " + extra : ""}${bad.length ? "  " + why.slice(0, 900) : ""}`);
  }

  /** One journey: a fresh context, its page, a stateful mock gateway (live), and the row its frames are judged into. */
  async function journey(name, { mode, option, width, height = width === 390 ? 844 : 900, theme = "", reduced = false, query = "", gw = SIGNED_OUT }, walk) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: reduced ? "reduce" : "no-preference" });
    await ctx.addInitScript(recorderInit);
    const page = await ctx.newPage(), errors = [], g = { ...gw, calls: [], onConnect: null, onCollect: null };
    page.on("console", m => { if (m.type() === "error" && !(mode === "live" && /^Failed to load resource/.test(m.text()))) errors.push(m.text().slice(0, 160)); });
    page.on("pageerror", e => errors.push("pageerror: " + e.message.slice(0, 160)));
    if (mode === "live") {
      await page.clock.setFixedTime(LIVE_NOW);
      const answer = async route => {
        const req = route.request(), u = new URL(req.url()), key = req.method() + " " + u.pathname;
        g.calls.push(key);
        let a;
        if (key === "POST /api/student/connect") { const n = g.onConnect?.(); a = n ? n.answer : [400, { status: "invalid" }]; if (n) Object.assign(g, n.after); await sleep(250); }
        else if (key === "POST /api/student/collect") { const n = g.onCollect?.(); a = n ? n.answer : g.other; if (n) Object.assign(g, n.after); }
        else if (key === "GET /api/student/connection") a = g.connection;
        else if (key === "GET /api/student/overview") a = g.overview;
        else a = g.other;
        await route.fulfill({ status: a[0], contentType: "application/json", body: JSON.stringify(a[1]) }).catch(() => undefined);
      };
      await page.route(`${origin}/api/**`, answer);
      await page.route(`${origin}/memory/**`, answer);
    }
    const q = new URLSearchParams({ ui: option });
    if (theme) q.set("theme", theme);
    const url = (mode === "preview" ? `${origin}/index.html?mode=preview&${q}` : `${origin}/?${q}`) + (query ? "&" + query : "");
    const row = { name, checks: {} }, notes = {};
    const judge = (rule, ok, detail) => {
      if (ok) { if (row.checks[rule] !== "FAIL") row.checks[rule] = "ok"; return; }
      row.checks[rule] = "FAIL"; (notes[rule] ??= []).push(detail);
    };
    let frames = 0;
    /** One stable frame: wait for the stage's finite animations, then judge every rule that holds at any frame. */
    const frame = async (label, expect = {}) => {
      // core's own finite motion: the stage, the gate, the landing layer and its mascot flight, and what the landing moves
      // in #app (the option's mascot, its [data-lms-region] cells). The option's ambient motion never settles a frame.
      // Stable = quiet for 400 ms on end: a move that starts a frame or a timer after the click is not missed.
      await page.evaluate(() => { window.__onbQuiet = 0; });
      await page.waitForFunction(() => {
        const busy = !!document.querySelector("[data-lms-mascot-flight]") || document.getAnimations().some(a => {
          const t = a.effect?.target;
          return a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity
            && (!t?.closest?.("#app") || !!t.closest("[data-lms-mascot], [data-lms-region]"));
        });
        // counted in polls (100 ms apart), not by the page's clock: page.clock fixes the live page's Date and timers' time
        window.__onbQuiet = busy ? 0 : (window.__onbQuiet ?? 0) + 1;
        return window.__onbQuiet >= 5;
      }, null, { timeout: NAV_MS.settle, polling: 100 }).catch(() => undefined);
      const f = await page.evaluate(frameProbe), p = await page.evaluate(probe), h = await page.evaluate(hitProbe);
      const store = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
      await page.screenshot({ path: join(outDir, `onb-${name}-${String(++frames).padStart(2, "0")}-${label}.png`) });
      const at = `${label}:`;
      const onStage = f.stageUp && f.mode === "stage";
      judge("O9", p.mascots === 1 && f.badFlight === 0, `${at} mascots=${p.mascots} flight+mascot=${f.badFlight}`);
      judge("O10", !errors.length && p.hscroll <= 0 && !p.small.length, `${at} errors=${errors.slice(0, 2).join(" / ")} hscroll=${p.hscroll} small=${p.small.slice(0, 2).join(" / ")}`);
      // '예시 화면' through 01–03 and at the 04 the example led to (expect.screen); the needs band's standalone gate shows no example
      const screen = expect.screen || (onStage && ["body", "video", "board"].includes(f.step ?? ""));
      judge("O3", !f.chipless.length && (!screen || f.screenChip),
        `${at} examples without a visible 예시 chip=${f.chipless.join(",")} 예시 화면=${f.screenChip} step=${f.step} mode=${f.mode}`);
      if (mode === "live") {
        const l = await page.evaluate(liveProbe, markers);
        judge("O4", !f.stray.length && !l.leaks.length, `${at} stray=${f.stray.join(",")} leaks=${l.leaks.slice(0, 4).join(",")}`);
      }
      const raw = JSON.stringify(store);
      if (f.stageUp) judge("O5", !f.fields.length, `${at} fields outside #live-connection=${f.fields.join(",")}`);
      judge("O5", f.passwords <= 1 && !raw.includes("test-student") && !raw.includes(PASSWORD), `${at} passwords=${f.passwords} storage holds the id or password`);
      // O7: the mode's own key, core's guard, exactly §3's fields; never the other mode's key
      const mine = mode === "live" ? "lms-bot.v1.live.onboarding" : "lms-bot.v1.onboarding", other = mode === "live" ? "lms-bot.v1.onboarding" : "lms-bot.v1.live.onboarding";
      const kv = new Map([...store.session, ...store.local]);
      if (kv.has(mine)) {
        let rec = null; try { rec = JSON.parse(kv.get(mine)); } catch { /* judged below */ }
        judge("O7", !!rec && core.isOnboardingRecord(rec) && Object.keys(rec).sort().join() === FIELDS && Object.keys(rec.example ?? {}).sort().join() === "boarded,pick",
          `${at} ${mine}=${String(kv.get(mine)).slice(0, 120)}`);
      } else if (expect.record !== false) judge("O7", !f.stageUp, `${at} no ${mine} while the stage is up`);
      judge("O7", !kv.has(other), `${at} the other mode's key ${other} is written`);
      if (onStage) {
        judge("O12", !h.unhit.length && !h.covered.length && !f.overlaps.length, `${at} unhit=${h.unhit.join(" / ")} under the dock=${h.covered.join(",")} mascot over text=${f.overlaps.join(",")}`);
        judge("O16", !f.lowContrast.length, `${at} ${f.lowContrast.join(" / ")}`);
      } else if (f.stageUp) {
        judge("O12", !h.unhit.length && !f.overlaps.length, `${at} unhit=${h.unhit.join(" / ")} mascot over text=${f.overlaps.join(",")}`);
        judge("O16", !f.lowContrast.length, `${at} ${f.lowContrast.join(" / ")}`);
      }
      // the landing's dock (U1): nothing of today stays under it once today is scrolled to its end
      const land = await page.evaluate(landProbe);
      if (land) judge("O12", !land.covered.length, `${at} under the landing dock ${land.dock.join(",")} at full scroll=${land.covered.join(",")}`);
      // after an example choice: the chosen control and the toast's own button stand clear where they are (U3)
      if (expect.choice && f.stageUp) { const bad = await page.evaluate(inPlaceProbe, expect.choice); judge("O12", !bad.length, `${at} in place: ${bad.join(" / ")}`); }
      // the form the gate opened (its id field focused) stands clear of the dock and the top bar where it is (integration)
      const form = f.stageUp ? await page.evaluate(formInPlaceProbe, !!expect.arrival) : null;
      if (form) judge("O12", !form.length, `${at} the open form in place: ${form.join(" / ")}`);
      judge("O18", !f.smallTargets.length, `${at} targets under ${width <= 640 ? 44 : 32}px: ${f.smallTargets.join(" / ")}`);
      if (f.stageUp && expect.moved) judge("O14", f.toasts === 0, `${at} ${f.toasts} toast(s) after the step moved`);
      if (f.stageUp && f.step === "gate") judge("O14", f.later <= 1, `${at} ${f.later}× 나중에 연결`);
      return f;
    };
    /** The landing dock's rise (U4): sampled every animation frame from before the click that lands until the next
     *  stable frame; while it is painted (opacity > 0.05) its left and right edges must not move. */
    const riseStart = () => page.evaluate(() => {
      const log = window.__onbRise = []; window.__onbRiseStop = false;
      const tick = () => {
        const d = document.querySelector("#lms-onb-land .lms-onb-landdock");
        if (d && +getComputedStyle(d).opacity > 0.05) { const r = d.getBoundingClientRect(); log.push([Math.round(r.left), Math.round(r.right)]); }
        if (!window.__onbRiseStop && log.length < 600) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const riseJudge = async label => {
      const log = await page.evaluate(() => { window.__onbRiseStop = true; return window.__onbRise ?? []; });
      if (!log.length) return;
      const ls = log.map(x => x[0]), rs = log.map(x => x[1]);
      judge("O12", Math.max(...ls) - Math.min(...ls) <= 2 && Math.max(...rs) - Math.min(...rs) <= 2,
        `${label}: the landing dock moved sideways while it rose: left ${Math.min(...ls)}–${Math.max(...ls)} right ${Math.min(...rs)}–${Math.max(...rs)} over ${log.length} frames`);
    };
    const ctl = {
      page, g, errors, judge, frame, url, riseStart, riseJudge,
      click: async loc => { await loc.click({ timeout: 4000 }); },
      dock: () => page.locator("#lms-onboarding .lms-onb-dock button[data-command]:not([data-command='skip'])").first(),
      button: word => page.locator("#lms-onboarding button:visible", { hasText: word }).first(),
      record: () => page.evaluate(k => { try { return JSON.parse(localStorage.getItem(k) ?? sessionStorage.getItem(k) ?? "null"); } catch { return null; } }, mode === "live" ? "lms-bot.v1.live.onboarding" : "lms-bot.v1.onboarding"),
      calls: key => g.calls.filter(c => c === key).length,
    };
    try {
      await walk(ctl);
    } catch (e) { judge("run", false, e.message.split("\n")[0].slice(0, 200)); }
    report(row, notes);
    await ctx.close();
  }

  /** Lands on today with no stage: hash '' or #today and #app usable. */
  const onToday = f => !f.stageUp && (f.hash === "" || f.hash === "#today") && !f.appInert;
  const loaded = async (c, query) => {
    await c.page.goto(query === undefined ? c.url : c.url + query, { waitUntil: "load" });
    await c.page.evaluate(() => document.fonts.ready);
  };

  /** The main path 00 → 01 → 02 (pick) → 03 (board) → gate, judged at every frame; then the gate's exit. */
  const mainPath = (mode, option, width, opts = {}) => journey(`${mode}-${option}-${width}${opts.theme ? "-dark" : ""}${opts.reduced ? "-reduced" : ""}`, { mode, option, width, ...opts }, async c => {
    const { page, judge, frame } = c;
    // O2: with no input the proof card turns within 3.0 s of the load event (timed from here: page.clock fakes the page's own clocks)
    await page.goto(c.url, { waitUntil: "load" });
    const t0 = Date.now();
    let turnAt = null;
    while (Date.now() - t0 < 4500) {
      if (await page.evaluate(() => document.querySelector("#lms-onboarding .lms-onb-proof__title")?.textContent) === "자료구조, 오늘 3-4교시 휴강") { turnAt = Date.now() - t0; break; }
      await sleep(30);
    }
    await page.evaluate(() => document.fonts.ready);
    const f0 = await frame("00");
    const drop = await page.evaluate(o => ({ curtain: window.__onbDrop.curtain, key: sessionStorage.getItem(`lms-bot.v1.${o}.drop`) }), option);
    judge("O1", f0.stageUp && f0.mode === "stage" && f0.step === "arrive" && f0.appInert && f0.appText === 0, `00: stage=${f0.mode}/${f0.step} #app inert=${f0.appInert} visible text in #app=${f0.appText}`);
    const maxText = width === 390 ? 24 : 30;
    judge("O2", f0.textElements <= maxText && f0.targets <= 6 && f0.large.includes("숭실") && f0.large.includes("LMS") && turnAt !== null && turnAt <= 3000,
      `00: text elements=${f0.textElements}/${maxText} targets=${f0.targets}/6 ≥16px has 숭실=${f0.large.includes("숭실")} LMS=${f0.large.includes("LMS")} card turned at=${turnAt === null ? "never" : Math.round(turnAt) + "ms"}`);
    judge("O15", !drop.curtain && !drop.key, `00: curtain=${drop.curtain} day key=${drop.key}`);
    // capability lines only: the example screens' own 마감 labels are the example's, not a claim about the server
    const claims = t => t.split("\n").filter(l => /읽을 수 있는|첫 읽기로 보이는|준비 중/.test(l));
    const bareDeadline = t => claims(t).filter(l => l.includes("마감") && !l.includes("마감 날짜 후보"));
    const arrival = f0.text.split("\n").find(l => l.includes("읽을 수 있는")) ?? null;
    judge("W42", arrival === "지금 읽을 수 있는 것은 내 시간표·공지 본문·마감 날짜 후보예요 · 강의 영상은 준비 중이에요" && !bareDeadline(f0.text).length,
      `00: arrival line=${JSON.stringify(arrival)} bare 마감=${JSON.stringify(bareDeadline(f0.text))}`);
    let clicks = 0;
    const go = async (loc, label, expect) => { clicks++; await c.click(loc); return frame(label, { moved: true, ...expect }); };
    const f1 = await go(page.locator("#lms-onboarding [data-command='advance']").first(), "01");
    judge("O13", f1.activeIn.stepTitle, `01: focus=${f1.active}`);
    const f2 = await go(c.dock(), "02");
    judge("O13", f2.activeIn.stepTitle, `02: focus=${f2.active}`);
    clicks++; await c.click(page.locator("#lms-onboarding [data-pick='this-week']").first()); await frame("02-picked", { choice: "[data-pick='this-week']" });
    const f3 = await go(c.dock(), "03");
    judge("O13", f3.activeIn.stepTitle, `03: focus=${f3.active}`);
    clicks++; await c.click(c.dock()); await frame("03-boarded", { choice: ".lms-onb-act--board" });
    const fg = await go(c.dock(), "gate", { screen: true, arrival: true });
    judge("O6", fg.stageUp && fg.step === "gate" && clicks <= 6, `gate: reached=${fg.stageUp && fg.step === "gate"} in ${clicks} clicks`);
    // 04 is the stage's own gate (§10: the '필요해요' cell under the summary band), not the needs band's standalone sheet
    judge("O3", fg.mode === "stage", `gate: drawn as data-mode=${fg.mode}, not in the stage`);
    const firstRead = fg.text.split("\n").find(l => l.startsWith("첫 읽기로 보이는 것")) ?? null;
    judge("W42", (mode !== "live" || firstRead === "첫 읽기로 보이는 것 · 내 시간표(과목·요일·교시) · 공지 본문 · 마감 날짜 후보(확인 전)")
      && !bareDeadline(fg.text).length && !/준비 중 · 마감/.test(fg.text), `gate: first-read line=${JSON.stringify(firstRead)} bare 마감=${JSON.stringify(bareDeadline(fg.text))}`);
    judge("O13", mode === "live" ? fg.activeIn.loginId : fg.activeIn.stage && fg.activeIn.heading, `gate: focus=${fg.active}`);
    const moves = await page.evaluate(() => window.__onbMoves.slice());
    if (opts.reduced) {
      const loops = (await page.evaluate(probe)).loops;
      // the stage's, the gate's and the landing's own motion (core); the option's motion is the option's rule (check.mjs motion)
      const own = moves.filter(m => !m.option).map(m => m.on), optionMoves = [...new Set(moves.filter(m => m.option).map(m => m.on))];
      judge("O11", !own.length && !loops.length, `transform keyframes on ${[...new Set(own)].slice(0, 6).join(",")}; infinite=${loops.join(",")} (option's own, not judged here: ${optionMoves.join(",") || "none"})`);
      if (optionMoves.length) console.log(`     note ${mode}-${option}-${width}-reduced: under reduced motion the option moved ${optionMoves.join(", ")} (inside #app)`);
      // the unreduced run of the same option and width walks first in the same invocation (groups main + reduced)
      const base = gateWords.get(`${mode}-${option}-${width}`);
      if (base !== undefined) judge("O11", base === fg.text, `the gate's words differ from the unreduced run`);
      else console.log(`     note ${mode}-${option}-${width}-reduced: no unreduced run in this invocation, the gate's words were not compared`);
    } else gateWords.set(`${mode}-${option}-${width}`, fg.text);
    if (opts.reduced || opts.theme) return;
    // the gate's exit: live 나중에 연결 → today, completed; preview 예시 워크스페이스로 계속 → 착지 C
    if (mode === "live") {
      // the student types, then leaves: the section goes home without the password (U1+U2 review security-1)
      await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
      await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
      await c.riseStart();
      await c.click(c.button("나중에 연결"));
      const fl = await frame("later", { moved: true });
      await c.riseJudge("later");
      judge("O5", fl.passwordEmpty !== false, `later: the password typed at the gate is still in the section's field`);
      const r = await c.record();
      judge("O6", onToday(fl) && r?.completed === true && r?.exit === "later", `later: today=${onToday(fl)} hash=${fl.hash} stage=${fl.mode} record=${JSON.stringify(r)}`);
      judge("O13", fl.activeIn.app, `later: focus=${fl.active}`);
    } else {
      await c.riseStart();
      await c.click(c.button("예시 워크스페이스로 계속"));
      // the landing's words may sit in the stage or in a landing layer of core's own: read the whole page
      const landed = await page.waitForFunction(() => document.body.innerText.includes("여기부터는 예시 워크스페이스예요"), null, { timeout: 2500 }).then(() => true, () => false);
      const fc = await frame("landing-c", { moved: true });
      await c.riseJudge("landing-c");
      const r = await c.record();
      judge("O6", landed && r?.completed === true, `preview gate → 착지 C: dock '여기부터는 예시 워크스페이스예요'=${landed} record=${JSON.stringify(r)} stage=${fc.mode}/${fc.step}`);
    }
    await page.reload({ waitUntil: "load" }); await sleep(1600);
    const fr = await frame("reloaded");
    judge("O6", !fr.stageUp, `reload after completing: stage=${fr.mode}/${fr.step}`);
  });
  const gateWords = new Map();

  /** 00's other ways out: 건너뛰기, Esc, 바로 학교 계정 연결; and 02's resume. */
  const exitsRun = (mode, option, width) => journey(`exits-${mode}-${option}-${width}`, { mode, option, width }, async c => {
    const { page, judge, frame } = c;
    for (const [how, act] of [["skip", () => c.click(page.locator("#lms-onboarding [data-command='skip']").first())], ["esc", () => page.keyboard.press("Escape")]]) {
      await page.context().clearCookies(); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => undefined);
      await loaded(c); await sleep(1200);
      await c.riseStart();
      await act();
      const f = await frame(how, { moved: true });
      await c.riseJudge(how);
      const r = await c.record();
      judge("O6", onToday(f) && r?.completed === true, `00 ${how}: today=${onToday(f)} hash=${f.hash} stage=${f.mode}/${f.step} record=${JSON.stringify(r)}`);
      judge("O13", f.activeIn.app, `00 ${how}: focus=${f.active}`);
      await page.reload({ waitUntil: "load" }); await sleep(1600);
      const fr = await frame(`${how}-reloaded`);
      judge("O6", !fr.stageUp, `reload after 00 ${how}: stage=${fr.mode}/${fr.step}`);
    }
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    // overview (live, LIVE.md §5 with its one exception, repair r8 merge-1): this load reads the overview once; opening
    // the stage's 04 reads it once more (LiveSource.refresh, repair R15), so 00 → 바로 연결 is exactly two GETs.
    const ov = () => c.calls("GET /api/student/overview"), ov0 = ov();
    await loaded(c); await sleep(1200);
    const ovBefore = ov() - ov0;
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    const fc = await frame("connect-now", { moved: true, arrival: true });
    judge("O6", fc.stageUp && fc.step === "gate", `00 바로 연결: stage=${fc.mode}/${fc.step}`);
    if (mode === "live") {
      for (const t0 = Date.now(); ov() - ov0 < 2 && Date.now() - t0 < 2000;) await sleep(50);
      await sleep(300); // a third read would land here
      judge("overview", ovBefore === 1 && ov() - ov0 === 2,
        `00 바로 연결: GET /api/student/overview ×${ovBefore} for the load before 04, ×${ov() - ov0} once 04 opened (1 and 2 expected)`);
    }
    await page.keyboard.press("Escape"); await sleep(400);
    // 02's resume: pick, reload → the same step's end state with the resume toast; no transform motion 300 ms after load
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='advance']").first()); await frame("r-01");
    await c.click(c.dock()); await frame("r-02");
    await c.click(page.locator("#lms-onboarding [data-pick='this-week']").first()); await frame("r-02-picked");
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector("#lms-onboarding")?.dataset.step, null, { timeout: 4000 }).catch(() => undefined);
    await sleep(300);
    const moving = await page.evaluate(() => document.getAnimations().filter(a => a.playState === "running" && a.effect?.target?.closest?.("#lms-onboarding")
      && (a.effect?.getKeyframes?.() ?? []).some(k => k.transform || k.translate || k.scale)).map(a => String(a.effect.target.className || a.effect.target.tagName).slice(0, 30)));
    const fr = await frame("resumed");
    const st = await page.evaluate(() => ({ pressed: document.querySelector("#lms-onboarding [data-pick='this-week']")?.getAttribute("aria-pressed"),
      toast: [...document.querySelectorAll("#lms-onboarding .lms-onb-toast")].some(t => t.checkVisibility() && t.textContent.includes("지난번 보던 곳부터")) }));
    judge("O6", fr.step === "video" && st.pressed === "true" && st.toast && !moving.length, `resume: step=${fr.step} pick pressed=${st.pressed} toast=${st.toast} stage transform animations 300ms after load=${moving.join(",") || 0}`);
    await c.click(c.dock());
    await frame("resumed-03", { moved: true });
  });

  /** O13 (repair r6, the UX re-audit): the section's id field as a screen reader meets it — its aria-describedby and the
   *  description Chromium computes from it (CDP Accessibility), and whether a gate holds it. While a gate (the stage's 04
   *  cell or the sheet) holds the section, the description carries the gate's trust line; given back, the attribute is
   *  what the section's own markup had before any gate borrowed it. */
  const TRUST_FIRST = "LMS-BOT은 바이브코딩 대회 출품작이에요";
  const idField = async page => {
    const dom = await page.evaluate(() => {
      const f = document.querySelector("#live-connection input[name='loginId']");
      return { found: !!f, inGate: !!f?.closest("#lms-onboarding"), attr: f?.getAttribute("aria-describedby") ?? null };
    });
    let desc = null;
    const cdp = await page.context().newCDPSession(page);
    try {
      const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#live-connection input[name='loginId']" });
      if (nodeId) desc = (await cdp.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false })).nodes[0]?.description?.value ?? "";
    } finally { await cdp.detach().catch(() => undefined); }
    return { ...dom, desc, trust: !!desc?.includes(TRUST_FIRST) };
  };
  const described = f => `in gate=${f.inGate} aria-describedby=${JSON.stringify(f.attr)} description=${JSON.stringify((f.desc ?? "").slice(0, 40))}`;

  /** O8: a submit made in the gate (live mocks). */
  const gateRun = (kind, option, width) => journey(`o8${kind}-${option}-${width}`, { mode: "live", option, width }, async c => {
    const { page, g, judge, frame } = c;
    const collects = () => c.calls("POST /api/student/collect");
    if (kind === "a") {
      const notStarted = [200, view({ collection: { status: "not_started", reason: null } })];
      g.onConnect = () => ({ answer: notStarted, after: { connection: notStarted, overview: [200, { status: "awaiting_collection", courses: [], updatedAt: null }], other: [503, { status: "unavailable" }] } });
      // a first read that went through: the gateway answers the committed view with the round it stored
      const read = [200, view({ collection: { status: "committed", reason: null, result: COVERING } })];
      g.onCollect = () => ({ answer: read, after: { connection: read, overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }] } });
    } else {
      const answer = kind === "b" ? attempt("unconnected", { status: "unavailable", reason: BLOCKED_REASON })
        : attempt("failed", { status: "rejected", reason: "아이디 또는 비밀번호가 올바르지 않습니다." });
      g.onConnect = () => ({ answer, after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } });
    }
    await loaded(c); await sleep(1200);
    const own = (await idField(page)).attr; // the section's own markup, before any gate borrowed it
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await frame("gate", { moved: true, arrival: true });
    const held = await idField(page);
    judge("O13", held.inGate && held.trust, `stage gate: the focused id field's description carries the trust line: ${described(held)}`);
    await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
    await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
    await page.locator("#lms-onboarding input[name='password']").press("Enter");
    await page.waitForFunction(() => !document.querySelector("#live-connection form:not([hidden]) input[name=password]") || document.querySelector("#lms-onboarding")?.innerText.includes("거부"), null, { timeout: 3000 }).catch(() => undefined);
    await sleep(900);
    const fa = await frame("answered", { arrival: true });
    if (kind === "a") {
      const before = collects();
      const shown = await c.button("첫 읽기 시작").isVisible();
      if (shown) await c.click(c.button("첫 읽기 시작"));
      await sleep(1500);
      const after = collects();
      const chips = await page.waitForFunction(names => {
        const s = document.querySelector("#lms-onboarding");
        const open = s && !s.hidden && s.dataset.mode && s.dataset.step === "gate";
        const words = [...document.querySelectorAll('#app [data-lms-region="strip"] [data-lms-item]')].filter(e => e.checkVisibility()).map(e => e.textContent);
        return !open && !document.querySelector("#app")?.inert && names.every((n, i) => words[i]?.includes(n)) ? words : false;
      }, TEST_COURSES.map(t => t.name), { timeout: 4000 }).then(h => h.jsonValue(), () => null);
      const fl = await frame("landing-a", { moved: true });
      judge("O8", shown && before === 0 && after === 1 && !!chips, `(a) [첫 읽기 시작] shown=${shown} collect POSTs before=${before} after=${after} 착지 A chips=${JSON.stringify(chips)} stage=${fl.mode}/${fl.step}`);
      const home = await idField(page);
      judge("O13", !home.inGate && home.attr === own, `(a) landed: the section home with its own aria-describedby (${JSON.stringify(own)}): ${described(home)}`);
    } else if (kind === "b") {
      const title = fa.text.includes("이번 연결은 아직 확인되지 않았어요");
      if (await c.button("오늘로 가기").isVisible()) await c.click(c.button("오늘로 가기"));
      const landed = await page.waitForFunction(() => document.body.innerText.includes("아직 아무것도 읽지 않았어요"), null, { timeout: 2500 }).then(() => true, () => false);
      const fl = await frame("landing-b", { moved: true });
      const home = await idField(page);
      judge("O13", !home.inGate && home.attr === own, `(b) landed: the section home with its own aria-describedby (${JSON.stringify(own)}): ${described(home)}`);
      const text = await page.evaluate(() => document.body.innerText);
      judge("O8", title && landed && collects() === 0 && !/저장했어요/.test(fa.text + text), `(b) gate title=${title} 착지 B=${landed} collect POSTs=${collects()} 저장했어요=${/저장했어요/.test(fa.text + text)} stage=${fl.mode}/${fl.step}`);
    } else {
      judge("O8", fa.stageUp && fa.step === "gate" && fa.text.includes("거부") && fa.passwordEmpty === true && collects() === 0,
        `(c) at gate=${fa.stageUp && fa.step === "gate"} refusal shown=${fa.text.includes("거부")} password empty=${fa.passwordEmpty}`);
    }
  });

  /** O15: ?drop=1 on a first visit with the stage up; the control without the stage must see the curtain. */
  const dropRun = (mode, option, control) => journey(`drop-${mode}-${option}${control ? "-control" : ""}`, { mode, option, width: 1440, query: control ? "drop=1&onboarding=0" : "drop=1" }, async c => {
    await loaded(c); await sleep(2600);
    const d = await c.page.evaluate(o => ({ curtain: window.__onbDrop.curtain, onb: document.documentElement.dataset.lmsOnb ?? null }), option);
    if (control) c.judge("O15", d.curtain, `control ?drop=1&onboarding=0 saw no curtain: the detector is blind for ${option}`);
    else { const f = await c.frame("drop"); c.judge("O15", !d.curtain && f.stageUp, `?drop=1 with the stage up: curtain=${d.curtain} stage=${f.mode}/${f.step}`); }
  });

  /** O17: today's needs button (onboarding=0) opens the gate; at 390 Tab stays in it (O13). */
  const needsRun = (scen, option, width) => journey(`o17-${scen}-${option}-${width}`, { mode: "live", option, width, query: "onboarding=0", gw: scen === "signed-out" ? SIGNED_OUT : UNVERIFIED }, async c => {
    const { page, judge, frame } = c;
    await loaded(c); await sleep(1600);
    await page.locator('#app [data-lms-region="needs"] button:visible', { hasText: "하러 가기" }).first().click({ timeout: 4000 });
    await sleep(500);
    const f = await frame("gate", { record: false });
    const inGate = await page.evaluate(() => !!document.querySelector('#lms-onboarding[data-mode="gate"] #live-connection'));
    judge("O17", f.stageUp && f.mode === "gate" && inGate && f.hash !== "#settings", `gate=${f.mode} #live-connection inside=${inGate} hash=${f.hash}`);
    if (width === 390) {
      const inside = [];
      for (let i = 0; i < 14; i++) { await page.keyboard.press(i % 5 === 4 ? "Shift+Tab" : "Tab"); inside.push(await page.evaluate(() => !!document.querySelector("#lms-onboarding")?.contains(document.activeElement))); }
      judge("O13", inside.every(Boolean), `390 gate sheet: Tab left the sheet at press ${inside.indexOf(false) + 1}`);
    }
  });

  // ---------- group gate3 (repair r3, lane D) ----------
  /** In-page: the open form's [연결하기] and [취소], and the focused field, hit-test to themselves where they stand
   *  (nothing scrolled first) and stand between the top bar and the dock (repair r5: at 390 the tabbar steps away while
   *  a field has focus, so a button below the folded dock still hit-tests; keepForm puts the row above the dock). */
  const formButtonsProbe = () => {
    const root = document.querySelector("#lms-onboarding"), form = root?.querySelector("#live-connection form:not([hidden])");
    if (!form) return ["no open form"];
    const want = [...form.querySelectorAll("button")].filter(b => ["연결하기", "취소"].includes(b.textContent.trim()));
    const a = document.activeElement;
    if (a && form.contains(a) && a.matches("input")) want.push(a);
    if (want.filter(b => b.tagName === "BUTTON").length < 2) return ["[연결하기]/[취소] missing"];
    const top = root.querySelector(".lms-onb-top"), wrap = root.querySelector(".lms-onb__dockwrap");
    const lo = top?.checkVisibility() ? top.getBoundingClientRect().bottom : 0, hi = wrap?.checkVisibility() ? wrap.getBoundingClientRect().top : innerHeight;
    const bad = [];
    for (const el of want) {
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const h = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
      const name = el.getAttribute("name") ?? el.textContent.trim();
      if (!h || !(h === el || el.contains(h))) bad.push(`${name} ${h ? "under " + String(h.className || h.tagName).split(" ")[0] : "out of view"} (y ${Math.round(y)})`);
      else if (r.top < lo - 0.5 || r.bottom > hi + 0.5) bad.push(`${name} outside the band ${Math.round(lo)}–${Math.round(hi)} (${Math.round(r.top)}–${Math.round(r.bottom)})`);
    }
    return bad;
  };
  /** D2: at 390 (normal and reduced motion) the stage gate's form buttons stand clear of the dock once the student touches
   *  the form — a tap on the id field the gate focused — after the form opens and after a reload at the gate, and while
   *  the id field has focus with the viewport shrunk to 508 (the keyboard). Repair r5 M1: before that touch the gate
   *  shows its title and trust block first (R5A), so the tap is the student's own, as on a phone. */
  const gate3Run = (option, reduced) => journey(`gate3-${option}-390${reduced ? "-reduced" : ""}`, { mode: "live", option, width: 390, reduced }, async c => {
    const { page, judge } = c;
    const tap = async () => { await c.click(page.locator("#lms-onboarding input[name='loginId']")); await sleep(600); };
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(1500);
    await tap();
    let bad = await page.evaluate(formButtonsProbe);
    judge("O12", !bad.length, `opened, the id field tapped: ${bad.join(" / ")}`);
    await loaded(c); await sleep(1800);
    await tap();
    bad = await page.evaluate(formButtonsProbe);
    judge("O12", !bad.length, `reloaded at the gate, the id field tapped: ${bad.join(" / ")}`);
    await page.locator("#lms-onboarding input[name='loginId']").focus();
    await page.setViewportSize({ width: 390, height: 508 }); await sleep(1200);
    bad = await page.evaluate(formButtonsProbe);
    judge("O12", !bad.length, `id field focused, viewport 508: ${bad.join(" / ")}`);
  });

  /** D1: the preview's gate (stage 04 by 바로 학교 계정 연결) offers no button that opens the synthetic developer
   *  Connections dialog (#lms-connections-dialog): pressing every visible button of the gate's own cell leaves it shut. */
  const gate3PreviewRun = (option, width) => journey(`gate3-preview-${option}-${width}`, { mode: "preview", option, width }, async c => {
    const { page, judge } = c;
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(1500);
    const cell = page.locator("#lms-onboarding .lms-onb-gate");
    const labels = await cell.locator("button:visible").allTextContents();
    const opened = [];
    for (const label of labels) {
      if (/예시 워크스페이스로 계속/.test(label)) continue; // the gate's one way on (landing C), judged by O6
      await cell.locator("button:visible", { hasText: label.trim() }).first().click({ timeout: 2000 }).catch(() => undefined);
      await sleep(300);
      if (await page.evaluate(() => !!document.querySelector("#lms-connections-dialog")?.open)) { opened.push(label.trim()); await page.keyboard.press("Escape"); }
    }
    judge("O3", !opened.length, `preview gate opens the developer dialog from: ${opened.join(" / ")}`);
  });

  // ---------- group r3c (repair round 3, lane C): 00's first frame, the beats' counter, the dock's toast ----------
  //   R3C1 00 (1440 · 390): the identity line — '숭실대 LMS' and the words that say it is an agent ('에이전트') — is
  //        visible on screen as one line (one element's visible text), inside the viewport; 00's first frame still holds
  //        the h1, the sub, the today line and both CTAs inside the viewport
  //   R3C2 01 · 02 · 03 · 04: the dock's counter 'n/3' and its progress bar agree — the bar's last cell carries the
  //        visible word '연결' and the cells before it are as many as the counter's denominator
  //   R3C3 00's skip button ([data-command="skip"]) says what it skips (not a bare '건너뛰기')
  //   R3C4 00's proof card (end state): the '원래 제목' label is visible, and the replay button shares its row with another
  //        visible text of the card (it never sits alone on a line)
  //   R3C5 (> 640 px) 03 after 보드에: the toast's box (+4 px) holds no visible scene text and overlaps none of the dock's
  //        own words or buttons, and 02's picked date chip stands clear above the dock (and its toast)
  //   R3C6 03's LCD: the numeric tiles share one padding (all zero-padded or none), and a D-n tile draws its 'D' in the
  //        stage's UI face (--lms-ui-font-ui), not the number face (it never reads as 0-n)
  const r3cArrive = () => {
    const root = document.querySelector("#lms-onboarding .lms-onb-arrive");
    if (!root) return null;
    const seen = el => !!el && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
    const own = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim();
    const inView = el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5; };
    const visText = el => [el, ...el.querySelectorAll("*")].filter(e => seen(e) && own(e)).map(own).join(" ");
    const ident = [...root.querySelectorAll("p, div, span, header")].filter(e => !e.closest("h1, .lms-onb-proof, button") && !e.querySelector("h1, p, div, button, [data-lms-example]") && seen(e) && inView(e))
      .map(visText).find(t => t.includes("숭실대 LMS") && t.includes("에이전트")) ?? null;
    const first = [".lms-onb-h1", ".lms-onb-sub", ".lms-onb-today", "[data-command='advance']", "[data-command='connect-now']"]
      .filter(s => { const e = root.querySelector(s); return !e || !seen(e) || !inView(e); });
    const skip = root.querySelector("[data-command='skip']");
    const card = root.querySelector("[data-lms-example]");
    const leaves = card ? [...card.querySelectorAll("*")].filter(e => seen(e) && own(e)) : [];
    const was = leaves.some(e => own(e).startsWith("원래 제목"));
    const btn = card ? [...card.querySelectorAll("button")].find(seen) : null;
    let replayRow = null;
    if (btn) {
      const b = btn.getBoundingClientRect(), cy = (b.top + b.bottom) / 2;
      replayRow = leaves.filter(e => !btn.contains(e)).some(e => { const r = e.getBoundingClientRect(); return r.top <= cy && cy <= r.bottom; });
    }
    return { ident, first, skip: skip && seen(skip) ? skip.textContent.trim() : null, was, replay: !!btn, replayRow, hscroll: document.documentElement.scrollWidth - innerWidth };
  };
  const r3cDock = () => {
    const d = document.querySelector("#lms-onboarding .lms-onb-dock");
    if (!d || d.hidden) return null;
    const seen = el => !!el && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
    // 390, a gate field focused: the dock folds to its button row by design (the bar too); nothing to compare
    const a = document.activeElement;
    if (a?.matches?.("#live-connection input") && !seen(d.querySelector("ol, ul"))) return { folded: true };
    const chip = [...d.querySelectorAll("*")].map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim()).find(t => /^(예시 )?\d\/\d/.test(t)) ?? null;
    const bar = d.querySelector("ol, ul");
    const cells = bar ? [...bar.children] : [];
    const last = cells.at(-1);
    return { chip, cells: cells.length, last: last && seen(last) ? last.textContent.trim() : null };
  };
  const r3cToast = () => {
    const t = document.querySelector("#lms-onboarding .lms-onb-toast"), dock = document.querySelector("#lms-onboarding .lms-onb-dock");
    if (!t || !dock) return null;
    const seen = el => !!el && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const r = t.getBoundingClientRect(), pad = 4;
    const hits = [];
    for (const el of document.querySelectorAll("#lms-onboarding .lms-onb__scene *, #lms-onboarding .lms-onb-dock *")) {
      if (t.contains(el) || el.contains(t)) continue;
      if (!seen(el)) continue;
      for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) {
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const q of rg.getClientRects()) if (q.width > 1 && q.height > 1 && q.right > r.left - pad && q.left < r.right + pad && q.bottom > r.top - pad && q.top < r.bottom + pad) hits.push(n.textContent.trim().slice(0, 18));
      }
      if (el.matches("button, [data-lms-mascot]") && el.closest(".lms-onb-dock")) { const q = el.getBoundingClientRect(); if (q.width && q.right > r.left && q.left < r.right && q.bottom > r.top && q.top < r.bottom) hits.push(el.textContent.trim().slice(0, 18) || "mascot"); }
    }
    const chip = document.querySelector("#lms-onboarding .lms-onb-cand[aria-pressed='true']"), wrap = document.querySelector("#lms-onboarding .lms-onb__dockwrap");
    const cb = chip?.getBoundingClientRect(), top = Math.min(wrap.getBoundingClientRect().top, r.top);
    return { hits: [...new Set(hits)], chip: cb ? Math.round(top - cb.bottom) : null };
  };
  const r3cLcd = () => [...document.querySelectorAll("#lms-onboarding .lms-onb-lcd dd")].map(dd => {
    const fam = e => getComputedStyle(e).fontFamily.split(",")[0].trim().replace(/["']/g, "");
    const ui = getComputedStyle(dd).getPropertyValue("--lms-ui-font-ui").split(",")[0].trim().replace(/["']/g, ""), text = dd.textContent.trim();
    let dFace = null, digitFace = null;
    for (const e of [dd, ...dd.querySelectorAll("*")]) for (const n of e.childNodes) if (n.nodeType === 3) {
      if (/D/.test(n.textContent)) dFace = fam(e);
      if (/\d/.test(n.textContent)) digitFace = fam(e);
    }
    return { text, dFace, digitFace, ui };
  });
  const r3cRun = (mode, option, width) => journey(`r3c-${mode}-${option}-${width}`, { mode, option, width }, async c => {
    const { page, judge, frame } = c;
    await loaded(c);
    const a0 = await page.evaluate(r3cArrive); // the first frame: before the card has played
    await frame("00");
    const a = await page.evaluate(r3cArrive);
    judge("R3C1", !!a0?.ident && !!a?.ident && !a0.first.length && a.hscroll <= 0, `00: identity line on screen=${JSON.stringify(a?.ident)} first frame missing=${a0?.first.join(",")} hscroll=${a?.hscroll}`);
    judge("R3C3", !!a?.skip && a.skip !== "건너뛰기" && /건너뛰기/.test(a.skip), `00: skip says «${a?.skip}»`);
    judge("R3C4", !!a?.was && !!a?.replay && a.replayRow === true, `00: 원래 제목 label=${a?.was} replay=${a?.replay} replay shares a row=${a?.replayRow}`);
    const dockAgrees = async label => {
      const k = await page.evaluate(r3cDock);
      const den = k?.chip ? Number(k.chip.match(/\/(\d)/)[1]) : null;
      if (k?.folded) return;
      judge("R3C2", !!k && k.last === "연결" && (den === null ? label === "gate" : k.cells - 1 === den), `${label}: counter=${k?.chip} cells=${k?.cells} last cell says «${k?.last}»`);
    };
    await c.click(page.locator("#lms-onboarding [data-command='advance']").first()); await frame("01");
    await dockAgrees("01");
    await c.click(c.dock()); await frame("02");
    await dockAgrees("02");
    await c.click(page.locator("#lms-onboarding [data-pick='next-week']").first()); await frame("02-picked");
    await c.click(c.dock()); await frame("03");
    await dockAgrees("03");
    const lcd = await page.evaluate(r3cLcd);
    const nums = lcd.filter(x => /^\d+$/.test(x.text)), padded = nums.filter(x => /^0\d/.test(x.text)).length;
    const dd = lcd.filter(x => /^D-\d/.test(x.text));
    judge("R3C6", (padded === 0 || padded === nums.length) && dd.length > 0 && dd.every(x => x.dFace === x.ui),
      `03: LCD ${lcd.map(x => `${x.text}[D:${x.dFace} digits:${x.digitFace} ui:${x.ui}]`).join(" ")}`);
    await c.click(c.dock()); await frame("03-boarded", { choice: ".lms-onb-act--board" });
    if (width > 640) {
      const t = await page.evaluate(r3cToast);
      judge("R3C5", !!t && !t.hits.length && t.chip !== null && t.chip >= 0, `03 boarded: toast over=${t?.hits.join(" / ")} picked chip's clearance above the dock and toast=${t?.chip}`);
    }
    await c.click(c.dock()); await frame("gate", { screen: true, arrival: true });
    await dockAgrees("gate");
  });

  const W = [1440, 390];
  for (const mode of ["preview", "live"]) for (const o of options) {
    if (want("main")) for (const w of W) await mainPath(mode, o, w);
    if (want("dark")) await mainPath(mode, o, 1440, { theme: "dark" });
    if (want("reduced")) await mainPath(mode, o, 1440, { reduced: true });
    if (want("exits")) for (const w of W) await exitsRun(mode, o, w);
    if (want("drop")) { await dropRun(mode, o, false); if (mode === "preview") await dropRun(mode, o, true); }
  }
  for (const o of options) {
    if (want("gate")) for (const w of W) for (const k of ["a", "b", "c"]) await gateRun(k, o, w);
    if (want("needs")) for (const w of W) for (const s of ["signed-out", "unverified"]) await needsRun(s, o, w);
  }

  // ---------- keys, connected (DP03.3 repair r2: R1-stage-keys-leak and the connected default URL) ----------
  //   K1 (groups keys) while the stage is up, at 00 and at its gate with focus on <body>, Ctrl+K, '/', Ctrl+J, 'g c' and
  //      '[' never reach the hidden option: after each, the stage is up at the same step, the hash unchanged and the record
  //      not done; once it lands no option palette or panel (nor option d's pinned rail, nor option b's sidebar folded to
  //      its rail by '[': #b-app.rail-mode, repair r8 checks-1) is open in #app. The stage's own
  //      keys still work: Enter and Space (focus on <body>) cut 00's proof card to its end; at the live gate keys typed in
  //      the id field reach it (shortcut characters included), Esc there keeps the gate (read ~0.6 s later, past a landing's
  //      reveal: the stage still at the gate and the record at the gate, not completed), Enter in the password field
  //      submits (one POST /connect, answered as a wrong password is); Esc outside the form is 나중에 연결 (lands). Landings
  //      (repair r6): 'g c' and Ctrl+K ~100 ms after the Esc at 00 and at the gate, while the landing still shows the stage
  //      and #app is inert, reach nothing (today, no palette); once today is uncovered 'g c' reaches the option (#calendar).
  //   K2 (groups connected) a verified student with a stored round and a ready overview, on the default URL (no
  //      ?onboarding; drop=0 only keeps the option's morning curtain out of the frame) with empty storage: sampled every
  //      100 ms from navigation, the stage never shows, #app is never inert and the hash stays ''; the record ends
  //      completed with exit 'returning'.
  const OPTION_OVERLAYS = () => ["#app .cmdk-wrap", "#app #c-cmdk:not([hidden])", "#app #cmdk:not([hidden])", "#app #d-cmd:not([hidden])",
    "#app #apanel.open", "#app .panel-open", "#app #agentPanel:not([hidden])", "#app #d-panel:not([hidden])", "#app .is-rail",
    "#app .rail-mode"]
    .filter(s => [...document.querySelectorAll(s)].some(e => e.checkVisibility()));
  const CHORDS = [["Control+k"], ["/"], ["Control+j"], ["g", "c"], ["["]];
  /** K1's landing helpers (shared by keysRun and the landing rows of group keys2): hold the page's timers before the key
   *  or click that lands, read the keys ~100 ms into the landing, then judge where they went once it is over. */
  const k1Kit = c => {
    const { page, judge, frame } = c;
    const holdTimers = () => page.evaluate(() => {
      const real = { set: window.setTimeout, clear: window.clearTimeout }, held = new Map();
      let next = 0;
      window.__k1Held = { real, held };
      window.setTimeout = (fn, ms, ...rest) => { const id = -++next; held.set(id, [fn, ms, rest]); return id; };
      window.clearTimeout = id => { if (!held.delete(id)) real.clear.call(window, id); };
    });
    const releaseTimers = () => page.evaluate(() => {
      const { real, held } = window.__k1Held; delete window.__k1Held;
      window.setTimeout = real.set; window.clearTimeout = real.clear;
      for (const [fn, ms, rest] of held.values()) real.set.call(window, fn, ms, ...rest);
    });
    /** Keys while a landing plays (repair r6, keys-landing-window): ~100 ms after the key that lands, the stage is still on
     *  screen and #app inert until the landing uncovers today (LAND.reveal); 'g c' and Ctrl+K then reach nothing (landed
     *  judges where they would have gone). The keys must really fall in that window, or the judge proves nothing: the
     *  caller holds the page's timers before the key that lands (issue #860), so a slow machine cannot reach the reveal
     *  first, and the record, written at once, shows the landing has begun. The timers are released after the read. */
    const landingKeys = async where => {
      await sleep(100);
      for (const k of ["g", "c", "Control+k"]) await page.keyboard.press(k);
      const mid = await page.evaluate(() => { const s = document.querySelector("#lms-onboarding");
        return { onb: document.documentElement.dataset.lmsOnb ?? null, inert: !!document.querySelector("#app")?.inert, up: !!s && !s.hidden && s.dataset.mode === "stage" }; });
      const r = await c.record();
      await releaseTimers();
      judge("K1", mid.onb === "stage" && mid.inert && mid.up && r?.completed === true,
        `${where}: 'g c' and Ctrl+K ~100 ms into the landing, while it still shows the stage: html[data-lms-onb]=${mid.onb} #app inert=${mid.inert} stage up=${mid.up} record completed=${r?.completed}`);
    };
    /** After a landing: today, no stage, and nothing the keys could have opened in the hidden option. */
    const landed = async where => {
      await page.waitForFunction(() => !document.querySelector("#app")?.inert && !document.documentElement.dataset.lmsOnb, null, { timeout: 6000 }).catch(() => undefined);
      const f = await frame(where, { moved: true }), open = await page.evaluate(OPTION_OVERLAYS), r = await c.record();
      judge("K1", onToday(f) && !open.length && r?.completed === true,
        `${where}: today=${onToday(f)} hash=${JSON.stringify(f.hash)} stage=${f.mode}/${f.step} open in #app=${open.join(",") || "none"} record=${JSON.stringify(r)}`);
      // and once today is uncovered the option's own keys are back: 'g c' goes to its calendar
      await page.keyboard.press("g"); await page.keyboard.press("c"); await sleep(300);
      const hash = await page.evaluate(() => location.hash);
      judge("K1", hash === "#calendar", `${where}: 'g c' after the landing reached the option: hash=${JSON.stringify(hash)}`);
    };
    return { landingKeys, landed, holdTimers, releaseTimers };
  };
  const keysRun = (mode, option) => journey(`keys-${mode}-${option}-1440`, { mode, option, width: 1440 }, async c => {
    const { page, g, judge, frame } = c;
    const at = () => page.evaluate(() => {
      const s = document.querySelector("#lms-onboarding"), a = document.activeElement;
      return { up: !!s && !s.hidden && s.dataset.mode === "stage", step: s?.dataset.step ?? null, hash: location.hash,
        phase: s?.querySelector(".lms-onb-proof")?.dataset.phase ?? null, active: a === document.body ? "body" : a?.getAttribute("name") ?? a?.tagName ?? null };
    });
    const body = () => page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body) a.blur(); return document.activeElement === document.body; });
    /** Each chord on its own, focus on <body>: the stage stays at `step`, the hash and the record's step stay. */
    const chords = async (where, step) => {
      const h0 = (await at()).hash;
      for (const seq of CHORDS) {
        const onBody = await body();
        for (const k of seq) { await page.keyboard.press(k); await sleep(120); }
        await sleep(150);
        const s = await at(), r = await c.record();
        judge("K1", onBody && s.up && s.step === step && s.hash === h0 && r?.step === step && !r?.completed,
          `${where} '${seq.join(" ")}' (focus on body=${onBody}): stage=${s.up ? s.step : "closed"} hash=${JSON.stringify(s.hash)} (was ${JSON.stringify(h0)}) record=${r?.step}/${r?.exit}`);
      }
    };
    // 00: Enter, then Space, with focus on <body> cut a playing proof card to its end. The card's phases run on the page's
    // timers, so on a busy machine it could reach its end before the key and the judge would prove nothing (issue #860).
    // Each key therefore replays the card (↻ 다시 보기) with the page's timers held, so it is still at its plain title
    // when the key lands; the timers are released right after (ones the page cleared, as the key's cut does, are dropped).
    const { landingKeys, landed, holdTimers, releaseTimers } = k1Kit(c);
    await loaded(c);
    await page.waitForFunction(() => document.querySelector("#lms-onboarding[data-step='arrive'] .lms-onb-proof"), null, { timeout: 6000 }).catch(() => undefined);
    for (const key of ["Enter", "Space"]) {
      await holdTimers();
      await c.click(page.locator("#lms-onboarding .lms-onb-proof__replay").first());
      await body();
      const before = (await at()).phase;
      await page.keyboard.press(key); await releaseTimers(); await sleep(60);
      const after = await at();
      judge("K1", before !== "end" && after.phase === "end" && after.up && after.step === "arrive",
        `00 ${key} on body: proof card ${before} → ${after.phase} (end expected at once) stage=${after.up ? after.step : "closed"}`);
    }
    await chords("00", "arrive");
    await frame("00-keys");
    await body(); await holdTimers(); await page.keyboard.press("Escape");
    await landingKeys("00 Esc");
    await landed("00-esc-landed");
    // the gate, on a fresh first visit: the same chords with focus on <body>
    if (mode === "live") g.onConnect = () => ({ answer: attempt("failed", { status: "rejected", reason: "아이디 또는 비밀번호가 올바르지 않습니다." }),
      after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await frame("gate", { moved: true, arrival: true });
    await chords("gate", "gate");
    if (mode === "live") {
      // typing reaches the id field, shortcut characters and chords included; Esc in the field keeps the gate
      const id = page.locator("#lms-onboarding input[name='loginId']");
      await c.click(id);
      await page.keyboard.type("ab/gc[");
      for (const k of ["Control+k", "Control+j", "Escape"]) { await page.keyboard.press(k); await sleep(120); }
      // Read past the landing's reveal, had that Esc landed (repair r6, checks-1): the record says so at once, the stage
      // only once the landing has uncovered today.
      await sleep(480);
      const r = await c.record(), s = await at(), open = await page.evaluate(OPTION_OVERLAYS);
      const typed = await page.evaluate(() => document.querySelector("#live-connection input[name='loginId']")?.value ?? null);
      judge("K1", typed === "ab/gc[" && s.up && s.step === "gate" && s.active === "loginId" && !open.length && r?.step === "gate" && !r?.completed,
        `gate id field: typed=${JSON.stringify(typed)} stage=${s.up ? s.step : "closed"} focus=${s.active} open in #app=${open.join(",") || "none"} record=${r?.step}/${r?.completed}/${r?.exit}`);
      // Enter in the password field submits (the wrong-password answer keeps the gate)
      await id.fill("test-student");
      await c.click(page.locator("#lms-onboarding input[name='password']"));
      await page.keyboard.type(PASSWORD);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelector("#lms-onboarding")?.innerText.includes("거부"), null, { timeout: 3000 }).catch(() => undefined);
      await sleep(400);
      const posts = c.calls("POST /api/student/connect"), s2 = await at();
      judge("K1", posts === 1 && s2.up && s2.step === "gate", `gate Enter in the password field: POST /connect ×${posts} stage=${s2.up ? s2.step : "closed"}`);
    }
    await frame("gate-keys", { arrival: true });
    // Esc outside the form = 나중에 연결
    await body(); await holdTimers(); await page.keyboard.press("Escape");
    await landingKeys("gate Esc");
    await landed("gate-esc-landed");
  });

  const READY = { connection: [200, view({ collection: { status: "committed", reason: null, result: COVERING } })],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }] };
  const connectedRun = option => journey(`connected-${option}-1440`, { mode: "live", option, width: 1440, gw: READY, query: "drop=0" }, async c => {
    const { page, judge, frame } = c;
    await page.goto(c.url, { waitUntil: "commit" });
    const seen = [];
    for (let i = 0; i < 40; i++) {
      seen.push(await page.evaluate(() => { const s = document.querySelector("#lms-onboarding");
        return { stage: !!s && !s.hidden && !!s.dataset.mode, hash: location.hash, inert: !!document.querySelector("#app")?.inert, onb: document.documentElement.dataset.lmsOnb ?? "-" }; }).catch(() => null));
      await sleep(100);
    }
    const f = await frame("today"), r = await c.record(), s = seen.filter(Boolean);
    const shown = s.filter(x => x.stage || x.inert).length, moved = [...new Set(s.map(x => x.hash).filter(h => h !== ""))];
    const attrs = []; for (const x of s) if (attrs.at(-1) !== x.onb) attrs.push(x.onb);
    judge("K2", s.length >= 30 && !shown && !moved.length && !f.stageUp && f.hash === "" && r?.completed === true && r?.exit === "returning",
      `${s.length} samples: stage or inert #app in ${shown}, hashes=${moved.join(",") || "''"}, html[data-lms-onb] ${attrs.join("→")}; end hash=${JSON.stringify(f.hash)} record=${JSON.stringify(r)}`);
  });

  if (want("keys")) for (const mode of ["preview", "live"]) for (const o of options) await keysRun(mode, o);
  if (want("connected")) for (const o of options) await connectedRun(o);

  // ---------- gate2 (DP03.3 repair r2): the gate never speaks beside the section as if nothing had happened ----------
  // O8 (d) the stage's gate (00 바로 연결, a verified + not_started submit): the borrowed section's own [수집 시작], its
  //        POST /api/student/collect held — while it runs no consent line ('누르기 전에는 …') and no lit [첫 읽기 시작]
  //        (a click on one would send nothing), 0 collect POSTs before and 1 in all;
  //    (e) the same verified answer, then [첫 읽기 시작] answered 503 and every read after it 503: 0 POSTs before the click,
  //        exactly 1 after, and from 1.5 s after the click the gate's title is never '학교 로그인을 확인했어요' nor ① '확인됨';
  //    (f) the standalone sheet (today's needs button, onboarding=0): an unverified submit shows its verdict; [오늘로 가기],
  //        then the needs button again — the sheet paints the current connection (signed-out), never the old verdict as
  //        current: the form open, its password field empty, no collect.
  const truthProbe = () => {
    const root = document.querySelector("#lms-onboarding");
    const seen = el => !!el && el.checkVisibility() && !el.closest("[hidden]");
    const gate = root?.querySelector(".lms-onb-gate, .lms-gate");
    const lines = [...(gate?.querySelectorAll(".lms-gate__lines p") ?? [])].map(p => p.textContent);
    const pw = root?.querySelector("#live-connection form:not([hidden]) input[name=password]");
    return { mode: root && !root.hidden ? root.dataset.mode ?? null : null, title: gate?.querySelector(".lms-gate__title")?.textContent ?? null,
      consent: lines.some(t => t.includes("누르기 전에는")), step1: gate?.querySelector(".lms-gate__step")?.textContent ?? "",
      lit: [...(root?.querySelectorAll("button") ?? [])].some(b => b.textContent.trim() === "첫 읽기 시작" && seen(b)),
      formOpen: seen(pw), pwEmpty: pw ? pw.value === "" : null };
  };
  const said = t => `«${t.title}» consent=${t.consent} lit=${t.lit} ①=${t.step1}`;
  const VERIFIED_TITLE = "학교 로그인을 확인했어요", UNVERIFIED_TITLE = "이번 연결은 아직 확인되지 않았어요";
  const gate2Run = (kind, option, width) => journey(`o8${kind}-${option}-${width}`, { mode: "live", option, width, query: kind === "f" ? "onboarding=0" : "" }, async c => {
    const { page, g, judge } = c;
    const collects = () => c.calls("POST /api/student/collect");
    const shot = label => page.screenshot({ path: join(outDir, `onb-o8${kind}-${option}-${width}-${label}.png`) });
    const submit = async () => {
      await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
      await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
      await page.locator("#lms-onboarding input[name='password']").press("Enter");
    };
    if (kind === "f") {
      g.onConnect = () => ({ answer: attempt("unconnected", { status: "unavailable", reason: BLOCKED_REASON }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } });
      await loaded(c); await sleep(1600);
      const own = (await idField(page)).attr; // the section's own markup, before any gate borrowed it
      const needs = () => page.locator('#app [data-lms-region="needs"] button:visible', { hasText: "하러 가기" }).first();
      await needs().click({ timeout: 4000 }); await sleep(500);
      const held = await idField(page);
      await submit();
      await page.waitForFunction(t => document.querySelector("#lms-onboarding .lms-gate__title")?.textContent === t, UNVERIFIED_TITLE, { timeout: 3000 }).catch(() => undefined);
      const answered = await page.evaluate(truthProbe);
      await shot("answered");
      await c.click(page.locator("#lms-onboarding .lms-gate__btn", { hasText: "오늘로 가기" }));
      await sleep(600);
      const home = await idField(page);
      await needs().click({ timeout: 4000 }); await sleep(800);
      const again = await page.evaluate(truthProbe), heldAgain = await idField(page);
      judge("O13", held.inGate && held.trust && !home.inGate && home.attr === own && heldAgain.inGate && heldAgain.trust,
        `(f) sheet: opened ${described(held)} · closed (own ${JSON.stringify(own)}) ${described(home)} · reopened ${described(heldAgain)}`);
      await shot("reopened");
      judge("O8", answered.title === UNVERIFIED_TITLE && again.mode === "gate" && again.title !== UNVERIFIED_TITLE && again.formOpen && again.pwEmpty === true && collects() === 0,
        `(f) answered ${said(answered)} · reopened mode=${again.mode} ${said(again)} form open=${again.formOpen} password empty=${again.pwEmpty} collect POSTs=${collects()}`);
    } else {
      const notStarted = [200, view({ collection: { status: "not_started", reason: null } })];
      g.onConnect = () => ({ answer: notStarted, after: { connection: notStarted, overview: [200, { status: "awaiting_collection", courses: [], updatedAt: null }] } });
      // The collect, answered here (a later route wins over the journey's): (d) held until released, then the committed
      // view with its stored round; (e) 503, and every read after it 503 (the server went away).
      let release = () => undefined;
      const held = new Promise(r => { release = r; });
      await page.route(`${origin}/api/student/collect`, async route => {
        g.calls.push("POST /api/student/collect");
        let a;
        if (kind === "d") {
          await held;
          a = [200, view({ collection: { status: "committed", reason: null, result: COVERING } })];
          Object.assign(g, { connection: a, overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }] });
        } else {
          a = [503, { status: "unavailable" }];
          Object.assign(g, { connection: a, overview: a, other: a });
        }
        await route.fulfill({ status: a[0], contentType: "application/json", body: JSON.stringify(a[1]) }).catch(() => undefined);
      });
      await loaded(c); await sleep(1200);
      await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
      await sleep(1800);
      await submit();
      await page.waitForFunction(() => [...document.querySelectorAll("#lms-onboarding button")].some(b => b.textContent.trim() === "첫 읽기 시작" && b.checkVisibility()), null, { timeout: 4000 }).catch(() => undefined);
      await sleep(400);
      const before = await page.evaluate(truthProbe), b0 = collects();
      await shot("answered");
      const atStage = before.mode === "stage" && before.title === VERIFIED_TITLE && before.lit && b0 === 0;
      if (kind === "d") {
        const own = page.locator("#lms-onboarding #live-connection button:visible", { hasText: "수집 시작" }).first();
        const has = await own.isVisible();
        if (has) await c.click(own);
        await sleep(700);
        const during = await page.evaluate(truthProbe);
        await shot("section-collecting");
        // what [첫 읽기 시작] does if it is still lit while the section's request runs (the section is busy: nothing)
        if (during.lit) await c.click(c.button("첫 읽기 시작")).catch(() => undefined);
        await sleep(400);
        const busy = await page.evaluate(truthProbe), mid = collects();
        release(); await sleep(1500);
        judge("O8", atStage && before.consent && has && !during.consent && !during.lit && !busy.consent && !busy.lit && mid === 1 && collects() === 1,
          `(d) section [수집 시작] shown=${has} · before mode=${before.mode} ${said(before)} POSTs=${b0} · during ${said(during)} · after a click on a lit [첫 읽기 시작] ${said(busy)} POSTs=${mid} · in all ${collects()}`);
      } else {
        if (before.lit) await c.click(c.button("첫 읽기 시작"));
        const seen = [];
        for (let i = 0; i < 10; i++) { await sleep(500); seen.push(await page.evaluate(truthProbe)); }
        await shot("after-503");
        const late = seen.slice(2), wrong = late.filter(t => t.title === VERIFIED_TITLE || t.step1.includes("확인됨"));
        judge("O8", atStage && collects() === 1 && !wrong.length,
          `(e) before mode=${before.mode} ${said(before)} POSTs=${b0} → ${collects()} · ${wrong.length}/${late.length} samples from 1.5 s after the click still ${wrong[0] ? said(wrong[0]) : "-"} · last ${said(seen.at(-1))}`);
      }
    }
    judge("O10", !c.errors.length, `errors=${c.errors.slice(0, 2).join(" / ")}`);
  });
  for (const o of options) if (want("gate2")) for (const w of W) for (const k of ["d", "e", "f"]) await gate2Run(k, o, w);
  if (want("gate3")) for (const o of options) {
    for (const reduced of [false, true]) await gate3Run(o, reduced);
    for (const w of W) await gate3PreviewRun(o, w);
  }
  if (want("r3c")) for (const mode of ["preview", "live"]) for (const o of options) for (const w of W) await r3cRun(mode, o, w);

  // ---------- gate4 (DP03.3 repair r4): the page's one gate memory, tied to the connection ----------
  // O8 (g1) the stage's gate: a verified + not_started submit, [첫 읽기 시작] answered 503 with the reads still fine
  //        («첫 읽기가 시작되지 않았어요»), the section's 다시 확인 and 연결 해제 (200 unconnected view, then the signed-out reads), a new
  //        verified submit for another account: «학교 로그인을 확인했어요» with the consent line and a lit [첫 읽기 시작],
  //        1 collect POST in all;
  //    (g2) the sheet: a verified submit whose next connection read is held 2.5 s; the section's own [수집 시작] in that
  //        window, answered 503 at once: settled, «첫 읽기가 시작되지 않았어요», no consent line, 1 POST;
  //    (g3) the stage's first read missed, [오늘로 가기], today's needs button opens the sheet: the sheet says the same
  //        «첫 읽기가 시작되지 않았어요», no consent line; closed, 설정 '처음 안내 다시 보기', 00 바로 연결: the new 04 cell
  //        says it too; 1 POST;
  //    (g4) the stage after the sheet: 04 나중에 연결, today's example slot [학교 계정 연결] opens the sheet, an unverified
  //        submit there, close, [예시 다시 보기], 00 바로 연결: 04 paints the current connection (the form), never the
  //        sheet's old verdict;
  //    (g5) the sheet: a double-click on [첫 읽기 시작] (the collect held 1.5 s) leaves the sheet open, 1 POST;
  //    (g6) [첫 읽기 시작] answered by the gateway's blocked view (200, collection blocked with its reason, no round); the
  //        section's [수집 다시 시도] held: the gate says «다시 읽기를 요청하고 있어요», no '다시 시도는 아래', ② not 막힘,
  //        no lit [첫 읽기 시작]; 2 POSTs in all.
  const g4Probe = () => {
    const root = document.querySelector("#lms-onboarding");
    const seen = el => !!el && el.checkVisibility() && !el.closest("[hidden]");
    const gate = root?.querySelector(".lms-onb-gate, .lms-gate");
    const lines = [...(gate?.querySelectorAll(".lms-gate__lines p") ?? [])].map(p => p.textContent);
    return { mode: root && !root.hidden ? root.dataset.mode ?? null : null, title: gate?.querySelector(".lms-gate__title")?.textContent ?? null, lines,
      consent: lines.some(t => t.includes("누르기 전에는")), steps: [...(gate?.querySelectorAll(".lms-gate__step") ?? [])].map(li => li.dataset.state),
      lit: [...(root?.querySelectorAll("button") ?? [])].some(b => b.textContent.trim() === "첫 읽기 시작" && seen(b)),
      formOpen: seen(root?.querySelector("#live-connection form:not([hidden]) input[name=password]")) };
  };
  const told = t => `mode=${t.mode} «${t.title}» consent=${t.consent} lit=${t.lit} steps=${t.steps.join(",")} form=${t.formOpen}`;
  const MISSED_TITLE = "첫 읽기가 시작되지 않았어요", AWAITING_OVERVIEW = [200, { status: "awaiting_collection", courses: [], updatedAt: null }];
  const gate4Run = (kind, option, width) => journey(`g4${kind}-${option}-${width}`, { mode: "live", option, width, query: ["g2", "g5"].includes(kind) ? "onboarding=0" : "" }, async c => {
    const { page, g, judge } = c;
    const collects = () => c.calls("POST /api/student/collect");
    const shot = label => page.screenshot({ path: join(outDir, `onb-g4${kind}-${option}-${width}-${label}.png`) });
    const look = () => page.evaluate(g4Probe);
    const submit = async (id = "test-student") => {
      await page.locator("#lms-onboarding input[name='loginId']").fill(id);
      await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
      await page.locator("#lms-onboarding input[name='password']").press("Enter");
    };
    const offered = () => page.waitForFunction(() => [...document.querySelectorAll("#lms-onboarding button")].some(b => b.textContent.trim() === "첫 읽기 시작" && b.checkVisibility()), null, { timeout: 5000 }).catch(() => undefined);
    const section = word => page.locator("#lms-onboarding #live-connection button:visible", { hasText: word }).first();
    const needs = () => page.locator('#app [data-lms-region="needs"] button:visible', { hasText: "하러 가기" }).first();
    const toStage = async () => { await loaded(c); await sleep(1200); await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first()); await sleep(1800); };
    const toSheet = async () => { await loaded(c); await sleep(1600); await needs().click({ timeout: 4000 }); await sleep(700); };
    // The gateway, as the real one answers (workers/gateway/src/student-connection.ts): the connect stores the verified
    // connection (not_started); the collect answers 503, the blocked view or the committed view with its stored round, as
    // each kind sets it, optionally held; 연결 해제 answers the unconnected view and the session is gone (signed-out reads).
    const NOT_STARTED = [200, view({ collection: { status: "not_started", reason: null } })];
    const BLOCKED = [200, view({ collection: { status: "blocked", reason: "수집 서비스와 현재 로그인 연결을 확인할 수 없어요. 잠시 후 다시 시도해 주세요." } })];
    const COMMITTED = [200, view({ collection: { status: "committed", reason: null, result: COVERING } })];
    g.onConnect = () => ({ answer: NOT_STARTED, after: { connection: NOT_STARTED, overview: AWAITING_OVERVIEW, other: [503, { status: "unavailable" }] } });
    const net = { collect: () => ({ answer: [503, { status: "unavailable" }] }), hold: null, connHold: 0 };
    await page.route(`${origin}/api/student/collect`, async route => {
      g.calls.push("POST /api/student/collect");
      const n = net.collect();
      if (net.hold) await net.hold;
      if (n.after) Object.assign(g, n.after);
      net.connHold = 0;
      await route.fulfill({ status: n.answer[0], contentType: "application/json", body: JSON.stringify(n.answer[1]) }).catch(() => undefined);
    });
    await page.route(`${origin}/api/student/disconnect`, async route => {
      g.calls.push("POST /api/student/disconnect");
      Object.assign(g, { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(SIGNED_OUT.connection[1]) }).catch(() => undefined);
    });
    await page.route(`${origin}/api/student/connection`, async route => {
      g.calls.push("GET /api/student/connection");
      const a = g.connection;
      if (net.connHold) await sleep(net.connHold);
      await route.fulfill({ status: a[0], contentType: "application/json", body: JSON.stringify(a[1]) }).catch(() => undefined);
    });
    /** A verified submit at the open gate, then [첫 읽기 시작] answered as `net.collect` says. */
    const firstRead = async () => {
      await submit(); await offered(); await sleep(400);
      const before = await look();
      await c.click(c.button("첫 읽기 시작")); await sleep(1800);
      return before;
    };
    if (kind === "g1") {
      await toStage();
      const before = await firstRead(), missed = await look();
      // The section drew the collect's 503 ('연결 상태를 확인하지 못했어요.', [다시 확인]); its own re-read brings 연결 해제 back.
      if (await section("다시 확인").isVisible().catch(() => false)) { await c.click(section("다시 확인")); await sleep(600); }
      await c.click(section("연결 해제")); await sleep(1500);
      await page.waitForFunction(() => !!document.querySelector("#live-connection form:not([hidden]) input[name=password]")?.checkVisibility(), null, { timeout: 3000 }).catch(() => undefined);
      const out = await look();
      const OTHER = [200, view({ loginId: "other-student", collection: { status: "not_started", reason: null } })];
      g.onConnect = () => ({ answer: OTHER, after: { connection: OTHER, overview: AWAITING_OVERVIEW } });
      await submit("other-student"); await offered(); await sleep(600);
      const fresh = await look();
      await shot("fresh");
      judge("O8", before.consent && missed.title === MISSED_TITLE && out.formOpen && fresh.title === VERIFIED_TITLE && fresh.consent && fresh.lit && collects() === 1,
        `(g1) before ${told(before)} · missed ${told(missed)} · after 연결 해제 ${told(out)} · fresh account ${told(fresh)} · collect POSTs=${collects()}`);
    } else if (kind === "g2") {
      await toSheet();
      g.onConnect = () => { net.connHold = 2500; return { answer: NOT_STARTED, after: { connection: NOT_STARTED, overview: AWAITING_OVERVIEW } }; };
      await submit();
      const own = section("수집 시작");
      await own.waitFor({ state: "visible", timeout: 4000 }).catch(() => undefined);
      const bridge = await look(), b0 = collects();
      await own.click({ timeout: 4000 }).catch(() => undefined);
      await sleep(3500);
      const settled = await look();
      await shot("settled");
      judge("O8", bridge.mode === "gate" && b0 === 0 && collects() === 1 && settled.title === MISSED_TITLE && !settled.consent && settled.lit,
        `(g2) while the read was held ${told(bridge)} POSTs=${b0} · settled ${told(settled)} · collect POSTs=${collects()}`);
    } else if (kind === "g3") {
      await toStage();
      await firstRead();
      const missed = await look();
      await c.click(page.locator("#lms-onboarding .lms-onb-dock button", { hasText: "오늘로 가기" }).first()); await sleep(3500);
      await needs().click({ timeout: 4000 }).catch(() => undefined); await sleep(1200);
      const sheet = await look();
      await shot("sheet");
      // and back: the sheet closed, 설정's 처음 안내 다시 보기, 00 바로 연결 — a new 04 cell says the same
      await page.locator("#lms-onboarding .lms-gate__close").click({ timeout: 4000 }).catch(() => undefined); await sleep(600);
      await page.evaluate(() => { location.hash = "#settings"; }); await sleep(1200);
      await page.locator('#app [data-onb="replay"]').first().click({ timeout: 4000 }); await sleep(1500);
      await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first()); await sleep(2200);
      const stage = await look();
      await shot("stage-again");
      judge("O8", missed.mode === "stage" && missed.title === MISSED_TITLE && sheet.mode === "gate" && sheet.title === MISSED_TITLE && !sheet.consent
        && stage.mode === "stage" && stage.title === MISSED_TITLE && !stage.consent && collects() === 1,
        `(g3) stage ${told(missed)} · the sheet opened after it ${told(sheet)} · 04 again after 처음 안내 다시 보기 ${told(stage)} · collect POSTs=${collects()}`);
    } else if (kind === "g4") {
      await toStage();
      await c.click(page.locator("#lms-onboarding .lms-onb-dock button", { hasText: "나중에 연결" }).first()); await sleep(3000);
      await page.locator('#app [data-lms-slot="example"] button:visible', { hasText: "학교 계정 연결" }).first().click({ timeout: 4000 }); await sleep(800);
      g.onConnect = () => ({ answer: attempt("unconnected", { status: "unavailable", reason: BLOCKED_REASON }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } });
      await submit(); await sleep(1800);
      const verdict = await look();
      await page.locator("#lms-onboarding .lms-gate__close").click({ timeout: 4000 }); await sleep(800);
      await page.locator('#app [data-lms-slot="example"] button:visible', { hasText: "예시 다시 보기" }).first().click({ timeout: 4000 }); await sleep(1500);
      await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first()); await sleep(2200);
      const again = await look();
      await shot("stage-again");
      judge("O8", verdict.mode === "gate" && verdict.title === UNVERIFIED_TITLE && again.mode === "stage" && again.title !== UNVERIFIED_TITLE && again.formOpen && collects() === 0,
        `(g4) the sheet's verdict ${told(verdict)} · 04 after 예시 다시 보기 ${told(again)} · collect POSTs=${collects()}`);
    } else if (kind === "g5") {
      await toSheet();
      let release = () => undefined;
      net.hold = new Promise(r => { release = r; });
      net.collect = () => ({ answer: COMMITTED, after: { connection: COMMITTED, overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }] } });
      await submit(); await offered(); await sleep(400);
      const before = await look();
      await c.button("첫 읽기 시작").dblclick({ timeout: 4000 });
      await sleep(250);
      const after = await look();
      await shot("dblclick");
      release(); await sleep(1500);
      judge("O8", before.mode === "gate" && before.lit && after.mode === "gate" && !after.lit && collects() === 1,
        `(g5) before ${told(before)} · right after the double-click ${told(after)} · collect POSTs=${collects()}`);
    } else {
      await toStage();
      net.collect = () => ({ answer: BLOCKED, after: { connection: BLOCKED } });
      await firstRead();
      const blocked = await look();
      let release = () => undefined;
      net.hold = new Promise(r => { release = r; });
      net.collect = () => ({ answer: COMMITTED, after: { connection: COMMITTED, overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }] } });
      const retry = section("수집 다시 시도"), has = await retry.isVisible().catch(() => false);
      if (has) await c.click(retry);
      await sleep(700);
      const during = await look();
      await shot("retry-running");
      release(); await sleep(2000);
      judge("O8", blocked.title === "읽기가 막혔어요" && has && during.title === "다시 읽기를 요청하고 있어요" && !during.lines.some(t => t.includes("다시 시도는 아래"))
        && during.steps[1] !== "fail" && !during.lit && collects() === 2,
        `(g6) blocked ${told(blocked)} · the section's [수집 다시 시도] shown=${has} · while it runs ${told(during)} lines=${JSON.stringify(during.lines)} · collect POSTs=${collects()}`);
    }
    judge("O10", !c.errors.length, `errors=${c.errors.slice(0, 2).join(" / ")}`);
  });
  if (want("gate4")) for (const o of options) for (const w of W) for (const k of ["g1", "g2", "g3", "g4", "g5", "g6"]) await gate4Run(k, o, w);
  // ---------- group r5 (DP03.3 repair r5): the gate's arrival view, its answer, and the words it does not repeat ----------
  //   R5A arrival at the stage gate (live; 00 바로 학교 계정 연결, the main path 03 → 04, and a reload at the gate): the
  //       gate's title and the first line of its trust block sit inside the band between the top bar and the dock (and
  //       the 390 tabbar while it shows); the id field's row (its label and field) is never under the top bar; over 640 px
  //       the id row is inside the band too, and the [연결하기] row as well when the gate from its chip to that row fits
  //   R5B after a rejected submit (the gateway's answer: 200, state failed, verification rejected, reason null): the
  //       gate's new title and its first line are inside the band, and the id row too when title → id row fits in it
  //   R5C inside a gate (the stage's cell and the standalone sheet) the section's status shows no line the gate already
  //       says in its own words — signed out, not 'LMS 계정을 연결하면 시간표 수집을 시작할 수 있어요.'; refused, neither
  //       '학교 로그인이 거부되어 연결에 실패했어요.' nor '거부 사유가 전달되지 않았어요.' — and while the gate's title is
  //       inside the band the dock's words hold neither the gate's title nor its first line. Outside a gate (설정 · 학생
  //       계정) the section still shows those lines: nothing changes there.
  //   R5D (main path, 03 after the dock's 보드에) the card's board button says it is on the board ('보드에 올렸어요',
  //       pressed), as the dock and the toast do, not a bare '보드에'
  //   R5E (main path, 03 after 보드에 and at 04) every visible badge of the example's menu names itself an example in its
  //       text ('예시 1', never a bare '1' read as a real count); over 640 px the '예시' is visible too
  const R5_UNCONNECTED = "LMS 계정을 연결하면 시간표 수집을 시작할 수 있어요.", R5_REFUSED = ["학교 로그인이 거부되어 연결에 실패했어요.", "거부 사유가 전달되지 않았어요."];
  const R5_REJECTED_TITLE = "학교 로그인이 거부됐어요";
  /** In-page: where the gate's parts stand against the band between the stage's top bar and its dock (and the 390
   *  tabbar while it shows), and the visible words of the section's status and of the dock. */
  const r5Probe = () => {
    const root = document.querySelector("#lms-onboarding");
    const seen = el => !!el && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[hidden]") && el.getClientRects().length > 0;
    const span = el => { if (!seen(el)) return null; const r = el.getBoundingClientRect(); return [r.top, r.bottom]; };
    const stage = root?.dataset.mode === "stage", gate = root?.querySelector(".lms-onb-gate, .lms-gate");
    const top = stage ? root.querySelector(".lms-onb-top") : null, wrap = stage ? root.querySelector(".lms-onb__dockwrap") : null, nav = stage ? root.querySelector(".lms-onb-nav") : null;
    const navTop = seen(nav) && nav.getBoundingClientRect().top > innerHeight / 2 ? nav.getBoundingClientRect().top : innerHeight;
    const band = [seen(top) ? top.getBoundingClientRect().bottom : 0, Math.min(innerHeight, seen(wrap) ? wrap.getBoundingClientRect().top : innerHeight, navTop)];
    const trustEl = gate?.querySelector(".lms-gate__trust");
    let trust = null;
    if (seen(trustEl)) { const rg = document.createRange(); rg.selectNodeContents(trustEl); const q = [...rg.getClientRects()].filter(r => r.height > 1 && r.width > 1); if (q.length) trust = [q[0].top, q[0].bottom]; }
    const first = [...(gate?.querySelectorAll(".lms-gate__lines p:not(.lms-gate__trust)") ?? [])].find(seen);
    const form = gate?.querySelector("#live-connection form:not([hidden])");
    const id = form?.querySelector("input[name=loginId]");
    const own = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim();
    const visText = el => el ? [el, ...el.querySelectorAll("*")].filter(e => seen(e) && own(e)).map(own).join(" ") : "";
    const title = gate?.querySelector(".lms-gate__title"), dock = stage ? root.querySelector(".lms-onb-dock") : null;
    return { mode: root && !root.hidden ? root.dataset.mode ?? null : null, band, head: span(gate?.querySelector(".lms-onb-needs__head, .lms-gate__head")),
      title: span(title), titleText: title?.textContent ?? null, first: span(first), firstText: first?.textContent ?? null, trust,
      idRow: span(id?.closest("label") ?? id), row: span(form?.querySelector(":scope > .live-actions")), formOpen: seen(form),
      status: visText(gate?.querySelector("#live-connection [role=status]")),
      dock: seen(dock) ? [dock.querySelector(".lms-onb-dock__title"), dock.querySelector(".lms-onb-dock__desc")].filter(seen).map(e => e.textContent).join(" ") : "" };
  };
  const r5In = (s, band) => !!s && s[0] >= band[0] - 0.5 && s[1] <= band[1] + 0.5;
  const r5Fits = (a, b, band) => !!a && !!b && b[1] - a[0] <= band[1] - band[0];
  const r5Fmt = s => s ? `${Math.round(s[0])}–${Math.round(s[1])}` : "none";
  const r5Where = p => `band ${r5Fmt(p.band)} chip ${r5Fmt(p.head)} title ${r5Fmt(p.title)} first line ${r5Fmt(p.first)} first trust line ${r5Fmt(p.trust)} id row ${r5Fmt(p.idRow)} [연결하기] row ${r5Fmt(p.row)} form open=${p.formOpen}`;
  /** R5C's dock half: while the gate's title is inside the band the dock repeats neither it nor the gate's first line. */
  const r5Dock = (c, p, at) => {
    const echo = r5In(p.title, p.band) && [p.titleText, p.firstText].filter(Boolean).filter(t => p.dock.includes(t));
    c.judge("R5C", !echo || !echo.length, `${at}: the gate's title is on screen and the dock repeats «${(echo || []).join(" / ")}» (dock «${p.dock}»)`);
  };
  const r5Arrival = (c, p, at, width) => {
    const wide = width > 640;
    c.judge("R5A", p.mode === "stage" && p.formOpen && r5In(p.title, p.band) && r5In(p.trust, p.band) && !!p.idRow && p.idRow[0] >= p.band[0] - 0.5
      && (!wide || (r5In(p.idRow, p.band) && (!r5Fits(p.head, p.row, p.band) || r5In(p.row, p.band)))), `${at}: ${r5Where(p)}`);
    c.judge("R5C", !p.status.includes(R5_UNCONNECTED), `${at}: the section's status inside the gate says «${p.status}»`);
    r5Dock(c, p, at);
  };
  /** R5E: the example menu's visible badges ('캘린더 1', '보드 1') say they are examples. */
  const r5Badges = async (c, at, width, required = true) => {
    // shown: the words in boxes bigger than a pixel (a clipped 1px box, the 390 badge's '예시', is text, not shown)
    const badges = await c.page.evaluate(() => [...document.querySelectorAll("#lms-onboarding .lms-onb-nav__badge")]
      .filter(e => e.checkVisibility() && e.getClientRects().length).map(e => ({ text: e.textContent.replace(/\s+/g, " ").trim(),
        shown: (() => {
          const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), out = [];
          while (w.nextNode()) { const x = w.currentNode.parentElement; if (x?.checkVisibility() && (r => r.width > 2 && r.height > 2)(x.getBoundingClientRect())) out.push(w.currentNode.textContent); }
          return out.join("").replace(/\s+/g, " ").trim();
        })() })));
    c.judge("R5E", (badges.length > 0 || !required) && badges.every(x => /^예시 \d+$/.test(x.text) && (width <= 640 || /^예시 \d+$/.test(x.shown))),
      `${at}: badges ${badges.map(x => `«${x.text}» shown «${x.shown}»`).join(" / ") || "none visible"}`);
  };
  const r5Reject = () => ({ answer: attempt("failed", { status: "rejected", reason: null }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } });
  const r5Submit = async page => {
    await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
    await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
    await page.locator("#lms-onboarding input[name='password']").press("Enter");
    await page.waitForFunction(t => document.querySelector("#lms-onboarding .lms-gate__title")?.textContent === t, R5_REJECTED_TITLE, { timeout: 3000 }).catch(() => undefined);
  };
  const r5Gate = (path, option, width, reduced) => journey(`r5-${path}-${option}-${width}${reduced ? "-reduced" : ""}`, { mode: "live", option, width, reduced }, async c => {
    const { page, g, frame } = c;
    g.onConnect = r5Reject;
    await loaded(c); await sleep(1200);
    if (path === "connect") await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    else {
      await c.click(page.locator("#lms-onboarding [data-command='advance']").first()); await frame("01");
      await c.click(c.dock()); await frame("02");
      await c.click(page.locator("#lms-onboarding [data-pick='this-week']").first()); await frame("02-picked", { choice: "[data-pick='this-week']" });
      await c.click(c.dock()); await frame("03");
      await c.click(c.dock()); await frame("03-boarded", { choice: ".lms-onb-act--board" });
      const b = await page.evaluate(() => { const e = document.querySelector("#lms-onboarding .lms-onb-act--board"); return e && { text: e.textContent.trim(), pressed: e.getAttribute("aria-pressed") }; });
      c.judge("R5D", b?.text === "보드에 올렸어요" && b?.pressed === "true", `03 boarded: the card's board button «${b?.text}» pressed=${b?.pressed}`);
      await r5Badges(c, "03 boarded", width);
      await c.click(c.dock());
    }
    await sleep(700); // a smooth placement is a scroll, not an animation the frame waits for
    await frame("gate", { moved: true, arrival: true, screen: path === "main" });
    r5Arrival(c, await page.evaluate(r5Probe), "arrived", width);
    if (path === "main") await r5Badges(c, "gate", width, false); // 390: the tabbar steps away while the id field has focus
    if (path !== "connect") return;
    await loaded(c); await sleep(1800);
    await frame("reloaded", { arrival: true });
    r5Arrival(c, await page.evaluate(r5Probe), "reloaded at the gate", width);
    await r5Submit(page);
    await sleep(700);
    await frame("rejected", { arrival: true });
    const p = await page.evaluate(r5Probe);
    c.judge("R5B", p.titleText === R5_REJECTED_TITLE && p.formOpen && r5In(p.title, p.band) && r5In(p.first, p.band) && (!r5Fits(p.title, p.idRow, p.band) || r5In(p.idRow, p.band)),
      `rejected: «${p.titleText}» ${r5Where(p)}`);
    c.judge("R5C", R5_REFUSED.every(t => !p.status.includes(t)), `rejected: the section's status inside the gate says «${p.status}»`);
    r5Dock(c, p, "rejected");
  });
  /** R5C in the standalone sheet (today's needs button, onboarding=0): signed out, then refused. */
  const r5Sheet = (option, width) => journey(`r5-sheet-${option}-${width}`, { mode: "live", option, width, query: "onboarding=0" }, async c => {
    const { page, g, judge, frame } = c;
    g.onConnect = r5Reject;
    await loaded(c); await sleep(1600);
    await page.locator('#app [data-lms-region="needs"] button:visible', { hasText: "하러 가기" }).first().click({ timeout: 4000 }); await sleep(600);
    await frame("sheet", { record: false });
    let p = await page.evaluate(r5Probe);
    judge("R5C", p.mode === "gate" && p.formOpen && !p.status.includes(R5_UNCONNECTED), `sheet: mode=${p.mode} form open=${p.formOpen} status «${p.status}»`);
    await r5Submit(page);
    await frame("sheet-rejected", { record: false });
    p = await page.evaluate(r5Probe);
    judge("R5C", p.titleText === R5_REJECTED_TITLE && R5_REFUSED.every(t => !p.status.includes(t)), `sheet rejected: «${p.titleText}» status «${p.status}»`);
  });
  /** R5C's control: outside a gate (설정 · 학생 계정, onboarding=0) the section shows its own lines as before. */
  const r5Settings = (option, width) => journey(`r5-settings-${option}-${width}`, { mode: "live", option, width, query: "onboarding=0" }, async c => {
    const { page, g, judge } = c;
    // the option's own page (no stage): only the section is judged here, so a frame is a screenshot, not the stage rules
    const shot = label => page.screenshot({ path: join(outDir, `onb-r5-settings-${option}-${width}-${label}.png`) });
    g.onConnect = r5Reject;
    await loaded(c, "#settings"); await sleep(1600);
    const status = () => page.evaluate(() => {
      const s = document.querySelector("#app #live-connection [role=status]");
      return s && s.checkVisibility() ? s.innerText : null;
    });
    await shot("signed-out");
    const before = await status();
    judge("R5C", !!before && before.includes(R5_UNCONNECTED), `settings: the section's status «${before}»`);
    await c.click(page.locator("#app #live-connection button", { hasText: "계정 연결" }).first());
    await page.locator("#app #live-connection input[name='loginId']").fill("test-student");
    await page.locator("#app #live-connection input[name='password']").fill(PASSWORD);
    await page.locator("#app #live-connection input[name='password']").press("Enter");
    await page.waitForFunction(t => document.querySelector("#app #live-connection [role=status]")?.innerText.includes(t), R5_REFUSED[0], { timeout: 3000 }).catch(() => undefined);
    await shot("rejected");
    const after = await status();
    judge("R5C", !!after && R5_REFUSED.every(t => after.includes(t)), `settings rejected: the section's status «${after}»`);
    judge("O10", !c.errors.length, `errors=${c.errors.slice(0, 2).join(" / ")}`);
  });
  if (want("r5")) for (const o of options) {
    for (const w of W) for (const reduced of [false, true]) for (const path of ["connect", "main"]) await r5Gate(path, o, w, reduced);
    for (const w of W) { await r5Sheet(o, w); await r5Settings(o, w); }
  }
  // ---------- group r7 (DP03.3 repair r7: the final UX/a11y re-audit's nonblocking items) ----------
  //   R7A (U1, WCAG 2.2 2.4.11) arrival at the stage gate at 360×740 and 390×844 (live; 00 바로 학교 계정 연결 and the
  //       main path 03 → 04, normal and reduced motion, each then reloaded at the gate): focus is on the id field (O13)
  //       and the focused field's row (its label and field) stands inside the band between the top bar and the dock (and
  //       the tabbar while it shows), and so does the first line of the trust block; at 390×844 the gate's title too
  //       (title → first trust line → id row, as R5A's 390 view). At 360 the title may go above, wholly: never a sliver
  //       of it left showing under the top bar's edge.
  //   R7B (U2) after a landing (00 바로 연결 → 나중에 연결), an option's palette (Ctrl+K) — and its agent panel (Ctrl+J,
  //       named '에이전트 패널') when its box meets the landing dock's — open over the dock: the dock is not hit at its
  //       centre and none of its buttons can take focus; a panel that does not meet the dock leaves it up; once each
  //       closes with Esc (the palette and the panel, in every option — see r7Close) the dock is back (hit at its centre) and focus is not pulled into it. The
  //       control: the dock is hit at its centre once landed. At 1440 and 390 for every option, and c at 1366×768
  //       (r7-land-c-1366, repair r9b: c's panel is an in-flow grid column that meets the dock there, by 37 px). The
  //       same judgement as the page scrolls (r7-scroll-b-1440, repair r9b): b's panel at 1440 is sticky in the page's
  //       flow and moves with the document's scroll with no DOM change; real wheel input to the document's end (the
  //       panel off the dock: the dock up, hit at its centre, every one of its buttons takes focus) and 300 px back
  //       (the panel on the dock again: not hit, none takes focus) — see r7Scroll.
  //   R7C (U3) the example menu's items with a badge read with a separator between the name and the badge — their text
  //       in DOM order, as a screen reader reads it, is '캘린더 · 예시 1' (never '캘린더예시 1') — and the separator is
  //       not drawn (no box or text wider or taller than 1px between the name and the badge)
  //   R7D (U4) while a gate (the stage's 04 cell, the standalone sheet) holds the section, the id field's computed
  //       description (CDP Accessibility) holds the trust block's first two lines (who runs the site, where the password
  //       goes) and not its third; the block itself still shows all three
  const R7_TRUST = ["LMS-BOT은 바이브코딩 대회 출품작이에요", "비밀번호는 학교 로그인을 확인하려고 이 사이트 서버로 보내요", "저장된 비밀번호는 화면이나 응답에 다시 나오지 않아요"];
  /** In-page: the focused element and its row (its label and field). */
  const r7Focus = () => {
    const a = document.activeElement, box = a && a !== document.body ? a.closest("label") ?? a : null, r = box?.getBoundingClientRect();
    return { name: a?.getAttribute("name") ?? a?.tagName.toLowerCase() ?? null, inGate: !!a?.closest("#lms-onboarding #live-connection"), row: r ? [r.top, r.bottom] : null };
  };
  const r7Arrival = async (c, at, width) => {
    const p = await c.page.evaluate(r5Probe), f = await c.page.evaluate(r7Focus);
    const titleWhole = r5In(p.title, p.band) || (!!p.title && p.title[1] <= p.band[0] + 0.5); // in the band, or wholly under the top bar
    c.judge("R7A", p.mode === "stage" && f.name === "loginId" && f.inGate && r5In(f.row, p.band) && r5In(p.trust, p.band) && titleWhole && (width !== 390 || r5In(p.title, p.band)),
      `${at}: focus «${f.name}» in the gate's section=${f.inGate} focused row ${r5Fmt(f.row)} · ${r5Where(p)}`);
  };
  const r7Described = async (c, at) => {
    const f = await idField(c.page), desc = f.desc ?? "";
    const shown = await c.page.evaluate(() => [...document.querySelectorAll("#lms-onboarding .lms-gate__trust")].filter(e => e.checkVisibility()).map(e => e.textContent).join(" "));
    c.judge("R7D", f.inGate && desc.includes(R7_TRUST[0]) && desc.includes(R7_TRUST[1]) && !desc.includes(R7_TRUST[2]) && R7_TRUST.every(t => shown.includes(t)),
      `${at}: in gate=${f.inGate} aria-describedby=${JSON.stringify(f.attr)} description (${desc.length} chars) «${desc.slice(0, 24)}…${desc.slice(-28)}» · the block shows all three=${R7_TRUST.every(t => shown.includes(t))}`);
  };
  /** R7C: each visible menu item with a badge, its text in DOM order and whether anything between its name and its badge is drawn. */
  const r7Nav = async (c, at) => {
    const items = await c.page.evaluate(() => [...document.querySelectorAll("#lms-onboarding .lms-onb-nav__item")].filter(li => li.checkVisibility() && li.querySelector(".lms-onb-nav__badge")?.checkVisibility())
      .map(li => {
        const name = li.querySelector(".lms-onb-nav__label"), badge = li.querySelector(".lms-onb-nav__badge"), drawn = [];
        for (let n = name?.nextSibling; n && n !== badge; n = n.nextSibling) {
          const rg = document.createRange(); rg.selectNodeContents(n);
          const boxes = n.nodeType === 1 ? (n.checkVisibility() ? [...n.getClientRects()] : []) : n.textContent.trim() ? [...rg.getClientRects()] : [];
          if (boxes.some(b => b.width > 1 || b.height > 1)) drawn.push(n.textContent);
        }
        return { name: name?.textContent ?? "", text: li.textContent.replace(/\s+/g, " ").trim(), drawn };
      }));
    c.judge("R7C", items.length > 0 && items.every(x => x.text.startsWith(`${x.name} · `) && /^예시 \d+$/.test(x.text.slice(x.name.length + 3)) && !x.drawn.length),
      `${at}: menu items ${items.map(x => `«${x.text}» drawn between name and badge=${JSON.stringify(x.drawn)}`).join(" / ") || "none with a badge"}`);
  };
  const r7Main = async c => {
    const { page, frame } = c;
    await c.click(page.locator("#lms-onboarding [data-command='advance']").first()); await frame("01");
    await c.click(c.dock()); await frame("02");
    await c.click(page.locator("#lms-onboarding [data-pick='this-week']").first()); await frame("02-picked", { choice: "[data-pick='this-week']" });
    await c.click(c.dock()); await frame("03");
    await c.click(c.dock()); await frame("03-boarded", { choice: ".lms-onb-act--board" });
    await r7Nav(c, "03 boarded");
    await c.click(c.dock());
  };
  const r7Gate = (path, option, width, height, reduced) => journey(`r7-gate-${path}-${option}-${width}x${height}${reduced ? "-reduced" : ""}`, { mode: "live", option, width, height, reduced }, async c => {
    const { page, frame } = c;
    await loaded(c); await sleep(1200);
    if (path === "connect") await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    else await r7Main(c);
    await sleep(700); // a smooth placement is a scroll, not an animation the frame waits for
    await frame("gate", { moved: true, arrival: true, screen: path === "main" });
    await r7Arrival(c, "arrived", width);
    await r7Described(c, "stage gate");
    await loaded(c); await sleep(1800);
    await frame("reloaded", { arrival: true });
    await r7Arrival(c, "reloaded at the gate", width);
  });
  /** R7C over 640 px, where the badge's '예시' is drawn: the main path to 03 and on to 04. */
  const r7Nav1440 = option => journey(`r7-nav-${option}-1440`, { mode: "live", option, width: 1440 }, async c => {
    await loaded(c); await sleep(1200);
    await r7Main(c);
    await sleep(700);
    await c.frame("gate", { moved: true, arrival: true, screen: true });
    await r7Nav(c, "gate");
  });
  /** In-page: the landing dock against what of the page lies over its place. */
  const r7DockProbe = () => {
    const layer = document.querySelector("#lms-onb-land"), d = layer?.querySelector(".lms-onb-landdock");
    if (!d) return null;
    const r = d.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const modal = [...document.querySelectorAll("[aria-modal='true'], dialog[open]")].filter(e => !layer.contains(e) && e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length)
      .map(e => e.getAttribute("aria-label") ?? e.className);
    const panel = [...document.querySelectorAll("#app [aria-label='에이전트 패널']")].find(e => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length);
    const q = panel?.getBoundingClientRect(), onScreen = !!q && q.bottom > 1 && q.top < innerHeight - 1 && q.right > 1 && q.left < innerWidth - 1;
    const meets = !!q && Math.min(q.right, r.right) - Math.max(q.left, r.left) > 1 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 1;
    return { hit: !!at && d.contains(at), under: at && !d.contains(at) ? (at.id ? "#" + at.id : at.tagName.toLowerCase() + "." + String(at.className).split(" ")[0]) : null,
      modal, panel: onScreen, meets, inDock: d.contains(document.activeElement), active: document.activeElement?.id || document.activeElement?.tagName.toLowerCase() };
  };
  /** In-page: the dock's buttons that take focus when asked (each is given back to what had it). */
  const r7Reach = () => {
    const d = document.querySelector("#lms-onb-land .lms-onb-landdock"), prev = document.activeElement, took = [];
    for (const b of d?.querySelectorAll("button") ?? []) {
      b.focus({ preventScroll: true });
      if (document.activeElement !== b) continue;
      took.push(b.textContent.trim());
      if (prev instanceof HTMLElement && prev !== document.body) prev.focus({ preventScroll: true }); else b.blur();
    }
    return took;
  };
  /** R7B closes what it opened with Esc in every option: the palette, and the agent panel (b's too since DP04.11, #859:
   *  its docked column at 1440 and its sheet at 760 px and below close on Esc, as a, c and d do). What is judged once it
   *  is closed is the same for all. */
  const r7Close = () => "Escape";
  /** 00 바로 연결 → 나중에 연결, and R7B's control: the dock is hit at its centre once landed. */
  const r7Landing = async c => {
    const { page, judge, frame } = c;
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await frame("gate", { moved: true, arrival: true });
    await c.click(c.button("나중에 연결"));
    const up = await page.waitForFunction(() => !!document.querySelector("#lms-onb-land .lms-onb-landdock") && !document.querySelector("#app")?.inert, null, { timeout: 4000 }).then(() => true, () => false);
    await frame("landed", { moved: true });
    const d0 = await page.evaluate(r7DockProbe);
    judge("R7B", up && !!d0?.hit, `landed: the landing dock up=${up}, hit at its centre=${d0?.hit} (under: ${d0?.under})`);
  };
  const r7Land = (option, width, height) => journey(`r7-land-${option}-${width}`, { mode: "live", option, width, height }, async c => {
    const { page, judge } = c;
    await r7Landing(c);
    for (const [key, what] of [["Control+k", "palette"], ["Control+j", "panel"]]) {
      await page.keyboard.press(key); await sleep(900);
      const d = await page.evaluate(r7DockProbe), took = await page.evaluate(r7Reach);
      await page.screenshot({ path: join(outDir, `onb-r7-land-${option}-${width}-${what}.png`) });
      if (!d) { judge("R7B", false, `${key}: the landing dock is gone (folded for good)`); break; }
      const at = `${key} (${what} open: modal=${JSON.stringify(d.modal)} panel on screen=${d.panel} meets the dock=${d.meets})`;
      if (what === "palette") judge("R7B", d.modal.length > 0 && !d.hit && !took.length, `${at}: the dock hit at its centre=${d.hit} (under: ${d.under}) · dock buttons that take focus=${JSON.stringify(took)}`);
      else if (d.meets) judge("R7B", !d.hit && !took.length, `${at}: the dock hit at its centre=${d.hit} · dock buttons that take focus=${JSON.stringify(took)}`);
      else judge("R7B", d.panel && d.hit, `${at}: a panel that does not meet the dock leaves it up: hit at its centre=${d.hit} (under: ${d.under})`);
      const close = r7Close();
      await page.keyboard.press(close); await sleep(900);
      const back = await page.evaluate(r7DockProbe);
      judge("R7B", !!back && !back.modal.length && !back.panel && back.hit && !back.inDock,
        `${what} closed (${close}): modal=${JSON.stringify(back?.modal)} panel on screen=${back?.panel} the dock back (hit at its centre)=${back?.hit} (under: ${back?.under}) focus=${back?.active} in the dock=${back?.inDock}`);
    }
    judge("O10", !c.errors.length, `errors=${c.errors.slice(0, 2).join(" / ")}`);
  });
  /** Real wheel input from a still pointer, then the scroll let settle. The pointer is put down first (40% across,
   *  300 px down: over today's page, clear of the dock) and given 600 ms for what its hover starts; from the first wheel
   *  to the settle (the document's scrollTop the same for 3 polls 100 ms apart, then 300 ms for the dock's pass) nothing
   *  else is done to the page. What else would re-run the dock's pass is counted outside its layer — the mutations its
   *  MutationObserver listens for, transitionend, animationend — and logged with the step: a scroll that drew one of
   *  them could not tell a missing scroll trigger. Gives the document's scrollTop and its end, and those counts. */
  const r7Wheel = async (page, dy, times, gap) => {
    await page.mouse.move(Math.round(page.viewportSize().width * 0.4), 300); await sleep(600);
    await page.evaluate(() => {
      const seen = window.__r7Seen = { mutations: 0, transitionend: 0, animationend: 0 }, mine = t => !!t?.closest?.("#lms-onb-land");
      window.__r7Obs?.disconnect();
      window.__r7Obs = new MutationObserver(rs => { for (const r of rs) if (!mine(r.target)) seen.mutations++; });
      window.__r7Obs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open", "class", "inert", "aria-hidden", "aria-modal"] });
      if (!window.__r7Ev) { window.__r7Ev = true; for (const t of ["transitionend", "animationend"]) document.addEventListener(t, e => { if (!mine(e.target)) window.__r7Seen[t]++; }, true); }
    });
    for (let i = 0; i < times; i++) { await page.mouse.wheel(0, dy); await sleep(gap); }
    for (let i = 0, same = 0, last = -1; i < 50 && same < 3; i++) {
      await sleep(100);
      const y = await page.evaluate(() => document.scrollingElement.scrollTop);
      same = y === last ? same + 1 : 0; last = y;
    }
    await sleep(300);
    return page.evaluate(() => {
      window.__r7Obs?.disconnect();
      const s = document.scrollingElement;
      return { y: [Math.round(s.scrollTop), s.scrollHeight - s.clientHeight], ...window.__r7Seen };
    });
  };
  /** R7B as the page scrolls (repair r9b). b's agent panel at 1440 is sticky in the page's flow and the landing pads the
   *  document's end (room()), so the document's scroll moves the panel's box off the dock's place and back with no DOM
   *  change. Landed, the panel opened (Ctrl+J: it meets the dock at the top), the document is wheeled to its end (the
   *  panel off the dock: the dock up, hit at its centre, every one of its buttons takes focus); then a palette is opened
   *  and closed there (Ctrl+K, Esc: a trigger of the dock's pass of its own, so the dock is up before the next scroll
   *  whatever the scroll did) and the document is wheeled 300 px back (the panel on the dock again: the dock not hit,
   *  none of its buttons takes focus). Not back to the top: in the r9 regression verifier's runs b changed its DOM on
   *  a scroll back to the top at 1440 (3–4 mutations, not every time), which re-runs the dock's pass on its own and
   *  would hide a missing scroll trigger. Each judged scroll can fail alone. */
  const r7Scroll = () => journey("r7-scroll-b-1440", { mode: "live", option: "b", width: 1440 }, async c => {
    const { page, judge } = c;
    await r7Landing(c);
    const look = async step => {
      const d = await page.evaluate(r7DockProbe), took = await page.evaluate(r7Reach);
      const n = await page.evaluate(() => document.querySelectorAll("#lms-onb-land .lms-onb-landdock button").length);
      await page.screenshot({ path: join(outDir, `onb-r7-scroll-b-1440-${step}.png`) });
      return { d, took, n };
    };
    const during = w => `scrollTop ${w.y[0]}/${w.y[1]}; while it scrolled, outside the dock's layer: ${w.mutations} mutations, ${w.transitionend} transitionend, ${w.animationend} animationend`;
    await page.keyboard.press("Control+j"); await sleep(900);
    const top = await look("1-panel-open");
    if (!top.d) { judge("R7B", false, "Control+j: the landing dock is gone (folded for good)"); return; }
    judge("R7B", top.d.panel && top.d.meets && !top.d.hit && !top.took.length,
      `panel open at the top (Control+j): panel on screen=${top.d.panel} meets the dock=${top.d.meets} · the dock hit at its centre=${top.d.hit} · dock buttons that take focus=${JSON.stringify(top.took)}`);
    const w1 = await r7Wheel(page, 400, 12, 60), end = await look("2-end");
    judge("R7B", !!end.d && w1.y[0] >= w1.y[1] - 1 && end.d.panel && !end.d.meets && end.d.hit && end.n > 0 && end.took.length === end.n,
      `wheeled to the document's end (${during(w1)}): panel on screen=${end.d?.panel} meets the dock=${end.d?.meets}; a panel that does not meet the dock leaves it up: hit at its centre=${end.d?.hit} (under: ${end.d?.under}) · dock buttons that take focus=${JSON.stringify(end.took)} of ${end.n}`);
    await page.keyboard.press("Control+k"); await sleep(900);
    await page.keyboard.press("Escape"); await sleep(900);
    const pre = await page.evaluate(r7DockProbe);
    const w2 = await r7Wheel(page, -100, 3, 80), back = await look("3-back");
    judge("R7B", !!pre?.hit && !pre.modal.length && !!back.d && w2.y[0] > 0 && w2.y[0] < w1.y[0] && back.d.panel && back.d.meets && !back.d.hit && !back.took.length,
      `wheeled 300 px back (${during(w2)}; before it a palette opened and closed there, the dock up=${pre?.hit} modal=${JSON.stringify(pre?.modal)}): panel on screen=${back.d?.panel} meets the dock=${back.d?.meets} · the dock hit at its centre=${back.d?.hit} (under: ${back.d?.under}) · dock buttons that take focus=${JSON.stringify(back.took)}`);
    judge("O10", !c.errors.length, `errors=${c.errors.slice(0, 2).join(" / ")}`);
  });
  /** R7D in the standalone sheet (today's needs button, onboarding=0). */
  const r7Sheet = (option, width) => journey(`r7-sheet-${option}-${width}`, { mode: "live", option, width, query: "onboarding=0" }, async c => {
    await loaded(c); await sleep(1600);
    await c.page.locator('#app [data-lms-region="needs"] button:visible', { hasText: "하러 가기" }).first().click({ timeout: 4000 }); await sleep(600);
    await c.frame("sheet", { record: false });
    await r7Described(c, "sheet");
  });
  if (want("r7")) for (const o of options) {
    for (const [w, h] of [[360, 740], [390, 844]]) for (const reduced of [false, true]) for (const path of ["connect", "main"]) await r7Gate(path, o, w, h, reduced);
    await r7Nav1440(o);
    for (const w of W) { await r7Land(o, w); await r7Sheet(o, w); }
    if (o === "b") await r7Scroll();
    if (o === "c") await r7Land("c", 1366, 768);
  }

  // ---------- group r8 (DP03.3 repair r8 A: the gate's arrival at desktop heights, and without a bounce) ----------
  //   R8A arrival at the stage gate (live; 00 바로 학교 계정 연결 then reloaded at the gate, and the main path 03 → 04;
  //       1366×768 and 1280×720 (1280×720's connect path in reduced motion too), and 390×560): focus is on the id field (O13) and its row (label
  //       and field) stands in the band between the top bar and the dock (and the tabbar while it shows); the trust
  //       block's first line too whenever trust line → that row fits the band; the chip, the title, the gate's first line
  //       and the trust line are each in the band or wholly under the top bar, never a sliver at its edge; over 640 px
  //       the [연결하기] row is in the band and KEEP_GAP (12 px, keepForm's own ±1) above its bottom whenever trust line →
  //       that row (+12) fits the band, and the title (the chip) is in the band whenever title (chip) → that row (+12) fits.
  //   R8B the student's first touch after that arrival (over 640 px; a key typed into the focused id field on the connect
  //       path, a tap on that field after the reload and on the main path): the stage's scroll moves at most 4 px in the
  //       next 800 ms (keepForm has nothing left to bring up), and the chip and the title are then in the band or wholly
  //       under the top bar, never half (final audit arrival-2: +137 px at 1280×720, +15 px at 1366×768).
  //   R8C the stage's scroll goes one way while the gate arrives (its scrollTop at every animation frame from the click
  //       that opens 04 — 바로 연결, from 04's first frame, since 00 → 04 swaps the scene; the dock's button at 03, from
  //       03's last frame — for 2.5 s) and while it answers (from the Enter that submits, 2.6 s: 360×740 refused, 390×844
  //       verified): never back against its overall direction by more than 4 px (final audit arrival-3: Chrome's scroll
  //       anchoring, show()'s heading scrollIntoView, a placement measured against 03's leaving toast).
  //   R8D keepForm after the student scrolled the stage back (live, 00 바로 학교 계정 연결, 1280×732 and 1536×738: the
  //       wheel takes the stage 200 px up so the [연결하기] row is under the dock, then a key in the focused id field):
  //       the field's row stays in the band, the chip and the title are in the band or wholly under the top bar, and —
  //       whenever that row and [연결하기] fit the band with KEEP_GAP each and going on past the title leaves the
  //       field's row clear — the [연결하기] row is in the band and KEEP_GAP (±1) above its bottom (r8 review r8rev-3:
  //       keepForm stopped short of the title and left the row 2 px under the dock at 1280×732, 4 px above it at 1536×738).
  //   R8E 03 → 04 in normal motion only glides (live, main path at 1366×768 and 1280×720 as 03 placed itself, and at
  //       those with 03 wheeled to its end and 390×844 wheeled 600 px down — short of its end, where 04's layout clamps
  //       the stage 6 px inside the click with no scroll call): when the click that opens 04 has run its handlers the stage's
  //       scroll is where it was at the click (±4 px) — placeGate's smooth placement is the only move (r8 review r8rev-4:
  //       with 03 scrolled down the gate's heading opens above the viewport, and show()'s heading scrollIntoView, which
  //       skips the gate, would jump the stage 84 px at 1366×768, 155 px at 1280×720, 302 px at 390×844 first; at 390
  //       it also cut the glide short, the arrival ending with the gate's first line half under the top bar: R8A).
  const R8_KEEP = 12, R8_SLACK = 4;
  /** In-page: the stage's scrollTop at every animation frame until window.__r8Stop(); `gateOnly`: only while it shows 04
   *  (00 → 04 swaps the whole scene and starts the new one at its top, and Playwright may have scrolled 00 to reach its
   *  button; 03 → 04 keeps the workspace, so its last frame at 03 counts). */
  const r8Sample = gateOnly => {
    const root = document.querySelector("#lms-onboarding"), log = window.__r8 = [];
    let on = true;
    window.__r8Stop = () => { on = false; return log; };
    const tick = () => { if (!on) return; if (!gateOnly || root?.dataset.step === "gate") log.push(root?.scrollTop ?? -1); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  const r8Stop = page => page.evaluate(() => window.__r8Stop?.() ?? []);
  /** In-page, R8E: the stage's scroll when the next click starts (window capture) and once its handlers ran (window bubble). */
  const r8Sync = () => {
    const root = document.querySelector("#lms-onboarding");
    let at = null;
    window.__r8Sync = null;
    addEventListener("click", () => { at = root?.scrollTop ?? null; }, { capture: true, once: true });
    addEventListener("click", () => { window.__r8Sync = [at, root?.scrollTop ?? null]; }, { once: true });
  };
  /** The farthest the log goes back against its overall direction (start → end; no direction: its whole spread). */
  const r8Back = log => {
    const dir = Math.sign((log[log.length - 1] ?? 0) - (log[0] ?? 0));
    let hi = -Infinity, lo = Infinity, back = 0;
    for (const s of log) {
      hi = Math.max(hi, s); lo = Math.min(lo, s);
      back = Math.max(back, dir > 0 ? hi - s : dir < 0 ? s - lo : hi - lo);
    }
    return Math.round(back);
  };
  const r8Fmt = log => { const r = log.map(Math.round); return r.length ? `${r[0]} → ${r[r.length - 1]} (min ${Math.min(...r)} max ${Math.max(...r)}, ${r.length} frames)` : "no frames"; };
  /** Partly under the top bar: starts above the band and ends inside it. */
  const r8Sliver = (s, band) => !!s && s[0] < band[0] - 0.5 && s[1] > band[0] + 0.5;
  const r8Kept = (p, band) => p.row ? `${Math.round(band[1] - p.row[1])}px above the band's bottom` : "not shown";
  const r8Arrival = async (c, at, width) => {
    const p = await c.page.evaluate(r5Probe), f = await c.page.evaluate(r7Focus), band = p.band, h = band[1] - band[0];
    const sliced = [["chip", p.head], ["title", p.title], ["first line", p.first], ["trust line", p.trust]].filter(([, s]) => r8Sliver(s, band)).map(([k]) => k);
    const trustFits = !!p.trust && !!f.row && f.row[1] - p.trust[0] <= h;
    const fitsKeep = s => !!s && !!p.row && p.row[1] - s[0] + R8_KEEP <= h;
    const rowKept = !!p.row && r5In(p.row, band) && p.row[1] <= band[1] - R8_KEEP + 1 + 0.5;
    const wideOk = width <= 640 || ((!fitsKeep(p.trust) || rowKept) && (!fitsKeep(p.title) || r5In(p.title, band)) && (!fitsKeep(p.head) || r5In(p.head, band)));
    c.judge("R8A", p.mode === "stage" && f.name === "loginId" && f.inGate && r5In(f.row, band) && (!trustFits || r5In(p.trust, band)) && !sliced.length && wideOk,
      `${at}: focus «${f.name}» in the gate's section=${f.inGate} focused row ${r5Fmt(f.row)} · slivers at the top bar=[${sliced.join(", ")}] · trust → row fits=${trustFits} · [연결하기] row ${r8Kept(p, band)} · ${r5Where(p)}`);
  };
  /** R8B: the first key or tap, the scroll over the next 800 ms, and the chip and title after it. */
  const r8Touch = async (c, how, at) => {
    const { page } = c;
    await page.evaluate(r8Sample, true);
    if (how === "key") await page.keyboard.type("t");
    else await page.locator("#lms-onboarding input[name='loginId']").click({ timeout: 4000 });
    await sleep(800);
    const log = await r8Stop(page), p = await page.evaluate(r5Probe);
    const moved = log.length ? Math.round(Math.max(...log) - Math.min(...log)) : 0;
    const sliced = [["chip", p.head], ["title", p.title]].filter(([, s]) => r8Sliver(s, p.band)).map(([k]) => k);
    c.judge("R8B", log.length > 0 && moved <= R8_SLACK && !sliced.length,
      `${at} (${how}): the stage scrolled ${moved}px (${r8Fmt(log)}) · half under the top bar=[${sliced.join(", ")}] · ${r5Where(p)}`);
  };
  const r8Monotonic = (c, log, at) => {
    const back = r8Back(log);
    c.judge("R8C", log.length > 5 && back <= R8_SLACK, `${at}: the stage's scroll went back ${back}px against its way: ${r8Fmt(log)} [${log.map(Math.round).join(",").slice(0, 300)}]`);
  };
  /** `pre`: px the student wheels 03 down before the dock's button (R8E's other start). */
  const r8Gate = (path, option, width, height, reduced = false, pre = 0) => journey(`r8-gate-${path}-${option}-${width}x${height}${reduced ? "-reduced" : ""}${pre ? "-scrolled" : ""}`, { mode: "live", option, width, height, reduced }, async c => {
    const { page, frame } = c;
    await loaded(c); await sleep(1200);
    if (path === "main") {
      await c.click(page.locator("#lms-onboarding [data-command='advance']").first()); await frame("01");
      await c.click(c.dock()); await frame("02");
      await c.click(page.locator("#lms-onboarding [data-pick='this-week']").first()); await frame("02-picked", { choice: "[data-pick='this-week']" });
      await c.click(c.dock()); await frame("03");
      await c.click(c.dock()); await frame("03-boarded", { choice: ".lms-onb-act--board" });
    }
    if (pre) { await page.mouse.move(width / 2, 200); await page.mouse.wheel(0, pre); await sleep(900); }
    const glide = path === "main" && !reduced;
    await page.evaluate(r8Sample, path !== "main");
    if (glide) await page.evaluate(r8Sync);
    await c.click(path === "main" ? c.dock() : page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(2500);
    r8Monotonic(c, await r8Stop(page), path === "main" ? "03 → 04" : "00 바로 연결 → 04");
    if (glide) {
      const [at, after] = await page.evaluate(() => window.__r8Sync ?? [null, null]);
      c.judge("R8E", at !== null && after !== null && Math.abs(after - at) <= R8_SLACK,
        `03 → 04${pre ? `, 03 wheeled ${pre}px down first` : ""}: the stage's scroll ${at === null ? "unread" : Math.round(at)} at the click, ${after === null ? "unread" : Math.round(after)} once its handlers ran`);
    }
    await frame("gate", { moved: true, arrival: true, screen: path === "main" });
    await r8Arrival(c, "arrived", width);
    if (width > 640) await r8Touch(c, path === "main" ? "tap" : "key", "arrived, the first touch");
    if (path !== "connect") return;
    await loaded(c); await sleep(1800);
    await frame("reloaded", { arrival: true });
    await r8Arrival(c, "reloaded at the gate", width);
    if (width > 640) await r8Touch(c, "tap", "reloaded, the first touch");
  });
  /** R8C after an answer (00 바로 연결, both fields filled, Enter): 360×740 refused, 390×844 verified. */
  const r8Answer = (kind, option, width, height) => journey(`r8-answer-${kind}-${option}-${width}x${height}`, { mode: "live", option, width, height }, async c => {
    const { page, g, frame } = c;
    const verified = [200, view({ collection: { status: "not_started", reason: null } })];
    g.onConnect = kind === "rejected" ? r5Reject
      : () => ({ answer: verified, after: { connection: verified, overview: [200, { status: "awaiting_collection", courses: [], updatedAt: null }], other: [503, { status: "unavailable" }] } });
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(2500);
    await frame("gate", { moved: true, arrival: true });
    await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
    await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
    await sleep(600);
    await page.evaluate(r8Sample, true);
    await page.locator("#lms-onboarding input[name='password']").press("Enter");
    await sleep(2600);
    r8Monotonic(c, await r8Stop(page), `${kind} answer`);
    await frame("answered", { arrival: true });
  });
  /** R8D: arrive by 00 바로 연결, wheel the stage 200 px back up, type one key into the focused id field. */
  const r8Scrollback = (option, width, height) => journey(`r8-scrollback-${option}-${width}x${height}`, { mode: "live", option, width, height }, async c => {
    const { page, frame } = c;
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(2500);
    await frame("gate", { moved: true, arrival: true });
    await page.mouse.move(width / 2, 300);
    await page.mouse.wheel(0, -200); await sleep(900);
    const before = await page.evaluate(r5Probe);
    await page.keyboard.type("t");
    await sleep(800);
    const p = await page.evaluate(r5Probe), f = await page.evaluate(r7Focus), band = p.band, h = band[1] - band[0];
    const under = !!before.row && before.row[1] > before.band[1] - R8_KEEP + 1 + 0.5; // the wheel left [연결하기] to keepForm
    const both = !!f.row && !!p.row && p.row[1] - f.row[0] + 2 * R8_KEEP <= h;
    const goOn = !!f.row && !!p.title && f.row[0] - p.title[1] >= R8_KEEP + 2; // past the title, the field's row stays clear
    const sliced = [["chip", p.head], ["title", p.title]].filter(([, s]) => r8Sliver(s, band)).map(([k]) => k);
    const rowKept = !!p.row && r5In(p.row, band) && p.row[1] <= band[1] - R8_KEEP + 1 + 0.5;
    c.judge("R8D", f.name === "loginId" && f.inGate && under && r5In(f.row, band) && !sliced.length && (!(both && goOn) || rowKept),
      `wheeled back: [연결하기] ${r5Fmt(before.row)} under the keep line=${under} · after a key: focus «${f.name}» focused row ${r5Fmt(f.row)} · slivers at the top bar=[${sliced.join(", ")}] · both fit=${both} go on allowed=${goOn} · [연결하기] row ${r8Kept(p, band)} · ${r5Where(p)}`);
  });
  if (want("r8")) for (const o of options) {
    for (const [w, h] of [[1366, 768], [1280, 720]]) for (const path of ["connect", "main"]) await r8Gate(path, o, w, h);
    await r8Gate("connect", o, 1280, 720, true);
    for (const [w, h] of [[1366, 768], [1280, 720]]) await r8Gate("main", o, w, h, true); // #857: reduced motion's main path
    await r8Gate("connect", o, 390, 560);
    await r8Answer("rejected", o, 360, 740);
    await r8Answer("verified", o, 390, 844);
    for (const [w, h] of [[1280, 732], [1536, 738]]) await r8Scrollback(o, w, h);
    for (const [w, h, pre] of [[1366, 768, 2000], [1280, 720, 2000], [390, 844, 600]]) await r8Gate("main", o, w, h, false, pre);
  }

  // ---------- group dock (DP04.7, issue #858: the 641–767 px dock) ----------
  //   DK1 over 640 px the dock sits beside the 220 px sidebar from 01 on; where that leaves it narrow (641×800, 700×800)
  //       its words keep a readable column: at 03 with the board toast in the dock, the dock stands wholly on screen,
  //       is at most 40% of the viewport's height, and its words column (.lms-onb-dock__text) is at least 120 px wide
  //       (#858: 641×800 left a 13 px column and a 1093 px dock that ran off the top of the screen).
  //   DK2 there, no visible heading or paragraph of the stage is narrower than min(its length, 4) glyphs of its own size
  //       (the 320 px rail, the summary's LCD and the top bar's chips left 641's inbox title one glyph wide).
  const dockRun = (option, width, height) => journey(`dock-${option}-${width}x${height}`, { mode: "live", option, width, height }, async c => {
    const { page, frame } = c;
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='advance']").first()); await frame("01");
    await c.click(c.dock()); await frame("02");
    await c.click(page.locator("#lms-onboarding [data-pick='this-week']").first()); await frame("02-picked", { choice: "[data-pick='this-week']" });
    await c.click(c.dock()); await frame("03");
    await c.click(c.dock()); await frame("03-boarded", { choice: ".lms-onb-act--board" });
    const d = await page.evaluate(() => {
      const wrap = document.querySelector("#lms-onboarding .lms-onb__dockwrap")?.getBoundingClientRect();
      const text = document.querySelector("#lms-onboarding .lms-onb-dock__text")?.getBoundingClientRect();
      return { top: wrap?.top ?? -1, bottom: wrap?.bottom ?? 1e9, height: wrap?.height ?? 1e9, text: text?.width ?? 0, vh: innerHeight };
    });
    // DK2: no line of the stage is squeezed to a glyph or two per line (641: the summary title and the top bar's 오늘).
    const narrow = await page.evaluate(() => [...document.querySelectorAll("#lms-onboarding :is(h1, h2, h3, p, .lms-onb-top__today)")].filter(e => {
      const r = e.getBoundingClientRect(), t = (e.textContent ?? "").trim(), fs = parseFloat(getComputedStyle(e).fontSize);
      return r.width > 0 && r.height > 0 && t.length >= 2 && r.width < Math.min(t.length, 4) * fs * 0.9;
    }).map(e => `${e.className || e.tagName}: ${Math.round(e.getBoundingClientRect().width)}px «${(e.textContent ?? "").trim().slice(0, 12)}»`));
    c.judge("DK2", !narrow.length, `03 with the toast: squeezed lines ${narrow.slice(0, 4).join(" · ")}`);
    c.judge("DK1", d.top >= 0 && d.bottom <= d.vh && d.height <= 0.4 * d.vh && d.text >= 120,
      `03 with the toast: dock ${Math.round(d.top)}–${Math.round(d.bottom)} (${Math.round(d.height)} px of ${d.vh}) · words column ${Math.round(d.text)} px`);
  });
  if (want("dock")) for (const o of options) for (const [w, h] of [[641, 800], [700, 800], [768, 800]]) await dockRun(o, w, h);

  // ---------- group keys2 (DP04.28, issue #858: K1 for every landing) ----------
  //   K1 (as group keys) on the landings keys did not walk: 착지 A after the first read (the dock's button hurries it),
  //       the gate's [나중에 연결] button, and [오늘로 가기] after an unverified answer (착지 B): 'g c' and Ctrl+K ~100 ms
  //       into the landing reach nothing, and once today is uncovered 'g c' reaches the option again.
  const keysLanding = (kind, option) => journey(`keys2-${kind}-${option}-1440`, { mode: "live", option, width: 1440 }, async c => {
    const { page, g, frame } = c;
    const { landingKeys, landed, holdTimers } = k1Kit(c);
    if (kind === "a") {
      const notStarted = [200, view({ collection: { status: "not_started", reason: null } })];
      g.onConnect = () => ({ answer: notStarted, after: { connection: notStarted, overview: [200, { status: "awaiting_collection", courses: [], updatedAt: null }], other: [503, { status: "unavailable" }] } });
      const read = [200, view({ collection: { status: "committed", reason: null, result: COVERING } })];
      g.onCollect = () => ({ answer: read, after: { connection: read, overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }] } });
    } else if (kind === "today") {
      g.onConnect = () => ({ answer: attempt("unconnected", { status: "unavailable", reason: BLOCKED_REASON }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } });
    }
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await frame("gate", { moved: true, arrival: true });
    let lander;
    if (kind === "later") lander = c.button("나중에 연결");
    else {
      await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
      await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
      await page.locator("#lms-onboarding input[name='password']").press("Enter");
      await sleep(1500);
      if (kind === "a") {
        // 내 시간표를 찾았어요 starts landing A by itself on a timer (AUTO_LAND_MS): the timers are held from the click on
        // [첫 읽기 시작], so the landing starts from the dock's button (which hurries it) with its reveal still held.
        await c.click(c.button("첫 읽기 시작"));
        await holdTimers();
        await page.waitForFunction(() => document.querySelector("#lms-onboarding .lms-onb-dock")?.dataset.pose === "done", null, { timeout: 4000 }).catch(() => undefined);
        lander = c.dock();
      } else lander = c.button("오늘로 가기");
    }
    if (kind !== "a") { await frame("before-landing", { arrival: true }); await holdTimers(); }
    await lander.click({ timeout: 4000 });
    await landingKeys(`${kind} landing`);
    await landed(`${kind}-landed`);
  });
  if (want("keys2")) for (const o of options) for (const kind of ["a", "later", "today"]) await keysLanding(kind, o);

  // ---------- group firstrun (DP04.28, issue #858's remaining stage items) ----------
  //   F1 a reload at the gate places 04 once: from the reload's first frame at 04 the stage's scroll goes one way (R8C's
  //       measure, ±4 px) and, once placed, does not move again (#858: a smooth placement, then a jump the next frame).
  //   F2 390×844 02 → 03 (the dock's button after a pick): the stage's scroll goes one way while 03 arrives (#858: scroll
  //       anchoring took it back before 03 placed itself; the end state was right).
  //   F3 390×844 after a refused answer the gate's chip is in the band or wholly under the top bar, never a sliver at its
  //       edge (#858: 4 px of the chip under the bar).
  const firstrunReload = (option, width, height) => journey(`f1-reload-${option}-${width}x${height}`, { mode: "live", option, width, height }, async c => {
    const { page, frame } = c;
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(2500);
    await frame("gate", { moved: true, arrival: true });
    await page.addInitScript(() => {
      const log = window.__r8 = [];
      const tick = () => { const r = document.querySelector("#lms-onboarding"); if (r?.dataset.step === "gate") log.push(r.scrollTop); if (log.length < 400) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await loaded(c); await sleep(2500);
    const log = await page.evaluate(() => window.__r8 ?? []);
    const back = r8Back(log), tail = log.slice(-Math.min(40, log.length)), still = tail.length ? Math.max(...tail) - Math.min(...tail) : 0;
    c.judge("F1", log.length > 5 && back <= R8_SLACK && still <= 1, `reloaded at the gate: back ${back}px, last ${tail.length} frames moved ${Math.round(still)}px: ${r8Fmt(log)} [${log.map(Math.round).join(",").slice(0, 240)}]`);
    await frame("reloaded", { arrival: true });
  });
  const firstrun0203 = (option, width, height) => journey(`f2-0203-${option}-${width}x${height}`, { mode: "live", option, width, height }, async c => {
    const { page, frame } = c;
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='advance']").first()); await frame("01");
    await c.click(c.dock()); await frame("02");
    await c.click(page.locator("#lms-onboarding [data-pick='this-week']").first()); await frame("02-picked", { choice: "[data-pick='this-week']" });
    await page.evaluate(r8Sample, false);
    await c.click(c.dock());
    await sleep(2500);
    const log = await r8Stop(page), back = r8Back(log);
    c.judge("F2", log.length > 5 && back <= R8_SLACK, `02 → 03: back ${back}px: ${r8Fmt(log)} [${log.map(Math.round).join(",").slice(0, 240)}]`);
    await frame("03");
  });
  const firstrunRefused = (option, width, height) => journey(`f3-refused-${option}-${width}x${height}`, { mode: "live", option, width, height }, async c => {
    const { page, g, frame } = c;
    g.onConnect = () => ({ answer: attempt("failed", { status: "rejected", reason: null }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } });
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(2500);
    await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
    await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
    await page.locator("#lms-onboarding input[name='password']").press("Enter");
    await sleep(2600);
    const p = await page.evaluate(r5Probe);
    c.judge("F3", !r8Sliver(p.head, p.band), `refused: chip ${r5Fmt(p.head)} · ${r5Where(p)}`);
    await frame("answered", { arrival: true });
  });
  if (want("firstrun")) for (const o of options) {
    await firstrunReload(o, 1440, 900); await firstrunReload(o, 390, 844);
    await firstrun0203(o, 390, 844);
    await firstrunRefused(o, 390, 844);
  }

  // ---------- group dup (DP04.7, issue #858: one heading, said once) ----------
  //   DUP1 in every state a gate holds (the stage's gate after each answer: refused, unverified, needs-user; the standalone
  //       sheet for a stored unverified or needs-user connection and an unreadable one), the gate's h2 and the borrowed
  //       section's headline (#live-connection [role=status] p:first-child) are not the same words, trailing period aside.
  //       Neither is hidden for it: both are read, in order (the section's headline is where #861 puts focus).
  const dupSay = () => {
    const root = document.querySelector("#lms-onboarding"), norm = t => (t ?? "").trim().replace(/[.。]$/, "");
    const h2 = [...(root?.querySelectorAll("h2") ?? [])].find(h => h.checkVisibility() && h.closest(".lms-gate, .lms-onb-gate"));
    const head = root?.querySelector("#live-connection [role=status] p:first-child, #live-connection [role=status]");
    return { mode: root?.dataset.mode ?? null, gate: norm(h2?.textContent), head: norm(head?.querySelector?.("p")?.textContent ?? head?.textContent) };
  };
  const dupJudge = (c, at, p) => c.judge("DUP1", !!p.gate && !!p.head && p.gate !== p.head, `${at}: gate «${p.gate}» · section «${p.head}» (${p.mode})`);
  const DUP_ANSWERS = {
    refused: () => ({ answer: attempt("failed", { status: "rejected", reason: null }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } }),
    unverified: () => ({ answer: attempt("unconnected", { status: "unavailable", reason: BLOCKED_REASON }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } }),
    "needs-user": () => ({ answer: attempt("needs_user_action", { status: "needs_user_action", reason: null }), after: { connection: SIGNED_OUT.connection, overview: SIGNED_OUT.overview, other: SIGNED_OUT.other } }),
  };
  const dupAnswer = (kind, option) => journey(`dup-answer-${kind}-${option}`, { mode: "live", option, width: 1440 }, async c => {
    const { page, g } = c;
    g.onConnect = DUP_ANSWERS[kind];
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await sleep(2500);
    dupJudge(c, "signed out", await page.evaluate(dupSay));
    await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
    await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
    await page.locator("#lms-onboarding input[name='password']").press("Enter");
    await sleep(2600);
    dupJudge(c, `${kind} answer`, await page.evaluate(dupSay));
  });
  const DUP_STORED = {
    unverified: UNVERIFIED,
    "needs-user": { ...UNVERIFIED, connection: [200, view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null }, collection: { status: "not_started", reason: null } })] },
    unreadable: { ...SIGNED_OUT, connection: [503, { status: "unavailable" }], overview: [503, { status: "unavailable" }] },
  };
  /** The stored states: the standalone sheet from today's needs button; an unreadable connection has no needs button
   *  to open it, so the stage's own gate (00 바로 학교 계정 연결) holds it. */
  const dupStored = (kind, option) => journey(`dup-sheet-${kind}-${option}`, { mode: "live", option, width: 1440, query: kind === "unreadable" ? "" : "onboarding=0", gw: DUP_STORED[kind] }, async c => {
    const { page } = c;
    await loaded(c); await sleep(kind === "unreadable" ? 3200 : 1600);
    const open = kind === "unreadable" ? page.locator("#lms-onboarding [data-command='connect-now']").first() : page.locator('#app [data-lms-region="needs"] button:visible').first();
    await open.click({ timeout: 4000 }).catch(() => undefined);
    await sleep(kind === "unreadable" ? 2500 : 1200);
    dupJudge(c, `stored ${kind}`, await page.evaluate(dupSay));
  });
  if (want("dup")) for (const o of options) {
    for (const kind of Object.keys(DUP_ANSWERS)) await dupAnswer(kind, o);
    for (const kind of Object.keys(DUP_STORED)) await dupStored(kind, o);
  }
}
