import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const official = "https://lms-bot-gateway.tamnagenius123.workers.dev";
const steps = [
  ["authenticate", "학교 계정 인증", "지정된 테스트 계정으로 로그인하고 학교 인증 결과를 확인하세요."],
  ["first_collection", "첫 수집", "학생 화면에서 수집을 시작하고 완료 결과를 확인하세요."],
  ["timetable", "내 시간표", "수집이 끝난 뒤 내 시간표에 본인의 과목이 표시되는지 확인하세요."],
  ["notice_body", "공지 원문", "과목의 수집된 공지에서 제목을 열고 본문 끝까지 확인하세요."],
  ["note_save", "강의 노트 저장", "해당 과목에 테스트 문구로 강의 노트를 작성하고 저장하세요."],
  ["note_reopen", "새로고침 후 재열기", "학생 화면을 새로고침하고 과목 목록에서 저장한 노트를 열어 내용이 같은지 확인하세요."],
];
const help = `Usage: node scripts/run-student-browser-acceptance.mjs --version <Worker UUID>
  [--gateway <approved origin>] [--dashboard <new local .html file>] [--no-open]

The default gateway is the production origin in issue #764. For a local canary,
use an HTTP(S) loopback origin. The command opens only the local dashboard.
The operator opens the student page and records each observation manually.
Export the results before closing the dashboard; there is no autosave.`;

function approvedOrigin(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("Invalid gateway origin."); }
  if (url.username || url.password || url.pathname !== "/" || url.href !== url.origin + "/")
    throw new Error("Use a gateway origin without credentials, a path, a query or a fragment.");
  if (url.origin === official) return url.origin;
  if (["http:", "https:"].includes(url.protocol) && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) return url.origin;
  throw new Error("Choose the production gateway in #764 or a loopback canary.");
}

// This function runs only in the local dashboard. It has no handle to the student's tab.
function runDashboard() {
  const controls = Array.from(document.querySelectorAll("select"));
  const times = controls.map(() => null);
  const summary = document.querySelector('[role="status"]');
  function refresh() {
    const current = controls.findIndex(control => control.value !== "passed");
    controls.forEach((control, i) => { control.disabled = current >= 0 && i > current; });
    if (current < 0) { summary.textContent = "모든 단계를 통과했습니다."; return; }
    const control = controls[current];
    const label = control.labels[0].textContent;
    const status = { pending: "확인 대기", failed: "실패", stopped: "중지" }[control.value];
    summary.textContent = label + " · " + status;
  }
  controls.forEach((control, index) => control.addEventListener("change", () => {
    times[index] = control.value === "pending" ? null : new Date().toISOString();
    for (let i = index + 1; i < controls.length; i++) {
      controls[i].value = "pending";
      times[i] = null;
    }
    refresh();
  }));
  document.getElementById("export").addEventListener("click", () => {
    const report = { deploymentVersion: document.getElementById("version").textContent,
      stages: controls.map((control, i) => ({ stage: control.id.slice(6), status: control.value, time: times[i] })) };
    const blob = new Blob([JSON.stringify(report, null, 2) + "\n"], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = document.documentElement.dataset.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  refresh();
}

function dashboard(gateway, version) {
  const prod = gateway === official;
  const script = "(" + runDashboard.toString().replace(/\r\n?/g, "\n") + ")()";
  const hash = createHash("sha256").update(script).digest("base64");
  const rows = steps.map(([id, label, instruction], i) => `<li><label for="stage-${id}">${label}</label>
    <p>${instruction}</p><select id="stage-${id}" autocomplete="off" ${i ? "disabled" : ""}>
    <option value="pending">대기</option><option value="passed">통과</option>
    <option value="failed">실패</option><option value="stopped">중지</option></select></li>`).join("\n");
  return `<!doctype html>
<html lang="ko" data-filename="student-browser-acceptance${prod ? "" : "-canary"}.json"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${prod ? "운영" : "로컬 카나리"} 학생 화면 인수 확인</title>
<style>body{font:1rem/1.55 system-ui,sans-serif;color:#182e38;background:#f6f8f7;margin:0}main{max-width:42rem;margin:auto;padding:1.5rem}h1{font-size:1.65rem}ol{padding-left:1.7rem}li{padding:.75rem .25rem;border-bottom:1px solid #cbd6d4}li p{margin:.2rem 0 .55rem}label{font-weight:650}select,button,a{font:inherit}select,button{padding:.4rem .8rem}code{overflow-wrap:anywhere}a{color:#175e66}</style>
</head><body><main><h1>${prod ? "운영" : "로컬 카나리"} 학생 화면 인수 확인</h1>
<p>Worker 버전 <code id="version">${version}</code></p>
<p><a href="${gateway}/" rel="noopener noreferrer" referrerpolicy="no-referrer" target="_blank">학생 화면 열기</a></p>
<p>학생 화면에서 직접 확인한 결과를 순서대로 선택하세요. 오류를 확인하면 실패, 확인을 진행할 수 없으면 중지를 선택하세요.</p>
<ol>${rows}</ol><p role="status" aria-live="polite"></p>
<p>중간 결과도 저장할 수 있습니다. 이 페이지를 닫기 전에 JSON 파일을 저장하세요.</p>
<button type="button" id="export">결과 저장</button></main><script>${script}</script></body></html>`;
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: { version: { type: "string" }, gateway: { type: "string", default: official },
      dashboard: { type: "string" }, "no-open": { type: "boolean" }, help: { type: "boolean", short: "h" } } }));
  } catch { throw new Error("Invalid options. See --help."); }
  if (values.help) { console.log(help); return; }
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(values.version ?? ""))
    throw new Error("--version requires the deployed Worker UUID.");
  const gateway = approvedOrigin(values.gateway);
  const path = values.dashboard ? resolve(values.dashboard) : join(await mkdtemp(join(tmpdir(), "lms-acceptance-")), "dashboard.html");
  if (extname(path).toLowerCase() !== ".html" || /^[/\\]{2}/.test(path))
    throw new Error("--dashboard must be a local .html file.");
  try { await writeFile(path, dashboard(gateway, values.version), { flag: "wx", mode: 0o600 }); }
  catch { throw new Error("Could not create the dashboard. Choose a new local .html file in an existing directory."); }
  console.log("Local dashboard:", path);
  if (values["no-open"]) return;
  if (process.platform === "win32") {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command",
      "Start-Process -FilePath $env:LMS_ACCEPTANCE_DASHBOARD -ErrorAction Stop"],
    { env: { ...process.env, LMS_ACCEPTANCE_DASHBOARD: path }, windowsHide: true });
  } else {
    execFileSync(process.platform === "darwin" ? "open" : "xdg-open", [path]);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
