# Load test results

Command: `npm run test:load -- --url <base> --clients 50 --duration 120`

## Live link, final runs (2026-12-26)

Clients on a laptop in India, server on Render's free plan in Singapore. From the second run on, the contract test ran at the same time. The last run tests the final code.

| Clients | Duration | Balls | Delivered (live) | Cuts | Missed | Duplicate | p50 / p95 / max | Longest gap | Result |
|---|---|---|---|---|---|---|---|---|---|
| 50 | 120 s | 53 | 2900 (2356) | 130 | 0 | 0 | 85.5 / 165.5 / 495.5 ms | 2307 ms | pass |
| 50 | 120 s | 53 | 2900 (2349) | 129 | 0 | 0 | 83.0 / 173.0 / 512.0 ms | 2372 ms | pass |
| 50 | 120 s | 53 | 2900 (2379) | 128 | 0 | 0 | 86.5 / 112.5 / 637.5 ms | 2304 ms | pass |
| 50 | 120 s | 53 | 2900 (2365) | 132 | 0 | 0 | 86.0 / 117.0 / 213.0 ms | 2384 ms | pass |
| 50 | 120 s | 53 | 2900 (2386) | 130 | 0 | 0 | 86.5 / 137.5 / 572.5 ms | 2307 ms | pass |

## Local runs

All other runs here are LOCAL (server, Postgres in Docker and clients on one MacBook Air, this table from 2026-12-25), so
their latency excludes any real network.

| Run | Balls | Delivered (live) | Cuts | Missed | Duplicate | p50 / p95 / max | Longest gap between balls | Result |
|---|---|---|---|---|---|---|---|---|
| 50 clients, 120 s | 48 | 2430 (2204) | 121 | 0 | 0 | 0.5 / 3.5 / 7.5 ms | 2574 ms | pass |
| 50 clients, 45 s, SIGTERM and restart halfway | 19 | 1200 (828) | 42 + all by restart | 0 | 0 | 1.5 / 4.5 / 5.5 ms | 2514 ms | pass |
| 50 clients, 45 s, SIGKILL and restart halfway | 16 | 810 (723) | 44 + all by crash | 0 | 0 | 1.5 / 3.5 / 4.5 ms | 7480 ms | fails the 3 s ball-gap check |

That crash run used the old lease (6 s, renewed by each ball). The lease now lasts 1.8 s and is renewed
every 0.5 s on its own timer:

| Run after the lease change | Result |
|---|---|
| 50 clients, 45 s, one instance, SIGKILL and restart halfway | pass: 0 missed, 0 duplicate, longest gap between balls 2506 ms |
| `npm run test:crash`: lease takeover by a standby, 8 kills | 1538 / 1661 / 1908 ms (min / median / max) |
| `npm run test:crash`: process start to first healthy answer, 8 starts | 406 / 455 / 459 ms |
| `npm run test:crash`: longest gap between balls | 4032 ms, no ball lost or repeated |

The worst case is a kill just before a ball is due: up to 2.5 s already waited, plus the takeover. So a
hard crash can still exceed 3 s between balls, by about a second or two.

## Phase 6: the production Docker image (2026-12-26, still local)

50 clients, 120 s, against the container: 48 balls, 2650 delivered (2200 live), 127 random cuts,
0 missed, 0 duplicate, p50 / p95 / max 2.5 / 4.5 / 6.5 ms, longest gap between balls 2509 ms. Pass.
The container used 69 MB of memory afterwards.

Storage at that time: about 1.1 KB per ball including indexes. It has been reduced since, see `docs/DEPLOY.md`.

## Phases 7 to 10: Docker image, still local (2026-12-26)

| After phase | Duration | Balls | Delivered (live) | Cuts | Missed | Duplicate | p50 / p95 / max | Longest gap |
|---|---|---|---|---|---|---|---|---|
| 7 predictions | 60 s | 24 | 1325 (1099) | 57 | 0 | 0 | 3.5 / 5.5 / 7.5 ms | 2506 ms |
| 8 chat | 60 s | 24 | 1300 (1093) | 67 | 0 | 0 | 3.5 / 5.5 / 8.5 ms | 2506 ms |
| 9 AI features, no LLM key set | 120 s | 48 | 2475 (2183) | 134 | 0 | 0 | 1.5 / 4.5 / 7.5 ms | 2512 ms |
| 10 UI polish | 60 s | 24 | 1450 (1105) | 58 | 0 | 0 | 3.5 / 6.5 / 9.5 ms | 2507 ms |

## Growth with the number of clients (2026-12-26, local)

Production build without Docker, server and clients on the same MacBook Air, 25 s each. CPU is what the server
process used, including connecting clients and replays. A ball message has 844 bytes on average, 921 at most (32 balls).

| Clients | Delivered | Cuts | Missed | p50 / p95 / max | Server CPU | Server memory |
|---|---|---|---|---|---|---|
| 50 | 510 | 16 | 0 | 2.5 / 4.5 / 6.5 ms | 0.41 s | 132 MB |
| 500 | 5600 | 179 | 0 | 7.5 / 16.5 / 19.5 ms | 0.82 s | 106 MB |
| 1000 | 12200 | 359 | 0 | 11.5 / 25.5 / 32.5 ms | 1.13 s | 154 MB |
