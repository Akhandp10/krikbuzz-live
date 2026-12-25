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
