// Strings that exist only in the synthetic preview story: the live leak rule's list (check.mjs `leak`, DP03.2) and the
// onboarding example corpus check (tests/web-onboarding-flow.test.ts, DP03.3) both read this one computation.
// The clash guard against check.mjs's own live clock and test courses stays in check.mjs, next to those values.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The markers of a fixtures object (core/fixtures.ts demoFixtures): course names and rooms, note and source ids and
 *  titles, the run id, the board title, the story's dates in its own and the previous month, and its non-round times,
 *  plus the preview persona (option markup) and the preview label (core/model.ts). */
export function markersOf(f) {
  const all = JSON.stringify(f), month = Number(f.today.iso.slice(5, 7)), months = new Set([month, month === 1 ? 12 : month - 1]);
  const dates = [...all.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g), ...all.matchAll(/(\d{1,2})월 (\d{1,2})일/g)]
    .filter(m => months.has(Number(m[1]))).map(m => m[0]);
  // Round hours (09:00, 18:00) are left out: a calendar's hour axis prints them as a scale, not as story data.
  const times = [...all.matchAll(/(?<![\d:])\d{2}:\d{2}(?!\d)/g)].map(m => m[0]).filter(t => !t.endsWith(":00"));
  const derived = [f.run.id, f.board.title, ...f.courses.flatMap(c => [c.name, c.room]), ...f.notes.flatMap(n => [n.id, n.title]),
    ...f.sources.flatMap(s => [s.id, s.title]), ...dates, ...times].filter(m => typeof m === "string" && m.length >= 3);
  // 하린 is the preview persona (option markup, two letters, so it is not length-filtered); the label is core/model.ts's.
  return [...new Set(["하린", "데모 데이터 · 합성", ...derived])];
}

/** core/fixtures.ts itself, bundled with esbuild (the build's own toolchain), read through markersOf. */
export async function fixtureMarkers() {
  const { build } = await import("esbuild");
  const out = await build({ entryPoints: [join(web, "src/core/fixtures.ts")], bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent" });
  const { demoFixtures } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
  return markersOf(demoFixtures);
}

/** The markers that occur in `text`, in list order. */
export function markerHits(text, markers) {
  return markers.filter(m => text.includes(m));
}
