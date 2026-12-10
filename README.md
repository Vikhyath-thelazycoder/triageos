# TriageOS: Complaint Prioritization API

A live, end-to-end demo of a complaint prioritization API whose engine is written in **Unix shell** and **C system calls**.
A simulated customer is charged twice at the fictional store **Kova**, files a complaint, and you watch the API classify it with a Naive Bayes model written in awk, fork a C worker, lock and write the ticket, and drop it into a priority queue, where you resolve it and the customer answers back.

> Academic project: Unix System Programming (BCS515C), IA Component 2, Dept. of CSE (AI & ML), Sai Vidya Institute of Technology, 2026-27.

## Screens

| Route | What you see |
|---|---|
| `/store` | The customer, played by a ghost cursor |
| `/pipeline` | The API call, step by step, with real system-call timings |
| `/desk` | The support desk and director controls |
| `/stage` | All three side by side, for a projector |
| `/live` | Scan the QR and file your own complaint |

## How it works

```
browser ─HTTP/SSE─► Node gateway ─execFile(stdin)─► triage_worker (C)
                                                  ├─ pipe/fork/exec ─► triage.sh (awk Naive Bayes)
                                                  └─ fcntl lock + lseek/write ─► tickets.dat
sla_daemon (C) ─SIGALRM tick─► scans tickets ─FIFO─► gateway ─► "P1 → P0 escalated"
```

## Run locally (macOS or Linux)

```sh
make test                                 # C, shell, engine, API and smoke tests
(cd web && npm ci && npm run build)       # the frontend -> web/dist
PUBLIC_DIR=web/dist node server/index.js  # http://localhost:10000
make test-web                             # browser suite (Playwright) against the real gateway
make replay                               # re-record web/public/replay/hero.json

# frontend with hot reload: node server/index.js, then cd web && npm run dev

# or the same image Render runs:
docker build -t triageos . && docker run -p 10000:10000 triageos
```

## Presenting with two laptops

| Screen | URL |
|---|---|
| Laptop 1: customer website | `https://triageos-kvpw.onrender.com/store` |
| Laptop 2: API + Desk (admin) | `https://triageos-kvpw.onrender.com/admin` or **Start demo** (asks for the Director PIN) |
| Audience phones | QR button on the Desk, or `/live`: their complaints show up on laptop 2 and get an automatic desk reply |

Open the customer site first, then press **Play** on the Desk.

## Docs

Start with [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). Specs: [PRD](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Part A](docs/PART_A_SHELL.md) · [Part B](docs/PART_B_UNIX_API.md) · [API](docs/API_CONTRACT.md) · [Design](docs/DESIGN.md) · [Security](docs/SECURITY.md) · [Deploy](docs/DEPLOY_RENDER.md).

## Team

| Name | USN |
|---|---|
| Vikas Reddy M K | 1VA24CI119 |
| Vikhyath M | 1VA24CI120 |
| Vinod Kumar K V | 1VA24CI121 |
| Vishrutha M D | 1VA24CI122 |

Guide: Mrs. Anitha M C, Assistant Professor, Dept. of CSE (AI & ML).

MIT License. Kova, its products and its customers are fictional.
