import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { choose, enumerate } from './selector.mjs';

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

function writeOutput(flags) {
  const line = `lean=${flags.lean}\nffmpeg=${flags.ffmpeg}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
  else process.stdout.write(line);
}

function main() {
  const registry = JSON.parse(readFileSync(resolve(root, 'formal/claims.json'), 'utf8'));
  const files = process.env.EVENT_NAME === 'push' ? null : changedFiles(process.env.PR_BASE);
  let selection = null;
  if (files) {
    try { selection = choose(enumerate(), files.map(file => ['M', file])); }
    catch { selection = null; }
  }
  writeOutput({ lean: needsLean(files, registry), ffmpeg: needsFfmpeg(files, selection) });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
