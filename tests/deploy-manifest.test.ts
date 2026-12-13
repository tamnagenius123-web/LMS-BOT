import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEPLOYMENT_SECRET_INVENTORY } from "../packages/providers/src/env-provider.js";
import { ENV_PORTS, type Worker } from "./deploy-manifest-ports.js";

// DEP01: the five Workers' code against their wrangler.toml. Many bindings are
// env-optional, so a missing one does not fail a deploy; the route just answers
// unavailable afterwards. This check makes every env member the code reads
// either a declared binding, a named secret (docs/deploy/secrets.json, names
// only) or a port classified with its reason (tests/deploy-manifest-ports.ts),
// and every declared binding something the code reads.
//
// "Reads" = the members of each Worker's Env types (followed through extends,
// across workers/ and packages/) plus every env.X, env[CONST] and
// `{ X } = env` under the Worker's src. Env members are SCREAMING_CASE.
const ROOT = new URL("../", import.meta.url).pathname;
const WORKERS: readonly Worker[] = ["gateway", "collector", "digest", "media", "study"];
const ENV_ROOTS: Record<Worker, readonly string[]> = {
  gateway: ["GatewayEnv", "StudentCollectionAuthorityEnv", "KernelEnv"],
  collector: ["CollectorEnv"], digest: ["DigestPorts"], media: ["MediaPorts"], study: ["StudyPorts"],
};
const NAME = /^[A-Z][A-Z0-9_]*$/;

const walk = (dir: string): string[] => readdirSync(dir).flatMap(entry => {
  const path = join(dir, entry);
  if (entry === "node_modules" || entry === "dist") return [];
  return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
});
const sources = [...walk(join(ROOT, "workers")), ...walk(join(ROOT, "packages"))].map(path => ({ path, text: readFileSync(path, "utf8") }));

// Interface name -> SCREAMING_CASE members declared at its top level, and what it extends.
const interfaces = new Map<string, { members: string[]; extends: string[] }>();
for (const { text } of sources) {
  const head = /\binterface\s+(\w+)(?:<[^>{]*>)?\s*(?:extends\s+([^{]+))?\{/g;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    let depth = 1, i = head.lastIndex, top = "";
    for (; i < text.length && depth > 0; i++) {
      const c = text[i]!;
      if ("{([".includes(c) || (c === "<")) depth++;
      else if ("})]".includes(c) || (c === ">" && text[i - 1] !== "=")) depth--;
      else if (depth === 1) top += c;
      if (depth === 1 && "})]>".includes(c)) top += " ";
    }
    const members = [...top.matchAll(/(?:^|[;,\n])\s*(?:readonly\s+)?([A-Z][A-Z0-9_]*)\??\s*:/g)].map(x => x[1]!);
    const parents = (m[2] ?? "").split(",").map(s => s.trim().replace(/<.*$/s, "")).filter(Boolean);
    const prior = interfaces.get(m[1]!);
    interfaces.set(m[1]!, { members: [...prior?.members ?? [], ...members], extends: [...prior?.extends ?? [], ...parents] });
  }
}
const typed = (name: string, seen = new Set<string>()): string[] => {
  const found = interfaces.get(name);
  if (seen.has(name) || !found) return [];
  seen.add(name);
  return [...found.members, ...found.extends.flatMap(parent => typed(parent, seen))];
};
const constants = new Map<string, string>();
for (const { text } of sources)
  for (const m of text.matchAll(/export const ([A-Z][A-Z0-9_]*)\s*=\s*"([A-Z][A-Z0-9_]*)"/g)) constants.set(m[1]!, m[2]!);
function readsOf(worker: Worker): Set<string> {
  const reads = new Set(ENV_ROOTS[worker].flatMap(root => typed(root)));
  for (const { path, text } of sources) {
    if (!path.startsWith(join(ROOT, "workers", worker, "src"))) continue;
    for (const m of text.matchAll(/\benv\??\.([A-Z][A-Z0-9_]*)/g)) reads.add(m[1]!);
    for (const m of text.matchAll(/\benv\[([A-Z][A-Z0-9_]*)\]/g)) reads.add(constants.get(m[1]!) ?? `unresolved:${m[1]}`);
    for (const m of text.matchAll(/\{([^{}]*)\}\s*=\s*(?:this\.)?env\b/g))
      for (const k of m[1]!.matchAll(/\b([A-Z][A-Z0-9_]*)\s*(?=[:,]|$)/g)) reads.add(k[1]!);
  }
  return reads;
}

// The wrangler.toml subset these Workers use. Any other table is refused, so a
// new binding kind cannot slip past the check unread.
interface Wrangler {
  name: string; main: string; bindings: Map<string, string>;
  durableObjects: { name: string; className: string }[]; migrations: { tag: string; classes: string[] }[];
  services: { binding: string; service: string; entrypoint?: string }[]; unsupported: string[];
}
export function parseWrangler(text: string): Wrangler {
  const out: Wrangler = { name: "", main: "", bindings: new Map(), durableObjects: [], migrations: [], services: [], unsupported: [] };
  const tables: { table: string; fields: Record<string, string> }[] = [{ table: "", fields: {} }];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(line);
    if (header) { tables.push({ table: header[1]!.trim(), fields: {} }); continue; }
    const field = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(line);
    if (field) tables.at(-1)!.fields[field[1]!] = field[2]!.trim();
  }
  const str = (v: string | undefined) => v?.replace(/^"|"$/g, "") ?? "";
  const list = (v: string | undefined) => [...(v ?? "").matchAll(/"([^"]+)"/g)].map(m => m[1]!);
  for (const { table, fields } of tables) {
    if (table === "") { out.name = str(fields.name); out.main = str(fields.main); }
    else if (table === "vars") for (const key of Object.keys(fields)) out.bindings.set(key, "var");
    else if (table === "durable_objects.bindings") {
      out.durableObjects.push({ name: str(fields.name), className: str(fields.class_name) });
      out.bindings.set(str(fields.name), "durable object");
    } else if (table === "migrations")
      out.migrations.push({ tag: str(fields.tag), classes: [...list(fields.new_sqlite_classes), ...list(fields.new_classes)] });
    else if (table === "services") {
      out.services.push({ binding: str(fields.binding), service: str(fields.service), ...(fields.entrypoint ? { entrypoint: str(fields.entrypoint) } : {}) });
      out.bindings.set(str(fields.binding), "service");
    } else if (table === "r2_buckets") out.bindings.set(str(fields.binding), "r2");
    else if (table === "d1_databases") out.bindings.set(str(fields.binding), "d1");
    else if (table === "kv_namespaces") out.bindings.set(str(fields.binding), "kv");
    else if (table !== "build") out.unsupported.push(table);
  }
  return out;
}
const wrangler = Object.fromEntries(WORKERS.map(w =>
  [w, parseWrangler(readFileSync(join(ROOT, "workers", w, "wrangler.toml"), "utf8"))])) as Record<Worker, Wrangler>;
const secrets = JSON.parse(readFileSync(join(ROOT, "docs/deploy/secrets.json"), "utf8")) as Record<string, unknown>;
const secretsOf = (w: Worker) => (secrets.workers as Record<Worker, { secrets: string[] }>)[w].secrets;

test("docs/deploy/secrets.json names secrets only, per Worker, never as a declared var", () => {
  assert.deepEqual(Object.keys(secrets.workers as object).sort(), [...WORKERS].sort());
  for (const w of WORKERS) {
    const names = secretsOf(w);
    assert.ok(names.every(name => NAME.test(name)), `${w}: secret entries must be bare names`);
    assert.equal(new Set(names).size, names.length);
    for (const name of names) assert.ok(!wrangler[w].bindings.has(name), `${w}: ${name} is a secret and must not be a wrangler var`);
  }
  // The deployment provider keys and the master key the gateway's env provider reads.
  for (const spec of DEPLOYMENT_SECRET_INVENTORY) assert.ok(secretsOf("gateway").includes(spec.envName), spec.envName);
});

for (const w of WORKERS) {
  test(`${w}: every env member the code reads is declared, a named secret, or a classified port`, () => {
    const reads = readsOf(w), ports = ENV_PORTS[w];
    const gaps = [...reads].filter(name => !wrangler[w].bindings.has(name) && !secretsOf(w).includes(name) && !(name in ports)).sort();
    assert.deepEqual(gaps, [], `${w}: read but neither declared in wrangler.toml, nor in docs/deploy/secrets.json, nor classified`);
  });

  test(`${w}: every declared binding, secret and classified port is actually read`, () => {
    const reads = readsOf(w);
    const inventory = w === "gateway" ? DEPLOYMENT_SECRET_INVENTORY.map(spec => spec.envName) : [];
    assert.deepEqual([...wrangler[w].bindings.keys()].filter(name => !reads.has(name)), [], `${w}: declared but unread`);
    assert.deepEqual(secretsOf(w).filter(name => !reads.has(name) && !inventory.includes(name)), [], `${w}: secret never read`);
    assert.deepEqual(Object.keys(ENV_PORTS[w]).filter(name => !reads.has(name)), [], `${w}: stale port classification`);
    for (const [name, port] of Object.entries(ENV_PORTS[w])) {
      assert.ok(!wrangler[w].bindings.has(name) && !secretsOf(w).includes(name), `${w}: ${name} is classified and declared`);
      assert.ok(port.reason.length >= 20, `${w}: ${name} needs a reason`);
    }
  });

  test(`${w}: wrangler.toml uses only checked tables; durable objects are migrated and exported; service entrypoints exist`, () => {
    const config = wrangler[w];
    assert.deepEqual(config.unsupported, []);
    const migrated = new Set(config.migrations.flatMap(m => m.classes));
    assert.equal(new Set(config.migrations.map(m => m.tag)).size, config.migrations.length, "migration tags are unique");
    const entry = readFileSync(join(ROOT, "workers", w, w === "gateway" ? "build.mjs" : config.main), "utf8");
    for (const durable of config.durableObjects) {
      assert.ok(migrated.has(durable.className), `${w}: ${durable.className} has no migration tag`);
      assert.match(entry, new RegExp(`\\bas ${durable.className}\\b|export \\{[^}]*\\b${durable.className}\\b|export class ${durable.className}\\b`));
    }
    for (const service of config.services) {
      const target = WORKERS.find(t => wrangler[t].name === service.service);
      assert.ok(target, `${w}: service ${service.service} is not one of the five Workers`);
      if (!service.entrypoint) continue;
      const exported = readFileSync(join(ROOT, "workers", target, target === "gateway" ? "build.mjs" : wrangler[target].main), "utf8");
      assert.match(exported, new RegExp(`\\b${service.entrypoint}\\b`), `${w}: ${target} does not export ${service.entrypoint}`);
    }
  });
}

test("the reader sees every env access form it claims to", () => {
  assert.ok(readsOf("gateway").has("APP_SESSIONS"));           // `{ APP_SESSIONS, ... } = env`
  assert.ok(readsOf("gateway").has("LMS_BOT_MASTER_KEY"));     // env[DEPLOYMENT_MASTER_KEY_ENV]
  assert.ok(readsOf("digest").has("DOMAIN_DB"));               // WorkerEnvPorts, via DomainWorkerPorts
  assert.ok(![...WORKERS].some(w => [...readsOf(w)].some(name => name.startsWith("unresolved:"))));
  const parsed = parseWrangler('name = "x"\n[[queues.producers]]\nbinding = "Q"\n');
  assert.deepEqual(parsed.unsupported, ["queues.producers"]);
});

test("docs/deploy/REDEPLOY.md names every binding, secret, migration tag, D1 migration and deploy-time or deferred port", () => {
  const runbook = readFileSync(join(ROOT, "docs/deploy/REDEPLOY.md"), "utf8");
  const named = (name: string) => new RegExp(`\`${name}\``).test(runbook);
  const d1 = readdirSync(join(ROOT, "packages/vault/migrations/domain-d1")).filter(f => f.endsWith(".sql")).sort();
  const missing = [
    ...WORKERS.flatMap(w => [...wrangler[w].bindings.keys(), ...secretsOf(w), ...wrangler[w].migrations.map(m => m.tag),
      ...Object.entries(ENV_PORTS[w]).filter(([, port]) => port.kind === "deploy-var" || port.kind === "deferred"
        || port.reason.includes("reported by DEP01")).map(([name]) => name)]),
    ...d1,
  ].filter(name => !named(name));
  assert.deepEqual([...new Set(missing)], []);
  // Registry order: the runbook lists the D1 migrations in file-name order.
  assert.deepEqual(d1.map(f => runbook.indexOf(`\`${f}\``)), [...d1.map(f => runbook.indexOf(`\`${f}\``))].sort((a, b) => a - b));
});
