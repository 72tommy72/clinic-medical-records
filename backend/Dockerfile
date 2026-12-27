# syntax=docker/dockerfile:1

# Node 24 LTS (Node 20 lost security support on 30 April 2026).
ARG NODE_IMAGE=node:24-alpine

# ── 1. Dependencies (cached while package-lock.json is unchanged) ─────────────
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ── 2. Build: compiles TypeScript; a type error fails the image build ────────
FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ── 3. Runtime: production dependencies and compiled code only ───────────────
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --chmod=755 docker-entrypoint.sh ./

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health/ready > /dev/null || exit 1

ENTRYPOINT ["./docker-entrypoint.sh"]
# The entrypoint ends with `exec`, so node replaces the shell as PID 1 and receives
# SIGTERM directly; the app's shutdown hooks then close connections gracefully.
CMD ["node", "dist/main.js"]
