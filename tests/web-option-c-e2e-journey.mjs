// E2E journey steps added to DP04.6's option C journey (tests/web-option-c-e2e-chromium.mjs), same session and harness.
// The owner's flow beyond DP04.6: the TF02 result rating on a study draft, course notes, and the steps that stop at a
// UI gap or an owner block, recorded as `target`s that name their issue. docs/acceptance/E2E-journey.md is the table.
import assert from "node:assert/strict";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.ts";

/** The study draft's build run, as the study builder records it, so the student can rate the result (TF02). */
export function recordStudyRun(fixture, owner, runId) {
  const runtime = fixture.env.USER_RUNTIME.get(fixture.env.USER_RUNTIME.idFromName("gateway"));
  new TaskTelemetry(runtime.sql).record(taskRunTenant(owner), { attemptId: runId, taskType: "study-page", outcome: "success",
    failureCause: null, route: "ssu-baze", model: "synthetic", settledUSD: 0.02, durationMs: 1500, day: "2099-01-04" });
  return runtime;
}

/** TF02: rate the study draft before it is confirmed. One rate POST with reasons and purpose; no draft text, no cookie. */
export async function rateStudyDraft({ s, page, must, reply, snap, owner, runtime, title, runId }) {
  const card = page.getByRole("region", { name: `${title} 결과 평가` });
  await must("study rating (TF02): 아쉬워요 with reasons and a purpose sends one rating for this run", async () => {
    await card.getByRole("button", { name: "아쉬워요" }).click();
    const picker = card.getByRole("group", { name: "어떤 점이 아쉬웠나요?" });
    await picker.getByLabel("부정확해요").check();
    await picker.getByLabel("길이가 안 맞아요").check();
    await card.getByLabel("이 결과로 하려던 일").selectOption("exam-study");
    const [r] = await Promise.all([reply(page, "/api/student/feedback", x => x.request().postDataJSON()?.kind === "rate"),
      card.getByRole("button", { name: "보내기" }).click()]);
    assert.equal(r.status(), 200);
    const sent = r.request().postDataJSON();
    assert.deepEqual(Object.keys(sent).sort(), ["kind", "submission"]);
    assert.equal(sent.submission.runId, runId);
    assert.equal(sent.submission.rating, "down");
    assert.deepEqual(sent.submission.reasons, ["inaccurate", "length"]);
    assert.doesNotMatch(JSON.stringify(sent), /합성 복습할 내용|lms-session/, "no draft text or cookie in the rating");
    await card.getByText("보냈어요. 고마워요!").waitFor();
    const stored = await runtime.studentFeedback(owner, { kind: "list" });
    assert.equal(JSON.stringify(stored).includes(runId), true, "the runtime stored the rating for this run");
  });
  await snap(page, "rating");
}

/** 설정: today's usage, course notes, and the settings-side steps that have no live UI yet. */
export async function settingsSteps({ s, page, must, target, reply, snap, courseId, providers, google }) {
  await must("settings: 오늘 사용량 reads from the gateway and never invents a figure (meter, 유료 호출 없음, 한도 정보 없음, or 모름)", async () => {
    assert.ok(s.count("GET /api/student/usage") >= 1, "the usage route was read");
    const block = page.locator(".use").filter({ visible: true }).first();
    await block.waitFor();
    const text = await block.innerText();
    if (await page.getByRole("meter", { name: "오늘 사용량" }).count()) return;
    assert.match(text, /모름|확인 중|한도 정보 없음|유료 호출 없음/, text);
  });
  const region = page.getByRole("region", { name: "강의 노트", exact: true });
  const noteTitle = "합성 노트: 1주차 정리", noteBody = "합성 노트 본문입니다. 자료구조 1주차에서 배운 내용을 적었어요.";
  await must("course notes: a new note is saved through the gateway and reads back exactly", async () => {
    await region.scrollIntoViewIfNeeded();
    await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "list"),
      region.getByRole("combobox", { name: /^과목/ }).selectOption(courseId)]);
    await region.getByRole("button", { name: "새 노트" }).click();
    await region.getByLabel("노트 제목").fill(noteTitle);
    await region.getByLabel("노트 본문").fill(noteBody);
    const [created] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "create"),
      region.getByRole("button", { name: "노트 저장" }).click()]);
    assert.equal(created.status(), 200);
    const note = (await created.json()).note;
    assert.equal(note.body, noteBody);
    await region.getByRole("status").filter({ hasText: "노트를 저장했어요." }).waitFor();
    const [read] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "read"),
      region.getByRole("button", { name: noteTitle }).click()]);
    const again = (await read.json()).note;
    assert.deepEqual([again.noteId, again.revisionId, again.body], [note.noteId, note.revisionId, noteBody]);
  });
  await snap(page, "course-notes");
  const ai = page.locator(".set-ai"), KEY = "synthetic-baze-key-0000";
  await must("settings (#951): the student's own AI key is checked at the gateway (credits read only) and never stays in the page", async () => {
    const field = ai.getByLabel("게이트웨이 API 키");
    await field.scrollIntoViewIfNeeded();
    assert.equal(await field.getAttribute("type"), "password");
    await field.fill(KEY);
    const [r] = await Promise.all([reply(page, "/api/student/ai-key", x => x.request().method() === "POST"), ai.getByRole("button", { name: "확인하고 연결" }).click()]);
    assert.equal(r.status(), 200);
    await ai.getByText("연결됨").first().waitFor();
    assert.ok(providers.baze.length >= 1 && providers.baze.every(c => c.authorization === "Bearer " + KEY), "only the BAZE credits read, with the typed key");
    assert.equal((await page.content()).includes(KEY), false, "the key never stays in the page");
    await Promise.all([reply(page, "/api/student/ai-key/disconnect"), ai.getByRole("button", { name: "연결 끊기" }).click()]);
    await ai.getByLabel("게이트웨이 API 키").waitFor();
  });
  await snap(page, "ai-key");
  // GW06.2 (#1007, #1053, #1066): the Workspace pane. Google itself is faked at its HTTP boundary (token, revoke) and the
  // consent page answers with a redirect back to the gateway callback; the gateway routes and the secret DO are real.
  const ws = page.locator("section.set-ws");
  await must("settings: the Google Workspace pane reads its status through the gateway, before connecting", async () => {
    // The pane read its status at app start, before this run configured the (synthetic) OAuth client: read it again.
    await Promise.all([reply(page, "/api/student/workspace-proof"), page.reload()]);
    await ws.waitFor();
    assert.ok(s.count("GET /api/student/workspace-proof") >= 1, "the panel read /api/student/workspace-proof");
    assert.match(await ws.innerText(), /연결 안 됨/);
  });
  await must("settings: Google connect runs the OAuth round trip through the gateway, and disconnect revokes", async () => {
    await Promise.all([page.waitForURL(/#settings\/workspace-/, { timeout: 15_000 }), ws.getByRole("link", { name: "Google 계정 연결" }).click()]);
    assert.ok(google.callback >= 300 && google.callback < 400, "the gateway callback exchanged the code and sent the student back: " + google.callback);
    assert.ok(google.consent >= 1 && google.token === 1, "consent and one token exchange");
    await page.locator("section.set-ws").getByText("연결됨").first().waitFor();
    await Promise.all([reply(page, "/api/student/workspace/disconnect"), page.locator("section.set-ws").getByRole("button", { name: "Google 연결 해제" }).click()]);
    assert.equal(google.revoke, 1, "Google's revoke endpoint was called once");
    await page.locator("section.set-ws").getByText(/연결 안 됨|권한 철회됨/).first().waitFor();
  });
  await snap(page, "workspace");
  await target("owner: live Google run after redeploy", "settings: a Drive/Gmail/Calendar proof records a receipt from the real Google account", async () => {
    assert.fail("the live Google run is an owner step after redeploy (ROUND4_DELTA §6)");
  });
}

/** In 원문 보기 after the first draft: the refinement (PD01, #1003) has a route but no button. */
export async function refineTarget({ target, dialog }) {
  await target("#1037", "assignment draft: a refinement can be requested beside the first draft (never submitted)", async () => {
    const section = dialog.getByRole("region", { name: "과제 초안" });
    assert.ok(await section.getByRole("button", { name: /다듬|개선|보완/ }).count() > 0, "no refine control in 과제 초안");
  });
}

/** The recording → textbook mapping waits on the owner decision about student-uploaded materials. */
export async function textbookTarget({ target, page }) {
  await target("#832", "recording: a lecture transcript maps 1:1 to its textbook pages (F4)", async () => {
    assert.match(await page.locator("body").innerText(), /교재 (쪽|페이지)/, "no transcript ↔ textbook mapping is shown");
  });
}

// ---------- recording (slice 2) ----------
import { ConnectionService } from "../packages/providers/src/connection-service.ts";
import { MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND, OPENROUTER_TRANSCRIPTIONS_URL } from "../packages/providers/src/openrouter-speech.ts";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.ts";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.ts";
import { registerDomainPaidPolicy } from "../workers/gateway/src/durable/domain-paid-funding.ts";
import { domainSpeechAudio } from "../workers/gateway/src/durable/domain-speech-audio.ts";

/**
 * The speech boundary on the student's own secret DO: their (synthetic) OpenRouter key on the lecture-stt route, a paid
 * speech grant, and an in-process provider. Only the provider HTTP is fake; the DO, meter and gateway routes are real.
 * The grant uses the server clock (the browser clock is pinned to 2099 and does not reach the server).
 */
export function armSpeech(fixture, owner, secret, providers) {
  const sql = secret.sql, connectionId = "synthetic-openrouter", ref = { ...owner, connectionId };
  const keys = new ProviderCredentialVault(sql, masterKeyFromEnv({ LMS_BOT_MASTER_KEY: Buffer.alloc(32, 7).toString("base64") }, "LMS_BOT_MASTER_KEY", "v1"));
  const routes = new ConnectionService(sql, { credentials: keys, checks: { async check() { return null; } } });
  keys.store(ref, { kind: "openrouter-api-key", apiKey: "synthetic-only" });
  routes.registerConnection({ ...ref, credentialKind: "api-key", provider: "openrouter", secretRef: connectionId, credentialVersion: 1,
    status: "active", routeRevision: 0, pricingRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, capabilityObservations: {} });
  assert.equal(routes.switchRoute(owner.tenantId, owner.userId, "lecture-stt", connectionId).status, "switched");
  secret.domainPorts = { sessionCurrent: async () => true, audio: domainSpeechAudio(fixture.objects) };
  const now = Date.now();
  registerDomainPaidPolicy(sql, owner.tenantId, { capUSD: 0.5, startsAtMs: now - 1000, endsAtMs: now + 600_000,
    actions: ["media-transcribe.transcribe"], speech: { subBudgetUSD: 0.2, connectionId, credentialVersion: 1, routeRevision: 1,
      priceRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, model: MAI_TRANSCRIBE_PROFILE.model, upperUSDPerSecond: MAI_TRANSCRIBE_UPPER_USD_PER_SECOND } });
  return providers.speech;
}

/** A 31-second 8 kHz mono PCM WAV of silence: two rolling windows (30 s + 3 s). */
export function syntheticWav(seconds = 31) {
  const wav = Buffer.alloc(44 + seconds * 16000);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

/** 설정 → 녹음 및 전사: upload with consent, transcribe with cost consent, the stitched text, then U40 attribution. */
export async function recordingSteps({ page, must, reply, snap, calls, courseId, courseTitle, meetingDate }) {
  const panel = page.locator('[aria-label="녹음 및 전사"]');
  let pin;
  await must("recording: a WAV upload with consent persists, and transcription runs only after cost consent", async () => {
    await panel.waitFor({ state: "attached" });
    const closed = panel.locator("xpath=ancestor::details[not(@open)]/summary");
    while (await closed.count()) await closed.first().click();
    await panel.getByRole("button", { name: "녹음 파일 열기" }).click();
    await panel.getByLabel("PCM WAV 파일").and(panel.locator("input:visible:enabled"))
      .setInputFiles({ name: "synthetic.wav", mimeType: "audio/wav", buffer: syntheticWav() });
    const [up] = await Promise.all([reply(page, "/api/student/recordings"),
      panel.getByRole("button", { name: "녹음 파일 업로드에 동의", exact: true }).click()]);
    assert.equal(up.status(), 200);
    pin = await up.json();
    assert.equal(pin.totalSeconds, 31);
    assert.equal(calls.length, 0, "no provider call before the cost consent");
    const [tr] = await Promise.all([reply(page, "/api/student/recordings/transcribe"),
      panel.getByRole("button", { name: "전사 비용 사용에 동의하고 시작", exact: true }).click()]);
    assert.equal(tr.status(), 200);
    const result = await tr.json();
    assert.deepEqual(result.fragments.map(f => f.recording), [pin.recording, pin.recording]);
    assert.equal(result.transcript?.status, "complete", "the final stitch (#972) accompanies the fragments");
    await panel.getByText("전사가 완료됐습니다.").waitFor();
    assert.equal(await panel.locator("[data-recording-transcript]").textContent(), "합성 전사 1\n합성 전사 2");
    assert.deepEqual(calls.map(c => [c.format, c.byteSize]), [["wav", 44 + 30 * 16000], ["wav", 44 + 3 * 16000]]);
  });
  await snap(page, "recording-transcript");
  await must("recording (U40): the upload is attributed to its timetable meeting; a non-meeting date is refused", async () => {
    const group = panel.getByRole("group", { name: "과목·수업 지정" });
    await group.getByLabel("과목").selectOption(courseId);
    const next = new Date(Date.parse(meetingDate) + 86_400_000).toISOString().slice(0, 10);
    await group.getByLabel("수업 날짜").fill(next);
    await group.getByRole("button", { name: "이 수업으로 지정" }).click();
    await group.getByText("그 날짜에는 이 과목 수업이 없어요.").waitFor();
    await group.getByLabel("수업 날짜").fill(meetingDate);
    await group.getByRole("button", { name: "이 수업으로 지정" }).click();
    await group.getByText(new RegExp(`${courseTitle} ${meetingDate} \\(월\\) .*수업으로 지정했어요`)).waitFor();
  });
  await snap(page, "recording-attribution");
}

/** Live microphone (Chromium's fake device): both consents, record about 3 s, stop; one segment uploads and transcribes. */
export async function liveRecordingStep({ page, must, reply, snap, calls }) {
  const panel = page.locator("[data-live-recording]");
  await must("live recording: consented capture uploads one segment, transcribes it and releases the microphone", async () => {
    const before = calls.length;
    await panel.getByRole("button", { name: "마이크 녹음 준비", exact: true }).click();
    await panel.locator("[data-live-status]", { hasText: "동의할 항목을 고른 뒤" }).waitFor();
    await panel.getByRole("checkbox", { name: "녹음 구간을 내 계정에 저장" }).check();
    await panel.getByRole("checkbox", { name: /구간마다 전사/ }).check();
    await panel.getByRole("button", { name: /^(녹음 시작|새로 녹음)$/ }).click();
    await panel.locator("[data-live-status]", { hasText: "녹음 중이에요." }).waitFor();
    await page.waitForTimeout(3000);
    const [up] = await Promise.all([reply(page, "/api/student/recordings"), panel.getByRole("button", { name: "녹음 마치기", exact: true }).click()]);
    assert.equal(up.status(), 200);
    const seconds = (await up.json()).totalSeconds;
    assert.ok(seconds > 1 && seconds < 8, "segment length " + seconds);
    await panel.locator("[data-live-status]", { hasText: "녹음을 마쳤어요. 마이크를 껐어요." }).waitFor();
    await panel.locator("[data-live-transcript] li", { hasText: /합성 전사/ }).waitFor({ timeout: 15_000 });
    assert.equal(calls.length, before + 1);
  });
  await snap(page, "live-recording");
}

// ---------- lecture ↔ written notice comparison (slice 2) ----------
import { collectionNamespace } from "../packages/vault/src/collection-store.ts";
import { lecturePublisher, seedLectureChain } from "./student-lectures-fixture.ts";

/** A lecture video the school lists in a later round; its spoken date matches the written notice's 1월 7일. */
export const LECTURE_VIDEO = { itemId: "video-1", kind: "video", title: "합성 자료구조 1주차 강의", body: "합성 강의 영상", modifiedAt: "2099-01-03T00:00:00Z" };
const SPOKEN = "2099년 1월 7일 실습은 합성 실습실에서 합니다.";

/** 다시 수집 lists the video; its transcript chain is seeded (synthetic media); 과목 compares it with the written notice. */
export async function lectureComparisonStep({ s, page, must, target, reply, snap, go, accountPanel, owner, courseId, courseTitle }) {
  await must("lecture comparison: a later round's lecture is compared through the gateway and the result is shown honestly", async () => {
    s.state.video = true;
    const [r] = await Promise.all([reply(page, "/api/student/collect"), accountPanel(page).getByRole("button", { name: "다시 수집", exact: true }).click()]);
    assert.equal((await r.json()).collection.result.status, "collected");
    const raw = await s.fixture.vault.readHead(owner.tenantId, `${await collectionNamespace(owner)}/raw/synthetic-source-101/${LECTURE_VIDEO.itemId}`);
    assert.ok(raw, "the collected video is a stored original");
    const chain = await seedLectureChain({ vault: s.fixture.vault, owner, publish: lecturePublisher(s.fixture.vault, owner, courseId, "2099-01-04T00:00:00Z"),
      now: "2099-01-04T00:00:00Z" }, courseId, LECTURE_VIDEO.itemId, raw, { text: SPOKEN });
    assert.ok(chain.transcript);
    await go(page, "courses");
    const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
    await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ label: courseTitle });
    await Promise.all([reply(page, "/api/student/lectures"), panel.getByRole("button", { name: "강의 조회", exact: true }).click()]);
    const [cmp] = await Promise.all([reply(page, "/api/student/lecture-notice-comparison"),
      panel.getByRole("button", { name: "서면 공지와 날짜 비교", exact: true }).click()]);
    assert.equal(cmp.status(), 200);
    assert.equal((await cmp.json()).status, "compared");
    // The written notice also says 이번 주 (an unresolved date), so the comparison stays pending and says so: never a guessed match.
    await panel.getByText(/날짜 비교 대기/).first().waitFor();
  });
  await snap(page, "lecture-comparison");
  await target("#1060", "lecture comparison: the spoken 2099년 1월 7일 is matched to the written notice's same date", async () => {
    assert.ok(await page.getByRole("region", { name: "저장된 강의 자료", exact: true }).getByText("서면 공지에 같은 날짜 있음").count() > 0,
      "an unresolved 이번 주 elsewhere in the notice keeps the comparison pending");
  });
}

// ---------- provider and Google boundaries (slice 3) ----------
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.ts";
import { WorkspaceAuthority } from "../workers/gateway/src/durable/workspace-authority.ts";
import { WORKSPACE_SCOPE_URIS, WORKSPACE_SCOPES } from "../packages/contracts/src/workspace-connection.ts";

/** One in-process provider HTTP on the student's secret DO: BAZE credits (AI key check) and OpenRouter speech. */
export function armProviders(secret) {
  const calls = { baze: [], speech: [] };
  secret.proposalTransport = async (url, init) => {
    if (String(url) === BAZE_CREDITS_URL) {
      calls.baze.push({ authorization: new Headers(init?.headers).get("authorization") });
      return Response.json({ total: { remaining: 3840, quota: 5000 }, monthly_allocated: { renewal_date: "2099-02-01" } });
    }
    assert.equal(String(url), OPENROUTER_TRANSCRIPTIONS_URL);
    const { input_audio } = JSON.parse(String(init?.body));
    calls.speech.push({ format: input_audio.format, byteSize: Buffer.from(input_audio.data, "base64").length });
    return Response.json({ id: "synthetic-" + calls.speech.length, text: "합성 전사 " + calls.speech.length,
      words: [{ word: "합성", start: 0, end: 0.1 }], usage: { cost: 0.000001 } });
  };
  return calls;
}

/** A synthetic Google OAuth client for the gateway and a fake Google token/revoke endpoint behind the secret DO. */
export async function armGoogle(fixture, secret, context, origin, appFetch) {
  const counts = { consent: 0, token: 0, revoke: 0 }, env = { GOOGLE_OAUTH_CLIENT_ID: "synthetic-client.apps.googleusercontent.com",
    GOOGLE_OAUTH_CLIENT_SECRET: "synthetic-client-secret" };
  Object.assign(fixture.env, env);
  secret.workspace = new WorkspaceAuthority(secret.sql, { ...secret.vaultEnv, ...env }, (t, u) => secret.authorize(t, u), async (url, init) => {
    if (url.endsWith("/revoke")) { counts.revoke++; return new Response(null, { status: 200 }); }
    if (url.startsWith("https://oauth2.googleapis.com/token")) { counts.token++;
      return Response.json({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 3600,
        scope: WORKSPACE_SCOPES.map(scope => WORKSPACE_SCOPE_URIS[scope]).join(" ") }); }
    throw new Error("unexpected Google call " + url);
  }, fixture.objects);
  // The consent screen. The gateway's real connect answer names Google's consent URL (state + PKCE); the student approves
  // at once and the gateway's real callback runs with that state and the student's cookie. Playwright does not route a
  // redirect it fulfilled, so the browser gets a page that navigates to where the callback sent it (a routed request).
  await context.route(origin + "/api/student/workspace/connect", async route => {
    const headers = await route.request().allHeaders();
    const real = await appFetch(new Request(route.request().url(), { headers }));
    const consent = new URL(real.headers.get("location") ?? "");
    assert.equal(consent.origin, "https://accounts.google.com", "the gateway sends the student to Google's consent screen");
    counts.consent++;
    const back = await appFetch(new Request(`${origin}/api/student/workspace/oauth/callback?state=${consent.searchParams.get("state")}&code=synthetic-code`, { headers }));
    counts.callback = back.status;
    const next = new URL(back.headers.get("location") ?? "/", origin).href;
    return route.fulfill({ status: 200, contentType: "text/html;charset=utf-8", body: `<!doctype html><script>location.replace(${JSON.stringify(next)})</script>` });
  });
  return counts;
}
