import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

const prose = new Set(['README.md', 'AGENTS.md', 'PLAYBOOK.md', 'COLLABORATION.md', 'decisions.tsv']);
const boardPath = 'docs/design/demo-snippets/roadmap/units.json';

export function lightChange(path) {
  return prose.has(path) || path === boardPath
    || (path.startsWith('decisions/rows/') && path.endsWith('.tsv'))
    || (path.startsWith('docs/') && path.endsWith('.md'));
}
const smoke = 'tests/contracts.test.ts';
const fullScope = /^(?:\.github\/|ci\/|formal\/|scripts\/ci\/|tests\/formal-conformance\/|packages\/contracts\/)|\.d\.[cm]?ts$|(?:^|\/)(?:package\.json|tsconfig[^/]*\.json|wrangler\.toml|Dockerfile(?:\..*)?|[^/]*lock\.yaml)$/;
const projectFile = /^(?:apps|workers|packages|tests)\//;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });

export function enumerate() {
  const files = readdirSync('tests', { withFileTypes: true }).filter(entry => entry.name.endsWith('.test.ts'));
  assert.ok(files.length && files.every(entry => entry.isFile()), 'product suite enumeration incomplete');
  return files.map(entry => 'tests/' + entry.name).sort();
}

export function changesSince(base) {
  const sha = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim();
  const fields = git('diff', '--name-status', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', sha, '--').split('\0');
  assert.equal(fields.pop(), '');
  assert.equal(fields.length % 2, 0, 'incomplete Git diff');
  const changes = [];
  for (let i = 0; i < fields.length; i += 2) changes.push([fields[i], fields[i + 1]]);
  for (const file of git('ls-files', '--others', '--exclude-standard', '-z').split('\0')) {
    if (file) changes.push(['A', file]);
  }
  return changes;
}

function commentSpans(source) {
  const spans = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === quote) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === '/' && next === '/') {
      const start = i;
      i += 2;
      while (i < source.length && source[i] !== '\n') i++;
      spans.push([start, i]);
      continue;
    }
    if (c === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i = Math.min(source.length, i + 2);
      spans.push([start, i]);
      continue;
    }
    i++;
  }
  return spans;
}

export function unresolvedImport(source) {
  // Only a single literal is statically resolved; even a leading literal can be concatenated.
  // Matches inside comments are prose. A comment between the keyword and the parenthesis is still code.
  const hidden = commentSpans(source);
  const inComment = (index) => hidden.some(([start, end]) => index >= start && index < end);
  for (const call of source.matchAll(/\b(?:import|require)\s*(\(|\/[*/])/g)) {
    if (inComment(call.index)) continue;
    const argument = source.slice(call.index + call[0].length);
    if (call[1] !== '(' || !/^\s*(?:"[^"\\\n]*"|'[^'\\\n]*')\s*\)/.test(argument)) return true;
  }
  return false;
}

export function importGraph() {
  // The pinned compiler resolves .js specifiers to their NodeNext .ts sources, including type imports.
  const report = execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--explainFiles',
    '--noEmit', '--locale', 'en', '--pretty', 'false'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const graph = new Map();
  let source;
  for (const line of report.split(/\r?\n/)) {
    if (!line) continue;
    if (!/^\s/.test(line)) {
      source = line.replaceAll('\\', '/');
      if (projectFile.test(source)) {
        graph.set(source, new Set());
        const content = readFileSync(source, 'utf8');
        if (unresolvedImport(content)) {
          throw new Error('unresolved dynamic dependency in ' + source);
        }
        for (const path of prose) {
          if (!content.includes(path)) continue;
          if (!graph.has(path)) graph.set(path, new Set());
          graph.get(path).add(source);
        }
      }
    } else if (graph.has(source) && line.trimStart().startsWith('Imported via ')) {
      const importer = / from file '([^']+)'/.exec(line);
      assert.ok(importer, 'unrecognized compiler edge');
      graph.get(source).add(importer[1].replaceAll('\\', '/'));
    }
  }
  // This guard test reads the live script as text, so TypeScript cannot supply its edge.
  const live = graph.get('tests/live-terra-check.ts');
  assert.ok(live && graph.has('tests/providers-live-guard.test.ts'), 'stale semantic dependency');
  live.add('tests/providers-live-guard.test.ts');
  return graph;
}

export function choose(suites, changes, loadGraph = importGraph) {
  assert.ok(suites.length, 'empty product suite');
  const result = (label, files) => ({ label, files, total: suites.length });
  const all = () => result('ALL', suites);
  if (changes.some(([status, path]) => !['A', 'M'].includes(status) || fullScope.test(path))) return all();
  let graph;
  try { graph = loadGraph(); }
  catch (error) { console.error('Affected graph unavailable, running ALL:', error.message); return all(); }
  if (!suites.every(path => graph.has(path))) {
    // A new registered test outside the compiler input could import anything.
    return all();
  }
  const selected = new Set();
  for (const [, path] of changes) {
    const reachable = new Set([path]);
    for (const file of reachable) for (const importer of graph.get(file) ?? []) reachable.add(importer);
    const affected = suites.filter(file => reachable.has(file));
    if (!affected.length && !(lightChange(path) && !graph.has(path))) return all();
    for (const file of affected) selected.add(file);
  }
  if (!selected.size) return suites.includes(smoke) ? result('SMOKE', [smoke]) : all();
  return selected.size === suites.length ? all() : result('SELECTED', suites.filter(file => selected.has(file)));
}

export function completed(files, rows) {
  assert.deepEqual(rows.map(row => row.file).sort(), [...files].sort(), 'missing or unexpected product suite');
  for (const row of rows) assert.ok(row.success && row.passed > 0 && row.skipped === 0, 'incomplete suite: ' + row.file);
}
