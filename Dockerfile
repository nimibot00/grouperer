# syntax=docker/dockerfile:1

# ---- Build stage: install full workspace, compile server packages + web SPA ----
FROM node:26.15.1-slim AS builder
WORKDIR /app
RUN npm install --global pnpm@10.29.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json tsconfig.json .nvmrc ./
COPY packages ./packages
COPY apps ./apps
RUN pnpm install --frozen-lockfile
RUN pnpm build

# ---- Runtime stage: production dependencies + compiled artifacts only ----
FROM node:26.15.1-slim AS runtime
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app
RUN npm install --global pnpm@10.29.2

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/protocol/package.json packages/protocol/package.json
COPY packages/sim/package.json packages/sim/package.json
COPY packages/game/package.json packages/game/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

COPY --from=builder /app/packages/protocol/dist packages/protocol/dist
COPY --from=builder /app/packages/sim/dist packages/sim/dist
COPY --from=builder /app/packages/game/dist packages/game/dist
COPY --from=builder /app/apps/server/dist apps/server/dist
COPY --from=builder /app/apps/web/dist apps/web/dist

# The official Node image ships an unprivileged `node` user (uid 1000).
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/server/dist/main.js"]
