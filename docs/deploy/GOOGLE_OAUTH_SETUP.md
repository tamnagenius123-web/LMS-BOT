# Google OAuth setup for GW06 (owner checklist)

Status: preparation document. Nothing here has been created or deployed by an agent. Every step below is an **owner step** unless it says "agent PR".
Decision: owner decision of 2026-12-13 (GW06 goes to live Google OAuth; recorded in PR #915).

The gateway already has the code paths: `GET /api/student/workspace/connect`, `GET /api/student/workspace/oauth/callback`, `POST /api/student/workspace/disconnect` and `GET /api/student/workspace-proof`. Until a client is configured, every one of them answers "unavailable", and the 설정 panel says so. Disconnect is the exception: it always revokes locally.

## 1. Google Cloud project

1. In the Google Cloud console, create a project (or pick an existing one you own), for example `lms-bot`.
2. Under **APIs & Services → Library**, enable:
   - Google Drive API
   - Gmail API
   - Google Calendar API

## 2. OAuth consent screen

1. **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding / Audience / Data access).
2. User type: **External**.
3. Publishing status: **Testing**.
4. Test users: add **your own Google account**, the one you will sign in with for the acceptance run. Only listed test users can complete consent.
5. Scopes (Data access): add exactly these four.

   | Scope | Used for |
   | --- | --- |
   | `https://www.googleapis.com/auth/drive.file` | upload a recording to a folder you pick; only files this app creates |
   | `https://www.googleapis.com/auth/gmail.readonly` | read the one thread you select |
   | `https://www.googleapis.com/auth/gmail.compose` | create a professor-email **draft** (never sent by the app) |
   | `https://www.googleapis.com/auth/calendar.events` | create the course event on your calendar |

   `gmail.readonly` and `gmail.compose` are **restricted** scopes. Testing mode with listed test users is how they can be used before Google verification. A public launch would need Google's verification and security assessment; that is out of scope here. In Testing mode, Google expires refresh tokens after 7 days, so a reconnect after a week is expected.

## 3. OAuth client

1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Application type: **Web application**. Name: for example `lms-bot-gateway`.
3. Authorized redirect URI, exactly:

   ```
   https://lms-bot-gateway.tamnagenius123.workers.dev/api/student/workspace/oauth/callback
   ```

   The gateway serves the app on that same origin, so the `__Host-` session cookie (SameSite=Lax) comes back with Google's redirect.
4. Leave **Authorized JavaScript origins** empty. The browser never talks to Google's token endpoint; the gateway does.
5. Copy the **client ID**. Download or copy the **client secret** to your own password manager only.

## 4. Hand-off

| Value | Where it goes | Who |
| --- | --- | --- |
| Client ID (not secret) | `workers/gateway/wrangler.toml` `[vars] GOOGLE_OAUTH_CLIENT_ID = "…"` by PR. Post the ID in the owner channel, or open that one-line PR yourself | agent PR after you share the ID |
| Client secret | `npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET --name lms-bot-gateway`, run by you, pasting the value at the prompt | **owner only** |

The secret never goes into the repository, a PR, an issue, a chat message or a log. Agents never see it. The gateway reads it only inside the owner's secret authority (`workers/gateway/src/durable/workspace-authority.ts`).

## 5. Deploy

Deploy the gateway the usual owner way, once the hand-off PR is merged and the secret is set. Agents do not deploy.

## 6. Live acceptance script

Sign in to the app with your own account first. Then do these steps in order and note the result of each.

1. **설정 → Google Workspace → 연결**. Google's consent screen lists the four scopes. Grant all of them. You return to the app at `#settings/workspace-connected`, and the panel shows each operation as 미확인 (connected, nothing run yet). It must not show 검증된 결과 yet.
2. **Drive upload**: pick a folder and upload one recording. The file appears in that Drive folder, and the panel shows Drive 업로드 as 검증된 결과.
3. **Pick a thread**: choose one professor email thread. Only that thread is read, and the panel shows Gmail 스레드 읽기 as 검증된 결과.
4. **Professor draft**: create the draft. It appears in Gmail **Drafts** and is **not sent**. The panel shows 교수님 메일 초안 생성 as 검증된 결과.
5. **Calendar event**: create the event. Open Google Calendar **on your phone** and confirm the event is visible there. This check is yours; no test can claim it. The panel shows Calendar 일정 생성 as 검증된 결과.
6. **Revoke**: **설정 → Google Workspace → 연결 해제**. Every operation in the panel shows 권한 철회됨. At https://myaccount.google.com/permissions, the app no longer has access.

Steps 2–5 run through the proof-operation routes. Each one records a real receipt, citing the Google id, only after Google returned that id:
- `POST /api/student/workspace/proof/drive-upload` (a stored recording revision and a folder id)
- `POST /api/student/workspace/proof/gmail-read` (one thread id)
- `POST /api/student/workspace/proof/professor-draft` (must cite a message read in step 3)
- `POST /api/student/workspace/proof/calendar-event` (the key of an event from your collected calendar)

Their buttons arrive with the phase-2 mount of the 설정 panel. Until then, only steps 1 and 6 have a button.

## 7. What to report back

For each step: pass or fail, and what the panel showed. For step 5, whether the event was visible on the phone. Never include the secret, a token, a screenshot of the secret, or the authorization code from the address bar.
