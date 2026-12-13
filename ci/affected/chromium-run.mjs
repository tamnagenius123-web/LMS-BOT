// DP04.40: runs the Chromium scripts a diff selects (ci/affected/chromium.mjs), inside the `ci` check.
//   node ci/affected/chromium-run.mjs --base <sha> [--jobs N]   a pull request: the scripts its diff selects
//   node ci/affected/chromium-run.mjs --all [--jobs N]          a push to main: every enforced script
// Needs the built app (apps/web/dist/index.html) and Playwright's pinned Chromium. Each script runs as
// `node --import tsx <script>` with its own timeout. A failure gets one re-run alone: failing twice fails the step,
// passing on the re-run is printed as FLAKY with the first failure's output.
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { changedFiles } from './scope.mjs';
import { importsFromDisk, selectChromium, unlisted } from './chromium.mjs';

const args = process.argv.slice(2);
const jobsAt = args.indexOf('--jobs'), jobs = jobsAt >= 0 ? Number(args[jobsAt + 1]) : 3;
const baseAt = args.indexOf('--base');
if (!(jobs >= 1) || (args.includes('--all') === (baseAt >= 0)) || (baseAt >= 0 && !args[baseAt + 1])) {
  throw new Error('usage: node ci/affected/chromium-run.mjs --base <revision> | --all [--jobs N]');
}
const manifest = JSON.parse(readFileSync(new URL('./chromium-manifest.json', import.meta.url), 'utf8'));
// an unreadable diff runs everything rather than nothing
const files = baseAt >= 0 ? changedFiles(args[baseAt + 1]) : null;
// A pull request that adds or edits a script the manifest does not name fails here, saying what to add. One already on
// main (merged while this check was not yet there to ask) is announced on every run instead of failing everyone's ci.
const missing = unlisted(manifest, readdirSync('tests').filter(name => name.endsWith('-chromium.mjs')).map(name => 'tests/' + name));
const ours = missing.filter(file => files?.includes(file));
if (ours.length) {
  console.error(`Chromium: ${ours.join(', ')} ${ours.length > 1 ? 'are' : 'is'} not in ci/affected/chromium-manifest.json. Add it under "enforced"`
    + ' with its seconds and selecting paths once it is green on main, else under "excluded" with its owning card.');
  process.exit(1);
}
for (const file of missing) console.log(`UNLISTED ${file}: on main but not in ci/affected/chromium-manifest.json, so ci does not run it yet`);
const { label, scripts } = selectChromium(manifest, files, importsFromDisk());
const seconds = new Map(manifest.enforced.map(entry => [entry.file, entry.seconds]));
console.log(`Chromium: running ${label} ${scripts.length}/${manifest.enforced.length} enforced scripts with ${jobs} at a time`);

function run(file) {
  // generous: a hang is caught here instead of by the job timeout, a slow runner is not
  const limit = Math.max(120, (seconds.get(file) ?? 60) * 5) * 1000, started = Date.now();
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--import', 'tsx', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
    const timer = setTimeout(() => { output += `\n[chromium-run] timed out after ${limit / 1000}s`; child.kill('SIGKILL'); }, limit);
    child.on('close', code => { clearTimeout(timer); resolve({ file, ok: code === 0, seconds: (Date.now() - started) / 1000, output }); });
  });
}

const started = Date.now(), queue = [...scripts], results = [];
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
  for (let file = queue.shift(); file; file = queue.shift()) {
    const r = await run(file);
    results.push(r);
    console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.seconds.toFixed(1).padStart(6)}s ${file}`);
  }
}));
// A script that failed under the parallel load runs once more, alone. Failing twice fails the step; passing the second
// time is reported as FLAKY with the first failure's output, so a flake stays visible instead of turning ci red at random.
// the last 60 lines, after every line a script marked as a failed check (some scripts report many checks, then a total)
const tail = r => {
  const lines = r.output.trimEnd().split('\n'), last = lines.slice(-60);
  const marked = lines.slice(0, -60).filter(line => /^\s*(FAIL|not ok)\b/.test(line));
  return [...marked, ...(marked.length ? ['...'] : []), ...last].join('\n');
};
const failed = [], flaky = [];
for (const first of results.filter(r => !r.ok)) {
  const again = await run(first.file);
  console.log(`${again.ok ? 'FLAKY' : 'FAIL '} ${again.seconds.toFixed(1).padStart(6)}s ${first.file} (re-run alone)`);
  (again.ok ? flaky : failed).push(again.ok ? first : again);
}
for (const r of flaky) console.log(`\n--- FLAKY ${r.file}: its first run failed (last 60 lines) ---\n${tail(r)}`);
for (const r of failed) console.error(`\n--- FAIL ${r.file}: failed twice (last 60 lines of the re-run) ---\n${tail(r)}`);
console.log(`Chromium: ${results.length - failed.length}/${results.length} passed (${flaky.length} only on a re-run) in ${((Date.now() - started) / 1000).toFixed(1)}s wall`);
if (failed.length) process.exitCode = 1;
