// SEC01: credential shapes never reach tracked files, and Worker source never logs.
// Every pattern and planted sample here is assembled at runtime from fragments, so
// this file does not match its own rules. A failure reports path, line and rule
// name only; the matched text is never printed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  CREDENTIAL_RULES,
  CREDENTIAL_SCAN_ALLOWLIST,
  type AllowedFinding,
  type CredentialRule,
} from "./credential-scan-allowlist.js";

interface Finding {
  readonly path: string;
  readonly line: number;
  readonly rule: string;
}

const dashes = "-".repeat(5);
const CREDENTIAL_PATTERNS: Readonly<Record<CredentialRule, RegExp>> = {
  "private-key-block": new RegExp(dashes + "BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY" + dashes),
  "provider-api-key": new RegExp("\\b(?:" + [
    "sk-(?:ant|or|proj)-[A-Za-z0-9_-]{16,}",
    "sk-[A-Za-z0-9]{32,}",
    "AI" + "za[0-9A-Za-z_-]{35}",
    "gh[pousr]_[A-Za-z0-9]{36,}",
    "github" + "_pat_[A-Za-z0-9_]{40,}",
    "xox[abprs]-[A-Za-z0-9-]{10,}",
    "AK" + "IA[0-9A-Z]{16}",
    "glpat-[A-Za-z0-9_-]{20}",
  ].join("|") + ")"),
  "authorization-header": new RegExp(
    "authorization[\"']?\\s*[:=,]\\s*[\"'`]?(?:bearer|basic|token)\\s+[A-Za-z0-9._~+/-]{12,}", "i"),
  "cookie-header": new RegExp(
    "\\b(?:set-)?cookie[\"']?\\s*[:=,]\\s*[\"'`]?[A-Za-z0-9_.-]+=[A-Za-z0-9%._~+/-]{12,}", "i"),
  "jwt": new RegExp("\\bey" + "J[A-Za-z0-9_-]{8,}\\.ey" + "J[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}"),
  "password-assignment": new RegExp(
    "\\b(?:pass" + "word|passwd|pwd)[\"']?\\s*[:=]\\s*[\"'`][^\"'`\\s$]{6,}[\"'`]", "i"),
};

const WORKER_PATTERNS: Readonly<Record<string, RegExp>> = {
  "worker-console": /\bconsole\b/,
  "worker-log-call": /\.(?:log|warn|error|debug|info|trace)\s*\(/,
  "worker-request-headers-dump": new RegExp(
    "(?:\\b(?:request|req)\\.headers\\.(?:entries|forEach|keys|values)\\s*\\(" +
    "|\\.\\.\\.\\s*(?:request|req)\\.headers\\b" +
    "|Object\\.fromEntries\\(\\s*(?:request|req)\\.headers" +
    "|JSON\\.stringify\\(\\s*(?:request|req)(?:\\.headers)?\\s*\\))"),
  "worker-request-body-dump": /\b(?:request|req)\.(?:text|json|formData|arrayBuffer)\(\)\s*\)\s*\)/,
};

function listFiles(root: string): string[] {
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out.split("\0").filter(Boolean).sort();
}

function scanLines(path: string, text: string, patterns: Readonly<Record<string, RegExp>>): Finding[] {
  const findings: Finding[] = [];
  text.split("\n").forEach((line, index) => {
    for (const [rule, pattern] of Object.entries(patterns)) {
      if (pattern.test(line)) findings.push({ path, line: index + 1, rule });
    }
  });
  return findings;
}

function scanCredentials(root: string, files: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  for (const path of files) {
    let bytes: Buffer;
    try { bytes = readFileSync(join(root, path)); } catch { continue; } // deleted in the working tree
    if (bytes.includes(0)) continue; // binary
    findings.push(...scanLines(path, bytes.toString("utf8"), CREDENTIAL_PATTERNS));
  }
  return findings;
}

function scanWorkers(root: string, files: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  for (const path of files) {
    if (!/^workers\/[^/]+\/src\/.+\.[cm]?[jt]s$/.test(path)) continue;
    findings.push(...scanLines(path, readFileSync(join(root, path), "utf8"), WORKER_PATTERNS));
  }
  return findings;
}

function partition(findings: readonly Finding[], allowlist: readonly AllowedFinding[]) {
  const allowed = (f: Finding) => allowlist.some((a) => a.path === f.path && a.rule === f.rule);
  const unexpected = findings.filter((f) => !allowed(f));
  const stale = allowlist.filter((a) => !findings.some((f) => f.path === a.path && f.rule === a.rule));
  return { unexpected, stale };
}

const report = (findings: readonly Finding[]) =>
  findings.map((f) => `${f.path}:${f.line} ${f.rule}`).join("\n");

// Synthetic samples, one per rule, assembled so no literal here matches.
const PLANTED: Readonly<Record<CredentialRule, string>> = {
  "private-key-block": dashes + "BEGIN RSA PRIVATE" + " KEY" + dashes,
  "provider-api-key": "const k = \"sk-" + "ant-" + "PLANTED".repeat(4) + "\";",
  "authorization-header": "Authori" + "zation: Bearer " + "planted0".repeat(3),
  "cookie-header": "Coo" + "kie: sid=" + "planted0".repeat(3),
  "jwt": ["ey" + "JhbGciOiJub25lIn0", "ey" + "JzdWIiOiJwbGFudGVkIn0", "cGxhbnRlZHNpZw"].join("."),
  "password-assignment": "pass" + "word = \"" + "planted-value" + "\"",
};

function plantedRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "sec01-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("every credential rule fires on a planted synthetic sample and reports no matched text", () => {
  const files = Object.fromEntries(CREDENTIAL_RULES.map((rule) => [`fixture/${rule}.txt`, `ok\n${PLANTED[rule]}\n`]));
  const root = plantedRepo(files);
  try {
    const findings = scanCredentials(root, listFiles(root));
    assert.deepEqual(findings.map((f) => `${f.path}:${f.line} ${f.rule}`).sort(),
      CREDENTIAL_RULES.map((rule) => `fixture/${rule}.txt:2 ${rule}`).sort());
    const printed = report(findings);
    for (const sample of Object.values(PLANTED)) assert.ok(!printed.includes(sample.slice(-12)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("templated, redacted and short values are not credential findings", () => {
  const benign = [
    "headers: { authori" + "zation: `Bearer ${token}` }",
    "Authori" + "zation: [redacted]",
    "pass" + "word: input.value",
    "pass" + "word: \"\"",
    "set-coo" + "kie: name=${value}",
  ].join("\n");
  assert.deepEqual(scanLines("x.ts", benign, CREDENTIAL_PATTERNS), []);
});

test("an allowlist entry covers only its own path and rule, and unused entries are stale", () => {
  const findings: Finding[] = [{ path: "a.ts", line: 3, rule: "jwt" }, { path: "b.ts", line: 1, rule: "jwt" }];
  const { unexpected, stale } = partition(findings, [
    { path: "a.ts", rule: "jwt", reason: "synthetic" },
    { path: "a.ts", rule: "cookie-header", reason: "synthetic" },
  ]);
  assert.deepEqual(unexpected, [{ path: "b.ts", line: 1, rule: "jwt" }]);
  assert.deepEqual(stale.map((a) => a.rule), ["cookie-header"]);
});

test("the Worker guard flags console, log calls and request header or body dumps", () => {
  const source = [
    "export default { async fetch(request) {",
    "  con" + "sole.info(\"x\");",
    "  const c = globalThis.con" + "sole;",
    "  logger.lo" + "g(\"x\");",
    "  const h = Object.fromEntries(request.hea" + "ders);",
    "  await store.put(JSON.stringify(await request.te" + "xt()));",
    "  return new Response(null, { headers: { ...extra } });",
    "} };",
  ].join("\n");
  const root = plantedRepo({ "workers/demo/src/index.ts": source, "workers/demo/test.ts": "con" + "sole.info(1)" });
  try {
    assert.deepEqual(report(scanWorkers(root, listFiles(root))).split("\n"), [
      "workers/demo/src/index.ts:2 worker-console",
      "workers/demo/src/index.ts:2 worker-log-call",
      "workers/demo/src/index.ts:3 worker-console",
      "workers/demo/src/index.ts:4 worker-log-call",
      "workers/demo/src/index.ts:5 worker-request-headers-dump",
      "workers/demo/src/index.ts:6 worker-request-body-dump",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const repoFiles = listFiles(repoRoot);

test("tracked files carry no credential shape outside the reviewed allowlist", () => {
  assert.ok(repoFiles.length > 100, "tracked file enumeration is incomplete");
  for (const entry of CREDENTIAL_SCAN_ALLOWLIST) {
    assert.ok(entry.reason.trim().length > 0 && !/[*?]/.test(entry.path), `allowlist entry needs a reason and an exact path: ${entry.path}`);
  }
  const { unexpected, stale } = partition(scanCredentials(repoRoot, repoFiles), CREDENTIAL_SCAN_ALLOWLIST);
  assert.equal(unexpected.length, 0, "credential-shaped text (path:line rule):\n" + report(unexpected));
  assert.equal(stale.length, 0, "stale allowlist entries:\n" + stale.map((a) => `${a.path} ${a.rule}`).join("\n"));
});

test("Worker source has no console call and no request header or body logging", () => {
  assert.ok(repoFiles.some((path) => path.startsWith("workers/gateway/src/")), "Worker source enumeration is incomplete");
  const findings = scanWorkers(repoRoot, repoFiles);
  assert.equal(findings.length, 0, "Worker logging (path:line rule):\n" + report(findings));
});
