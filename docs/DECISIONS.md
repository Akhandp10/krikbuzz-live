# Decisions

Each entry: what we chose and why.

- **TypeScript 6.0, not 7.** `typescript-eslint` 8 supports TypeScript below 6.1 only.
- **The shared package exports TypeScript source.** Vite, Vitest, tsx and esbuild all read it directly, so there is no build order to manage. esbuild bundles it into the server for production.
- **Migrations run when the server boots**, behind a transaction-scoped advisory lock, so overlapping deploys are safe. Set `MIGRATE_ON_START=false` to run them by hand.
- **Unreadable or oversized request bodies return 400**, because the contract lists no 413.
- **Signup returns 201.** The contract names no status; a new account is a created resource.
- **Players are identified by name** and names are unique within a match. It keeps balls and commentary readable.
- **A no-ball is worth exactly one extra**; byes run off a no-ball are not modelled.
- **After a run-out the new batter takes the dismissed batter's place** once completed runs are counted. We do not model batters crossing mid-run.
- **"A fifth of the overs" is rounded up**, so 7-over innings are still possible with five bowlers.
- **Lease expiry uses the Postgres clock only** (`clock_timestamp()`), so clock differences between instances do not matter. It lasts 1.8 s and is renewed every 0.5 s on its own timer, so it can be shorter than the wait between balls. The ball transaction checks ownership and expiry under the row lock, so a stale owner can never write. After a hard crash a standby takes over in 1.5 to 1.9 s (measured). A graceful stop releases it at once.
- **A new run starts lazily, inside the transaction of its first ball.** The final score stays visible for one ball interval and there is still no longer pause.
- **The simulator uses `Math.random`, not a per-match seed, in production.** This repository is readable, so a known seed would let someone predict every over. Tests inject a seeded generator.
- **Starting a completed match plays a new run** of it instead of returning an error; `seq` carries on.
- **`GET /balls` is streamed in pages of 500** so it can return every ball without holding them all in memory.
- **Bad WebSocket requests are closed after the upgrade** with code 4400 or 4404, because browsers cannot read the HTTP status of a refused upgrade.
- **Replay ends on a synchronous step.** The last look at the in-memory log and the switch to `live` have no `await` between them, so no ball can slip through. The per-client `pending` buffer covers the asynchronous database reads.
- **The hub checks Postgres when a watched match is silent for 3 s.** This finds a lost last ball, and keeps viewers supplied when two deploys overlap without Redis.
- **Replays may use at most 4 database connections**, so a reconnect rush cannot starve the simulator.
- **A first visit loads the last 60 balls**, not the whole history. After that the client accepts a ball only if it is `lastSeq + 1`, so reconnects, duplicates and gaps are all handled by one rule.
- **The client checks a silent socket through REST** after 8 s, because browsers hide pings and a phone's socket can be dead while it looks open.
- **While a reader is scrolled down the feed is frozen** and a button offers the new balls. This works in every browser, unlike CSS scroll anchoring.
- **The contract test has groups.** The default runs all of section 3; `--only` runs some groups and prints what it left out.
- **During the second innings, "innings 1" always means this run** and is locked. The next run's first over opens only once the result is known, for one ball interval, because the API contract has no field to name a run.
- **Fans with equal points, correct picks and time share a rank.** Everyone scored by the same over has the same time.
- **The leaderboard also lists fans still waiting for their first over**, with 0 points. The REST endpoint returns the best 100, the broadcast the best 10.
- **Only the visible panel is mounted in the web client**, so a phone watching the feed does not reload the scorecard on every ball.
- **Every chat attempt counts towards the rate limit**, including blocked and invalid ones. Refused (429) attempts do not, or an impatient fan would lock themselves out for good.
- **The word filter is narrow on purpose.** Some words count only as whole words ("Harshit" and "Gandhi" contain swear words), and "chhakka" is never blocked because it means a six. The LLM layer handles context.
- **If all rechecks fail, the message stays.** It has already passed the word filter.
- **LLM budgets are ours, not the provider's.** We stop before the limit, and keep 40% of it for people who are waiting (chat, questions) so commentary cannot use it up.
- **A template line is stored with the ball**, and AI only upgrades it. The brief asks for a template after about 8 s without a result; storing it at once means a crash or restart can never leave a ball without commentary. The `commentary` message is still sent once per ball. Innings summaries work the same way.
- **Summaries use placeholders instead of a number check.** Checking that a number exists in the facts would still allow "Solanki scored 167" when 167 is the team total.
- **Ask does not use LLM rewording**, which the brief makes optional. It would add delay and risk for no new information.
- **Providers: Gemini `gemini-3.5-flash-lite` first, Groq `openai/gpt-oss-20b` as fallback** (docs checked 2026-12-26). Groq's Llama models were shut down in August 2026. Gemini does not publish its free limits, so `GEMINI_RPM` and `GEMINI_RPD` are guesses to compare with AI Studio.
- **Gemini is called with `store: false`**, so fans' messages are not kept as conversations.
