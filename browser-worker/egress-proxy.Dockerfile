FROM node:24-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/package.json
COPY packages/security/package.json packages/security/package.json
COPY browser-worker/package.json browser-worker/package.json

RUN pnpm install --frozen-lockfile --filter @watchweft/browser-worker...

COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY packages/security ./packages/security
COPY browser-worker ./browser-worker

RUN pnpm --filter @watchweft/core build && pnpm --filter @watchweft/security build && pnpm --filter @watchweft/browser-worker build

USER node

EXPOSE 3128
CMD ["node", "browser-worker/dist/egress-proxy.js"]
