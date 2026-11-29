#!/usr/bin/env node
// Rebuild dots' filter logic. No browser, no extra packages.
function makeDom() {
  const els = {};
  function el(id, attrs = {}, hidden = false, text = '') {
    const o = {
      id,
      hidden,
      textContent: text,
      attrs: { ...attrs },
      getAttribute(k) { return o.attrs[k]; },
      setAttribute(k, v) { o.attrs[k] = String(v); },
    };
    els[id] = o;
    return o;
  }
  el('all', { 'aria-pressed': 'true' });
  el('pending', { 'aria-pressed': 'false' });
  el('submitted', {}, false);
  el('filter-status', {}, false, '과제 2건');
  return {
    document: {
      getElementById(id) {
        if (!els[id]) throw new Error('missing ' + id);
        return els[id];
      },
    },
  };
}

function run(domWindow) {
  const { document } = domWindow;
  const all = document.getElementById('all');
  const pending = document.getElementById('pending');
  const submitted = document.getElementById('submitted');
  const status = document.getElementById('filter-status');
  function filter(onlyPending) {
    all.setAttribute('aria-pressed', String(!onlyPending));
    pending.setAttribute('aria-pressed', String(onlyPending));
    submitted.hidden = onlyPending;
    status.textContent = onlyPending ? '미제출 과제 1건' : '과제 2건';
  }
  const results = [];
  function snap(name) {
    results.push({
      name,
      allPressed: all.getAttribute('aria-pressed'),
      pendingPressed: pending.getAttribute('aria-pressed'),
      submittedHidden: Boolean(submitted.hidden),
      status: status.textContent,
    });
  }
  snap('initial');
  filter(true); snap('pending');
  filter(false); snap('all-after-pending');
  filter(true); snap('pending-again');
  filter(false); snap('all-again');
  return results;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const results = run(makeDom());
assert(results[0].allPressed === 'true' && results[0].submittedHidden === false && results[0].status === '과제 2건', 'initial');
assert(results[1].pendingPressed === 'true' && results[1].submittedHidden === true && results[1].status === '미제출 과제 1건', 'pending');
assert(results[2].allPressed === 'true' && results[2].submittedHidden === false && results[2].status === '과제 2건', 'all-after-pending');
assert(results[3].pendingPressed === 'true' && results[3].submittedHidden === true, 'pending-again');
assert(results[4].allPressed === 'true' && results[4].submittedHidden === false, 'all-again');
console.log(JSON.stringify({ ok: true, cases: results.length, results }, null, 2));
