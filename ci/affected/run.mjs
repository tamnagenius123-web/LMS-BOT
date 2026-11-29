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
console.log('Running ' + label + ' ' + files.length + '/' + total + ': ' + files.join(', '));
const runner = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=spec',
  '--test-reporter-destination=stderr', '--test-reporter=./ci/affected/report.mjs',
  '--test-reporter-destination=stdout', ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
if (runner.error) throw runner.error;
if (runner.status !== 0) process.exit(runner.status ?? 1);
const rows = runner.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
completed(files, rows);
console.log(label + ' ' + rows.length + '/' + total + ' product suites passed');
