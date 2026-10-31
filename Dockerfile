# syntax=docker/dockerfile:1

# ---- build (installs everything, compiles server + web) ----
FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ---- runtime (only production pieces) ----
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    DATA_DIR=/data

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/assets ./server/assets
COPY --from=build /app/web/dist ./web/dist

# SQLite database + uploaded photos live here — mount a volume at /data to keep
# them. The Dockerfile must not declare VOLUME: Railway (and some builders)
# reject that instruction, so the volume is added in the host's settings
# instead — Railway: "Volumes" on the service; Docker: -v studio-data:/data.
EXPOSE 4000

CMD ["node", "server/dist/index.js"]
