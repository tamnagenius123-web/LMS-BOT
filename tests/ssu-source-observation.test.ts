import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

// BA11: the sanitized SSU source register and the HTML skeletons it points at.
// The register's selectors must resolve against the skeletons, and no file may
// carry a value that looks like a student number, course ID, token or cookie value.
const dir = new URL("./fixtures/ssu-observed/", import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, dir), "utf8");

interface SelectorEntry { css: string; fixture: string; text?: string }
interface CookieEntry { [key: string]: unknown }
interface Register {
  selectors: Record<string, SelectorEntry>;
  cookies: CookieEntry[];
  probes: Record<string, { observed: boolean; state?: string }>;
  unobserved: string[];
}
const register = JSON.parse(read("source-register.json")) as Register;
const files = readdirSync(dir).filter(name => /\.(json|html)$/.test(name));

const attrSel = /\[([\w-]+)(?:([$^*]?=)"([^"]*)")?\]/g;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function missingTokens(css: string, html: string): string[] {
  const classes = new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap(m => (m[1] ?? "").split(/\s+/)));
  const ids = new Set([...html.matchAll(/\sid="([^"]*)"/g)].map(m => m[1]));
  const missing: string[] = [];
  for (const [, name = "", op, value = ""] of css.matchAll(attrSel)) {
    const want = !op ? new RegExp(`\\s${escape(name)}=`)
      : op === "$=" ? new RegExp(`\\s${escape(name)}="[^"]*${escape(value)}"`)
      : new RegExp(`\\s${escape(name)}="${escape(value)}"`);
    if (!want.test(html)) missing.push(`[${name}${op ?? ""}${value}]`);
  }
  const bare = css.replace(attrSel, " ");
  for (const [, id = ""] of bare.matchAll(/#([A-Za-z_][\w-]*)/g)) if (!ids.has(id)) missing.push(`#${id}`);
  for (const [, cls = ""] of bare.matchAll(/\.([A-Za-z_][\w-]*)/g)) if (!classes.has(cls)) missing.push(`.${cls}`);
  return missing;
}

test("every register selector resolves against the skeleton it names", () => {
  assert.ok(Object.keys(register.selectors).length >= 20);
  for (const [key, entry] of Object.entries(register.selectors)) {
    assert.ok(files.includes(entry.fixture), `${key}: fixture ${entry.fixture} is missing`);
    assert.deepEqual(missingTokens(entry.css, read(entry.fixture)), [], `${key}: ${entry.css}`);
  }
});

test("the attended marker is the literal '출석' text inside the .attendance span", () => {
  const marker = register.selectors["attendance.attendedMarker"];
  assert.equal(marker?.text, "출석");
  const html = read("attendance-status-cells.html");
  assert.match(html, /<span class="xnlaltas-table-column-attendance_status-inner attendance">(?:<i[^>]*><\/i>)?출석<\/span>/);
  assert.match(html, /<td class="xnlaltas-table-column-attendance_status"><\/td>/, "an empty status cell stays a distinct form");
});

test("no file carries an identifier, token or cookie value", () => {
  for (const name of files) {
    const text = read(name);
    assert.doesNotMatch(text, /\d{6,}/, `${name}: digit run that could be a student number, course code or ID`);
    for (const m of text.matchAll(/\/courses\/([^/"\s]+)/g)) assert.match(m[1] ?? "", /^(<|&lt;)canvas_id/, `${name}: course path`);
    for (const m of text.matchAll(/(?:sIdno|user_login|sToken|result|verifier|sap-ext-sid)=((?:&lt;|&gt;|[^&"\s])*)/g)) {
      assert.match(m[1] ?? "", /^(<|&lt;)/, `${name}: query value ${m[0]}`);
    }
  }
  const allowed = new Set(["host", "name", "path", "secure", "httpOnly", "sameSite", "lifetime", "setBy"]);
  for (const cookie of register.cookies) {
    assert.deepEqual(Object.keys(cookie).filter(key => !allowed.has(key)), [], `cookie ${String(cookie.name)}`);
    assert.equal(typeof cookie.secure, "boolean");
    assert.equal(typeof cookie.httpOnly, "boolean");
  }
});

test("unobserved fields stay blank instead of guessed", () => {
  assert.equal(register.probes["smartid.wrongPassword"]?.observed, false);
  assert.equal(register.probes["smartid.wrongPassword"]?.state, "____");
  assert.ok(register.unobserved.includes("smartID wrong-password state"));
});
