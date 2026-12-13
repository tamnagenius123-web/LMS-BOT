# B02.5 — per-user Node runtime image (DESIGN §2: Node execution container).
# Build from the repo root:  docker build -f packages/runtime/Dockerfile .
# Base pin VERIFIED against registry-1.docker.io on 2026-11-29 (the exact-version
# tag and the rolling 24-bookworm-slim tag resolve to the same digest):
#   node:24.22.3-bookworm-slim -> sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
# Re-verify with: docker buildx imagetools inspect node:24.22.3-bookworm-slim
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

# The upstream Unix yt-dlp asset uses Python. Its digest is from SHA2-256SUMS
# in the immutable https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23 release.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl chromium ca-certificates python3 \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp -o /usr/local/bin/yt-dlp \
 && echo 'e8665ed64d6b9172773e812f891fb707a0cb1ee8d9ef4fc1acb00cabee4c5256  /usr/local/bin/yt-dlp' | sha256sum -c - \
 && chmod a+rx /usr/local/bin/yt-dlp \
 && test "$(yt-dlp --ignore-config --version)" = 2026.11.23 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/core/package.json packages/core/
COPY packages/runtime/package.json packages/runtime/
COPY packages/vault/package.json packages/vault/
RUN corepack enable && pnpm install --frozen-lockfile

COPY packages/contracts/src/artifacts.ts packages/contracts/src/browser.ts packages/contracts/src/plugin.ts \
     packages/contracts/src/provider-connection.ts packages/contracts/src/runtime.ts packages/contracts/src/
COPY packages/core/src/action-gateway.ts packages/core/src/collection.ts packages/core/src/plugin-registry.ts packages/core/src/
COPY packages/core/src/retrieval/korean-terms.ts packages/core/src/retrieval/
# BA04.2 serving loop (lifecycle.ts, server.ts) and BA05 driver (browser-driver.ts). The pinned agent-browser
# native binary comes from the lockfile install above (@agent-browser/cli-linux-x64-gnu); its launcher's install
# script is disabled in pnpm-workspace.yaml. The driver is given the Debian chromium installed above (LMS_CHROMIUM_BIN) as its executable.
COPY packages/runtime/src/browser.ts packages/runtime/src/browser-driver.ts packages/runtime/src/dispatcher.ts \
     packages/runtime/src/embedding-tokenizers.ts packages/runtime/src/korean-analysis.ts packages/runtime/src/lifecycle.ts \
     packages/runtime/src/main.ts packages/runtime/src/pinned-embedding-tokenizer.ts packages/runtime/src/server.ts \
     packages/runtime/src/stages.ts packages/runtime/src/tokenizer-request.ts packages/runtime/src/
COPY packages/runtime/assets/qwen3-embedding-8b/LICENSE packages/runtime/assets/qwen3-embedding-8b/tokenizer.json.gz \
     packages/runtime/assets/qwen3-embedding-8b/tokenizer_config.json.gz packages/runtime/assets/qwen3-embedding-8b/
COPY packages/vault/src/memory-object-store.ts packages/vault/src/node-sqlite.ts packages/vault/src/sql-audit.ts \
     packages/vault/src/vault-store.ts packages/vault/src/

# LV04 media host (media-host.ts): the F3 host-side media stores it composes and their runtime imports.
COPY packages/contracts/src/model.ts packages/contracts/src/
COPY packages/core/src/failure-diagnostic.ts packages/core/src/
COPY packages/runtime/src/media-host.ts packages/runtime/src/part-upload.ts packages/runtime/src/
COPY packages/vault/src/object-parts.ts packages/vault/src/publish-revision.ts packages/vault/src/
COPY workers/media/src/capture-frames.ts workers/media/src/download.ts workers/media/src/extract-audio.ts \
     workers/media/src/media-bytes.ts workers/media/src/

# The container serves exactly one tenant for its lifetime and never switches;
# it runs as the image's non-root node user.
ENV LMS_CHROMIUM_BIN=/usr/bin/chromium RUNTIME_PORT=8080
EXPOSE 8080
USER node
ENTRYPOINT ["node", "--import", "tsx", "packages/runtime/src/main.ts"]
