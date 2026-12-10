# Deploy on Render (free tier)

## Container

```dockerfile
FROM debian:bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential nodejs npm && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN make -C csrc && sh shell/train.sh && npm ci --prefix web && npm run build --prefix web && npm ci --omit=dev --prefix server

FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends tini gawk curl && rm -rf /var/lib/apt/lists/* && useradd -m app
WORKDIR /app
COPY --from=build /app/bin ./bin
COPY --from=build /app/shell ./shell
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/server ./server
USER app
ENV PORT=10000 DATA_DIR=/tmp/triage
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","server/index.js"]
```

## `render.yaml`

```yaml
services:
  - type: web
    name: triageos
    runtime: docker
    plan: free
    healthCheckPath: /api/health
    envVars:
      - key: ADMIN_PIN
        sync: false
      - key: TRUST_PROXY        # rate limits use the client IP Render's proxy appends
        value: "1"
```

## Steps

1. `git init`, commit, create a public GitHub repo `triageos`, push.
2. Render → New → Blueprint → pick the repo → set `ADMIN_PIN` → Deploy.
3. Run `shell/api_health.sh -u https://triageos.onrender.com`.
4. The offline replay `web/public/replay/hero.json` is already committed. To refresh it, run `make replay` (the hero scenario against a local gateway, with the script acting as presenter) and commit the file.

## Free-tier facts to plan around

| Fact | What we do |
|---|---|
| Sleeps after 15 min idle; cold start ≈ 30–60 s | Open the URL 5 min before presenting; landing shows "Waking the server…" with progress |
| Disk is wiped on restart | Demo data is meant to be temporary; the model is rebuilt at image build |
| 512 MB RAM, shared CPU | One Node process, tiny C binaries; no headless browser on the server |
| SSE through Render's proxy | 15 s heartbeat; client auto-reconnects and replays from `Last-Event-ID` |

## Demo-day checklist

- [ ] Wake the server, run `api_health.sh`
- [ ] Laptop: Stage at 1920×1080, browser zoom 100%, notifications off
- [ ] Phone hotspot ready; replay mode tested with Wi-Fi off
- [ ] QR slide checked from a phone
- [ ] Terminal open with `menu.sh` for the Part A live run
