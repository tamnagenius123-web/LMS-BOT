import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importsFromDisk, selectChromium, unlisted } from './chromium.mjs';
import { choose, enumerate } from './selector.mjs';

const SHA = /^[0-9a-f]{40}$/;

const root = fileURLToPath(new URL('../../', import.meta.url));

export function leanPaths(registry) {
  const paths = new Set([
    'formal/claims.json',
    'formal/lean-toolchain',
    'scripts/ci/formal.mjs',
    'ci/affected/scope.mjs',
    'packages/contracts/src/formal-trace.ts',
    ...Object.keys(registry.sources ?? {}),
  ]);
  for (const claim of registry.claims ?? []) {
    for (const path of claim.implementation ?? []) paths.add(path);
    if (typeof claim.model === 'string') paths.add(claim.model);
    if (typeof claim.fixture === 'string') paths.add(claim.fixture);
    for (const [key, path] of Object.entries(claim)) {
      if (key.endsWith('Fixture') && typeof path === 'string') paths.add(path);
    }
    for (const path of Object.keys(claim.modelDependencies ?? {})) paths.add(path);
  }
  return paths;
}

// files === null is a main push: every heavy check runs.
export function needsLean(files, registry) {
  if (files == null) return true;
  const watched = leanPaths(registry);
  return files.some(file => file.startsWith('formal/')
    || file.startsWith('tests/formal-conformance/')
    || watched.has(file));
}

export function needsFfmpeg(files, selection) {
  if (files == null || !selection || selection.label === 'ALL') return true;
  if (files.some(file => file.startsWith('workers/media/') || file.startsWith('tests/media-'))) return true;
  return selection.files.some(file => file.startsWith('tests/media-'));
}

export function changedFiles(base, cwd) {
  try {
    const out = execFileSync('git', ['diff', '--name-only', '--no-renames', base, 'HEAD'], { cwd, encoding: 'utf8' });
    return out.split('\n').filter(Boolean);
  } catch {
    return null;
  }
}

export function pullRequestTestBase({ headSha, firstParent, secondParent }) {
  const head = String(headSha ?? '').trim();
  const first = String(firstParent ?? '').trim();
  const second = String(secondParent ?? '').trim();
  if (!SHA.test(head) || second !== head) {
    throw new Error('checkout is not a merge of the pull request head');
  }
  if (!SHA.test(first)) throw new Error('merge commit has no base parent');
  return first;
}

export function resolveCheckedOutBase(env, resolveRev) {
  const eventName = env.GITHUB_EVENT_NAME || env.EVENT_NAME || '';
  if (eventName !== 'pull_request') return null;
  let headSha = env.PR_HEAD || '';
  if (!headSha && env.GITHUB_EVENT_PATH) {
    headSha = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).pull_request?.head?.sha ?? '';
  }
  return pullRequestTestBase({
    headSha,
    firstParent: resolveRev('HEAD^1'),
    secondParent: resolveRev('HEAD^2'),
  });
}

function gitRev(rev) {
  return execFileSync('git', ['rev-parse', '--verify', rev], { encoding: 'utf8' }).trim();
}

function writeOutput(flags) {
  const line = `lean=${flags.lean}\nffmpeg=${flags.ffmpeg}\nbase=${flags.base}\n`
    + `chromium=${flags.chromium}\nplaywright=${flags.playwright}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
  else process.stdout.write(line);
}

function main() {
  const registry = JSON.parse(readFileSync(resolve(root, 'formal/claims.json'), 'utf8'));
  const eventName = process.env.EVENT_NAME || process.env.GITHUB_EVENT_NAME || '';
  const base = eventName === 'push' ? '' : resolveCheckedOutBase(process.env, gitRev);
  const files = eventName === 'push' ? null : changedFiles(base);
  let selection = null;
  if (files) {
    try { selection = choose(enumerate(), files.map(file => ['M', file])); }
    catch { selection = null; }
  }
  // DP04.40: the browser is installed only when the diff selects a Chromium script (a push selects them all)
  // (or the diff adds or edits a script the manifest does not name, which that step then refuses)
  const manifest = JSON.parse(readFileSync(resolve(root, 'ci/affected/chromium-manifest.json'), 'utf8'));
  const chromium = selectChromium(manifest, files, importsFromDisk(root));
  const scripts = readdirSync(resolve(root, 'tests')).filter(name => name.endsWith('-chromium.mjs')).map(name => 'tests/' + name);
  const newScript = unlisted(manifest, scripts).some(file => files?.includes(file));
  writeOutput({
    lean: needsLean(files, registry),
    ffmpeg: needsFfmpeg(files, selection),
    base: base ?? '',
    chromium: chromium.scripts.length > 0 || newScript,
    playwright: createRequire(resolve(root, 'package.json'))('playwright/package.json').version,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
