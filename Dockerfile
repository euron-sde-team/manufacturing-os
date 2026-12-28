# ManufacturingOS — production image (zero-dependency Node 20 workspaces).
FROM node:20-alpine

WORKDIR /app

# Runtime defaults; PORT may be overridden at run time (-e PORT=...).
ENV NODE_ENV=production \
    PORT=4000

# Copy the workspace manifests and sources, then link the local packages.
# (The app has no external dependencies, so install is a workspace link only.)
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm install --omit=dev --ignore-scripts && npm cache clean --force

# The JSON store lives in /app/data; give the non-root user write access.
RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 4000

# Uses busybox wget (present in alpine). NOTE: /health is not yet served by
# the API (see docs/deployment.md) — healthchecks report unhealthy until
# the route is added.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://localhost:${PORT}/health" >/dev/null || exit 1

# Same entry point as `npm start` (package.json scripts.start).
CMD ["node", "apps/api/src/server.js"]
