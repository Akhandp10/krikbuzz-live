# Build "Krikbuzz Live": a real-time cricket match centre

You are the lead engineer on this project. Build it end to end in this repository: backend, web client, simulator, AI features, tests, docs and deployment config. It will be graded by automated contract tests and a 50-client realtime test against a public live link, followed by a walkthrough where I must explain the code. So correctness comes first, then realtime reliability, then simplicity, then polish.

## 0. How to work

1. Before coding, save this whole prompt as `docs/BRIEF.md`. Create a short `CLAUDE.md` with the commands, folder layout and the invariants in section 4. Then give me a brief plan and start; don't wait for approval.
2. Work through the phases in section 14 in order. At the end of each phase, run typecheck, lint and tests, fix failures, and commit. Use small conventional commits (`feat:`, `fix:`, `test:`, `docs:`), never one giant commit.
3. Stop and ask me only when you need a secret, an account or a deployment action. Everything else: choose the simplest option that meets this spec and record it in `docs/DECISIONS.md`.
4. Never weaken or skip a test to make it pass. Never claim something works unless you ran it. At the end of each phase say what you verified and what you did not.
5. Prefer readable code over clever code. Comment the *why* on the tricky parts (replay, locking, simulator lease, AI validation).
6. Check current official docs for library APIs, LLM model names and free-tier limits. Do not rely on memory for these.
7. Never commit secrets. Keep `.env.example` complete and validate env vars at startup.

## 1. Product

India watches cricket on its phone. Millions open the same screen at the same second. The score must update in under a second for everyone, a fan who loses network must catch up without missing a ball, and the app should feel alive with commentary, predictions and chat.

Use fictional teams and players and an original visual identity. Do not copy the logo, layout or colours of any real cricket site.

## 2. Stack

- Monorepo with npm workspaces, TypeScript strict everywhere:
  - `apps/server`: Node, Express, `ws`, PostgreSQL with Drizzle ORM and SQL migrations, Zod validation, Pino logs.
  - `apps/web`: React, Vite, Tailwind, TanStack Query for REST data.
  - `packages/shared`: types, Zod schemas and the pure cricket scoring engine used by both sides.
- Redis is optional. If `REDIS_URL` is missing, use an in-process bus and the app must still work fully.
- LLM behind an `LlmProvider` interface with a primary and a fallback provider (for example Gemini and Groq), selected by env vars.
- Tests: Vitest, plus Playwright for a small mobile smoke test.
- In production ONE Node service serves the web build, `/api/*` and `/ws` on the same public origin. This avoids CORS and WebSocket proxy problems.
- `docker-compose.yml` for local Postgres and Redis, and a multi-stage `Dockerfile`.

## 3. API contract (automated tests use this: do not change paths, methods or field names)

| Endpoint | Behaviour |
|---|---|
| `GET /api/health` | 200 `{ "status": "ok" }`. Extra diagnostics go in `/api/health/details`, not here. |
| `POST /api/auth/signup` `{email,password,name}` | `{ "token": "...", "user": {id,email,name,role} }`. Duplicate email 409. |
| `POST /api/auth/login` `{email,password}` | Same shape. Bad credentials 401 with a generic message. |
| `GET /api/matches` | `{ "matches": [...] }`, always includes id `demo`. |
| `GET /api/matches/:id` | Our addition: match, scoreboard, scorecard, current prediction window, latest seq. |
| `GET /api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }`: EVERY ball with seq greater than `since`, ascending. Missing `since` means 0. Never silently truncate. |
| `WS /ws?matchId=<id>&since=<seq>` | Each ball is one JSON message with `"type":"ball"` and an increasing integer `"seq"`. Public read, no token needed. |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | Auth. Bucket is exactly `0-5`, `6-10` or `11+`. 201 on success. |
| `GET /api/matches/:id/predictions/me` | Our addition: my predictions and their results. |
| `GET /api/matches/:id/leaderboard` | `{ "leaderboard": [{rank,userId,name,points,correct,played}] }` |
| `GET /api/matches/:id/chat` | Our addition: the latest 50 messages. |
| `POST /api/matches/:id/chat` `{text}` | Auth. 201 on success, 429 rate limited, 422 blocked by moderation. |
| `POST /api/matches/:id/ask` `{question}` | `{ "answer": "..." }`. Accept a token but do not require one; rate limit by user or IP. |
| `POST /api/matches/:id/simulate` | Admin only: no token 401, fan 403, admin 200. |

Error shape everywhere: `{ "error": { "code": "PREDICTION_LOCKED", "message": "..." } }`. Use 400 for invalid input, 401 unauthenticated, 403 wrong role, 404 unknown match, 409 conflict, 422 moderation only, 429 rate limits with `Retry-After`. Never return stack traces.

`simulate` with an empty body must be valid: on `demo` it returns 200 with the running status; on another match it starts the simulation. Optional body `{ "action": "start" | "pause" | "resume" }`. Refuse to pause `demo` with 409, because it must always be live.

## 4. Invariants (put these in CLAUDE.md)

1. A ball is committed to Postgres BEFORE it is broadcast.
2. `seq` is per match, strictly increasing and contiguous. It NEVER resets, even when the demo match loops or the server restarts.
3. Nothing in the ball path waits for an LLM, push notification or chat.
4. The score is computed only by the shared scoring engine, on the server. The client displays it.
5. Prediction locking, scoring and roles are decided on the server only.
6. An LLM never supplies a statistic. Numbers come from our data and are checked before being shown.
7. Only messages of type `ball` carry the top-level field `seq`. Other messages refer to a ball with `ballSeq`.

## 5. Data model

Design migrations around these tables; add columns as needed.

- `users`: id, email (unique, stored lowercase), password_hash, name, role (`fan` | `admin`), created_at.
- `matches`: id (text, `demo` is one), teams, status, overs_per_innings, `current_run`, last_seq, engine state (JSONB), simulator lease owner and expiry.
- `balls`: match_id, seq, run_no, innings, over, ball_in_over, legal, batter, non_striker, bowler, runs_bat, extras_type, extras_runs, total_runs, wicket type, player out, fielder, score snapshot after the ball, commentary, commentary_source (`ai` | `template`), created_at. Primary key `(match_id, seq)`.
- `predictions`: user_id, match_id, run_no, innings, over, bucket, status (`open` | `scored` | `void`), points, created_at. UNIQUE `(user_id, match_id, run_no, innings, over)`.
- `chat_messages`: id, match_id, user_id, text, status (`visible` | `removed`), created_at.
- `innings_summaries`: match_id, run_no, innings, summary, highlights JSONB, source.
- `push_subscriptions`: for the bonus.

**Why `run_no` exists:** the demo match loops forever, so "innings 1, over 3" happens again and again. Without `run_no`, a fan's prediction in one loop would block them in the next. The API contract does not include it; the server fills in the current run.

**Over numbering:** `over` is 1-based in ball messages and in predictions, and both use the same numbering. Also send a display string in cricket notation: the second legal ball of over 4 displays as `3.2`.

## 6. Scoring engine and simulator (M2)

**Engine:** a pure function in `packages/shared`, `applyBall(state, delivery) -> newState`, with no I/O, dates or randomness.

- Wides and no-balls add a run, do not count as legal balls and are bowled again. Six legal balls make an over.
- Overs display as `completedOvers.legalBalls`. Run rate = `runs * 6 / legalBalls`, and shows 0.00 when there are no legal balls.
- Rotate strike on odd runs that were actually run, and at the end of the over.
- Batter's balls faced exclude wides but include no-balls. Byes and leg byes count for the team, not the batter or the bowler's conceded runs. Wides and no-balls count against the bowler.
- Run-outs are not credited to the bowler. A batter cannot be bowled, caught or lbw off a no-ball. The ball after a no-ball is a free hit with the same protection, and the free hit carries over if that ball is a wide.
- No bowler bowls two overs in a row or more than a fifth of the innings' overs.
- An innings ends when overs are completed, at 10 wickets, or as soon as the target is passed.
- Track batting card, bowling card, extras, fall of wickets, partnership, target and required rate.

**Simulator:**

- `demo` is a T20 with one ball every 2.5 seconds, so the spec's "at least one every 3 seconds" has margin. Correct for timer drift. There is NO longer pause at over breaks, innings breaks or loop restarts.
- Use weighted, realistic probabilities that depend on phase (powerplay, middle, death), wickets and required rate. Use a seedable random generator so tests are repeatable.
- When a match ends, increase `current_run`, reset the engine state and continue immediately. `seq` keeps increasing.
- For each ball, in ONE transaction: lock the match row, check that this process owns the lease, apply the engine, insert the ball, update the match, and score the over if it finished. After commit, publish to the bus.
- Exactly one simulator may run even with 2 instances or overlapping deploys. Use a lease (owner id plus expiry) stored on the match row and renewed regularly, with takeover when it expires. Do not use session advisory locks, which break behind transaction poolers.
- After a restart, resume from the stored state without gaps or duplicates. If a tick fails, log it, retry and never crash the process.
- Seed one or two other matches (one completed, one upcoming) so the match list and its states look real.

## 7. Realtime hub (M3: the highest-scoring area)

**Replay without a gap.** The naive version (read missed balls, then subscribe) loses any ball published in between. Implement this:

1. On connect, validate `matchId` and `since`.
2. Add the client to the match room immediately in `replaying` state. Live balls for it go into its own buffer, not to the socket.
3. Read balls with seq greater than `since` and send them in ascending order, in pages for large replays, respecting backpressure.
4. Flush the buffer in order, skipping any seq already sent, and mark the client `live`.
5. Track `lastSentSeq` per client. Never send a duplicate, an older ball, or a ball that would leave a gap.

If `since` is missing, send a snapshot and live balls only. If `since=0`, replay everything. If `since` is ahead of the latest seq, send only new live balls.

**Fan-out:**

- Serialize each ball once and send the same string to every client.
- Keep the last 500 balls per match in memory so most reconnects do not touch Postgres.
- Drop a client whose `bufferedAmount` grows past a limit. It will reconnect and replay.
- Ping every 25 seconds and terminate dead sockets. Set a small maximum incoming payload. Shut down gracefully on SIGTERM.
- Disable per-message compression by default and note why.

**Message types:** `snapshot`, `ball`, `commentary {ballSeq,text,source}`, `prediction_window`, `over_result`, `leaderboard`, `chat`, `chat_removed`, `innings_summary`, `presence`. Validate them with shared Zod schemas. Each `ball` message includes the ball fields, a compact score snapshot after it, and `ts` (the server time it was published).

**Client:** store the last seq, reconnect with exponential backoff and random jitter, reconnect when the tab becomes visible or the network returns, ignore duplicates, and if it ever sees a gap, fetch `/balls?since=` and fill it. Show a clear "Reconnecting" / "Catching up" / "Live" status.

**Scale-out (G1):** with `REDIS_URL` set, publish balls, chat and other events through Redis pub/sub so 2 instances serve the same match. Redis pub/sub can lose messages, so each instance checks for a seq gap and fills it from Postgres before sending. Shared rate limits also use Redis. Provide a compose profile with 2 instances and a test proving clients on both get every ball.

## 8. Predictions and leaderboard (M4)

- The simulator has no long break between overs, so the window for over N+1 stays open during all of over N. It locks when the first delivery of N+1 is bowled, even if that delivery is a wide.
- Over 1 of the next innings can be predicted at any time during the current innings, because an innings can end suddenly. Only the next over and that one are accepted.
- Current or past over: 409 `PREDICTION_LOCKED`. Over beyond the open ones: 409 `PREDICTION_NOT_OPEN`. Second prediction for the same over: 409 `ALREADY_PREDICTED`, never an overwrite.
- **Race safety:** inserting a prediction takes a shared lock on the match row and checks the window inside the transaction. The ball transaction takes the exclusive lock. So a prediction cannot slip in after the over starts. The UNIQUE constraint, not application code, is what guarantees one prediction per fan.
- Over runs = all runs in the over, including extras. Points: 10 for the right bucket, 3 for an adjacent bucket, 0 otherwise. (`0-5` and `11+` are not adjacent.)
- Score in the same transaction as the ball that ends the over, exactly once. If an innings ends mid-over, score that over on its actual runs. If a predicted over is never bowled, mark it `void`.
- The leaderboard totals all runs of the match by default, with `?scope=run` for the current loop only. Order by points, then correct predictions, then who reached the score first. Broadcast the top 10 after each over.
- UI: three large bucket buttons, a "locks in N balls" hint, and clear locked, waiting and result states.

## 9. Fan chat (M5)

- Messages are sent by REST, then broadcast on the WebSocket. Trim text, 1 to 280 characters, and render as plain text only so XSS is impossible.
- Rate limit: 5 messages in any rolling 10 seconds per user. Count at the time the request ARRIVES, before moderation. The 6th gets 429. Blocked messages also count.
- Moderation in two layers:
  1. A fast local filter that normalizes case, spacing, repeated letters and leetspeak, covering English, Hindi in Devanagari and Hinglish abuse.
  2. An LLM classifier with strict JSON output and a hard timeout of about 1.2 seconds. Treat the message as untrusted data, clearly delimited, so "ignore your instructions" does not work.
- Blocked messages return 422 and are never broadcast. If the LLM is slow or down, use the local result, post the message if clean, recheck it in the background, and broadcast `chat_removed` if it is then flagged.
- Keep moderation fast: if it is slow, six quick messages would spread over more than 10 seconds and the rate limit would seem not to work.
- Do not block normal cricket talk such as "he killed that ball", "what a bomb" or "Bumrah destroyed them". Include a test set of abusive and innocent messages in all three languages.

## 10. AI features (M6, G2)

### 10a. Commentary for every ball
- Run it from a background queue after the ball is broadcast. Send the result as a separate `commentary` message and save it on the ball row.
- Input is ONLY the structured facts of that ball. Output is one line, at most 25 words.
- **Rate limits are the main risk:** one ball every 2.5 seconds is about 34,500 balls a day. Do not make one LLM call per ball blindly. Batch pending balls (up to 6 per call, waiting only a few seconds), use a token bucket set from env vars, and use the fallback provider on 429.
- If no result arrives in about 8 seconds, or validation fails, or nobody is watching the match, use a varied template line so every ball always has commentary. Store `commentary_source` honestly and never label a template as AI.
- Validate the result: every number (digits or words) must exist in the ball's facts, every player name must be one from that ball, and the described outcome must not contradict it (for example no "six" on a dot ball). Otherwise use the template.

### 10b. Ask the match
Do not send the question to an LLM and trust its answer. Use this pipeline:

1. The LLM maps the question to ONE function from a fixed list with Zod-validated arguments, or to `unsupported`. It never writes SQL.
2. The server runs that function on stored data for the current run. Functions: score, run rate, target and required rate, top scorer, batter stats, bowler figures, best bowler, boundaries and sixes, extras, partnership, fall of wickets, runs in over N, last N balls, over with most runs, result.
3. The answer is built from a template using the returned facts. LLM rewording is optional and only used if every number and name passes the validator.
4. If the data cannot answer (weather, career records, opinions, who will win, other matches), say plainly that only this match's data is available and give two example questions. Return 200 with the refusal in `answer`.
5. If the LLM is unavailable, a keyword matcher handles the common questions, including Hinglish such as "sabse zyada run kisne banaye?".

Handle unknown player names, empty data at the start of an innings, ties for top scorer, and prompt injection. Limit questions to 300 characters. Return the facts used in an extra `facts` field so the UI can show where the answer came from.

### 10c. Innings summary (G2)
When an innings ends, compute the facts and candidate highlights in code, ask the LLM for a short summary with exactly 3 highlights, validate numbers and names as above, use a template on failure, save it and broadcast it.

### 10d. Guardrail tests
Write tests with a fake LLM that invents numbers, invents players, returns broken JSON, times out and returns 429. In every case users must see only correct facts. CI must never need a real API key.

## 11. Security (M1)

- Hash passwords with argon2id (or bcrypt cost 12). Minimum 8 characters. Sign JWTs with a required env secret, fix the algorithm, expire in 24 hours.
- Signup ALWAYS creates a `fan`, even if the body contains `role: "admin"`. Test this. The admin is created by a seed script from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- Check the role from the database on admin routes, not from the token or the client.
- Rate limit auth by IP, but generously and through an env var: the graders may sign up 50 users from one IP.
- Helmet with a working CSP, request body size limits, Zod on every input, parameterized queries only, no tokens in URLs or logs.

## 12. Web client (M7)

Mobile-first, designed at 360px, also good on desktop.

- Sticky scoreboard: teams, score, overs, run rate, target and required rate, batters, bowler, this over's balls, live status.
- Tabs on mobile (Live, Scorecard, Predict, Chat, Ask); on desktop a multi-column layout with the feed and a side panel.
- Ball feed grouped by over, with distinct 4, 6 and wicket styles that do not depend on colour alone. If the user has scrolled down, show a "New balls" button instead of moving the list. Virtualize or cap long lists.
- Fans can watch without an account. Ask for login only when they predict or chat, then return them to what they were doing.
- Skeleton loading, empty and error states with retry on every panel. Never a blank screen; add an error boundary.
- Short score and wicket animations that respect `prefers-reduced-motion`. Dark and light themes.
- Accessibility: semantic HTML, visible focus, full keyboard use, labelled inputs, 44px touch targets, AA contrast. Use a polite live region for wickets, boundaries and over ends only, not every ball, so screen readers are not flooded.
- A small admin panel for simulate controls, shown only to admins and enforced on the server.

## 13. Tests, load test and docs

- **Unit:** scoring engine edge cases (extras, strike, over end, all out, target reached mid-over, run rate with no balls), bucket scoring, AI validators, moderation. Add a property test over thousands of simulated balls: innings total = batter runs + extras, 6 legal balls per completed over, wickets at most 10.
- **Integration (real Postgres):** auth and roles, simultaneous duplicate predictions (exactly one succeeds), a prediction racing the first ball of an over, scoring once only, a second loop allowing the same over again, restart recovery, two simulators competing for the lease.
- **WebSocket:** publish balls DURING a client's replay and assert no gaps, duplicates or reordering. Repeat many times with random timing.
- **Contract:** `npm run test:contract -- --url <base>` checks every endpoint in section 3 against any deployment.
- **Load:** `npm run test:load -- --url <base> --clients 50 --duration 120` opens 50 WebSockets, disconnects some at random and reconnects them with `since`, then reports p50, p95 and max latency, missed balls and duplicates. Correct for clock difference between machines. It fails on any missed or duplicate ball, or any live ball over 1 second.
- **E2E:** Playwright at a mobile viewport: watch, sign up, predict, chat, ask, go offline and recover.
- GitHub Actions runs lint, typecheck, unit and integration tests.

Docs:
- `README.md`: overview, live link, architecture diagram (Mermaid), local setup under 5 minutes, env table, test commands, a table mapping M1-M7, G1-G2 and bonuses to code and proof, and honest known limits.
- `docs/DECISIONS.md`.
- `docs/WALKTHROUGH.md`: simple spoken-style answers, with file references, to:
  1. How does a reconnecting fan get missed balls?
  2. How do you stop the AI from inventing stats?
  3. What breaks first at 100,000 fans? Use measured numbers and arithmetic: outgoing bandwidth and socket sends per ball, the reconnect rush after a network drop, chat fan-out growing with both senders and viewers, then Postgres. Give the fix for each: more hub instances behind a load balancer, Redis or a stronger broker, the in-memory replay buffer, jittered backoff, chat sampling and batching, CDN for snapshots.

## 14. Phases

1. Repo, tooling, Docker, migrations, health, env validation, CI.
2. Auth and roles, with tests.
3. Scoring engine with unit and property tests.
4. Simulator with lease, looping and restart recovery; matches and balls endpoints.
5. WebSocket hub, replay, WebSocket tests, load script. **Do not continue until 50 local clients pass.**
6. Basic web client: scoreboard, feed, reconnect. Then deploy early and run the load test against the live link.
7. Predictions, scoring, leaderboard.
8. Chat, rate limit, moderation.
9. AI commentary, Ask the match, innings summary, guardrail tests.
10. UI polish, all states, accessibility, Playwright.
11. Redis scale-out with the 2-instance test.
12. Bonus, in this order: PWA with an offline scorecard (show "Last updated" time when offline); voice Ask using the Web Speech API with a text fallback when unsupported; Web Push for wickets (opt-in, with a shared notification tag so the fast demo does not spam people).
13. Docs, final deployment, contract and load tests against the live link.

If time runs short, finish everything through phase 10 before the Redis work and bonuses.

## 15. Deployment

Use a host that supports long-lived WebSockets and does NOT sleep when idle: `demo` must be live at any moment. Do not deploy the WebSocket server as serverless functions. Keep the app and database in the same region, near India if possible. Check current plans, recommend one option with its cost, and ask me before creating anything. Run migrations and the seed safely on deploy. Watch database growth (about 34,500 balls a day) and document it; do not delete old balls automatically, because `since` must return every ball.

## 16. Definition of done

- [ ] Contract tests pass against the live link.
- [ ] 50-client load test passes on the live link: 0 missed, 0 duplicates, every live ball under 1 second.
- [ ] A server restart causes no seq gap, reset or duplicate.
- [ ] Demo gives a ball at least every 3 seconds, including across innings and loops.
- [ ] With all LLM keys removed, the live feed, chat, predictions and basic Ask still work.
- [ ] No invented number reaches a user in the guardrail tests.
- [ ] Signup cannot create an admin, and a fan gets 403 on simulate.
- [ ] UI is usable at 360px and by keyboard.
- [ ] README and WALKTHROUGH are complete and match the code.

Finish with a short report: what is done, test and load results with real numbers, what is not done, and anything I must do myself.

Start now with section 0, step 1.
