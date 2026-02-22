# Build stage — compiles TypeScript and installs dependencies.
# Used when installing the plugin into an OpenClaw Docker container.
#
# Typical usage: copy the built plugin into the OpenClaw extensions dir.
#
#   docker build -t google-chat-monitor-build .
#   docker cp $(docker create google-chat-monitor-build):/app/dist ./dist
#
# Or use the multi-stage pattern in your OpenClaw Dockerfile override.

FROM node:20-slim AS build

# better-sqlite3 needs build tools
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY openclaw.plugin.json ./
COPY src/ src/
RUN npx tsc

# Production stage — minimal image with just the built plugin
FROM node:20-slim

RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY --from=build /app/dist/ dist/
COPY openclaw.plugin.json ./
