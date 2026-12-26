# Krikbuzz Live

Real-time cricket match centre. The full spec is `docs/BRIEF.md`; choices we made are in `docs/DECISIONS.md`.

## Commands

- `npm run db:up` start local Postgres (54330) and Redis (6390)
- `npm run dev` server on 3000 and web on 5173 (needs `.env`, see `.env.example`)
- `npm run typecheck`, `npm run lint`, `npm test` (`test:unit`, `test:int`; integration needs Postgres)
- `npm run db:generate` create a SQL migration after editing `apps/server/src/db/schema.ts`
- `npm run build && npm start` production build and run
- `npm run test:contract -- --url <base>` every endpoint in the brief
- `npm run test:ai` checks the real LLM providers with the keys in `.env` (about 15 requests each)
- `npm run test:crash` lease takeover and restart times (needs a build)
- `E2E_URL=<base> npm run test:e2e` Playwright at 360px in Chromium and WebKit
- `npm run test:load -- --url <base> --clients 50 --duration 120`

## Layout

- `packages/shared` types, Zod schemas and the pure scoring engine (used by server and web)
- `apps/server` Express API, WebSocket hub, simulator, Drizzle schema and migrations
- `apps/web` React client, served by the server in production
- `scripts` load and contract tests that run against any deployment

## Invariants

1. A ball is committed to Postgres BEFORE it is broadcast.
2. `seq` is per match, strictly increasing and contiguous. It NEVER resets, even when the demo loops or the server restarts.
3. Nothing in the ball path waits for an LLM, push notification or chat.
4. The score is computed only by the shared scoring engine, on the server. The client displays it.
5. Prediction locking, scoring and roles are decided on the server only.
6. An LLM never supplies a statistic. Numbers come from our data and are checked before being shown.
7. Only messages of type `ball` carry the top-level field `seq`. Other messages refer to a ball with `ballSeq`.

## Working rules

- Never weaken or skip a test to make it pass. Never commit secrets.
- Never call the live site's Gemini key from this machine: `.env` has `LLM_PRIMARY=groq` and `LLM_FALLBACK=none`. Prefer the fake LLM in tests.
- Small conventional commits. Run typecheck, lint and tests before each.
- `ARCHITECTURE.md` must always match the code: update it in the same phase.
