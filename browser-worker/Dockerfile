FROM node:24-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production

RUN corepack enable && useradd --create-home --shell /bin/bash pwuser

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/package.json
COPY packages/security/package.json packages/security/package.json
COPY browser-worker/package.json browser-worker/package.json

RUN pnpm install --frozen-lockfile --filter @watchweft/browser-worker... \
  && pnpm --filter @watchweft/browser-worker exec playwright-core install --with-deps chromium

COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY packages/security ./packages/security
COPY browser-worker ./browser-worker

RUN pnpm --filter @watchweft/core build \
  && pnpm --filter @watchweft/security build \
  && pnpm --filter @watchweft/browser-worker build \
  && chown -R pwuser:pwuser /app

USER pwuser

EXPOSE 4020
CMD ["node", "browser-worker/dist/server.js"]
