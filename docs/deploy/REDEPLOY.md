# Redeploy runbook (DEP01)

This is the owner runbook for redeploying the five Workers and the student web app from current `main`. It replaces the binding inventory in `DEPLOY_PREP.md`, which dates from the health-only deploy of 2026-11-29. That file remains the record of earlier deploys.

Agents do not deploy. Every step below is run by the owner.

`tests/deploy-manifest.test.ts` keeps this page honest. CI fails if a Worker reads an env member that is not declared, not a named secret and not classified, or if a declared binding goes unread. A second test fails if this page stops naming any declared binding, secret, migration tag, D1 migration or deploy-time value. When the test changes, update this page in the same PR.

## Where things are defined

| What | Source of truth |
|---|---|
| Bindings | `workers/<worker>/wrangler.toml` |
| Secret names (names only) | `docs/deploy/secrets.json` |
| Env members that are not bindings, each with its reason | `tests/deploy-manifest-ports.ts` |
| D1 migrations | `packages/vault/migrations/domain-d1/`, applied in file-name order. The directory order is the registry. |

## Per-Worker inventory

### lms-bot-gateway (`workers/gateway`; also serves the student web app)

- **Durable objects:** `USER_RUNTIME` → `UserRuntimeDO`, `USER_KNOWLEDGE` → `UserKnowledgeDO`, `USER_IDENTITY` → `UserIdentityDO`, `USER_SECRET` → `UserSecretDO`.
- **Durable-object migration tags, in order:** `v1` (UserRuntimeDO), `v2` (UserKnowledgeDO), `be01-identity-secret-v1` (UserIdentityDO and UserSecretDO). `wrangler deploy` applies them. They cannot be rolled back.
- **R2:** `VAULT` → bucket `lms-bot-vault`.
- **Services:**
  - `COLLECTOR` → lms-bot-collector `CollectorServiceEntrypoint`
  - `MEDIA` → lms-bot-media `MediaServiceEntrypoint`
  - `DIGEST` → lms-bot-digest `DigestServiceEntrypoint`
  - `STUDY` → lms-bot-study `StudyServiceEntrypoint`
- **Vars:** `GOOGLE_OAUTH_CLIENT_ID`.
- **Secrets:**
  - `LMS_BOT_MASTER_KEY`: if it is lost, the deployment connections must be registered again.
  - `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `SSU_API_KEY`.
  - `GOOGLE_OAUTH_CLIENT_SECRET`: see `GOOGLE_OAUTH_SETUP.md`.
- **Exported by the build but not bound:** `PythonKernelDO` (`PYTHON_KERNEL`). It needs a container and a durable-object binding, which require an owner decision. No unit claims that deploy yet.
- **Unavailable after this deploy, by design:**
  - `LMS_VERIFY`: school-login verification. Connect answers the blocked refusal; the browser login lane owns this.
  - `COURSE_RETRIEVAL` and `RESEARCH_SOURCES`: no production composition has landed.
  - `LECTURE_MEDIA_HOST`: LV05.

### lms-bot-collector (`workers/collector`; `workers_dev = false`, reached only through the gateway)

- **R2:** `VAULT` → `lms-bot-vault`.
- **Services:** `STUDENT_COLLECTION_AUTHORITY` → lms-bot-gateway `StudentCollectionAuthorityEntrypoint`.
- **Vars:** `ACTIVE_TERM`.
- **Deploy-time value:** `RELEASE`, set to the deployed commit.
- **Secrets:** none.
- **Unavailable after this deploy, by design:**
  - `SCHOOL_AUTH_STATE` (BA13), so student collection answers that the school connection is not ready.
  - `COLLECTION_REQUEST_LIMIT`: only read once BA13 binds a source. From then on it is a required daily read limit that the owner sets.

### lms-bot-digest (`workers/digest`)

- **R2:** `VAULT` → `lms-bot-vault`.
- **D1:** `DOMAIN_DB` → `lms-bot-domain` (migrations dir `packages/vault/migrations/domain-d1`).
- **Services:** `DOMAIN_MODEL` → lms-bot-gateway `DomainModelEntrypoint`.
- **Vars:** `MODEL_PROFILE_REVISION`, `NOTICE_POLICY_REVISION`.
- **Deploy-time value:** `RELEASE`.
- **Secrets:** none.

### lms-bot-media (`workers/media`)

- **R2:** `VAULT` → `lms-bot-vault`.
- **D1:** `DOMAIN_DB` → `lms-bot-domain`.
- **Services:** `DOMAIN_SPEECH` → lms-bot-gateway `DomainSpeechEntrypoint`.
- **Deploy-time values:** `RELEASE`, `MEDIA_PART_BYTES`, `MEDIA_REQUEST_BODY_LIMIT_BYTES`.
  - The request-body limit is your account's Worker limit. Read it from the account; never assume it (LV03).
  - The part size must be below that limit.
  - Until both are set, `/parts/*` answers `parts_unavailable`.
- **Secrets:** none.
- **Unavailable after this deploy, by design:** `WORKDIR`, `DOWNLOAD`, `DOWNLOAD_PROBE`, `AUDIO_COMMANDS`, `AUDIO_PROBE` and `FRAME_COMMANDS` are runtime host ports owned by LV05. Without them the download, audio and frame actions are not registered.

### lms-bot-study (`workers/study`)

- **R2:** `VAULT` → `lms-bot-vault`.
- **D1:** `DOMAIN_DB` → `lms-bot-domain`.
- **Services:** `DOMAIN_MODEL` → lms-bot-gateway `DomainModelEntrypoint`.
- **Vars:** `MODEL_PROFILE_REVISION`.
- **Deploy-time value:** `RELEASE`.
- **Secrets:** none.

## D1 migrations (registry order)

1. `0001_domain_storage.sql`

## Deploy order

The service bindings form a cycle:
- The gateway binds the four domain Workers.
- The collector binds the gateway's `StudentCollectionAuthorityEntrypoint`.
- Digest and study bind `DomainModelEntrypoint`.
- Media binds `DomainSpeechEntrypoint`.

All five Workers already exist, so any order deploys. A call across a binding only fails closed until both sides are current.

Follow the release order in DESIGN §10 (as in `DEPLOY_PREP.md` §5): storage first, then the domain Workers, then the gateway, which carries the web app.

1. D1 migrations (expand-only).
2. lms-bot-collector, lms-bot-digest, lms-bot-media, lms-bot-study (any order among the four).
3. lms-bot-gateway. Its durable-object migrations and the bundled web app go out here.

## Before you deploy: bundle check (DEP02)

`node scripts/deploy/bundle-check.mjs` bundles each Worker the way `wrangler deploy` will, using the pinned `wrangler` devDependency (4.169.0, so `npx wrangler` in the steps below is that version). It makes no Cloudflare call, needs no account, and reads no secret.

For each Worker it does three things:

1. It runs `wrangler deploy --dry-run --outdir <tmp>`, which runs the gateway's `[build]` command too. A bundling error fails that Worker and names each module esbuild could not resolve.
2. It checks the bundle's gzip size against 3 MiB, the Free-plan script limit and the stricter of the two published limits. The Paid plan allows 10 MiB.
3. It starts the dry-run output itself under the pinned workerd (`wrangler dev <bundle> --no-bundle --local`), with the declared bindings simulated locally, and requires `GET /health` to answer `200 {"worker": <name>, "status": "ok"}`.

CI runs the same check on every PR, right after the gateway build.

Measured on branch `claude/dep02-bundle-check` over main `ff4750c4` (whole check 16 s):

| Worker | Bundle (raw) | Bundle (gzip) | Limit (gzip) | Dry-run time | workerd `/health` |
|---|---|---|---|---|---|
| lms-bot-collector | 902.10 KiB | 151.79 KiB | 3072 KiB | 1.3 s | 200 |
| lms-bot-digest | 920.81 KiB | 155.77 KiB | 3072 KiB | 1.3 s | 200 |
| lms-bot-gateway (with the web app) | 3603.28 KiB | 1573.06 KiB | 3072 KiB | 2.6 s | 200 |
| lms-bot-media | 904.36 KiB | 151.24 KiB | 3072 KiB | 1.2 s | 200 |
| lms-bot-study | 898.31 KiB | 151.70 KiB | 3072 KiB | 1.1 s | 200 |

The gateway carries the student web app and uses about half of the Free-plan limit.

## Owner steps

Run these from a clean checkout of the `main` commit you are deploying. Below, `<sha>` stands for `git rev-parse --short HEAD`.

1. **Check the commit.**

   ```
   pnpm install --frozen-lockfile && pnpm typecheck
   node --import tsx --test tests/deploy-manifest.test.ts
   node scripts/deploy/bundle-check.mjs
   ```

   The last command is the bundle check described in [Before you deploy](#before-you-deploy-bundle-check-dep02). It must end with `5/5 Workers bundle and answer /health; 0 failed`.

2. **Storage.**
   - `npx wrangler r2 bucket list` must show `lms-bot-vault`.
   - From `workers/digest`, run `npx wrangler d1 migrations list lms-bot-domain --remote`, then `npx wrangler d1 migrations apply lms-bot-domain --remote`.

3. **Secrets (names only; you type the values at the prompt).**
   - `npx wrangler secret list --name lms-bot-gateway` must list every gateway name above.
   - For any missing name, run `npx wrangler secret put <NAME> --name lms-bot-gateway`.
   - No other Worker has secrets.

4. **Domain Workers.** Run each command from its Worker directory:

   ```
   npx wrangler deploy --var RELEASE:<sha>                          # collector, digest, study
   npx wrangler deploy --var RELEASE:<sha> \
     --var MEDIA_PART_BYTES:<part size> --var MEDIA_REQUEST_BODY_LIMIT_BYTES:<account limit>   # media
   ```

   If you have not decided the media values, deploy media with `RELEASE` only. `/parts/*` then stays `parts_unavailable`.

5. **Gateway and web app.** From `workers/gateway`, run `npx wrangler deploy`. The `[build]` command `node build.mjs` builds `apps/web` and bundles it.

6. **Readback.**
   - Run `node scripts/live/post-deploy-readback.mjs <gateway origin>`. It sends GET requests only and uses no credentials.
   - Run `npx wrangler deployments list --name <worker>` for each Worker.
   - Record the version ids and the readback table in the deploy record.

7. **Rollback, if the readback fails.**
   - Run `npx wrangler rollback --name <worker>`.
   - Durable-object migrations and D1 migrations are not reversed by a code rollback. They are expand-only.
