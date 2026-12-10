# Build stage: compile the C engine with gcc on Debian.
FROM debian:bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY csrc ./csrc
RUN make -C csrc CC=gcc test

# Web stage: type-check and bundle the frontend (Vite); only web/dist reaches the image.
FROM node:20-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/index.html web/tsconfig.json web/vite.config.ts ./
COPY web/public ./public
COPY web/src ./src
RUN npm run build

# Runtime: Node gateway + compiled binaries, non-root, tini as PID 1 for signal handling.
FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends tini gawk curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/bin ./bin
COPY server ./server
COPY shell ./shell
# Part A: train the Naive Bayes model into the image (fails the build if accuracy < 85%)
RUN sh shell/train.sh
COPY --from=web /web/dist ./public
USER node
ENV PORT=10000 DATA_DIR=/tmp/triage NODE_ENV=production
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=3s CMD curl -fs http://127.0.0.1:${PORT}/api/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/index.js"]
