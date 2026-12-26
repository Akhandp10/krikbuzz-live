# Architecture

Krikbuzz Live is one Node service and one Postgres database. The service serves the web client, the
REST API and the WebSocket on the same origin. Built so far: phases 1 to 10 of `docs/BRIEF.md`
(live feed, scorecard, accounts, predictions, leaderboard, chat, AI features, admin controls). This file describes only what exists.

```mermaid
flowchart LR
  subgraph Browser
    UI[React panels] --- Feed[LiveFeed<br/>reconnect and gap repair]
  end
  subgraph Node["Node service"]
    API[REST API<br/>Express]
    Hub[WebSocket hub<br/>replay and fan-out]
    Bus((in-process bus))
    Sim[Simulator<br/>one ball every 2.5 s]
    Engine[[Shared scoring engine<br/>pure functions]]
    Sim --> Engine
    Sim -- after commit --> Bus --> Hub
  end
  LLM[Gemini, then Groq]
  AI[Commentary, summaries,<br/>Ask, chat moderation]
  Sim -. after commit, never awaited .-> AI
  API --> AI
  AI -. budget, deadline .-> LLM
  AI --> Bus
  DB[(Postgres)]
  UI -- /api --> API --> DB
  Feed <-- /ws --> Hub
  Sim -- one transaction per ball --> DB
  Hub -- old or missing balls --> DB
```

## Where things live

| Path | Job |
|---|---|
| `packages/shared/src/engine.ts` | `applyBall(state, delivery)`: the only code that computes a score |
| `packages/shared/src/predictions.ts` | Which overs are open, buckets and points |
| `packages/shared/src/match.ts`, `messages.ts` | Zod schemas for balls, scores and every WebSocket message |
| `apps/server/src/sim/bowl.ts` | The ball transaction |
| `apps/server/src/sim/simulator.ts` | Timing, the lease, retry and takeover |
| `apps/server/src/realtime/room.ts` | Ordered, gap-free ball log of one match |
| `apps/server/src/realtime/hub.ts` | Clients: replay, live fan-out, slow and dead sockets |
| `apps/server/src/predictions/` | Placing, scoring and ranking predictions |
| `apps/server/src/ai/text-check.ts` | Finds invented numbers and names in LLM text |
| `apps/server/src/ai/commentary*.ts` | Template and AI commentary, and the check that a line is true to its ball |
| `apps/server/src/ai/summary.ts` | Innings summary with three highlights |
| `apps/server/src/ai/ask/` | Question to function to stored data to sentence |
| `apps/server/src/chat/` | Word filter, LLM moderation, saving and broadcasting messages |
| `apps/server/src/llm/` | One interface for all LLM providers: budget, fallback, deadline, schema check |
| `apps/server/src/auth/` | Signup, login, tokens, role guards |
| `apps/web/src/live/feed.ts` | The client side of the realtime protocol |

## The life of a ball

1. The simulator starts a transaction and locks the match row (`FOR UPDATE`).
2. It checks that this process still owns the lease. If not, nothing is written.
3. It picks a delivery and the engine turns the old state into the new one.
4. In the same transaction it inserts the ball with `seq = last_seq + 1`, settles predictions if the over
   ended, and stores the new state.
5. After the commit the ball goes to the bus. The hub serializes it once and sends the same string to every client.
6. Slower work, such as the leaderboard, starts after that and is never awaited.

`seq` never resets. When the demo ends, `current_run` goes up by one and `seq` carries on, which is why
predictions are stored with a `run_no`.

## Never missing a ball

- **Server:** a new client joins the room first and only then is history read. Live balls wait in the
  client's `pending` list until the replay reaches them. Each client has a `lastSentSeq`, and the only
  function that sends balls refuses anything except `lastSentSeq + 1`.
- **Snapshot first:** a client that asks for no history gets a snapshot. Chat or commentary that arrives while it is being read waits in
  `held` and follows it.
- **Memory:** the last 500 balls of a match are kept in memory, so most reconnects do not touch Postgres.
- **Bus:** it may lose messages. The room sees the jump in `seq` and reads the missing balls from Postgres.
- **Client:** it accepts only `lastSeq + 1`, reconnects with `since=lastSeq` and random backoff, and
  fetches any gap over REST.
- **Blocked WebSockets:** after three sockets in a row without a single message, the client asks `/balls?since=` every
  3 seconds and shows "Live (slower connection)". It reads the last 12 balls again each time, because their AI lines come later. It keeps trying the socket. Both ways go through the same
  `lastSeq + 1` rule, so switching between them cannot skip or repeat a ball.

## The match page

From 1100 by 576 pixels everything fits one screen and each panel scrolls inside itself. Smaller windows, and zooming to 200%, use normal
page scroll with tabs. `apps/web/src/view.ts` holds which innings and over the reader looks at, so the chart, the over slider and the
scorecard always agree. It follows the live over until the reader picks another one, or scrolls down in it. The feed starts with 60 balls;
the page then asks for the rest of this match over REST, because the chart needs every over.

## Offline

`apps/web/src/sw.js` stores the app itself (page, scripts, fonts, icons), so it opens without a network. It never touches
`/api`, so an old score cannot pass for a live one. The app saves the last scorecard with its time in the browser about once
a minute. Offline it shows that copy as "Saved scorecard, last updated 14:05", without the live scoreboard.

## One simulator

The lease is an owner id and an expiry on the match row, renewed every 0.5 s and valid for 1.8 s by the
Postgres clock. If the process dies, another one takes the lease and continues from the stored state.
The primary key `(match_id, seq)` makes a doubled ball impossible even if everything else failed.

## The upcoming match

No real match stands behind it, so its start time must never pass. `matches/service.ts`, `startOf`, moves it on by whole days
for every request. Nothing has to be restarted or written for that.

## Predictions

- The next over is open while the current one is played. Over 1 of the second innings is open during the
  whole first innings.
- Placing one takes a shared lock (`FOR SHARE`) on the match row. The ball transaction needs the exclusive
  lock, so an over cannot start between the check and the save.
- A unique index on fan, match, run, innings and over allows one prediction each. Code does not decide that.
- The over's last ball settles it in its own transaction: 10, 3 or 0 points, or `void` for overs never bowled.

## Chat

1. The rate limit (5 in any 10 seconds per fan) counts a message when it arrives, before any slow check.
2. A word filter answers at once. It undoes disguises such as `f u c k`, `sh1t` or `chuuutiya` in English,
   Hinglish and Hindi, and is kept narrow so that "he killed that ball" passes.
3. An LLM judges what is left, for 1.2 seconds at most. The message is sent as JSON data, never as instructions.
4. If the LLM does not answer, a message that passed the filter is posted and rechecked in the background.
   If it turns out abusive, `chat_removed` takes it off every screen.

Blocked messages get 422 and are never stored. The client renders messages as plain text.

## AI: how invented facts are kept out

The LLM never supplies a statistic. Each feature works without any API key.

| Feature | What the LLM may do | What stops a wrong fact |
|---|---|---|
| Commentary | Reword the facts of one ball | A line may use only words from an approved vocabulary (`ai/vocabulary.ts`) and that ball's names. It has no words for things we never supply, such as edges, shots, the keeper or the crowd. Numbers, outcome and roles must match the ball too, and it may not say that an over ended |
| Ask | Choose one of 20 functions and its arguments | Our code runs the function on stored data and builds the sentence. A player the fan did not mention is not accepted |
| Innings summary | Write text with placeholders such as `{top_scorer}` and pick 3 of our highlights | Any number or name of its own is refused. Our code fills in finished phrases that keep a player and their number together |
| Chat moderation | Say yes or no per message | The word filter has already run, and a missing answer never blocks the chat |

**Commentary step by step.** A template line is stored in the ball transaction, so every ball has commentary
from the start. After the broadcast, six balls at a time go to the LLM in one request, which is about 12 seconds of play. A line
that passes the check replaces the template in Postgres and in the hub's memory and is sent as a `commentary`
message. When somebody opens a match that nobody was watching, the last six balls go out at once in one request, at most every two
minutes, so AI lines appear within seconds. A fan who gets the balls by polling counts as watching for 15 seconds after each request
(`realtime/hub.ts`, `polled`). After 20 seconds, or when nobody watches or the budget is used up, the template stays. The stored
`commentary_source` says which one it is.

**Budgets.** `llm/budget.ts` limits requests per minute and per day for each provider. 40% is reserved for people
who are waiting (chat, Ask). Commentary also gets its daily share little by little, so one
open tab cannot use it up in an hour: a quarter can be saved up, the rest arrives evenly over the day. A 429 pauses that provider for as long as it asks, and the other one is used.

## Security

Passwords are argon2id hashes. Tokens are HS256 JWTs valid for 24 hours that hold only the user id; the
role is read from Postgres on every request. Signup always creates a fan. Every input goes through Zod,
errors have one shape and never include a stack trace, and Helmet sets a content security policy.

## Known limits

- One instance. The bus is in-process, and a second instance would learn of balls from Postgres up to a few seconds late.
- After a hard crash the next ball can be 4 to 5 s late, because the lease has to expire first. No ball is lost.
- Free LLM plans are small (Groq: 100 requests a day). With the default budgets and two Gemini models, about 35 minutes of watching get AI lines throughout, after that roughly one ball in ten.
- The commentary check compares words, not meaning. It refuses some good lines, and moods such as "under pressure" are the model's own colour, not data.
- `balls` grows by about 8 MB a day and is never pruned, because `since` must be able to return every ball.
