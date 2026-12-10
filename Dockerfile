# One image for every Node service (compose picks the app via APP), plus a static web image.
FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN npm install -g pnpm@12.25.1
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/admin/package.json apps/admin/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/auth/package.json packages/auth/
COPY packages/cache/package.json packages/cache/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/http/package.json packages/http/
COPY packages/llm/package.json packages/llm/
COPY packages/nexus/package.json packages/nexus/
COPY packages/providers/package.json packages/providers/
COPY packages/runtime/package.json packages/runtime/
RUN pnpm install --frozen-lockfile

FROM deps AS runtime
COPY . .
ENV NODE_ENV=production
USER node
ARG APP
ENV APP=${APP}
CMD ["sh", "-c", "exec pnpm --filter @repo/${APP} start"]

# Dashboard: Vite build served by nginx. The API URL is baked in at build time.
FROM deps AS web-build
COPY . .
ARG VITE_API_BASE=http://127.0.0.1:4000
ENV VITE_API_BASE=${VITE_API_BASE}
RUN pnpm --filter @repo/web build

FROM nginx:1.29-alpine AS web
COPY --from=web-build /repo/apps/web/dist /usr/share/nginx/html
