import assert from "node:assert/strict";
import test from "node:test";
import { mountScheduleFeedback } from "../apps/web/src/schedule-feedback.js";

test("only manual schedule refresh is counted and two accounts keep independent offline withdrawals", async t => {
  class Control extends EventTarget { checked = false; hidden = false; disabled = false; textContent = ""; }
  const page = new EventTarget(), toggle = new Control(), retry = new Control(), message = new Control();
  const panel = { hidden: true, innerHTML: "", querySelector: (q: string) => ({input:toggle,button:retry,p:message})[q] };
  const markers = new Map<string,string>();
  for (const [key, value] of Object.entries({ window: page, localStorage: {
    getItem: (k: string) => markers.get(k) ?? null, setItem: (k: string,v: string) => markers.set(k,v),
    removeItem: (k: string) => markers.delete(k),
  } })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(() => saved ? Object.defineProperty(globalThis,key,saved) : Reflect.deleteProperty(globalThis,key));
  }
  const handles = [crypto.randomUUID(),crypto.randomUUID()];
  let person = 0, offline = false, exposureCount = 0;
  const summaries: unknown[] = [];
  t.mock.method(globalThis,"fetch",async (_url: string, init: RequestInit) => {
    const data = JSON.parse(String(init.body));
    if (data.kind === "preference" && !data.enabled && offline) return Response.json(null,{status:503});
    if (data.kind === "exposure") {
      exposureCount++;
      return Response.json({surface:"schedule",id:crypto.randomUUID()});
    }
    if (data.kind === "summary") { summaries.push(data); return Response.json({result:"stored"}); }
    return Response.json({generation:0, enabled:data.enabled ?? true, binding:handles[person], canCollect:true});
  });
  const flush = () => new Promise<void>(resolve => setImmediate(resolve));
  const ui = mountScheduleFeedback(panel as unknown as HTMLElement);
  await flush();
  assert.equal(toggle.checked,true);
  assert.equal(exposureCount,0);
  await ui.refresh();
  assert.equal(exposureCount,0);
  ui.manualRefresh(); ui.manualRefresh();
  await flush();
  page.dispatchEvent(new Event("pagehide"));
  await flush();
  assert.equal(exposureCount,1);
  assert.equal(summaries.length,1);
  assert.deepEqual((summaries[0] as {summary:{counts:unknown}}).summary.counts,[{control:"refresh",signal:"activate",count:2}]);
  await ui.refresh();
  offline = true;
  for (person of [0,1]) {
    await ui.refresh();
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change"));
    await flush();
    assert.equal(retry.hidden,false);
  }
  assert.equal(markers.size,2);
  for (person of [0,1]) {
    await ui.refresh();
    assert.equal(toggle.checked,false);
    ui.manualRefresh();
  }
  assert.equal(exposureCount,1);
  offline=false;
  retry.dispatchEvent(new Event("click"));
  await flush();
  assert.equal(markers.size,1);
  person=0; await ui.refresh();
  assert.equal(retry.hidden,false);
});
