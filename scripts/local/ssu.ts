// The SSU login operation for local runs: one fixed procedure in a visible Chrome window (DESIGN §1.2, BROWSER_AGENT
// addendum §7), never a general-purpose browser tool.
//   1. restore: a persistent profile per student (.local/profiles/), so a still-valid school session is reused;
//   2. probe: GET lms.ssu.ac.kr/session/status with the profile's cookies;
//   3. login: LMS main → 통합 로그인 → smartID form → the student number and password typed once → submitted once
//      (repeated clicks are banned: ORIGINALS_FIELDS §1); if it stalls, the student finishes in the same window
//      (takeover, the measured-working path) while the operation waits;
//   4. read: the LearningX dashboard's own course list (Canvas ids), and the u-Saint 개인수업시간표 grid if it opens;
//   5. export: the ssu.ac.kr cookies, sealed into .local/school/ with the local vault key. The password is never stored
//      here, logged or written to disk; the gateway seals it in the student's secret store after a verified login.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PortableCookie } from "../../packages/contracts/src/browser-auth-state.js";
import type { CredentialMaterial } from "../../packages/contracts/src/credentials.js";
import type { TimetableMeeting, Weekday } from "../../packages/contracts/src/timetable.js";
import type { AuthenticatedCollectionSources } from "../../workers/collector/src/fanout.js";
import { SSU_ORIGINS, ssuStudentCollectionSources } from "../../workers/collector/src/session-fetch.js";
import type { LmsVerificationOutcome, LmsVerificationPort } from "../../workers/gateway/src/student-connection.js";

export interface SchoolCourse { canvasCourseId: string; name: string; termId: string }
export interface SchoolState { cookies: PortableCookie[]; courses: SchoolCourse[]; timetable: { title: string; meetings: TimetableMeeting[] }[];
  capturedAt: string }
export type Stage = "browser" | "restore" | "login" | "takeover" | "courses" | "timetable" | "sealed" | "failed";
export interface SsuOptions { root: string; masterKey: string; term: string; chromePath?: string; headless?: boolean;
  takeoverMs?: number; log?: (stage: Stage, detail?: string) => void }

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);
const DAYS: Record<string, Weekday> = { 월: "mon", 화: "tue", 수: "wed", 목: "thu", 금: "fri", 토: "sat" };

/** Sealed per student with AES-256-GCM under the local vault key; the AAD binds the file to its owner. */
export function schoolStateStore(root: string, masterKey: string) {
  const key = Buffer.from(masterKey, "base64"), dir = join(root, "school");
  mkdirSync(dir, { recursive: true });
  const path = (tenantId: string, userId: string) => join(dir, hash(tenantId + "\0" + userId) + ".sealed");
  const aad = (tenantId: string, userId: string) => Buffer.from(JSON.stringify(["local-school-state/v1", tenantId, userId]));
  return {
    write(tenantId: string, userId: string, state: SchoolState) {
      const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, nonce);
      cipher.setAAD(aad(tenantId, userId));
      const sealed = Buffer.concat([cipher.update(JSON.stringify(state), "utf8"), cipher.final(), cipher.getAuthTag()]);
      writeFileSync(path(tenantId, userId), JSON.stringify({ v: 1, nonce: nonce.toString("base64"), sealed: sealed.toString("base64") }), { mode: 0o600 });
    },
    read(tenantId: string, userId: string): SchoolState | null {
      const file = path(tenantId, userId);
      if (!existsSync(file)) return null;
      try {
        const { nonce, sealed } = JSON.parse(readFileSync(file, "utf8")) as { nonce: string; sealed: string };
        const bytes = Buffer.from(sealed, "base64"), decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "base64"));
        decipher.setAAD(aad(tenantId, userId));
        decipher.setAuthTag(bytes.subarray(bytes.length - 16));
        return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(0, bytes.length - 16)), decipher.final()]).toString("utf8"));
      } catch { return null; }
    },
  };
}

type Browser = typeof import("playwright-core");
type Page = Awaited<ReturnType<Awaited<ReturnType<Browser["chromium"]["launchPersistentContext"]>>["newPage"]>>;

function defaultChrome(): string | undefined {
  const candidates = process.platform === "win32"
    ? [join(process.env.PROGRAMFILES ?? "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
      join(process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
      join(process.env.LOCALAPPDATA ?? "", "Google\\Chrome\\Application\\chrome.exe")]
    : process.platform === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    : ["/usr/bin/google-chrome", "/opt/pw-browsers/chromium/chrome-linux/chrome", "/usr/bin/chromium"];
  return candidates.find(p => p && existsSync(p));
}

// Signed in = the LMS header shows the user menu and no integrated-login link (source register lms.signedIn, observed).
// GET /session/status is not a login signal: an anonymous visit already reads authenticated:true with a 7200 s ttl
// (read-only check 2026-12-19); it only says the LMS page session exists.
const USER_MENU = "div.xn-header-member-btn-group > button.btn-dropdown-user-menu", LOGIN_LINK = "a.xn-sso-login-btn";
async function lmsSignedIn(page: Page): Promise<boolean> {
  if (new URL(page.url()).host !== new URL(SSU_ORIGINS.lms).host) return false;
  await page.locator(`${USER_MENU}, ${LOGIN_LINK}`).first().waitFor({ timeout: 15_000 }).catch(() => {});
  return await page.locator(USER_MENU).count() > 0 && await page.locator(LOGIN_LINK).count() === 0;
}

const portable = (c: { name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean;
  sameSite?: string }): PortableCookie => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, expires: c.expires,
  size: c.name.length + c.value.length, httpOnly: c.httpOnly, secure: c.secure, session: c.expires === -1, sameSite: c.sameSite });

/** Reads the u-Saint 개인수업시간표 grid (ORIGINALS_FIELDS §6): rows are periods, columns days, a course cell has four
 *  lines (name, instructor, time range, room). One meeting per grid row, the row label verbatim (BA12.2). */
async function readTimetable(page: Page, log: SsuOptions["log"]): Promise<SchoolState["timetable"]> {
  log?.("timetable", "u-Saint");
  await page.goto("https://saint.ssu.ac.kr/irj/portal", { waitUntil: "domcontentloaded" });
  const login = page.locator("button#s_btnLogin");
  if (await login.count()) { await login.first().click(); await page.waitForURL(/saint\.ssu\.ac\.kr\/irj\/portal/, { timeout: 30_000 }); }
  const menu = page.locator('li[data-leaf="true"] > a.c_m_nodeA', { hasText: "개인수업시간표조회" });
  await menu.first().waitFor({ state: "attached", timeout: 30_000 });
  await menu.first().evaluate(a => (a as HTMLElement).click());
  let frame = null as null | ReturnType<Page["frames"]>[number];
  for (let i = 0; i < 60 && !frame; i++) {
    frame = page.frames().find(f => /ZCMW2102/i.test(f.url())) ?? null;
    if (!frame) await page.waitForTimeout(500);
  }
  if (!frame) throw new Error("timetable app did not open");
  await frame.locator('table[ct="ST"][role="grid"]').first().waitFor({ timeout: 30_000 });
  const cells = await frame.evaluate(() => {
    const grid = document.querySelector('table[ct="ST"][role="grid"]') as HTMLTableElement;
    const header = Array.from(grid.querySelectorAll("tr")).find(tr => /월/.test(tr.textContent ?? "") && /화/.test(tr.textContent ?? ""));
    const days = header ? Array.from(header.children).map(th => (th.textContent ?? "").trim()) : [];
    const body = (grid.querySelector('tbody[id$="-contentTBody"]') ?? grid.tBodies[0]!) as HTMLTableSectionElement;
    const rows = Array.from(body.rows) as HTMLTableRowElement[];
    const taken: boolean[][] = [], out: { row: string; day: string; lines: string[] }[] = [];
    rows.forEach((tr, r) => {
      let c = 0;
      for (const td of Array.from(tr.cells) as HTMLTableCellElement[]) {
        while (taken[r]?.[c]) c++;
        const span = td.rowSpan || 1, width = td.colSpan || 1;
        for (let dr = 0; dr < span; dr++) for (let dc = 0; dc < width; dc++) (taken[r + dr] ??= [])[c + dc] = true;
        const text = td.querySelector('span[ct="TV"]');
        if (c > 0 && text) {
          const lines = (text as HTMLElement).innerText.split("\n").map(s => s.trim()).filter(Boolean);
          for (let dr = 0; dr < span; dr++) out.push({ row: String(r + dr), day: days[c] ?? "", lines });
        }
        c += width;
      }
    });
    const labels = rows.map(tr => (tr.cells[0]?.textContent ?? "").replace(/\s+/g, " ").trim());
    return out.map(cell => ({ ...cell, row: labels[Number(cell.row)] ?? "" }));
  });
  const courses = new Map<string, TimetableMeeting[]>();
  for (const cell of cells) {
    const day = DAYS[cell.day.trim().slice(0, 1)], title = cell.lines[0];
    if (!day || !title || !cell.row) continue;
    const meetings = courses.get(title) ?? [];
    meetings.push({ dayOfWeek: day, periodText: cell.row, room: cell.lines[3] ?? "" });
    courses.set(title, meetings);
  }
  return [...courses].map(([title, meetings]) => ({ title, meetings }));
}

/** One login operation. Never retries a submit; the student finishes a stalled login in the same window. */
export async function ssuLoginOperation(tenantId: string, material: CredentialMaterial | null, options: SsuOptions)
  : Promise<{ outcome: LmsVerificationOutcome; state?: SchoolState }> {
  const { chromium } = await import("playwright-core") as Browser;
  const log = options.log;
  const profile = join(options.root, "profiles", hash(tenantId));
  mkdirSync(profile, { recursive: true });
  log?.("browser");
  const context = await chromium.launchPersistentContext(profile, { executablePath: options.chromePath ?? defaultChrome(),
    headless: options.headless ?? false, viewport: null, locale: "ko-KR", args: ["--no-first-run", "--no-default-browser-check"] });
  const dialogs: string[] = [];
  try {
    const page = context.pages()[0] ?? await context.newPage();
    page.on("dialog", dialog => { dialogs.push(dialog.message()); void dialog.dismiss().catch(() => {}); });
    log?.("restore");
    await page.goto(SSU_ORIGINS.lms + "/", { waitUntil: "domcontentloaded" });
    if (!await lmsSignedIn(page)) {
      if (!material) return { outcome: { status: "needs_user_action", reason: "학교 로그인이 필요해요" } };
      log?.("login");
      await page.locator(LOGIN_LINK).first().click();
      await page.waitForURL(/smartid\.ssu\.ac\.kr\/Symtra_sso\/smln\.asp/, { timeout: 30_000 });
      await page.locator("input#userid").fill(material.loginId);
      await page.locator("input#pwd").fill(material.password);
      await page.locator("input#pwd").press("Enter"); // the page's own LoginInfoSend, once
      const started = Date.now(), deadline = started + (options.takeoverMs ?? 180_000);
      let announced = false;
      while (Date.now() < deadline) {
        await page.waitForTimeout(1000);
        if (dialogs.some(m => /비밀번호|아이디|일치|확인/.test(m))) {
          return { outcome: { status: "rejected", reason: "학교가 학번 또는 비밀번호를 거절했어요" } };
        }
        if (await lmsSignedIn(page)) break;
        if (!announced && Date.now() > started + 15_000) {
          announced = true;
          log?.("takeover", "자동 제출이 멈췄어요. 열린 Chrome 창에서 로그인을 마쳐 주세요.");
        }
      }
      if (!await lmsSignedIn(page)) return { outcome: { status: "needs_user_action", reason: "학교 로그인이 끝나지 않았어요. 열린 창에서 로그인을 마쳐 주세요." } };
    }
    log?.("courses");
    const listed = page.waitForResponse(r => /\/learningx\/api\/v1\/learn_activities\/courses\?term_ids/.test(r.url()) && r.status() === 200,
      { timeout: 45_000 });
    await page.goto(SSU_ORIGINS.lms + "/mypage", { waitUntil: "domcontentloaded" });
    const raw = await (await listed).json() as { id?: unknown; name?: unknown; term_id?: unknown }[];
    const courses = (Array.isArray(raw) ? raw : []).flatMap(c => c.id !== undefined && typeof c.name === "string"
      ? [{ canvasCourseId: String(c.id), name: c.name, termId: String(c.term_id ?? "") }] : []);
    let timetable: SchoolState["timetable"] = [];
    try { timetable = await readTimetable(page, log); }
    catch (error) { log?.("timetable", "시간표를 읽지 못했어요 (" + (error instanceof Error ? error.message.slice(0, 80) : "unknown") + "). 과목만 이어요."); }
    const cookies = (await context.cookies()).filter(c => /(^|\.)ssu\.ac\.kr$/.test(c.domain.replace(/^\./, ""))).map(portable);
    return { outcome: { status: "verified" }, state: { cookies, courses, timetable, capturedAt: new Date().toISOString() } };
  } catch (error) {
    log?.("failed", error instanceof Error ? error.message.slice(0, 120) : "unknown");
    return { outcome: { status: "unavailable", reason: "학교 로그인 창을 열거나 읽지 못했어요" } };
  } finally {
    await context.close().catch(() => {});
  }
}

const normal = (s: string) => s.replace(/\s+/g, "").replace(/[()（）\[\]]/g, "").toLowerCase();
// LearningX names end in the course number, '이름 (2150101506)'; the u-Saint cell's first line is the bare name. Only a
// long number is dropped, so a short one that is part of a name ('영어(1)') still tells two courses apart.
const COURSE_NUMBER = /\s*[(（]\s*\d{6,}(?:-\d+)?\s*[)）]\s*$/;
/** Whether a LearningX course and a u-Saint timetable row name the same course. */
export const sameCourse = (canvasName: string, saintTitle: string) =>
  normal(canvasName.replace(COURSE_NUMBER, "")) === normal(saintTitle);

/** The gateway's LMS_VERIFY and the collector's school source for a local run. */
export function localSchool(options: SsuOptions): { verify: LmsVerificationPort; sources: AuthenticatedCollectionSources;
  store: ReturnType<typeof schoolStateStore> } {
  const store = schoolStateStore(options.root, options.masterKey);
  const running = new Map<string, Promise<unknown>>();
  const verify: LmsVerificationPort = {
    async verify(tenantId, userId, material) {
      const previous = running.get(tenantId) ?? Promise.resolve();
      const work = previous.catch(() => {}).then(() => ssuLoginOperation(tenantId, material, options));
      running.set(tenantId, work);
      const { outcome, state } = await work;
      if (outcome.status === "verified" && state) { store.write(tenantId, userId, state); options.log?.("sealed", `${state.courses.length}과목 · 시간표 ${state.timetable.length}과목`); }
      return outcome;
    },
  };
  const school = ssuStudentCollectionSources({ fetch: (url, init) => fetch(url, init),
    authState: { async open(owner) {
      const state = store.read(owner.tenantId, owner.userId);
      return state && { owner, cookies: state.cookies };
    } } });
  const sources: AuthenticatedCollectionSources = {
    async open(owner) {
      const opened = await school.open(owner), state = store.read(owner.tenantId, owner.userId);
      if (!opened || !state) return null;
      return { ...opened, async timetable() {
        // The Canvas course list is the binding source (ORIGINALS_FIELDS §6); a u-Saint row joins it by its exact name.
        const records = state.courses.map(course => ({ courseCode: "SSU-" + course.canvasCourseId, title: course.name, section: "01",
          meetings: state.timetable.find(t => sameCourse(course.name, t.title))?.meetings ?? [] }));
        return { term: options.term, capture: { sourceLocator: "usaint:timetable:ZCMW2102", records },
          mappings: state.courses.map(course => ({ term: options.term, courseCode: "SSU-" + course.canvasCourseId, section: "01",
            service: "canvas" as const, sourceId: course.canvasCourseId })) };
      } };
    },
  };
  return { verify, sources, store };
}
