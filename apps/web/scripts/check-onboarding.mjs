// check.mjs --modes onboarding (DP03.3 U7): the first-run stage, its gate and its landings, rules O1–O18 of
// docs/design/ui/v3/ONBOARDING.md §13 (SPEC §8.2) with decision 1 on O8(a). Loaded by check.mjs only for this mode, so
// the preview and live modes run exactly as before. Every journey is a fresh browser context (empty storage), options
// a–d × 1440 · 390, preview (?mode=preview) and the normal URL over the mocked signed-out gateway; no load carries
// ?onboarding=0 except O17's (it opens the gate from the needs band of a page without the stage).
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
//       says '지금은 학교 로그인을 확인할 수 없어요', [오늘로 가기] → 착지 B ('아직 아무것도 읽지 않았어요'), no collect,
//       never '저장했어요'; (c) the rejected answer (state failed, credential absent), then no session: still at the gate,
//       the refusal shown, password empty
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
//       gate's heading (preview), after an exit inside #app; at 390 Tab never leaves the gate sheet
//   O14 at most one visible 나중에 연결 at the gate; no toast once the step has moved
//   O15 while the first-visit stage is up, no option's morning-drop curtain plays (?drop=1) and the day key is unspent;
//       the control (?drop=1&onboarding=0, preview) must see the curtain, or the rule cannot be trusted
//   O16 stage text under 18px has 4.5:1 against its nearest opaque background
//   O17 live signed-out and unverified with ?onboarding=0: a real mouse click on today's needs button opens
//       #lms-onboarding[data-mode="gate"] holding #live-connection, and the hash never becomes #settings
//   O18 (§12) every visible target of core's layers (the stage, the gate, the landing's dock, the live example slot) is
//       at least 32×32 px wide (> 640px) and 44×44 px narrow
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
 *  scrolled first (O12 at 04 and in the gate sheet). null when no form is open there. */
const formInPlaceProbe = () => {
  const form = document.querySelector("#lms-onboarding #live-connection form:not([hidden])");
  const seen = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[hidden]") && (r => r.width > 0 && r.height > 0)(el.getBoundingClientRect());
  if (!form || !seen(form)) return null;
  const bad = [];
  for (const el of [...form.querySelectorAll("input, button")].filter(seen)) {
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
  const { browser, port, outDir, options, results, markers, probe, liveProbe, view, TEST_COURSES, COVERING, BLOCKED_REASON, LIVE_NOW, web, groups } = env;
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
  report({ name: "onb-corpus", checks: { O4: corpusHits.length ? "FAIL" : "ok" } }, { O4: corpusHits.length ? [`corpus × markers: ${corpusHits.join(", ")}`] : [] }, `${corpus.length} strings × ${markers.length} markers`);
  const FIELDS = "completed,example,exit,skipped,step,tour,updatedAt,v";

  function report(row, notes, extra = "") {
    results.push({ ...row, mode: "onboarding", notes });
    const bad = Object.entries(row.checks).filter(([, v]) => v === "FAIL").map(([k]) => k);
    const why = bad.map(k => `${k}: ${(notes[k] ?? []).slice(0, 2).join(" | ")}`).join(" ;; ");
    console.log(`${bad.length ? "FAIL" : " ok "} ${row.name.padEnd(34)} ${Object.entries(row.checks).map(([k, v]) => k + ":" + v).join(" ")}${extra ? "  " + extra : ""}${bad.length ? "  " + why.slice(0, 900) : ""}`);
  }

  /** One journey: a fresh context, its page, a stateful mock gateway (live), and the row its frames are judged into. */
  async function journey(name, { mode, option, width, theme = "", reduced = false, query = "", gw = SIGNED_OUT }, walk) {
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1, reducedMotion: reduced ? "reduce" : "no-preference" });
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
      const form = f.stageUp ? await page.evaluate(formInPlaceProbe) : null;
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
    const fg = await go(c.dock(), "gate", { screen: true });
    judge("O6", fg.stageUp && fg.step === "gate" && clicks <= 6, `gate: reached=${fg.stageUp && fg.step === "gate"} in ${clicks} clicks`);
    // 04 is the stage's own gate (§10: the '필요해요' cell under the summary band), not the needs band's standalone sheet
    judge("O3", fg.mode === "stage", `gate: drawn as data-mode=${fg.mode}, not in the stage`);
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
    await loaded(c); await sleep(1200);
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    const fc = await frame("connect-now", { moved: true });
    judge("O6", fc.stageUp && fc.step === "gate", `00 바로 연결: stage=${fc.mode}/${fc.step}`);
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
    await c.click(page.locator("#lms-onboarding [data-command='connect-now']").first());
    await frame("gate", { moved: true });
    await page.locator("#lms-onboarding input[name='loginId']").fill("test-student");
    await page.locator("#lms-onboarding input[name='password']").fill(PASSWORD);
    await page.locator("#lms-onboarding input[name='password']").press("Enter");
    await page.waitForFunction(() => !document.querySelector("#live-connection form:not([hidden]) input[name=password]") || document.querySelector("#lms-onboarding")?.innerText.includes("거부"), null, { timeout: 3000 }).catch(() => undefined);
    await sleep(900);
    const fa = await frame("answered");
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
    } else if (kind === "b") {
      const title = fa.text.includes("지금은 학교 로그인을 확인할 수 없어요");
      if (await c.button("오늘로 가기").isVisible()) await c.click(c.button("오늘로 가기"));
      const landed = await page.waitForFunction(() => document.body.innerText.includes("아직 아무것도 읽지 않았어요"), null, { timeout: 2500 }).then(() => true, () => false);
      const fl = await frame("landing-b", { moved: true });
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
    await c.click(c.dock()); await frame("gate", { screen: true });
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
  if (want("r3c")) for (const mode of ["preview", "live"]) for (const o of options) for (const w of W) await r3cRun(mode, o, w);
}
