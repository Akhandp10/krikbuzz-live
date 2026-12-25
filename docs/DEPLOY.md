# Deploying on Render's free plan

One Docker web service and one Postgres in Singapore, described in [`render.yaml`](../render.yaml). Nothing here costs money.
If Render ever shows a price or asks you to pick a paid plan, stop.

## What the free plan means for this app

From Render's docs on 2026-12-26 ([free plan](https://render.com/docs/free), [deploys](https://render.com/docs/deploys),
[bandwidth](https://render.com/docs/outbound-bandwidth)):

| Limit | What it means here |
|---|---|
| 512 MB memory, 0.1 CPU | See "Measured" below |
| Sleeps after 15 minutes without incoming traffic, takes about a minute to wake | The demo pauses while asleep and carries on at the next `seq`. The web client sends a message every 4 minutes, so it stays awake while somebody watches |
| 750 hours a month | Enough for one service around the clock (744 hours), not for two |
| 5 GB outgoing traffic a month. Without a payment method, services are suspended when it is used up | One viewer uses roughly 1.5 MB an hour. REST answers are compressed. Avoid running the load test against the live link again and again |
| Database: 1 GB, **expires 30 days after creation**, no backups | Move the data before that day, see below |
| One free database per workspace | The old one has to be deleted before the new one can be created |
| May be restarted at any time | The match continues from the database |

## Storage

Measured with 1,280,000 real simulated balls, which is 37 days of non-stop play (26 December to 31 January):

| | Bytes per ball, indexes included | 1.28 million balls |
|---|---|---|
| Before | 898 | about 1.15 GB (calculated) |
| Now | 226 | 277 MB, whole database 285 MB (measured) |

## First deployment

1. Sign up at [render.com](https://render.com) with GitHub. Stay on the **Hobby** workspace, which is free.
2. **New > Blueprint**, connect `Akhandp10/krikbuzz-live`, branch `main`.
3. Render reads `render.yaml` and lists `krikbuzz-live` and `krikbuzz-db`. **Check that both say Free.**
4. Enter the secrets it asks for: `ADMIN_EMAIL`, `ADMIN_PASSWORD` (8 characters or more) and `GEMINI_API_KEY`. The other values
   are set by the Blueprint, and `JWT_SECRET` is generated.
5. **Apply.** The first build takes several minutes. On its first start the app creates the tables and the matches.
6. Note the date in the dashboard on which the database expires, and set a reminder five days before it.

Then check the live link:

```bash
npm run test:contract -- --url https://<your-app>.onrender.com      # with CONTRACT_ADMIN_EMAIL and CONTRACT_ADMIN_PASSWORD
npm run test:load -- --url https://<your-app>.onrender.com --clients 50 --duration 120
```

**Client addresses.** Open `https://<your-app>.onrender.com/api/health/details`. `yourIp` must be your own public address, as shown
by any "what is my IP" page. If it is not, change `TRUST_PROXY_HOPS` in `render.yaml`: count from the right in `forwardedFor`
until you reach your address. A wrong value makes all visitors share one rate limit.

**Keeping it awake.** `demo` can only be live while the service is awake. A free uptime monitor that requests `/api/health` every
5 to 10 minutes prevents sleeping. Render's docs neither forbid nor recommend this.

## Later deployments

Push to `main`. Render deploys once GitHub Actions has passed. The new version starts first and takes over the traffic, and
the old one stops about a minute later. Migrations run at startup behind a lock. During that minute the old version still
bowls, and the new one reads the balls from the database every half second.

A migration must therefore work with the previous version of the code too: add first, remove in a later deployment.

## Moving to a new database before the free one expires

Do this **before** the expiry date. An expired database cannot be read any more, not even for a backup, unless you pay.
You need Docker, and about 20 minutes. The site is offline during steps 2 to 7.

1. Practise with today's data at any time: steps 3 and 4 change nothing if you resume the app afterwards.
2. In Render, open `krikbuzz-live` and choose **Suspend**. Balls bowled after the backup would be lost, and their numbers would be
   given to other balls later. The script refuses a backup if the data still changes.
3. Open `krikbuzz-db`, add your own IP address under **Networking > Inbound IP rules**, and copy the **External Database URL**.
   ```bash
   DB_URL='<external url>?sslmode=require' scripts/move-db.sh backup
   ```
4. Prove that the backup can be restored. This uses a throwaway local Postgres with 256 MB of memory:
   ```bash
   scripts/move-db.sh check backups/<file>.dump
   ```
   Continue only if it says `VERIFIED`. Copy the two backup files somewhere safe. They contain email addresses, so keep them private.
5. Delete the old database `krikbuzz-db` in Render. Then open the Blueprint and choose **Manual Sync**, which creates it again.
   **Check that it says Free.**
6. Allow your IP address on the new database, copy its external URL, and load the data:
   ```bash
   DB_URL='<new external url>?sslmode=require' scripts/move-db.sh restore backups/<file>.dump
   ```
   It refuses a database that is not empty, and says `VERIFIED` only if every table is identical.
7. Check that `DATABASE_URL` of `krikbuzz-live` points to the new database, then **Resume** the app. If it started before the data was
   loaded, it has created its own tables: suspend it, delete and recreate the database, and repeat step 6.
8. Remove your IP address from the inbound rules again. The demo continues with the next `seq`.

## Measured under these limits

`TODO: memory, latency and sudden-restart results with 0.1 CPU, 512 MB and a 256 MB Postgres.`
`TODO: local test of the move with the final script.`
