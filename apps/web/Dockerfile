FROM node:24-bookworm-slim AS base

WORKDIR /app
RUN corepack enable && useradd --create-home --shell /bin/bash wwuser

FROM base AS builder

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/adapters/package.json packages/adapters/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/notifications/package.json packages/notifications/package.json
COPY apps/web/package.json apps/web/package.json

RUN pnpm install --frozen-lockfile --filter @watchweft/web...

COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY packages/security ./packages/security
COPY packages/adapters ./packages/adapters
COPY packages/db ./packages/db
COPY packages/notifications ./packages/notifications
COPY apps/web ./apps/web

ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=""
ARG NEXT_PUBLIC_CLERK_SIGN_IN_URL="/sign-in"
ARG NEXT_PUBLIC_CLERK_SIGN_UP_URL="/sign-up"
ENV NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_CLERK_SIGN_IN_URL=$NEXT_PUBLIC_CLERK_SIGN_IN_URL
ENV NEXT_PUBLIC_CLERK_SIGN_UP_URL=$NEXT_PUBLIC_CLERK_SIGN_UP_URL

RUN pnpm --filter @watchweft/web^... build \
  && pnpm --filter @watchweft/web build \
  && mkdir -p /data/artifacts \
  && chown -R wwuser:wwuser /app /data/artifacts

USER wwuser
ENV NODE_ENV=production
ENV ARTIFACTS_DIR=/data/artifacts
ENV PORT=3000

EXPOSE 3000
CMD ["pnpm", "--filter", "@watchweft/web", "exec", "next", "start", "-p", "3000"]
