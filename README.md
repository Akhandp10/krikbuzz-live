# Krikbuzz Live

A real-time cricket match centre. The score reaches every fan in well under a second, a fan who loses the
network catches up without missing a ball, and the match comes with AI commentary, over-by-over predictions,
moderated chat and questions answered from the match's own data. Teams and players are fictional.

**Live link:** https://krikbuzz-live-65rl.onrender.com (free hosting: if nobody has visited for 15 minutes, the first
visit takes about a minute)

| Live test | Result |
|---|---|
| Contract test against the live link | 16 of 16 pass |
| 50 clients for 120 s against the live link | Pass: 53 balls, 0 missed, 0 repeated, 132 random cuts, live balls p50 86 ms, p95 117 ms, slowest 213 ms, longest time between balls 2384 ms |
| Browser tests against the live link | 92 of 94 in Chromium and WebKit, without the tests that create accounts. Two failed on timing (a new match began, a ball was already on its way) and passed 8 of 8 each afterwards |

Run on 2026-12-26 from a laptop in India against Render's free plan in Singapore. All results further down are from local runs.

## How it works

```mermaid
flowchart LR
  Fan[Fan's browser] -- "/api and /ws, one origin" --> App
  subgraph App[One Node service]
    API[REST API]
    Hub[WebSocket hub]
    Sim[Simulator + scoring engine]
    AI[AI features]
  end
  Sim -- "1. save ball" --> DB[(Postgres)]
  Sim -- "2. then broadcast" --> Hub
  Hub -- replay --> DB
  API --> DB
  AI -. "optional, never in the ball path" .-> LLM[Gemini / Groq]
```

[ARCHITECTURE.md](ARCHITECTURE.md) explains the design, [docs/DEPLOY.md](docs/DEPLOY.md) the hosting, [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) answers the three big
questions, [docs/DECISIONS.md](docs/DECISIONS.md) lists the choices made, and [docs/BRIEF.md](docs/BRIEF.md) is the full spec.

## Run it locally

You need Node 22.12 or newer (CI uses 24) and Docker.

```bash
git clone https://github.com/Akhandp10/krikbuzz-live && cd krikbuzz-live
npm ci
cp .env.example .env          # then set JWT_SECRET, for example to the output of: openssl rand -hex 32
npm run db:up                 # Postgres on 54330 and Redis on 6390 (Redis is not used yet)
npm run dev                   # open http://localhost:5173
```

The server creates its tables and sample matches when it starts. To get an admin, set `ADMIN_EMAIL` and
`ADMIN_PASSWORD` in `.env` before starting. No LLM key is needed.

For the production build: `npm run build`, then `node --env-file=.env apps/server/dist/index.js`, and open port 3000.

## Environment

The server checks these at startup and names any that are wrong. `.env.example` has comments for each.

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | required | Postgres connection string |
| `JWT_SECRET` | required | At least 32 characters |
| `PORT` | 3000 | HTTP and WebSocket port |
| `NODE_ENV`, `LOG_LEVEL` | development, info | |
| `DATABASE_POOL_MAX` | 10 | Postgres connections |
| `MIGRATE_ON_START` | true | Run migrations and the repeatable seed on boot |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | Creates or promotes the admin. Set both or neither |
| `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_SECONDS` | 300, 300 | Signup and login attempts per IP |
| `ASK_RATE_LIMIT_PER_MINUTE` | 30 | Questions per fan, or per IP without a login |
| `TRUST_PROXY_HOPS` | 0 | Reverse proxies in front of the server. Must be right for the limits per IP |
| `BALL_INTERVAL_MS` | 2500 | Time between balls |
| `LEASE_RENEW_MS`, `LEASE_TTL_MS` | 500, 1800 | Simulator lease |
| `LLM_PRIMARY`, `LLM_FALLBACK` | gemini, groq | `gemini`, `groq` or `none` |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | none | Without a key that provider is skipped |
| `GEMINI_MODEL`, `GROQ_MODEL` | `gemini-3.1-flash-lite`, `openai/gpt-oss-20b` | |
| `GEMINI_FALLBACK_MODEL` | none | Second Gemini model, used with the same key when the first is overloaded |
| `GEMINI_RPM`, `GEMINI_RPD`, `GROQ_RPM`, `GROQ_RPD` | 10, 400, 8, 90 | Our own budgets per minute and per day |
| `REDIS_URL` | none | Reserved for scale-out, which is not built. Setting it only logs a warning |

## Tests

| Command | What it does | Last local result |
|---|---|---|
| `npm run typecheck`, `npm run lint` | | pass |
| `npm run test:unit` | Scoring engine with a property test, moderation, AI guardrails, reconnect logic | 430 pass |
| `npm run test:int` | Real Postgres: auth, races, lease, replay, hostile LLM | 107 pass |
| `npm run test:contract -- --url <base>` | Every endpoint of the API contract, on any deployment | 16 of 16 pass |
| `npm run test:load -- --url <base> --clients 50 --duration 120` | Sockets cut at random; fails on any missed, repeated or slow ball | pass: 0 missed, 0 repeated, slowest live ball 7 ms (50 clients, 60 s) |
| `E2E_URL=<base> npm run test:e2e` | Playwright at 360 px in Chromium and WebKit (Safari's engine), with an axe accessibility audit in both themes | 120 pass |
| `npm run build && npm run test:crash` | Kills the simulator 8 times | takeover in 1.5 to 1.9 s, no ball lost |
| `npm run test:ai` | The real LLM providers named in `LLM_PRIMARY` and `LLM_FALLBACK`, with your keys | Gemini and Groq both work, see [docs/AI-CHECK.md](docs/AI-CHECK.md) |

The contract test needs `CONTRACT_ADMIN_EMAIL` and `CONTRACT_ADMIN_PASSWORD` for its admin checks. The first run of
Playwright needs `npx playwright install chromium webkit`. More numbers: [docs/LOAD-TEST.md](docs/LOAD-TEST.md).
GitHub Actions runs lint, typecheck, unit and integration tests and the build on every push.

## Requirements, code and proof

| | Requirement | Code | Proof |
|---|---|---|---|
| M1 | Accounts, roles, security | `apps/server/src/auth`, `http/errors.ts` | `auth.test.ts`, contract test |
| M2 | Scoring engine and simulator | `packages/shared/src/engine.ts`, `apps/server/src/sim` | `engine*.test.ts`, `delivery.test.ts`, `simulator.test.ts`, `test:crash` |
| M3 | Realtime feed with gap-free replay | `apps/server/src/realtime`, `apps/web/src/live/feed.ts` | `hub.test.ts`, `feed.test.ts`, `test:load` |
| M4 | Predictions and leaderboard | `packages/shared/src/predictions.ts`, `apps/server/src/predictions` | both `predictions.test.ts` files, `predict.spec.ts` |
| M5 | Moderated chat | `apps/server/src/chat` | `local-filter.test.ts`, `chat.test.ts`, `chat.spec.ts` |
| M6 | AI commentary and Ask the match | `apps/server/src/ai`, `apps/server/src/llm` | `guardrails.test.ts`, `ask.test.ts`, `ai.test.ts`, with a fake LLM |
| M7 | Mobile-first web client | `apps/web/src` | `e2e/` |
| G1 | Two instances through Redis | **Not built** | |
| G2 | AI innings summary | `apps/server/src/ai/summary.ts` | `guardrails.test.ts`, `ai.test.ts` |
| Bonus | Installable app with offline scorecard | `apps/web/src/sw.js`, `apps/web/src/offline` | `offline.spec.ts`, `saved.test.ts` |
| Bonus | Voice questions, push messages | **Not built** | |

## Known limits

- **One instance only.** There is no Redis bus yet. A second instance would take over the simulator after a crash, but
  its viewers would get balls up to a few seconds late.
- **The free host sleeps** after 15 minutes without visitors, and the demo pauses with it. Its database expires after 30 days
  and has to be moved before that ([docs/DEPLOY.md](docs/DEPLOY.md)).
- **After a hard crash** the next ball can be 4 to 5 seconds late, because the lease has to expire, plus the time a
  single instance needs to restart. No ball is lost.
  A normal restart does not have this delay.
- **Free LLM plans are small, and sometimes slow.** Commentary uses one request for six balls,
  and its share of the budget is spread over the day. Without budget, or when a request hangs, a template line stays. The feed marks AI lines.
- **The commentary check compares words, not meaning.** It refuses some good lines, and a wrong claim made without any
  telling word could pass.
- **The chat word filter is not complete.** Without an LLM key, new or subtle abuse gets through.
- **The database grows** by about 8 MB a day and is never pruned, because the API must be able to return every ball.
- **Not tested:** real phones, Safari itself (only its engine, WebKit, through Playwright), and screen readers. The
  accessibility audit is automatic, and such tools find only part of all problems.
