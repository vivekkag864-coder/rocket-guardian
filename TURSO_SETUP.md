# Turso: free player database for the game server

Render's free plan wipes its files on every restart, so the server keeps
player data (accounts, wallets, purchases, the leaderboard) in a free Turso
database instead (`server-store-turso.js`).

## Live setup (28 November 2026)

| Render setting | Value |
|---|---|
| `STORE` | `turso` |
| `TURSO_DATABASE_URL` | `libsql://rocket-guardian-vivekkag864-coder.aws-ap-south-1.turso.io` (Mumbai) |
| `TURSO_AUTH_TOKEN` | a Read & Write token from the Turso dashboard. **Secret**, only in Render. |

Checked live: after a server restart the log shows `[store] Turso …: 1 accounts … loaded`.

## Making a new token (if one leaks)

1. app.turso.tech → Databases → **rocket-guardian** → **Invalidate tokens**
   (the ⋯ menu or Settings). Every old token stops working.
2. **Create Token** → Read & Write → No expiration → copy it.
3. Render → rocket-guardian-server → Environment → Edit → replace
   `TURSO_AUTH_TOKEN` → **Save, rebuild, and deploy**.

The game is offline for the minute between steps 1 and 3.

## Limits (free plan)

500 million rows read, 10 million rows written and 5 GB a month. The server
loads everything once at start and writes only changed players, every 30
seconds (`STORE_SAVE_MS`), so that's roughly 100 players playing
continuously, all month. Paid packs are always written at once. Watch the
**Writes** bar on the Turso dashboard. Before it gets close, upgrade Turso
(Developer plan) or move to Render Starter + disk (`STORE=sqlite`).

## Backups

The **Export Database → Download SQLite File** button on the Turso database
page gives a full copy. Download one before big changes.

## If the server won't start

The log says `The Turso database could not be loaded: …`:

- `refused the token`: the token is wrong or was invalidated. Make a new one (above).
- `HTTP 5xx` / network: Turso is down for a moment. The server retries and
  then exits, and Render starts it again.
