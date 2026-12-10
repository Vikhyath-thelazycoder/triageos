# Deploy on Render (free tier)

## Container

The [Dockerfile](../Dockerfile) has three stages:

| Stage | Base | Does |
|---|---|---|
| `build` | `debian:bookworm-slim` + gcc | `make -C csrc test`: compiles the C engine and runs its unit tests (fails the build on any warning or failed test) |
| `web` | `node:20-bookworm-slim` | `npm ci` + `npm run build` in `web/` (type-check + Vite bundle) |
| runtime | `node:20-bookworm-slim` + tini, gawk, curl | copies `bin/`, `server/`, `shell/`, `web/dist → public/`; trains the Naive Bayes model (`shell/train.sh`, fails under 85 % accuracy); runs as `node` (uid 1000) under tini |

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
