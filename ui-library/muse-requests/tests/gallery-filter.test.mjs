#!/usr/bin/env node
// Exercise muse-requests assignment filters without a browser.
import fs from 'node:fs';

function makeItems(statusList) {
  return statusList.map((status) => ({
    dataset: { status },
    hidden: false,
  }));
}

function applyFilter(mode, items) {
  let n = 0;
  for (const item of items) {
    const ok = mode === 'all' || item.dataset.status.split(' ').includes(mode);
    item.hidden = !ok;
    if (ok) n += 1;
  }
  return n;
}

const items = makeItems(['pending overdue', 'pending', 'submitted']);
const counts = {
  all: applyFilter('all', items),
  pending: applyFilter('pending', items),
  overdue: applyFilter('overdue', items),
};
if (counts.all !== 3) throw new Error('all');
if (counts.pending !== 2) throw new Error('pending ' + counts.pending);
if (counts.overdue !== 1) throw new Error('overdue');
if (items[2].hidden !== true) throw new Error('submitted should hide on overdue');
console.log(JSON.stringify({ ok: true, counts }));
