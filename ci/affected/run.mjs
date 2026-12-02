import { spawnSync } from 'node:child_process';
import { changesSince, choose, completed, enumerate } from './selector.mjs';

const args = process.argv.slice(2);
const suites = enumerate();
let selection;
if (args.length === 1 && args[0] === '--all') {
  selection = { label: 'ALL', files: suites, total: suites.length };
} else if (args.length === 2 && args[0] === '--base' && args[1]) {
  selection = choose(suites, changesSince(args[1]));
} else {
  throw new Error('usage: pnpm test:affected --base <revision> | --all');
}

const { label, files, total } = selection;
console.log('Running ' + label + ' ' + files.length + '/' + total + ' product suites');
const runner = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=spec',
  '--test-reporter-destination=stderr', '--test-reporter=./ci/affected/report.mjs',
  '--test-reporter-destination=stdout', ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
try {
  if (runner.error) throw runner.error;
  if (runner.status !== 0) throw new Error('Product test process failed');
  const rows = runner.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  completed(files, rows);
  console.log(label + ' ' + rows.length + '/' + total + ' product suites passed; ' +
    rows.reduce((sum, row) => sum + row.passed, 0) + ' tests passed, 0 skipped');
} catch (error) {
  process.stderr.write(runner.stderr ?? '');
  console.error(error);
  process.exitCode = runner.status || 1;
}
