// Reviewed allowlist for tests/credential-scan.test.ts. Each entry names one
// tracked file and one rule, and says why the credential-shaped text there is
// synthetic. Entries are exact paths, never globs. An entry that no longer
// matches anything fails the scan, so the list cannot silently grow stale.
// Add an entry only after reading the matched line and confirming it is not a
// real credential.
export const CREDENTIAL_RULES = [
  "private-key-block",
  "provider-api-key",
  "authorization-header",
  "cookie-header",
  "jwt",
  "password-assignment",
] as const;

export type CredentialRule = (typeof CREDENTIAL_RULES)[number];

export interface AllowedFinding {
  readonly path: string;
  readonly rule: CredentialRule;
  readonly reason: string;
}

export const CREDENTIAL_SCAN_ALLOWLIST: readonly AllowedFinding[] = [
  { path: "apps/web/scripts/check-onboarding.mjs", rule: "password-assignment", reason: "synthetic password typed into the mocked-gateway onboarding journey" },
  { path: "scripts/live/notebook-answer-openrouter.mjs", rule: "authorization-header", reason: "placeholder value; the agent proxy injects the real key" },
  { path: "tests/authority-runtime.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/be05-scenario-ab.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/collector-request-authority.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/collector-service-boundary.test.ts", rule: "authorization-header", reason: "synthetic bearer value asserting header forwarding or redaction" },
  { path: "tests/credentials.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/demo-readback.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/domain-paid-broker.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/dp04-37-tenant-sweep-gates.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/explicit-feedback.test.ts", rule: "provider-api-key", reason: "synthetic key-shaped string asserting it never reaches output" },
  { path: "tests/gateway-authorities.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/gateway-web-serving.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/google-sign-in.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/learner-episodes.test.ts", rule: "authorization-header", reason: "synthetic bearer value asserting header forwarding or redaction" },
  { path: "tests/learner-episodes.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/lecture-pipeline-wiring.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/legacy-connection-fences.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/login-handoff-chromium.mjs", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/login-handoff-gateway.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/login-handoff-mount.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/period-table.test.ts", rule: "cookie-header", reason: "synthetic LMS session cookie asserting session forwarding" },
  { path: "tests/provider-credentials.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/providers-factory.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/research-sources-gateway.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/session-fetch-learningx.test.ts", rule: "authorization-header", reason: "synthetic bearer value asserting header forwarding or redaction" },
  { path: "tests/session-fetch-learningx.test.ts", rule: "cookie-header", reason: "synthetic LMS session cookie asserting session forwarding" },
  { path: "tests/session-fetch.test.ts", rule: "cookie-header", reason: "synthetic LMS session cookie asserting session forwarding" },
  { path: "tests/sessions.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-browser-acceptance-chromium.mjs", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-collection-authority.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-collection-fixture.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-collection-result.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-connection-chromium.mjs", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-connection-fault-store.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-connection-lifecycle.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-connection-recovery.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-connection-store.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-connection.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-course-notes.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-recording-speech-fixture.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-source-detail-fixture.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/student-source-detail.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/user-feedback.test.ts", rule: "authorization-header", reason: "synthetic bearer value asserting header forwarding or redaction" },
  { path: "tests/user-secret.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/web-option-c-e2e-journey.mjs", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
  { path: "tests/web-student-connect.test.ts", rule: "password-assignment", reason: "synthetic LMS login material in a test fixture" },
];
