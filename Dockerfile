# syntax=docker/dockerfile:1

# Two images come out of this file:
#   docker build .                   -> the web app (the last stage, `runtime`)
#   docker build --target migrator . -> the one-shot migrator used by the prod compose

# ── migrator-build ────────────────────────────────────────────────────────────
# Bundles the migrator CLI (`vp pack`) into a single file with its dependencies
# inlined. Keep the tag in sync with the `vite-plus` catalog entry.
FROM ghcr.io/voidzero-dev/vite-plus:1.10.0 AS migrator-build
WORKDIR /app

COPY --chown=vp:vp package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=vp:vp apps/migrator/package.json apps/migrator/
RUN vp install --frozen-lockfile --ignore-scripts --filter "@osi/time-tracker-migrator..."

COPY --chown=vp:vp apps/migrator apps/migrator
RUN vp run --filter @osi/time-tracker-migrator build

# ── migrator ──────────────────────────────────────────────────────────────────
# Node, the bundled CLI and the committed SQL — no package manager, toolchain or
# node_modules. Applies pending migrations, seeds the bootstrap user, then exits.
FROM node:26-alpine AS migrator
WORKDIR /app

# The official image ships npm, corepack and yarn; the migrator needs only `node`.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
  /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
  /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY --from=migrator-build /app/apps/migrator/dist ./dist
COPY --from=migrator-build /app/apps/migrator/migrations ./migrations

USER node

CMD ["node", "dist/cli.mjs"]

# ── build ─────────────────────────────────────────────────────────────────────
# The official Vite+ image ships the `vp` CLI and resolves Node.js and pnpm from
# `devEngines` in package.json. Keep the tag in sync with the `vite-plus` catalog
# entry in pnpm-workspace.yaml.
FROM ghcr.io/voidzero-dev/vite-plus:1.10.0 AS build
WORKDIR /app

# Copy package manifests first for better layer caching. The image runs as the
# non-root `vp` user, so copied files must be owned by it. Only the web app and
# its workspace dependencies are installed; the filter keeps the frozen install
# from requiring the manifests of the other workspace projects.
COPY --chown=vp:vp package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=vp:vp packages/remote-trackers/package.json packages/remote-trackers/
COPY --chown=vp:vp packages/extension-protocol/package.json packages/extension-protocol/
COPY --chown=vp:vp packages/ui-theme/package.json packages/ui-theme/
COPY --chown=vp:vp apps/web/package.json apps/web/
# The web e2e harness depends on the migrator, so its manifest is part of the
# filtered install even though the image never runs it.
COPY --chown=vp:vp apps/migrator/package.json apps/migrator/

# Skip postinstall (nuxt prepare) here — source isn't copied yet, so it would
# run against an empty workspace and produce incomplete type stubs.
RUN vp install --frozen-lockfile --ignore-scripts --filter "@osi/time-tracker-web..."

# Copy source (the build context is an allowlist — see .dockerignore), then
# build the workspace libraries, generate Nuxt types and build the app
COPY --chown=vp:vp . .
RUN vp run build:packages \
  && vp exec --filter @osi/time-tracker-web nuxt prepare \
  && vp run --filter @osi/time-tracker-web build

# ── runtime ───────────────────────────────────────────────────────────────────
# The Nitro output is self-contained (no native modules), so a slim Node image
# on the same major as `devEngines.runtime` is enough.
FROM node:26-alpine AS runtime
WORKDIR /app

# Fix production environment
ENV NODE_ENV=production

EXPOSE 3000

# Runtime secrets/config — must be supplied at container start, never baked in
# DATABASE_URL and NUXT_APP_SECRET are required at runtime

# Copy only the Nitro server output from the build stage
COPY --from=build /app/apps/web/.output .

# The Git commit `/healthz` reports (`docker build --build-arg COMMIT_SHA=<sha>`); `dev`
# without one. Declared after the copy, so a new commit reuses the cached build.
ARG COMMIT_SHA=dev
ENV NUXT_COMMIT_SHA=$COMMIT_SHA

# Run as non-root user (node user is provided by the official Node image)
USER node

ENTRYPOINT ["node", "server/index.mjs"]
