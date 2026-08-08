FROM node:24-bookworm-slim AS runtime

WORKDIR /app
RUN corepack enable && useradd --create-home --shell /bin/bash wwuser

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/adapters/package.json packages/adapters/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/notifications/package.json packages/notifications/package.json
COPY apps/worker/package.json apps/worker/package.json

RUN pnpm install --frozen-lockfile --filter @watchweft/worker...

COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY packages/security ./packages/security
COPY packages/adapters ./packages/adapters
COPY packages/db ./packages/db
COPY packages/notifications ./packages/notifications
COPY apps/worker ./apps/worker

RUN pnpm --filter @watchweft/worker^... build \
  && pnpm --filter @watchweft/worker build \
  && mkdir -p /data/artifacts \
  && chown -R wwuser:wwuser /app /data/artifacts

USER wwuser
ENV NODE_ENV=production
ENV ARTIFACTS_DIR=/data/artifacts
ENV WORKER_HEALTH_HOST=0.0.0.0
ENV WORKER_HEALTH_PORT=4010

EXPOSE 4010
CMD ["node", "apps/worker/dist/index.js"]
