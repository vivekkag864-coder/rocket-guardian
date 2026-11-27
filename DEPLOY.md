# Deploying the Rocket Guardian server (staging, then production)

Nothing here has been run against a real host by the code author. Each step
is yours to do, in your own Render and Google accounts. Never put secrets in
the repository or in `online-config.js`: only in Render's Environment
settings.

## 1. Host and disk

- `render.yaml` describes the service:
  - a paid instance (`plan: starter`);
  - a 1 GB disk at `/var/data`;
  - `DATA_DIR=/var/data`;
  - `STORE=sqlite`.
- Render's rules for disks ([docs](https://render.com/docs/disks)):
  - only paid services can have one;
  - a disk prevents zero-downtime deploys (each deploy stops the server for
    a moment);
  - a service with a disk can't run more than one instance;
  - Render snapshots the disk every 24 hours and keeps each snapshot 7 days.
- Make **two** services from the blueprint: `star-defender-staging` and
  `star-defender` (production). Each gets its own disk, keys and secrets.

## 2. Secrets (Render > service > Environment)

| Setting | What | Where it comes from |
|---|---|---|
| `ENTITLEMENT_PRIVATE_KEY` | Server signing key (secret) | `node tools/make-keys.js` on your own computer. The public half goes in `online-config.js`. |
| `LEDGER_KEY` | Audit-trail key (secret) | A long random string you generate |
| `GOOGLE_CLIENT_IDS` | Your OAuth **web** client id | `android/GOOGLE_SIGNIN_SETUP.md` |
| `FACEBOOK_APP_ID` | Your Meta app id (public) | `android/FACEBOOK_LOGIN_SETUP.md` |
| `FACEBOOK_APP_SECRET` | Your Meta app secret (**secret**, server only) | `android/FACEBOOK_LOGIN_SETUP.md` |
| `PLAY_PACKAGE_NAME` | Your app's package name | Play Console |
| `PLAY_SERVICE_ACCOUNT_JSON` | Service account with Play Developer API access (secret) | Google Cloud > IAM; grant it in Play Console > API access |
| `RTDN_OIDC_AUDIENCE`, `RTDN_OIDC_EMAIL` | Pub/Sub push authentication | `SECURITY.md` |
| `DIAMOND_PRODUCTS`, `COIN_PRODUCTS` | `product_id:amount,...` | Your Play Console product ids |
| `OWNER_ACCOUNT_IDS`, `OWNER_PASSWORD_HASH`, `OWNER_TOTP_SECRET` | Owner tools: set all three | `tools/owner-password.js`, `tools/owner-totp.js` |

## 3. Staging first

1. Deploy `star-defender-staging` from the blueprint and set its secrets.
   Use a separate signing key from production.
2. Point a **test build** of the app at it:
   - put the staging URL and key in `online-config.js`;
   - `node tools/build-android-assets.js`;
   - build in Android Studio.
3. Check, with licence testers:
   - **Sign-in:** Google sign-in works; so do a guest account, linking a
     guest to Google, logout, and reinstalling then signing in.
   - **Star Pass:** buy it, uninstall, reinstall, sign in: the pass comes
     back. Refund it in Play Console: the pass ends.
   - **Packs:** buy a diamond pack. Then restart the service in Render
     (Manual Deploy > Restart): the diamonds are still there.
   - **Redeploy:** deploy a new commit: accounts and wallets are still there.
   - **Data check:** run `node tools/check-data.js /var/data` from the
     service's Shell tab. It must say OK.

## 4. Production

Only after staging passes, and only with your approval:
- deploy `star-defender` with its own secrets;
- set `online-config.js` to the production URL and public key;
- build the release `.aab`;
- upload it to closed testing.

## 5. Backups and restore

- **Automatic, on the disk:** a consistent copy of the database every hour
  (`/var/data/backups/game-<time>.db`, 48 kept; change with `BACKUP_KEEP`
  and `BACKUP_EVERY_MS`). Render's daily disk snapshots come on top.
- **Offsite:** these copies are on the same disk as the data. Download one
  regularly to storage you control, encrypted. At minimum, weekly and
  before every release:

  ```
  node tools/store-export.js /var/data
  ```

  This writes an `accounts-export-<time>.json`.
- **Restore:**
  1. Stop the service (suspend it in Render).
  2. In its Shell:

     ```
     node tools/store-restore.js /var/data backups/game-<time>.db
     ```

     The current database is kept beside it as
     `game.db.before-restore-<time>`.
  3. Start the service.
  4. Run `node tools/check-data.js /var/data`.
- **Damaged database:** if the database is damaged at start, the server
  moves it aside and loads the newest good backup by itself.

## 6. Going back to the JSON store (rollback)

1. Run `node tools/store-export.js /var/data /var/data/accounts.json.new`.
2. Stop the service.
3. Move `accounts.json.new` to `accounts.json`.
4. Set `STORE=json` and start the service.

The first start with `STORE=sqlite` imports `accounts.json` and leaves the
file untouched.

## 7. Known limits

- **One instance:** the server can't scale out while it uses a disk. Load-test
  staging before a big launch.
- **Experimental database module:** `node:sqlite` is marked experimental in
  Node 22 (a warning is printed at start). The project's tests pass on Node
  22.22. Pin `NODE_VERSION` and test before changing it.
