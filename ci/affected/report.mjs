import { relative } from 'node:path';

export default async function* summaries(events) {
  for await (const { type, data } of events) {
    if (type === 'test:summary' && data.file) {
      const file = relative(process.cwd(), data.file).replaceAll('\\', '/');
      yield JSON.stringify({ file, success: data.success, passed: data.counts.passed, skipped: data.counts.skipped }) + '\n';
    }
  }
}
