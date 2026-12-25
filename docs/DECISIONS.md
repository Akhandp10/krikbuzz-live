# Decisions

Each entry: what we chose and why.

- **TypeScript 6.0, not 7.** `typescript-eslint` 8 supports TypeScript below 6.1 only.
- **The shared package exports TypeScript source.** Vite, Vitest, tsx and esbuild all read it directly, so there is no build order to manage. esbuild bundles it into the server for production.
- **Migrations run when the server boots**, behind a transaction-scoped advisory lock, so overlapping deploys are safe. Set `MIGRATE_ON_START=false` to run them by hand.
- **Unreadable or oversized request bodies return 400**, because the contract lists no 413.
- **Signup returns 201.** The contract names no status; a new account is a created resource.
