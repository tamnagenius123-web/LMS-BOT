#!/usr/bin/env node
// Local visual check for apps/web (not in CI: needs Playwright + Chromium).
//
//   node apps/web/scripts/check.mjs <screenshot-dir> [--options a,b,c,d] [--views today,board] [--port 8931] [--no-build]
//                                   [--modes preview,live] [--scenarios signed-out,unverified,ready,checking,awaiting,collected,rollover,late,down,early]
//                                   [--modes onboarding [--groups main,dark,reduced,exits,drop,gate,gate2,needs,keys,connected,gate3,r3c,gate4,r5,r7,r8]]
//
// PREVIEW (?mode=preview, the synthetic story).
// Builds dist/index.html, serves it on 127.0.0.1, and for every option × view renders 1440 and 390 (light),
// 1440 dark (?theme=dark), today + calendar with ?state=auth at both widths, and today + board with
// prefers-reduced-motion. Each render is checked for:
//   console    no console errors or page errors
//   hscroll    no horizontal scroll (scrollWidth > innerWidth) at 1440 or 390px
//   hangul     no visible Hangul text rendered under 12px: computed font-size × the on-screen scale of its
//              ancestors (CSS transform / scale / zoom, or the SVG screen CTM), so a zoomed-out board counts
//   needs      on 오늘 (default and ?state=auth) the needs-you band [data-lms-region="needs"] exists and is ≤ 160px tall
//   css        the option stylesheet really applies: the same page re-rendered with the option CSS disabled
//              must differ by at least 2% of pixels (identical or near-identical renders FAIL)
//   motion     under reduced motion no infinite animation is still running
//   mascot     exactly one visible mascot [data-lms-mascot] on 오늘 (default and ?state=auth), at most one on every
//              other render (mascot README: one per screen; the status word beside it is the option's job)
// Once per option and width (1440, 390) on 오늘, in a fresh page:
//   connections  an option that docks main's floating 연결 button (html[data-connections="docked"]) must hide it and
//              offer its own entry [data-lms-connections]; where none is on screen (a phone panel), the control marked
//              [data-lms-connections-via] reveals it. A real mouse click on the entry (Playwright actionability: visible,
//              not covered) must open #lms-connections-dialog, whose text rows must not overlap and whose buttons must
//              hit-test to themselves; Escape closes it. Without docking the floating button must show and do the same.
// Screenshots land in <screenshot-dir>/<option>-<view>-<width>[-dark|-auth|-reduced].png (+ -nocss.png).
//
// LIVE (the normal URL, DP03.2). The student API is mocked with page.route; nothing reaches a real gateway:
//   signed-out   GET /api/student/connection → 200 unconnected view, GET /api/student/overview → 401
//   unverified   connection connected with verification 'unavailable' (the gateway's verbatim blocked reason) → overview 403
//   ready        connection verified, collection committed → overview ready with three clearly-test courses (테스트 과목 A–C)
//   checking     the ready gateway, but every /api/* and /memory/* answer is held for 6 s and the page is read at 2 s: live boot
//                has stopped waiting for the first answer (800 ms) and nothing has landed, so every area is still loading
//   awaiting     verified, collection not_started, overview 200 awaiting_collection (a verified session with no stored timetable)
//   collected    verified, a stored round over the three test courses (collection.result partial: A collected, B failed
//                source_unavailable, C awaiting-auth reauth_required). The gateway records a round that is not fully
//                collected as collection 'blocked' with reason null (workers/gateway student-connection.ts); student-connect's
//                parser rejects 'committed' beside a partial result, so that pairing is not a state the page can be in.
//   rollover     verified, collection committed with a collected round over last term's course only (a key that is not in
//                the timetable: what the connection still carries after a term rollover) → overview ready with the three
//                test courses. The round measures none of them (audit r2: it rendered '수집 완료 · 0/3' everywhere).
//   late         the collected scenario's answers, but the overview answers 300 ms after the connection (the ordinary order
//                on a real network; audit r2: option b's today card stayed on '시간표를 확인하고 있어요').
//   down         verified, collection committed with a collected round over all three test courses → overview 503: the
//                timetable cannot be read, so which courses the round covers is not known (audit r2 #2).
//   early        the down scenario's connection, but the overview (ready, the three test courses) answers 6 s after it
//                and the page is read at 2 s: the ordinary first paint before the timetable lands (audit r2 #2: it said
//                the stored round had none of the timetable's courses while the panel said 수집이 완료됐어요).
// Every other /api/* and /memory/* call answers what that gateway state would (401, 403, 503). The browser clock is fixed
// at Tue 2026-09-15 10:17 KST, a week and time the synthetic story never uses, so a date or time from the story is a leak.
// Per scenario × option: today, settings and courses at 1440 and 390; board, notes and calendar at 1440; and the empty hash
// at 1440 (default route). Each render is checked for:
//   console    no console or page errors, and no unmocked request answered ≥ 400 (the browser's own 'Failed to load
//              resource' lines for the mocked 401/403/503 are expected and only counted)
//   hangul · hscroll · mascot   as in preview (exactly one mascot on 오늘)
//   overview   exactly one GET /api/student/overview per page load (student-live's read, shared with v3)
//   account    on 오늘 and 설정 the one account panel (#lms-account) is visible and holds the real #live-connection;
//              never more than one #live-connection anywhere
//   leak       no preview fixture marker in the page's text or title/aria-label/placeholder/alt (scripts excluded): course
//              names and rooms, note ids and titles, source ids and titles, the run id, the board title, the story's
//              dates and times other than round hours (all read from core/fixtures.ts at start through
//              scripts/fixture-markers.mjs, shared with the onboarding corpus test; a calendar's hour axis prints 09:00 …
//              as a scale), the persona 하린 and the preview label
//   origin     the page requests nothing outside its own origin (no third-party fonts or scripts on the student page)
//   route      empty hash: no hash written (today) once anything answered, signed-out included (DP03.3: the first visit
//              stands on today, where the onboarding stage and the needs band open the connection gate)
//   held       (checking) no held answer landed before the read, so the render really is the checking state
//   count      truthfulness: no counted zero renders for an area that is not countable. Countable comes from core itself:
//              the scenario's answers go through student-live's and student-connect's own readers and buildLiveViewModel
//              (bundled at start; checking = nothing answered): an area is countable when its availability is ok or empty,
//              except needs (only needsCount.clear: a live 0 lists account actions only, the rest is 모름) and run (only a
//              measured round, RunView.round). Scanned: the option's count elements [data-lms-count="<area>"] and the
//              [data-lms-region="<area>"] text for a standalone 0 or 00; the page's visible text plus title/aria-label for
//              area phrases — 필요해요 0 · 필요해요 없음 (needs), 0과목 · 과목 0 · 시간표 0 (courses), 새로 온 것 0 · 새 항목 0 ·
//              0건 · 새로 온 것이 없어요 (inbox), 마감 0 · 마감 없음 (deadlines), 복습 0 (study), 0/n (run), $0 (usage).
//              '0이 아니라 모름' (or '0건이 아니라') is the honest wording, not a count, in every layer: core's own inbox
//              reason prints it inside a tagged inbox region (DP03.3 U6). countControls() checks at start that a real
//              zero beside it (a title or aria-label outside the region, the region's own text, a count element; before
//              or after it on the same line, or at the end of the line before) is still counted and the honest wording is
//              not; a miss stops the run (DP03.3 repair r2, r3, r6).
//   done       truthfulness: when core counts no timetable course collected (run.counts.collected 0), no '수집 완료' or
//              '수집이 완료' in the page's visible text or title/aria-label outside the account panel (#lms-account words
//              the stored round itself, student-connect describeRound)
//   scoped     truthfulness: unless core read a timetable with courses (availability.courses ok), no '이 시간표의 과목이
//              없' in the page's visible text or title/aria-label outside the account panel — a claim about courses that
//              were not read (audit r2 #2)
//   settled    (every scenario but checking) when core flags no area as loading, no '확인하고 있어요' is left on the page
//              outside the account panel: an answer that landed after the first paint reached every card
// Screenshots: <screenshot-dir>/live-<scenario>-<option>-<view>-<width>.png (view 'default' for the empty hash).
//
// ONBOARDING (opt-in, DP03.3: --modes onboarding). The first-run stage, its gate and landings, rules O1–O18, K1–K2,
// R3C1–R3C6, R5A–R5E, R7A–R7D, R8A–R8E and overview (docs/design/ui/v3/ONBOARDING.md §13; groups main, dark, reduced,
// exits — with overview, LIVE.md §5's one exception: 04 reads the overview once more, repair r8 —, drop, gate, needs and
// the repair groups gate2 O8 d–f, gate3, gate4 O8 g1–g6, keys K1, connected K2, r3c R3C1–R3C6, r5 R5A–R5E, r7 R7A–R7D —
// r7 at 360×740 too, and c at 1366×768 — and r8 R8A–R8E at 1366×768, 1280×720, 1280×732, 1536×738, 390×560, 360×740
// and 390×844), in
// scripts/check-onboarding.mjs, which only this mode loads; --groups picks journeys (all of them without it).
// The summary goes to <screenshot-dir>/report.json. Exit code 1 when any check fails.
import { execFileSync, execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { fixtureMarkers as storyMarkers } from "./fixture-markers.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : fallback; };
const outDir = args.find(a => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--"));
if (!outDir) { console.error("usage: node apps/web/scripts/check.mjs <screenshot-dir> [--options a,b] [--views today] [--port 8931] [--no-build]"); process.exit(2); }
const OPTIONS = flag("options", "a,b,c,d").split(",");
const VIEWS = flag("views", "today,board,notes,calendar,courses,settings").split(",");
const PORT = Number(flag("port", "8931"));
const MODES = flag("modes", "preview,live").split(",");
const SCENARIOS = flag("scenarios", "signed-out,unverified,ready,checking,awaiting,collected,rollover,late,down,early").split(",");
const web = join(dirname(fileURLToPath(import.meta.url)), "..");

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(execSync("npm root -g").toString().trim(), "playwright")); }

// ---------- live scenarios (the gateway's student API, mocked) ----------
/** Tue 2026-09-15 10:17 KST: no date or time of the synthetic story (11/30–12/11, 07:30 …) can come from this clock. */
const LIVE_NOW = new Date("2026-09-15T01:17:00Z");
const LIVE_CLOCK_TEXT = ["9/15", "9월 15일", "10:17", "9월 14일", "9월 20일"];
// workers/gateway/src/student-connection.ts LMS_VERIFICATION_BLOCKED_REASON, verbatim: what every real connect gets today.
const BLOCKED_REASON = "live LMS login verification is not bound yet: the session-fetch adapter (BA12.1) is blocked on source observation (BA11), so a sealed credential cannot be checked against the school from the server side";
const view = patch => ({ state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: "2026-09-15T00:40:00.000Z", ...patch });
const TEST_COURSES = [
  { id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule: "월 1-2 · 수 3-4", room: "테스트관 101" },
  { id: "test-2026-2:TST1002:01", name: "테스트 과목 B", schedule: "화 5-6", room: null },
  { id: "test-2026-2:TST1003:01", name: "테스트 과목 C", schedule: null, room: null },
];
/** A stored round as the gateway projects it (packages/contracts student-collection-result.ts parses it in the page). */
const ROUND = { roundId: "test-round-1", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "test/collection/round-1", revisionId: "1" },
  status: "partial", courses: [{ courseKey: TEST_COURSES[0].id, status: "collected" },
    { courseKey: TEST_COURSES[1].id, status: "failed", fault: "source_unavailable" }, { courseKey: TEST_COURSES[2].id, status: "awaiting-auth", fault: "reauth_required" }] };
/** A collected round over every test course: the timetable's own round once the overview is read. */
const COVERING = { ...ROUND, roundId: "test-round-2", status: "collected", courses: TEST_COURSES.map(c => ({ courseKey: c.id, status: "collected" })) };
const LIVE = {
  "signed-out": { defaultHash: "",
    connection: [200, { state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null }],
    overview: [401, { status: "sign_in_required" }], other: [401, { status: "sign_in_required" }] },
  unverified: { defaultHash: "",
    connection: [200, view({ verification: { status: "unavailable", reason: BLOCKED_REASON }, collection: { status: "not_started", reason: null } })],
    overview: [403, { status: "forbidden" }], other: [403, { status: "forbidden" }] },
  ready: { defaultHash: "",
    connection: [200, view({})],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }] },
  checking: { defaultHash: "", holdMs: 6000, readAtMs: 2000,
    connection: [200, view({})],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }],
    expect: vm => vm.availability.needs.state === "loading" && vm.availability.courses.state === "loading" },
  awaiting: { defaultHash: "",
    connection: [200, view({ collection: { status: "not_started", reason: null } })],
    overview: [200, { status: "awaiting_collection", courses: [], updatedAt: null }], other: [503, { status: "unavailable" }],
    expect: vm => vm.availability.courses.state === "unavailable" && vm.run.session.state === "valid" && vm.needs.length === 1 },
  collected: { defaultHash: "",
    connection: [200, view({ collection: { status: "blocked", reason: null, result: ROUND } })],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }],
    expect: vm => vm.run.round !== null && vm.courses.map(c => c.status).join() === "collected,failed,awaiting-auth" },
  rollover: { defaultHash: "",
    connection: [200, view({ collection: { status: "committed", reason: null, result: { ...ROUND, roundId: "test-round-0", status: "collected",
      courses: [{ courseKey: "test-2026-1:TST0901:01", status: "collected" }] } } })],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }],
    expect: vm => vm.run.round === null && vm.run.phase !== "complete" && vm.run.counts.collected === 0 && vm.courses.length === 3 },
  late: { defaultHash: "", delayMs: { "/api/student/overview": 300 },
    connection: [200, view({ collection: { status: "blocked", reason: null, result: ROUND } })],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }],
    expect: vm => vm.run.round !== null && vm.courses.length === 3 },
  down: { defaultHash: "",
    connection: [200, view({ collection: { status: "committed", reason: null, result: COVERING } })],
    overview: [503, { status: "unavailable" }], other: [503, { status: "unavailable" }],
    expect: vm => vm.availability.courses.state === "unavailable" && vm.run.round === null && vm.run.phase !== "complete" },
  early: { defaultHash: "", delayMs: { "/api/student/overview": 6000 }, readAtMs: 2000, unreadOverview: true,
    connection: [200, view({ collection: { status: "committed", reason: null, result: COVERING } })],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }],
    expect: vm => vm.availability.courses.state === "loading" && vm.run.round === null && vm.run.phase !== "complete" },
};
/** Per scenario, what core lets count (see 'count' in the header): the scenario's mocked answers run through the page's own
 *  readers (student-live loadStudentOverview, student-connect loadStudentConnection, live/source toLiveConnection) and
 *  buildLiveViewModel, bundled with esbuild. A held scenario is read before anything answered: both reads are null; an
 *  unreadOverview scenario is read before the overview answered: that read is null. */
async function countableAreas() {
  const { build } = await import("esbuild");
  const entry = ["export { buildLiveViewModel, AREAS } from './src/core/live-model.ts';", "export { liveInitialState } from './src/core/actions.ts';",
    "export { loadStudentOverview } from './src/student-live.ts';", "export { loadStudentConnection } from './src/student-connect.ts';",
    "export { toLiveConnection } from './src/live/source.ts';"].join("\n");
  const out = await build({ stdin: { contents: entry, resolveDir: web, loader: "ts" }, bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent" });
  const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
  const reply = ([status, body]) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const result = {}, core = {};
  for (const name of SCENARIOS) {
    const s = LIVE[name];
    const overview = s.holdMs || s.unreadOverview ? null : await m.loadStudentOverview(reply(s.overview));
    const connection = s.holdMs ? null : m.toLiveConnection(await m.loadStudentConnection(reply(s.connection)));
    const vm = m.buildLiveViewModel({ overview, connection, now: LIVE_NOW, state: m.liveInitialState(), analyses: new Map() });
    if (s.expect && !s.expect(vm)) throw new Error(`live scenario ${name}: the mocked answers do not make the state it names`);
    result[name] = Object.fromEntries(m.AREAS.map(a => [a, a === "needs" ? vm.needsCount.clear : a === "run" ? vm.run.round !== null
      : vm.availability[a].state === "ok" || vm.availability[a].state === "empty"]));
    core[name] = { collected: vm.run.counts.collected, settled: m.AREAS.every(a => vm.availability[a].state !== "loading"),
      timetable: vm.availability.courses.state === "ok" };
  }
  return { countable: result, core };
}
/** A standalone 0 (or 00): not part of a larger number, ratio, date or time. */
const Z = String.raw`(?<![\d/.:,])0+(?![\d/.:,])`;
const PHRASES = [
  ["needs", `필요해요\\s*${Z}`], ["needs", "필요해요\\s*없(?:음|어요)"],
  ["courses", `${Z}\\s*과목`], ["courses", `(?:과목|시간표)\\s*${Z}`],
  ["inbox", `(?:새로 온 것|새 항목|새 공지|새로)\\s*${Z}`], ["inbox", `${Z}\\s*건`], ["inbox", "새로 온 것이 없어요"],
  ["deadlines", `마감\\s*${Z}`], ["deadlines", "마감 없음"],
  ["study", `복습\\s*${Z}`],
  // a fraction's zero numerator: Z's own lookahead refuses the '/' a fraction needs, so it is spelled out
  ["run", String.raw`(?<![\d/.:,])0+\s*/\s*\d`],
  ["usage", `\\$${Z}`],
].map(([area, src]) => [area, new RegExp(src, "g")]);
/** '0이 아니라 모름', '0건이 아니라', '0이 아닌': the honest wording names the zero to deny it (the text after `end`). */
/** The honest wording right after a zero ('0이 아니라', '0건은 아니…'), on the same line: the text layer joins values with
 *  '\n', so a real zero at a line's end never borrows the next value's '아니' (DP03.3 repair r3). */
const denied = (text, end) => /^[^\S\n]*(?:건|개)?[^\S\n]*(?:이|가|은|는)?[^\S\n]*아니/.test(text.slice(end, end + 10));
/** A standalone zero in an element's own text that is a count, not the honest wording that denies it. */
const countedZero = text => [...text.matchAll(new RegExp(Z, "g"))].find(m => !denied(text, m.index + m[0].length));
/** Counted zeros for areas core does not let count. `items` come from countProbe. */
function countFindings(items, countable) {
  const out = [];
  for (const it of items) {
    if (it.layer !== "text") {
      const m = countable[it.area] === false ? countedZero(it.text) : undefined;
      if (m) out.push(`${it.area} ${it.layer} ${it.at} «${it.text.slice(Math.max(0, m.index - 16), m.index + m[0].length + 8).replace(/\s+/g, " ").trim()}»`);
      continue;
    }
    for (const [area, re] of PHRASES) {
      if (countable[area] !== false) continue;
      for (const m of it.text.matchAll(re)) {
        if (denied(it.text, m.index + m[0].length)) continue;
        out.push(`${area} «${it.text.slice(Math.max(0, m.index - 12), m.index + m[0].length + 8).replace(/\s+/g, " ").trim()}»`);
      }
    }
  }
  return [...new Set(out)];
}
/** Negative controls for the honest-wording exemption (DP03.3 repair r2, the audit's note on cdf58e91): core's inbox reason
 *  '새 항목은 0이 아니라 모름' sits inside a tagged inbox region, and denied() exempts it in every layer. A real zero next
 *  to it — a title or aria-label outside the region, the region's own text, a count element — is still counted. Checked
 *  at start, on items shaped as countProbe makes them: a control the rule misses (or the honest wording it counts) stops
 *  the run, since the count verdicts could not be trusted. */
function countControls() {
  const HONEST = "새 항목은 0이 아니라 모름", none = { needs: false, courses: false, inbox: false, deadlines: false, study: false, run: false, usage: false };
  const region = text => ({ layer: "region", area: "inbox", text, at: "section.inbox" });
  // the text layer: the page's visible text, then the title/aria-label values of shown elements, one per line
  const page = (...attrs) => ({ layer: "text", area: null, text: ["오늘", HONEST, ...attrs].join("\n"), at: "body" });
  const cases = [
    ["the honest reason, in its region and on the page", [region(HONEST), page(HONEST)], false],
    ["aria-label '새 항목 0' outside the region", [region(HONEST), page("새 항목 0")], true],
    ["title '받은 공지 0건' outside the region", [region(HONEST), page("받은 공지 0건")], true],
    ["aria-label '새 항목 0' after an honest aria-label", [region(HONEST), page(HONEST, "새 항목 0")], true],
    ["aria-label '필요해요 0' beside the honest inbox reason", [region(HONEST), page("필요해요 0")], true],
    ["the region: the honest reason, then a real 0", [region(`${HONEST} · 공지 0건`), page()], true],
    ["a count element 0 beside the honest reason", [region(HONEST), { layer: "count", area: "inbox", text: "0", at: "span.count" }, page()], true],
    // the text layer joins values with '\n': a real zero at a line's end never borrows the next line's '아니' (DP03.3 r3)
    ["aria-label '새 항목 0', then a value starting with '아니'", [region(HONEST), page("새 항목 0", "아니요, 나중에")], true],
    ["the region: a real 0 at a line's end, then '이 아니…' on the next line", [region(`공지 0\n이 아니면 다시 확인`), page()], true],
    // a real zero BEFORE the honest wording on the same line: the exemption reads only what follows its own zero, never a
    // later '아니' on the line (DP03.3 r6, audit-r2 checks-4)
    ["title '받은 공지 0건 · ' then the honest reason on the same line", [region(HONEST), page(`받은 공지 0건 · ${HONEST}`)], true],
    ["the region: a real 0, then the honest reason on the same line", [region(`공지 0건 · ${HONEST}`), page()], true],
  ];
  const wrong = cases.filter(([, items, caught]) => (countFindings(items, none).length > 0) !== caught).map(([label, , caught]) => `${label}: ${caught ? "missed" : "counted"}`);
  if (wrong.length) throw new Error(`count rule negative controls: ${wrong.join(" · ")}`);
}
countControls();
/** Strings that exist only in the synthetic story (scripts/fixture-markers.mjs: core/fixtures.ts bundled with esbuild,
 *  plus the preview persona and label). This scenario set's own live clock and test courses must not contain one. */
async function fixtureMarkers() {
  const markers = await storyMarkers();
  const clash = markers.filter(m => [...LIVE_CLOCK_TEXT, ...TEST_COURSES.flatMap(c => [c.id, c.name, c.room ?? ""])].some(t => t.includes(m)));
  if (clash.length) throw new Error("live clock or test courses contain fixture markers: " + clash.join(", "));
  return markers;
}

if (!args.includes("--no-build")) execFileSync(process.execPath, [join(web, "build.mjs")], { stdio: "inherit" });
const html = await readFile(join(web, "dist/index.html"));
const server = createServer((req, res) => {
  if ((req.url ?? "/").split("?")[0].replace(/\/$/, "/index.html") === "/index.html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(html); }
  else { res.writeHead(404); res.end(); }
});
const MARKERS = MODES.includes("live") || MODES.includes("onboarding") ? await fixtureMarkers() : [];
const { countable: COUNTABLE, core: CORE } = MODES.includes("live") ? await countableAreas() : { countable: {}, core: {} };
await new Promise(r => server.listen(PORT, "127.0.0.1", r));
await mkdir(outDir, { recursive: true });

// ---------- minimal PNG decode (8-bit RGB/RGBA, non-interlaced: what Chromium writes) ----------
function decodePng(buf) {
  let pos = 8, width = 0, height = 0, channels = 4; const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); channels = data[9] === 6 ? 4 : 3; }
    else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = width * channels, out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= channels && y ? out[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      out[y * stride + x] = (line[x] + pred) & 255;
    }
  }
  return { width, height, channels, data: out };
}
function diffRatio(a, b) {
  const A = decodePng(a), B = decodePng(b);
  if (A.width !== B.width || A.height !== B.height) return 1;
  let diff = 0;
  for (let i = 0; i < A.width * A.height; i++) {
    const o = i * A.channels, p = i * B.channels;
    if (Math.abs(A.data[o] - B.data[p]) + Math.abs(A.data[o + 1] - B.data[p + 1]) + Math.abs(A.data[o + 2] - B.data[p + 2]) > 24) diff++;
  }
  return diff / (A.width * A.height);
}

// ---------- in-page probes ----------
const probe = () => {
  const hangul = /[가-힣]/, small = [];
  // On-screen scale of an element: SVG text uses its screen CTM (viewBox + every CSS transform above it);
  // HTML multiplies the transform, scale and zoom of each ancestor up to the root.
  const scaleOf = el => {
    if (el instanceof SVGGraphicsElement) { const m = el.getScreenCTM(); return m ? Math.hypot(m.a, m.b) : 1; }
    let s = 1;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.transform && cs.transform !== "none") { const m = new DOMMatrixReadOnly(cs.transform); s *= Math.hypot(m.a, m.b); }
      if (cs.scale && cs.scale !== "none") s *= parseFloat(cs.scale) || 1;
      if (cs.zoom && cs.zoom !== "1" && cs.zoom !== "normal") s *= parseFloat(cs.zoom) || 1;
    }
    return s;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!hangul.test(n.textContent ?? "")) continue;
    const el = n.parentElement; if (!el || el.closest(".lms-sr, .sr, script, style, noscript, template, [hidden], dialog:not([open])")) continue;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0 || !r.width || !r.height) continue;
    const fs = Math.round(parseFloat(cs.fontSize) * scaleOf(el) * 10) / 10;
    if (fs < 12) small.push(`${fs}px «${(n.textContent ?? "").trim().slice(0, 24)}» <${el.tagName.toLowerCase()} class="${el.className?.baseVal ?? el.className}">`);
  }
  const loops = document.getAnimations().filter(a => a.playState === "running" && a.effect && a.effect.getComputedTiming().iterations === Infinity)
    .map(a => (a.animationName ?? "waapi") + " on " + (a.effect.target?.className ?? a.effect.target?.tagName ?? "?"));
  const band = document.querySelector('[data-lms-region="needs"]'), br = band?.getBoundingClientRect();
  const mascots = [...document.querySelectorAll("[data-lms-mascot]")].filter(el => {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && Number(cs.opacity) > 0 && !el.closest("[hidden], dialog:not([open])");
  }).length;
  return { hscroll: document.documentElement.scrollWidth - window.innerWidth, small: [...new Set(small)].slice(0, 8), loops: [...new Set(loops)].slice(0, 8),
    needs: br && br.height ? Math.round(br.height) : null, mascots,
    option: document.documentElement.dataset.option, css: document.querySelector("#lms-option-css")?.textContent?.length ?? 0 };
};

const browser = await playwright.chromium.launch();
const results = [];
async function run(option, view, width, variant) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1, reducedMotion: variant === "reduced" ? "reduce" : "no-preference" });
  const page = await ctx.newPage(), errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", e => errors.push("pageerror: " + e.message.slice(0, 200)));
  const q = new URLSearchParams({ ui: option, drop: "0", onboarding: "0" });
  if (variant === "dark") q.set("theme", "dark");
  if (variant === "auth") q.set("state", "auth");
  await page.goto(`http://127.0.0.1:${PORT}/index.html?mode=preview&${q}#${view}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(variant === "reduced" ? 900 : 1400);
  const name = `${option}-${view}-${width}${variant ? "-" + variant : ""}`;
  const shot = await page.screenshot({ path: join(outDir, name + ".png") });
  const p = await page.evaluate(probe);
  const checks = { console: errors.length ? "FAIL" : "ok", hangul: p.small.length ? "FAIL" : "ok" };
  checks.hscroll = p.hscroll > 0 ? "FAIL" : "ok";
  checks.mascot = (view === "today" && (!variant || variant === "auth") ? p.mascots === 1 : p.mascots <= 1) ? "ok" : "FAIL";
  if (view === "today" && (!variant || variant === "auth")) checks.needs = p.needs !== null && p.needs <= 160 ? "ok" : "FAIL";
  if (p.option !== option) checks.console = "FAIL";
  let cssDiff = null;
  if (!variant) {
    await page.evaluate(() => { const s = document.querySelector("#lms-option-css"); if (s?.sheet) s.sheet.disabled = true; });
    await page.waitForTimeout(150);
    const bare = await page.screenshot({ path: join(outDir, name + "-nocss.png") });
    cssDiff = diffRatio(shot, bare);
    checks.css = p.css > 0 && cssDiff >= 0.02 ? "ok" : "FAIL";
  }
  if (variant === "reduced") checks.motion = p.loops.length ? "FAIL" : "ok";
  const row = { name, checks, errors, small: p.small, loops: p.loops, hscroll: p.hscroll, needs: p.needs, mascots: p.mascots, cssDiff: cssDiff === null ? null : Math.round(cssDiff * 1000) / 10 };
  results.push(row);
  const bad = Object.entries(checks).filter(([, v]) => v === "FAIL").map(([k]) => k);
  console.log(`${bad.length ? "FAIL" : " ok "} ${name.padEnd(30)} ${Object.entries(checks).map(([k, v]) => k + ":" + v).join(" ")}${cssDiff !== null ? ` cssΔ=${row.cssDiff}%` : ""}${bad.length ? "  " + JSON.stringify({ errors: errors.slice(0, 2), small: p.small.slice(0, 2), loops: p.loops.slice(0, 2), hscroll: p.hscroll, needs: p.needs, mascots: p.mascots }) : ""}`);
  await ctx.close();
}

/** The 연결 entry path for one option at one width (see the header). */
async function connections(option, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(), errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", e => errors.push("pageerror: " + e.message.slice(0, 200)));
  await page.goto(`http://127.0.0.1:${PORT}/index.html?mode=preview&ui=${option}&drop=0&onboarding=0#today`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
  // Tags the first on-screen match with data-check-hit (an off-canvas or hidden panel's copy does not count).
  const pick = sel => page.evaluate(s => {
    document.querySelectorAll("[data-check-hit]").forEach(e => e.removeAttribute("data-check-hit"));
    const hit = [...document.querySelectorAll(s)].find(el => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && cs.visibility !== "hidden" && Number(cs.opacity) > 0
        && !el.closest("[hidden], [inert], [aria-hidden='true']");
    });
    hit?.setAttribute("data-check-hit", "");
    return hit ? (hit.id ? "#" + hit.id : hit.tagName.toLowerCase() + "." + [...hit.classList].slice(0, 2).join(".")) : null;
  }, sel);
  const row = { name: `${option}-connections-${width}`, docked: false, floating: false, entry: null, via: null, opened: false, overlaps: null, unhit: null, closed: false, error: null };
  try {
    row.docked = await page.evaluate(() => document.documentElement.dataset.connections === "docked");
    row.floating = await page.isVisible("#lms-open-connections");
    if (row.docked) {
      row.entry = await pick("[data-lms-connections]");
      if (!row.entry) {
        row.via = await pick("[data-lms-connections-via]");
        if (row.via) { await page.click("[data-check-hit]", { timeout: 3000 }); await page.waitForTimeout(700); row.entry = await pick("[data-lms-connections]"); }
      }
      if (row.entry) await page.click("[data-check-hit]", { timeout: 3000 });
    } else if (row.floating) { row.entry = "#lms-open-connections"; await page.click("#lms-open-connections", { timeout: 3000 }); }
    await page.waitForTimeout(400);
    const d = await page.evaluate(() => {
      const dialog = document.querySelector("#lms-connections-dialog"), content = document.querySelector("#lms-connections-content");
      if (!dialog?.open || !content) return { opened: false };
      const leaves = [...content.querySelectorAll("*")].filter(e => !e.children.length && e.textContent.trim()).map(e => e.getBoundingClientRect());
      let overlaps = 0;
      for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
        const A = leaves[i], B = leaves[j];
        if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 2 && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 2) overlaps++;
      }
      let unhit = 0;
      for (const b of content.querySelectorAll("button")) {
        b.scrollIntoView({ block: "center" });
        const r = b.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (!h || !(h === b || b.contains(h))) unhit++;
      }
      return { opened: content.children.length > 0, overlaps, unhit };
    });
    Object.assign(row, d);
    if (row.opened) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); row.closed = await page.evaluate(() => !document.querySelector("#lms-connections-dialog").open); }
  } catch (e) { row.error = e.message.split("\n")[0].slice(0, 200); }
  const ok = !row.error && row.opened && row.closed && row.overlaps === 0 && row.unhit === 0 && (row.docked ? !row.floating : row.floating);
  const checks = { console: errors.length ? "FAIL" : "ok", connections: ok ? "ok" : "FAIL" };
  results.push({ name: row.name, checks, errors, connections: row });
  const bad = Object.values(checks).includes("FAIL");
  console.log(`${bad ? "FAIL" : " ok "} ${row.name.padEnd(30)} ${Object.entries(checks).map(([k, v]) => k + ":" + v).join(" ")} ${JSON.stringify({ docked: row.docked, floating: row.floating, via: row.via, entry: row.entry, overlaps: row.overlaps, unhit: row.unhit, ...(bad ? { error: row.error, errors: errors.slice(0, 2) } : {}) })}`);
  await ctx.close();
}

/** Live page text (scripts and styles excluded, hidden views included) plus title/aria-label/placeholder/alt, and where
 *  the one account panel is. */
const liveProbe = markers => {
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest("script, style, template, noscript")) texts.push(n.textContent ?? "");
  for (const el of document.body.querySelectorAll("[title], [aria-label], [placeholder], [alt]"))
    for (const a of ["title", "aria-label", "placeholder", "alt"]) { const v = el.getAttribute(a); if (v) texts.push(v); }
  const text = texts.join("\n"), acct = document.querySelector("#lms-account");
  const r = acct?.getBoundingClientRect(), cs = acct ? getComputedStyle(acct) : null, holder = acct?.parentElement;
  return {
    leaks: markers.filter(m => text.includes(m)), hash: location.hash, source: document.documentElement.dataset.source,
    account: { visible: !!(acct && r && r.width > 0 && r.height > 0 && !acct.closest("[hidden]") && cs.display !== "none" && cs.visibility !== "hidden"),
      real: !!acct?.querySelector("#live-connection"), count: document.querySelectorAll("#live-connection").length,
      holder: holder ? String(holder.id || holder.className || holder.tagName).slice(0, 40) : null },
  };
};

/** What may carry a count: the option's count elements and regions (their own text), and the page's visible text plus the
 *  title/aria-label of shown elements (see 'count' in the header). */
const countProbe = () => {
  const shown = el => {
    if (el.closest("[hidden], dialog:not([open]), template")) return false;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0 && r.width > 0 && r.height > 0;
  };
  const at = el => el.id ? "#" + el.id : el.tagName.toLowerCase() + (el.classList[0] ? "." + el.classList[0] : "");
  const items = [];
  for (const el of document.querySelectorAll("[data-lms-count]")) if (shown(el)) items.push({ layer: "count", area: el.dataset.lmsCount, text: el.textContent ?? "", at: at(el) });
  for (const el of document.querySelectorAll("[data-lms-region]")) if (shown(el)) items.push({ layer: "region", area: el.dataset.lmsRegion, text: el.innerText, at: at(el) });
  const attrs = [];
  for (const el of document.body.querySelectorAll("[title], [aria-label]")) if (shown(el)) for (const a of ["title", "aria-label"]) { const v = el.getAttribute(a); if (v) attrs.push(v); }
  items.push({ layer: "text", area: null, text: document.body.innerText + "\n" + attrs.join("\n"), at: "body" });
  return items;
};

/** The page's shown text and title/aria-label outside the account panel (done · settled in the header). */
const truthProbe = () => {
  const out = [], acct = "#lms-account, script, style, template, noscript, [hidden], dialog:not([open])";
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement;
    if (p && !p.closest(acct) && p.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && n.textContent?.trim()) out.push(n.textContent.trim());
  }
  for (const el of document.body.querySelectorAll("[title], [aria-label]")) if (!el.closest(acct) && el.checkVisibility())
    for (const a of ["title", "aria-label"]) { const v = el.getAttribute(a); if (v) out.push(v); }
  return out;
};
const DONE = /수집 완료|수집이 완료/, LOADING = /확인하고 있어요/, UNSCOPED = /이 시간표의 과목이 없/;

/** One normal-URL render over a mocked gateway state (see the header). `view` 'default' loads the empty hash. */
async function liveRun(scen, option, view, width) {
  const s = LIVE[scen], origin = `http://127.0.0.1:${PORT}`;
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1, reducedMotion: "no-preference" });
  const page = await ctx.newPage(), errors = [], calls = [];
  let network = 0;
  page.on("console", m => { if (m.type() !== "error") return; if (/^Failed to load resource/.test(m.text())) network++; else errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", e => errors.push("pageerror: " + e.message.slice(0, 200)));
  page.on("response", r => {
    const u = new URL(r.url());
    if (u.origin === origin && r.status() >= 400 && !/^\/(api|memory)\//.test(u.pathname)) errors.push(`unmocked ${r.status()} ${u.pathname}`);
  });
  const foreign = new Set();
  page.on("request", r => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== origin) foreign.add(u.origin); });
  await page.clock.setFixedTime(LIVE_NOW);
  let landed = 0, closed = false;
  const answer = async route => {
    const req = route.request(), u = new URL(req.url());
    calls.push(req.method() + " " + u.pathname);
    const [status, body] = u.pathname === "/api/student/connection" && req.method() === "GET" ? s.connection
      : u.pathname === "/api/student/overview" && req.method() === "GET" ? s.overview : s.other;
    if (s.holdMs) { await new Promise(r => setTimeout(r, s.holdMs)); if (closed) return; }
    if (s.delayMs?.[u.pathname]) { await new Promise(r => setTimeout(r, s.delayMs[u.pathname])); if (closed) return; }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).then(() => { landed++; }, () => undefined);
  };
  await page.route(`${origin}/api/**`, answer);
  await page.route(`${origin}/memory/**`, answer);
  await page.goto(`${origin}/?ui=${option}&drop=0&onboarding=0${view === "default" ? "" : "#" + view}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(s.readAtMs ?? 1600);
  const name = `live-${scen}-${option}-${view}-${width}`;
  const p = await page.evaluate(probe), l = await page.evaluate(liveProbe, MARKERS), counted = countFindings(await page.evaluate(countProbe), COUNTABLE[scen]);
  const shownText = await page.evaluate(truthProbe), done = CORE[scen].collected ? [] : shownText.filter(t => DONE.test(t));
  const waiting = s.holdMs || !CORE[scen].settled ? [] : shownText.filter(t => LOADING.test(t));
  const unscoped = CORE[scen].timetable ? [] : shownText.filter(t => UNSCOPED.test(t));
  const early = landed;
  await page.screenshot({ path: join(outDir, name + ".png") });
  const shown = view === "default" ? (s.defaultHash ? "settings" : "today") : view;
  const overviews = calls.filter(c => c === "GET /api/student/overview").length;
  const checks = { console: errors.length || l.source !== "live" || p.option !== option ? "FAIL" : "ok", hangul: p.small.length ? "FAIL" : "ok" };
  checks.hscroll = p.hscroll > 0 ? "FAIL" : "ok";
  checks.mascot = (shown === "today" ? p.mascots === 1 : p.mascots <= 1) ? "ok" : "FAIL";
  checks.overview = overviews === 1 ? "ok" : "FAIL";
  checks.account = l.account.count <= 1 && (!["today", "settings"].includes(shown) || (l.account.visible && l.account.real)) ? "ok" : "FAIL";
  checks.leak = l.leaks.length ? "FAIL" : "ok";
  checks.origin = foreign.size ? "FAIL" : "ok";
  if (view === "default") checks.route = l.hash === s.defaultHash ? "ok" : "FAIL";
  if (s.holdMs) checks.held = early === 0 ? "ok" : "FAIL";
  checks.count = counted.length ? "FAIL" : "ok";
  checks.done = done.length ? "FAIL" : "ok";
  checks.scoped = unscoped.length ? "FAIL" : "ok";
  if (!s.holdMs) checks.settled = waiting.length ? "FAIL" : "ok";
  const row = { name, mode: "live", checks, errors, network, overviews, calls: [...new Set(calls)], foreign: [...foreign], leaks: l.leaks, account: l.account, hash: l.hash,
    small: p.small, hscroll: p.hscroll, mascots: p.mascots, counted, done, waiting, unscoped };
  results.push(row);
  const bad = Object.entries(checks).filter(([, v]) => v === "FAIL").map(([k]) => k);
  console.log(`${bad.length ? "FAIL" : " ok "} ${name.padEnd(38)} ${Object.entries(checks).map(([k, v]) => k + ":" + v).join(" ")} net=${network}${bad.length ? "  " + JSON.stringify({ errors: errors.slice(0, 2), leaks: l.leaks.slice(0, 6), foreign: [...foreign], account: l.account, overviews, hash: l.hash, small: p.small.slice(0, 2), hscroll: p.hscroll, mascots: p.mascots, counted: counted.slice(0, 4), done: done.slice(0, 3), waiting: waiting.slice(0, 3), unscoped: unscoped.slice(0, 2), early }) : ""}`);
  closed = true;
  await ctx.close();
}

try {
  if (MODES.includes("preview")) for (const o of OPTIONS) {
    for (const v of VIEWS) { await run(o, v, 1440, ""); await run(o, v, 390, ""); await run(o, v, 1440, "dark"); }
    for (const v of VIEWS.filter(x => x === "today" || x === "calendar")) { await run(o, v, 1440, "auth"); await run(o, v, 390, "auth"); }
    for (const v of VIEWS.filter(x => x === "today" || x === "board")) await run(o, v, 1440, "reduced");
    if (VIEWS.includes("today")) { await connections(o, 1440); await connections(o, 390); }
  }
  if (MODES.includes("live")) for (const scen of SCENARIOS) for (const o of OPTIONS) {
    await liveRun(scen, o, "default", 1440);
    for (const v of VIEWS) {
      await liveRun(scen, o, v, 1440);
      if (["today", "settings", "courses"].includes(v)) await liveRun(scen, o, v, 390);
    }
  }
  if (MODES.includes("onboarding")) await (await import("./check-onboarding.mjs")).runOnboarding({ browser, port: PORT, outDir, options: OPTIONS, results,
    markers: MARKERS, probe, liveProbe, view, TEST_COURSES, COVERING, BLOCKED_REASON, LIVE_NOW, web, groups: flag("groups", null)?.split(",") ?? null });
} finally { await browser.close(); server.close(); }
const failed = results.filter(r => Object.values(r.checks).includes("FAIL"));
const live = results.filter(r => r.mode === "live"), liveFailed = failed.filter(r => r.mode === "live");
await writeFile(join(outDir, "report.json"), JSON.stringify({ when: new Date().toISOString(), total: results.length, failed: failed.length, markers: MARKERS, results }, null, 2));
const onb = results.filter(r => r.mode === "onboarding"), onbFailed = failed.filter(r => r.mode === "onboarding");
console.log(`\n${results.length - failed.length}/${results.length} renders clean (${results.filter(r => r.connections).length} of them 연결 paths; live ${live.length - liveFailed.length}/${live.length}, ${MARKERS.length} fixture markers${onb.length ? `; onboarding ${onb.length - onbFailed.length}/${onb.length}` : ""}) · report ${join(outDir, "report.json")}`);
process.exit(failed.length ? 1 : 0);
