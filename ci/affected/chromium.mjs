// DP04.40: which Chromium scripts a diff runs inside the `ci` check. Pure over the manifest
// (ci/affected/chromium-manifest.json) and the changed paths; ci/affected/chromium-run.mjs runs the result.
//   files === null       a push to main: every enforced script
//   an `always` path     the selector, the manifest or the pinned browser changed: every enforced script
//   otherwise            each enforced script whose own file or one of its `paths` matches a changed path
// Excluded scripts (red on main, each with its owning card) are never selected.
import { posix } from 'node:path';

/** Glob match on repository paths: `**` spans directories, `*` stays inside one segment, anything else is literal. */
export function matches(glob, path) {
  let pattern = '';
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith('**', i)) { pattern += '.*'; i++; }
    else if (glob[i] === '*') pattern += '[^/]*';
    else pattern += glob[i].replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + pattern + '$').test(path);
}

/** An entry's globs with `@group` references expanded from the manifest's groups. */
export function expand(manifest, paths) {
  return paths.flatMap(path => {
    if (!path.startsWith('@')) return [path];
    const group = manifest.groups?.[path.slice(1)];
    if (!group) throw new Error('unknown path group ' + path);
    return group;
  });
}

export function selectChromium(manifest, files) {
  const all = manifest.enforced.map(entry => entry.file);
  if (files == null) return { label: 'ALL', scripts: all };
  if (files.some(file => manifest.always.some(glob => matches(glob, file)))) return { label: 'ALL', scripts: all };
  const scripts = manifest.enforced.filter(entry => files.some(file => file === entry.file
    || expand(manifest, entry.paths).some(glob => matches(glob, file)))).map(entry => entry.file);
  return { label: scripts.length === 0 ? 'NONE' : scripts.length === all.length ? 'ALL' : 'SELECTED', scripts };
}

/** Repository files a script imports or reads by a literal relative path (import, dynamic import, new URL). */
export function relativeImports(file, source) {
  const dir = posix.dirname(file), found = new Set();
  for (const m of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|new URL\(\s*)(["'])(\.{1,2}\/[^"']+)\1/g)) {
    const path = posix.normalize(posix.join(dir, m[2]));
    if (!path.startsWith('..') && path !== file) found.add(path);
  }
  return [...found].sort();
}
