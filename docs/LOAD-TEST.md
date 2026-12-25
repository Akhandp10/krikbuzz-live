# Load test results

Command: `npm run test:load -- --url <base> --clients 50 --duration 120`

All runs so far are LOCAL (server, Postgres in Docker and clients on one MacBook Air, 2026-12-25), so
the latency excludes any real network. The live link still has to be measured.

| Run | Balls | Delivered (live) | Cuts | Missed | Duplicate | p50 / p95 / max | Longest gap between balls | Result |
|---|---|---|---|---|---|---|---|---|
| 50 clients, 120 s | 48 | 2430 (2204) | 121 | 0 | 0 | 0.5 / 3.5 / 7.5 ms | 2574 ms | pass |
| 50 clients, 45 s, SIGTERM and restart halfway | 19 | 1200 (828) | 42 + all by restart | 0 | 0 | 1.5 / 4.5 / 5.5 ms | 2514 ms | pass |
| 50 clients, 45 s, SIGKILL and restart halfway | 16 | 810 (723) | 44 + all by crash | 0 | 0 | 1.5 / 3.5 / 4.5 ms | 7480 ms | fails the 3 s ball-gap check |

The crash run loses nothing, but the dead process still holds the simulator lease until it expires
(`LEASE_TTL_MS`, 6 s), so the next ball is late. A graceful stop releases the lease at once.
