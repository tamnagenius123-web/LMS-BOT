# B02.5 — per-user Node runtime image (DESIGN §2: Node execution container).
# Build from the repo root:  docker build -f packages/runtime/Dockerfile .
# Base pin VERIFIED against registry-1.docker.io on 2026-11-29 (the exact-version
# tag and the rolling 24-bookworm-slim tag resolve to the same digest):
#   node:24.22.3-bookworm-slim -> sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
# Re-verify with: docker buildx imagetools inspect node:24.22.3-bookworm-slim
# The image build itself is UNVERIFIED in the authoring environment (no Docker
# daemon there); the dispatcher/stage behavior is proven natively instead.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

# Fixed tool bundle for the dispatcher: ffmpeg/ffprobe, curl, a Chromium-class
# browser, and yt-dlp (standalone binary; pin its release at deployment time).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl chromium ca-certificates \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
 && chmod a+rx /usr/local/bin/yt-dlp \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
RUN corepack enable && pnpm install --frozen-lockfile

# The container serves exactly one tenant for its lifetime and never switches;
# it runs as the image's non-root node user.
USER node
ENTRYPOINT ["node", "--import", "tsx", "packages/runtime/src/main.ts"]
