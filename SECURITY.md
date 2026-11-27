# Star Defender security: how it works, setup, testing, what's left

`SECURITY_AUDIT.md` lists the problems that were found. This file explains how
the protections work, how to switch them on, how to test them and what they
still can't stop.

The rule everything follows: **the game server decides, the game only
displays.** Anything that costs money, anything other players can see, and
(since the second round) every coin, key, shop item and upgrade is kept and
checked on the server. Single-player runs still happen on the phone, so what
the phone reports earning offline is believed only up to a daily limit.

---

## 1. How it works

### Accounts
- On first connect the server issues an account: an id (`a_...`) and a random
  256-bit secret.
  - The game keeps both in its save.
  - The server keeps only a SHA-256 hash of the secret, in `DATA_DIR/accounts.json`.
  - Every connection proves the account with the secret (constant-time comparison).
- Device ids, package names and the old client-chosen player ids are **not**
  identity any more.
- Limits: 12 new accounts per address per hour (`NEW_ACCOUNTS_PER_IP_HOUR`),
  200,000 accounts in total (`MAX_ACCOUNTS`).

### Account recovery
**Settings > Recovery code** (shown when the game is connected to your server).

- **Show recovery code** shows (and copies) `SD1.<account id>.<secret>`.
- **Use code** on another phone, or after a reinstall, signs that phone into
  the account: coins, items, upgrades and the Star Pass come back, because
  they are kept on the server. A wrong code changes nothing.
- **New code** makes a new secret at once. The old code stops working and
  every other phone signed in with it is signed out (3 new codes an hour at
  most). Use it if the code may have leaked.

### The owner role
The server decides who the owner is. Nothing the game sends can make an account
an owner (no `isAdmin`, `isOwner`, `role` or `ownsItem` field is read), and
there is no hidden backdoor.

- **`OWNER_ACCOUNT_IDS`:** your account id(s). Find yours under **Settings >
  Online account** in the game.
- **`OWNER_PASSWORD_HASH`:** the owner account must also log in with the owner
  password; the login lasts 30 minutes. Make the hash with
  `node tools/owner-password.js`; only the scrypt hash is stored.
- **`OWNER_TOTP_SECRET` (two-step login):** the login also needs the 6-digit
  code from an authenticator app (standard TOTP: Google Authenticator,
  Microsoft Authenticator, 1Password...). Make the secret with
  `node tools/owner-totp.js`, which also prints the setup key and an
  `otpauth://` link. Each code works once; one 30-second step of clock drift
  either way is allowed. A secret that is set but broken refuses every owner
  login (it fails closed).
- Wrong passwords or codes lock that address and that account out after 10
  tries in an hour.
- With all three set, owner access needs the owner account's secret (on your
  phone), the password **and** the code from your authenticator.
- Every owner request is checked on the server each time, and every owner
  action is written to the server log (`[owner] ...`).

### Owner tools
**Settings > Owner tools**, shown only on the owner account. Hiding it is only
for convenience; the server is what refuses everyone else.

- Server status. Find a player.
- Give an owner-only or Star Pass item to an account, or take it back.
- Set who can use an item: owner only, Star Pass, buyable with coins, earned in
  play, free, or the game default.
- **Wallets (support):** view a player's wallet, add or take coins, put a shop
  item in the wallet or take it out (for example to restore a purchase after a
  problem).
- Ban or unban an account. Remove an entry from the leaderboard.

### Server wallet (coins, keys, shop items, upgrades)
With secure mode on (section 3), the wallet lives on the server, per account:
coins, revive keys, coin-shop skins, guns and ships, the three challenge
skins, gun levels and rocket upgrades (`server-wallet.js`, rules in
`economy-core.js`).

- **The game shows the wallet the server signed** (Ed25519, like the
  entitlement) and rebuilds coins, items and levels from it on every start.
  Editing coins, owned items, keys or levels in saved data shows nothing: the
  next start puts the signed values back.
- **Buying and upgrading happen on the server** (`wallet:buy`,
  `wallet:upgrade`, `wallet:keys`). The price comes from `economy-core.js`, never
  from the game, and the server checks its own coin count. These need a
  connection; offline the shop says "Connect to the internet to buy. Your coins
  are kept safe on your account."
- **Rewards the server can't watch** (single-player runs, missions, level-ups,
  the daily spin, supply crates, challenges, the Star Pass chest, Paradox) are
  sent as events, each with a random id so a resend is never counted twice.
  They show in the coin count at once, also offline, and count when the phone
  reconnects, **up to a daily limit**:
  - `DAILY_COIN_CAP` coins a day (default 100,000; 150,000 with the Star Pass,
    `PASS_COIN_FACTOR`). Unused allowance carries over up to `COIN_BANK_DAYS`
    (3) days, so a weekend offline still counts. The allowance runs on the
    server's clock; the phone's clock is ignored.
  - Each event is capped by its kind (one run at most 40,000, one spin at most
    4,000, the chest 500 and once a day with the pass only, and so on).
  - Supply crate items: 3 a day, and only items a crate can give. Challenge
    items: each challenge's own reward, once. Revive keys from play: 3 a day.
  - Coins over the limit are dropped and the game says so ("Daily coin limit
    reached").
  - Events from an editor (unknown kinds, Star Pass or owner items, made-up
    sources) are refused.
- **Online match coins** are worked out by the server from the match it ran
  and put into the wallet directly (at most `MATCH_COIN_CAP`, 5,000, a match
  and `ONLINE_COIN_CAP`, 60,000, a day).
- **Spending during a run** (buying a revive key while going down) works
  offline too: a spend can only take from the wallet.
- **The first start after this update** moves what the phone had saved to the
  server, **once per account and capped** (`LEGACY_COIN_CAP` 100,000 coins,
  `LEGACY_KEY_CAP` 10 keys, items up to `LEGACY_ITEM_VALUE_CAP` 2,500,000 coins of
  shop value, cheapest first, with their upgrade levels). Star Pass and owner
  items are never imported. Set `LEGACY_IMPORT_UNTIL` (a date) to stop imports
  once your players have updated, so a fresh install with an edited save gets
  nothing.
- **If the server ever loses its data** (a host without a disk, a bad
  restore), the game still has the last wallet the server signed for its old
  account. The new account gets that wallet back in full, once, and only when
  the old account really is gone, so a live account's wallet can't be copied.
- **Reset Save** keeps the coins and shop items on the account (they were paid
  for) and resets the rest.
- **What others see online** follows the wallet: a coin-shop or challenge skin
  that isn't in the account's wallet shows as Nova Wing (the Star Pass still
  opens everything).

### Items and their access classes
Every item has an access class, defined in `security-core.js`:

| Class | Items |
|---|---|
| free | Nova Wing |
| purchasable | The 14 coin-shop skins and the ships (bought with coins from the server wallet) |
| earnable | The 3 Mythic challenge skins (won in play, kept in the server wallet) |
| pass | The 25 Celestial skins (need a server-verified Star Pass) |
| owner | **The Architect** (owner-only skin), and **any item not listed** (deny by default) |

- Owner overrides from the owner tools take priority over the defaults.
- **Online and on the leaderboard,** the server checks every skin a player shows:
  - a pass or owner skin the account isn't entitled to, or a shop skin that
    isn't in its wallet, is shown as Nova Wing;
  - the Star Pass crown comes from the verified subscription, never from the game.
- **In the game,** pass and owner items unlock only with a **signed entitlement**:
  - the server signs `{account, role, pass expiry, grants, item rules}` with Ed25519;
  - the game checks the signature with the public key in `online-config.js`,
    using TweetNaCl in `vendor/` (works in old WebViews and offline);
  - an entitlement lasts 3 days (`ENTITLEMENT_DAYS`) and is renewed whenever the
    game is online.
  - Every signed message says what it is (`kind`), so a wallet can't be passed
    off as an entitlement or the other way round.
- **Online, every gun is open to every pilot** (the fair-duel rule), so guns
  aren't checked in matches.

### Trusted time (the clock trick)
- The Star Pass expiry, entitlements and the daily rewards (spin, chest,
  daily missions) use a trusted time instead of the phone's clock. It is never
  earlier than the newest clock reading the game has seen, or the time on
  anything the server signed. Turning the clock back therefore doesn't keep an
  expired pass or bring a daily reward back.
- Turning the clock forward only moves the game ahead; rewards from that are
  still limited by the server wallet's daily allowance, which runs on the
  server's clock.
- When the server's time and the phone's clock agree again, an earlier wrong
  reading (a clock set far ahead by mistake) is forgotten.

### Blocking modified apps (Play Integrity)
`INTEGRITY_MODE` on the server: `off` (default), `log` or `enforce`.

1. The game asks the server for a one-time nonce (`integrity:nonce`).
2. The Android app's `IntegrityBridge.kt` asks Google Play for an integrity
   token for that nonce.
3. The server sends the token to Google (`decodeIntegrityToken`, with the same
   service account) and checks the verdict itself: our package name, **the app
   recognized by Google Play** (not a modified copy), a device that **meets
   device integrity**, the nonce it just issued to this account (each works
   once), a fresh timestamp, and optionally your signing certificate
   (`INTEGRITY_CERT_SHA256`) and a Play licence (`INTEGRITY_REQUIRE_LICENSED=1`).
4. A pass lasts `INTEGRITY_HOURS` (12).

- `log`: checks and logs failures, blocks nothing. Use it first.
- `enforce`: **leaderboard scores, ranked Quick Match and rewards from offline
  play need a passing check.** A modified app can still play solo, and its
  rewards wait on the phone instead of reaching the wallet. Buying with coins
  already on the server still works.
- **The web version can't pass** (there is no Play app), so with `enforce` the
  leaderboard and ranked play are for the Play app only. The claude.ai build
  has no server and isn't affected.

### Star Pass (Google Play subscription)
1. The phone's Play Billing passes the purchase token to the game. The bridge
   decides nothing.
2. The game sends the token to the server (`pass:verify`).
3. The server asks the **Google Play Developer API**
   (`purchases.subscriptionsv2.get`) with your service account, checks the
   package name, product and state, and acknowledges the purchase.
4. The Star Pass is active for these states:
   - `ACTIVE`, `IN_GRACE_PERIOD`, and `CANCELED` until the paid month ends: **on**;
   - `EXPIRED` (including refunds with revoke), `ON_HOLD`, `PAUSED` and `PENDING`: **off**.
5. **Each purchase token is tied to one account.**
   - New purchases carry a hash of the account id as `obfuscatedAccountId`.
   - A token moves to a different account only if it was bought for that
     account, or the old account has been away for 30 minutes (an uninstalled
     game), or the link is a day old.
6. **Changes from Google** (renewals, cancellations, refunds, revokes) arrive as
   real-time developer notifications at `/api/play/rtdn`.
   - That URL only accepts requests carrying `RTDN_SECRET`.
   - Passes close to renewal are also re-checked every 30 minutes.
7. The server holds the service-account key only in its environment. The app
   never sees it.

### Multiplayer
- **Online matches run on the server** (`arena-core.js`). Players only send
  controls (stick direction in -1..1, fire on or off).
  - Movement speed, damage, hits, kills, rounds and winners are all worked out
    on the server, so impossible movement, edited damage and fake wins can't
    be sent.
- **Duel ratings** are kept per account on the server.
  - Matchmaking ignores the rating a client claims.
  - A duel is rated once, when it changes to "ended", and the rematch has its own ending.
  - **Win trading:** the same two accounts get at most `PAIR_GAMES_PER_DAY` (5)
    rated and paid duels against each other a day; after that their duels
    still play, unrated and unpaid.
  - Guests (old game versions) play unrated.
- **Leaderboard:**
  - only accounts can post;
  - each run needs a **ticket** handed out when it starts, and each ticket posts one score;
  - the **server's** clock decides how long the run was, and the score (at most
    4,000 points a second) and wave (at least 12 seconds a wave) must fit that time;
  - **live checkpoints:** the live score updates the game sends during the run
    are kept with the ticket, timed by the server. Between two checkpoints the
    score may grow only as fast as that rate allows, and a stretch without
    updates counts for at most 60 seconds. So a big score has to be reported as
    it grows, in real time, instead of being made up at the end;
  - a player can post once every 4 seconds;
  - public rows carry an opaque id, never the account id.
- **Limits:**
  - per-connection message limits for each kind of request (rooms, queue,
    profile, pass, owner, wallet, integrity, recovery codes);
  - 64 KB per message, including messages split into fragments;
  - 24 connections per address (`MAX_CONN_PER_IP`).

### HTTP
- A malformed URL can't crash the server.
- Only the game's own files are served (an allowlist). Server code, tests,
  tools, docs, `data/` and dotfiles return 404.
- Security headers on every response: Content-Security-Policy, `nosniff`,
  `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy`.
- Optional `ALLOWED_ORIGINS` for WebSocket origins.

### Account data on the server
- `DATA_DIR/accounts.json` is written atomically (a temporary file, then a
  rename), with owner-only file permissions.
- Every hour a copy goes to `DATA_DIR/backups/` (the newest `BACKUP_KEEP`, 48,
  are kept).
- If `accounts.json` can't be read, the server **doesn't start empty over it**:
  the damaged file is kept as `accounts.json.damaged-<time>` and the newest
  good backup is loaded.

---

## 2. Server settings (environment variables)

Set these in your host's dashboard (Render > Environment). **Never commit them**:
`.env` files, `*.jks`, `keystore.properties` and `service-account*.json` are in
`.gitignore`.

| Variable | Needed for | What to put |
|---|---|---|
| `ENTITLEMENT_PRIVATE_KEY` | secure mode | `node tools/make-keys.js` prints it. Its public half goes in `online-config.js`. Keep it the same forever: wallets and entitlements are signed with it. |
| `OWNER_ACCOUNT_IDS` | owner tools | Your account id from Settings > Online account (comma-separated if several) |
| `OWNER_PASSWORD_HASH` | owner tools | `node tools/owner-password.js` |
| `OWNER_TOTP_SECRET` | owner two-step login (recommended) | `node tools/owner-totp.js` |
| `PLAY_PACKAGE_NAME` | Star Pass, Play Integrity | Your app's package name, e.g. `com.vivek.rocketguardian` |
| `PLAY_SERVICE_ACCOUNT_JSON` | Star Pass, Play Integrity | The service account key JSON (whole text, or base64) |
| `PLAY_PRODUCT_ID` | Star Pass | `star_pass_monthly` (the default) |
| `RTDN_SECRET` | refunds and cancels | A long random string (`openssl rand -hex 24`) |
| `INTEGRITY_MODE` | blocking modified apps | `off`, `log` or `enforce` (section 1) |
| `INTEGRITY_CERT_SHA256` | Play Integrity (optional) | `node tools/cert-digest.js <SHA-256 from Play Console>` |
| `INTEGRITY_DEVICE`, `INTEGRITY_REQUIRE_LICENSED`, `INTEGRITY_HOURS` | Play Integrity tuning | `device` (default), `basic` or `strong`; `1` to require a Play licence; hours a pass lasts (12) |
| `DAILY_COIN_CAP`, `PASS_COIN_FACTOR`, `COIN_BANK_DAYS`, `CRATES_PER_DAY`, `KEYS_PER_DAY`, `SPINS_PER_DAY` | offline reward limits (keys: level-ups, spins and rewarded ads together; spins: Daily Spin prizes) | 100000, 1.5, 3, 3, 6, 15 |
| `ONLINE_COIN_CAP`, `MATCH_COIN_CAP`, `PAIR_GAMES_PER_DAY` | online coins, win trading | 60000, 5000, 5 |
| `LEGACY_COIN_CAP`, `LEGACY_KEY_CAP`, `LEGACY_ITEM_VALUE_CAP`, `LEGACY_IMPORT_UNTIL` | the one-time import of old saves | 100000, 10, 2500000, a date such as `2027-01-31` |
| `TRUST_PROXY` | behind Render / a proxy | `1` (already in `render.yaml`) |
| `DATA_DIR` | keeping accounts and wallets | A **persistent disk** path, e.g. `/var/data` |
| `BACKUP_KEEP` | account backups | How many hourly backups to keep (48) |
| `MAX_CONN_PER_IP`, `NEW_ACCOUNTS_PER_IP_HOUR`, `MAX_ACCOUNTS`, `ALLOWED_ORIGINS`, `ENTITLEMENT_DAYS` | tuning | See section 1 |

`/api/status` shows which parts are switched on (`secure: { signing, pass,
owner, ownerTwoStep, wallet, integrity }`), without showing any values.

**Important: use a disk.** Render's free plan has no disk, so `accounts.json`
(with every wallet) and the leaderboard are lost on every deploy or restart.
The game brings each player's last signed wallet back to a new account
automatically (section 1), Star Passes re-link from their Play purchase, but
ratings reset and **your owner account id changes** (update
`OWNER_ACCOUNT_IDS`). Coins earned after a player's last sync before the loss
are lost. For a public release use a paid instance with a disk (set
`DATA_DIR`) and keep copies of `DATA_DIR/backups/` somewhere else too.

---

## 3. Switching on secure mode

**Order matters.** Finish the Google Play setup (section 4) on the server
**before** you ship an app with the public key. Once the key is in the app,
only the server can turn the Star Pass on and only the server can sell items.

1. Run `node tools/make-keys.js` on your own computer. It writes the private
   key to `keys/entitlement-private.env` (only you can read it; `keys/` is in
   `.gitignore`) and prints only the public key. It refuses to overwrite an
   existing key file, because a new key signs every player out.
2. Copy the `ENTITLEMENT_PRIVATE_KEY=...` line from that file into the server's
   environment (Render > your service > Environment), then move the file into
   a password manager. Never commit it, paste it in a chat or put it in the app.
3. Put the printed `window.STAR_DEFENDER_PUBLIC_KEY = "...";` line in `online-config.js`,
   together with `STAR_DEFENDER_SERVER` (your server's https address).
4. Redeploy the server. Open `https://<server>/api/status`: `secure.signing`
   must be true and `secure.publicKey` must equal the key in `online-config.js`.
   Rebuild the app assets (`node tools/build-android-assets.js`) and copy
   `android-assets/` into `app/src/main/assets/`. The build refuses to run
   while the server address or public key is missing (`--insecure-dev` makes
   a local test build that must never be uploaded).
5. Open the game, then Settings > Online account, and copy your id. Put it in
   `OWNER_ACCOUNT_IDS`, set `OWNER_PASSWORD_HASH` and `OWNER_TOTP_SECRET`, and
   redeploy.
6. Settings > Owner tools > password + code > Log in > Server status. If it
   answers, you're the owner.
7. After most players have updated (a month or two), set
   `LEGACY_IMPORT_UNTIL` to stop old-save imports.
8. Play Integrity: set `INTEGRITY_MODE=log`, watch the server log for
   `[integrity] ... failed` lines for a week, then switch to `enforce`.

The game served by the server itself gets the public key automatically.

If the public key is missing (the claude.ai build, or an `--insecure-dev`
test build), a purchase message from Google Play can switch the Star Pass
**off** but never on: only the server's signature turns a paid pass on. The
game keeps the **old on-phone** coins and shop, so nothing
breaks, but those can be edited on the phone (audit findings 1 and 17).
Owner items stay locked for everyone either way.

## 4. Google Play setup (subscriptions and Play Integrity)

1. **Turn on the APIs.** Google Cloud Console, in the project linked to your
   Play Console: APIs & Services > enable **Google Play Android Developer API**
   and **Google Play Integrity API**.
2. **Create the service account.** IAM & Admin > Service accounts > create one
   (no roles needed) > Keys > Add key > JSON. Keep the file **off** GitHub.
3. **Give it access in Play Console.** Users and permissions > Invite new user
   > the service account's email.
   - App permissions: your app.
   - Account permissions: **View financial data** and **Manage orders and
     subscriptions**.
   - The access can take a while to start working.
4. **Link Play Integrity.** Play Console > Test and release > App integrity >
   Play Integrity API > link the same Cloud project.
5. **Set the server.** Set `PLAY_PACKAGE_NAME` and `PLAY_SERVICE_ACCOUNT_JSON`
   (paste the JSON) on the server.
6. **Real-time developer notifications:**
   1. In Cloud Pub/Sub, create a topic, e.g. `play-rtdn`.
   2. Give `google-play-developer-notifications@system.gserviceaccount.com`
      the **Pub/Sub Publisher** role on that topic.
   3. Create a **push** subscription to
      `https://YOUR-SERVER/api/play/rtdn?token=YOUR_RTDN_SECRET`.
   4. Play Console > Monetization setup > Real-time developer notifications:
      enter `projects/YOUR_PROJECT/topics/play-rtdn` and click **Send test
      notification**.
7. **Update the app.** Copy the new `android/BillingBridge.kt` and
   `android/IntegrityBridge.kt`, and add
   `implementation("com.google.android.play:integrity:1.6.0")` to
   `app/build.gradle.kts`.

## 5. Android hardening (your Android Studio project)

The templates in `android/` are written for this, but **they were not compiled
here**: there's no Android SDK in this workspace, and your project wasn't
shared. Merge them by hand and build.

- **`AndroidManifest-security.xml`:**
  - `allowBackup="false"` plus the backup and data-extraction rules
    (`res/xml/`), so backups can't be used to edit saves or copy the account
    secret;
  - `usesCleartextTraffic="false"` and `network_security_config.xml` (HTTPS
    only, system certificates only, user certificates only in debug builds);
  - only the launcher activity exported.
  - Keep your AdMob `APPLICATION_ID` meta-data; it isn't a secret.
  - *Trade-off:* turning backups off also stops Android from restoring a
    player's save on a new phone. The recovery code brings the account,
    wallet and Star Pass back instead.
- **`MainActivity.kt`:**
  - WebView debugging only in debug builds;
  - file and content access off;
  - no universal file access;
  - mixed content blocked;
  - Safe Browsing on;
  - no popups;
  - the billing and integrity bridges only answer the game's own page;
  - never override `onReceivedSslError` to proceed.
  - **Keep your ad code.**
- **`BillingBridge.kt`:** passes the account tag and checks the page origin. It
  never logs tokens.
- **`IntegrityBridge.kt`:** gets a Play Integrity token for the server's nonce.
  It decides nothing itself and passes only the token (or the kind of error).
- **`AdsBridge.kt` (AdMob, see `android/ADMOB_SETUP.md`):** answers only the
  game's own page, like the other bridges. Debug builds always use Google's test
  ad ids; a release build without your ids shows no ads. AdMob ids are not
  secrets.
- **`proguard-rules.pro`:** keeps the JavaScript bridges, strips `Log.v/d/i` from
  release builds, and keeps line numbers for crash reports.
- **`release-signing.gradle.kts`:**
  - `isMinifyEnabled` and `isShrinkResources` on, `isDebuggable = false`;
  - signing from a `keystore.properties` that is never committed.
  - **Never** put the server's private key, the service account, passwords,
    the TOTP secret or API keys in `buildConfigField`, resources, assets or
    `online-config.js`: anything in an APK can be read.
- **Dependencies:** keep Play Billing (7.x or newer), Play Integrity, AdMob
  (`play-services-ads`), AndroidX and AGP up to date. In Android Studio:
  **Build > Analyze APK**, and the lint and dependency update hints.
- R8 obfuscation slows down reverse engineering. It is **not** a security
  boundary; the server checks are.

---

## 6. Tests (what was run, and the results)

`npm test` runs all the Node suites (Node 22 for the WebSocket client).

**Node suites: 150 tests, all passing** (`npm test`). The two security suites
run real servers and a fake Google (a local stand-in for Google's sign-in,
Play subscriptions and Play Integrity that also checks the server's signed
service-account login), so no test touches the real Google.

- **`security.test.js` (27, first round):** item rules; entitlements signed by
  the server and refused when edited, self-signed, expired or broken; Google
  Play states; owner password and lockout; a malformed URL; private files not
  served; forged or guessed account secrets; `isAdmin`/`isOwner`/`role` ignored
  and all owner requests refused for players; restricted items replaced online;
  owner give/take; leaderboard tickets; server ratings; Star Pass verification,
  one account per token, RTDN refunds and revokes; flood guards; bans; no plain
  secrets on disk.
- **`wallet.test.js` (32, second round):**
  - the daily allowance, resends never counted twice, the 3-day bank on the
    server's clock, the higher Star Pass allowance, made-up events refused, the
    chest once a day with the pass only, crate and challenge item limits, key
    limits, spends never below zero;
  - the old-save import once and capped, and closed after `LEGACY_IMPORT_UNTIL`;
  - server prices, not enough coins, no double charge, Star Pass / owner /
    challenge items and owner-blocked items not for sale, upgrade rules, key
    prices, online match coin limits;
  - shop skins online follow the wallet; a wallet can't pass as an entitlement
    or the other way round, and edited coins break the signature;
  - after a server data loss the last signed wallet comes back once, never
    into a second account, never from a live account or a forged key;
  - two-step codes: the RFC 6238 test values, one use per code, one step of
    drift, a broken secret fails closed; owner login needs password and code;
  - Play Integrity verdicts: wrong nonce, other app, unrecognized app, no device
    integrity, an old verdict, another signing key and an unlicensed app are
    refused;
  - live checkpoints; trusted time; account backups and a damaged
    `accounts.json` loading the backup;
  - on running servers: a new player's signed wallet and capped import; buying
    at the server's price with fake `price` and `coins` fields ignored; others
    see only owned skins; the daily cap reported; a duel paying into the wallet
    and the same pair rated and paid once a day; owner login with the code, the
    same code refused on a second try, owner wallet tools; players refused the
    owner wallet tools; recovery codes (a new code signs the old phone out and
    the old code stops working); a score invented after the last checkpoint
    refused; a lost account's wallet restored once; with `INTEGRITY_MODE=enforce`
    no scores, ranked queue or offline rewards before a passing check, a
    modified app and a replayed nonce refused, the real app passing.
- **`economy-core.test.js` (10):** every price, key price, challenge item and
  upgrade formula matches `game.js`; event and import caps; the wallet the game
  shows can't be inflated by editing saved data.
- The other suites (91 tests: leaderboard, missions, progression, armory,
  arena, Paradox, server) still pass, including a new test that a save without
  mission data loads.

**Browser tests** (the real game page served by the hardened server):

- **`wallet.js`:** an old save (9,000,000 coins, a Star Pass skin) is moved to the
  server as 100,000 coins and its shop items only; editing coins, items, keys,
  levels and the outbox shows nothing after a restart; buying a skin in the
  shop, a gun upgrade, a rocket upgrade and a key all go through the server;
  with the server down, rewards show at once, the shop says to connect, and the
  rewards count after reconnecting; a real run's reward reaches the wallet;
  turning the clock back 3 days doesn't bring the daily spin back; a recovery
  code restores everything on a second browser and a wrong code changes
  nothing; the owner panel asks for the two-step code and works with it; after
  the server loses all its data the game brings the wallet back; with
  integrity enforced, the fake Android bridge's good token passes and its
  rewards count, a modified app's rewards wait on the phone.
- **`secure.js`:** (first round) edited save, faked billing and a forged
  entitlement unlock nothing; owner requests from the console refused; board
  runs post through tickets; owner login and give/take; the old billing path
  without a key.
- **`phone_secure.js`:** the recovery box and purchase messages at 740x360,
  915x412 and 360x740, with no sideways scrolling and the Back button reachable.
- `wallet.js` and `secure.js` also pass on the **minified Android build**.

**Regression: all passed.** 18 gameplay and online browser tests (shop and
challenge flows, screens, Star Armory, all guns, Quick Match normal and
minified, rematch over the server and in claude.ai rooms, online guns, duel
results normal and minified, Star Pass screen, old saves, memes, best-of-5
rounds, robustness normal and minified, layout on phone and desktop, prices).
They caught one real slip from the first round (a resumed Quick Match seat was
sent the wrong player id), now fixed.

**Crash hunts: 0 page errors, 0 frozen game loops.** 200 random actions each in
9 normal setups, 9 minified-build setups and 4 new secure-mode setups (phone
and desktop against the hardened server, a modified app with integrity
enforced and a garbage billing bridge, and secure mode with no server at all):
4,400 actions.

**Not tested here (needs your devices and accounts):**
- the real Google Play Developer API, RTDN and Play Integrity (only the fake
  Google);
- compiling the Kotlin and XML templates;
- AdMob;
- a signed release build on a phone.

Use section 7 for those.

---

## 7. Building and testing the Android release

1. **Server:** do sections 2 to 4, then check that `https://YOUR-SERVER/api/status`
   shows `"signing":true,"pass":true,"owner":true,"ownerTwoStep":true`.
2. **Game files:**
   1. Set `online-config.js` (server address and public key).
   2. Run `node tools/build-android-assets.js`.
   3. Copy **everything** in `android-assets/` (including `vendor/`,
      `security-core.js` and `economy-core.js`) into `app/src/main/assets/`.
3. **Android project:**
   1. Merge `android/MainActivity.kt` (keep your AdMob code),
      `android/BillingBridge.kt` and `android/IntegrityBridge.kt`.
   2. Add `android/res/xml/*` to `app/src/main/res/xml/`.
   3. Merge `AndroidManifest-security.xml`, `proguard-rules.pro` and
      `release-signing.gradle.kts`; add the Play Integrity dependency.
4. **Build:**
   1. Android Studio > Build > Generate Signed App Bundle > release, or
      `gradlew bundleRelease`.
   2. Run `android/dex-report.ps1` for the R8 numbers.
5. **Upload to internal testing.** Add your Google account as a **license
   tester** (Play Console > Settings > License testing).
6. **On the phone:**
   - The game loads, with sound, controls, Quick Match and ads (AdMob test ads in debug).
   - Settings shows "Online account a_..." and the recovery code box.
   - **Existing save:** an old install updated to this version keeps its coins
     and items (up to the import limits) and shows "Saved progress moved to your
     account".
   - **Shop:** buying a skin, a gun upgrade, a rocket upgrade and keys works
     online; in airplane mode the shop says to connect.
   - **Offline play:** play a run in airplane mode, reconnect: the coins stay.
   - **Subscribe:** "Checking your Star Pass with Google Play...", then the pass
     turns on. The server log shows a `pass:verify` and Play Console shows the
     order acknowledged.
   - **Cancel** in Play: the pass stays on until the end of the period.
   - **Refund with revoke** (Play Console > Order management): the pass switches
     off within about a minute through RTDN.
   - **Reinstall** and use the recovery code: coins, items and the pass are back.
   - Owner tools work only on your account, after the password and the code.
   - With `INTEGRITY_MODE=log`, the server log shows no `[integrity] ... failed`
     line for your own phone.
7. **Tamper checks:**
   - `chrome://inspect` on a computer must **not** list the release app's WebView.
   - `adb backup` / `adb shell run-as` must fail on the release build.
   - A re-signed copy of the APK (installed from a file) fails Play Integrity
     (`app UNRECOGNIZED_VERSION` in the log).

---

## 8. Remaining risks (what this does NOT stop)

These are listed honestly, most important first. No client-side game can be
made impossible to hack.

1. **Single-player rewards are believed up to the daily limit.**
   - Runs happen on the phone, so a cheater with a modified game can report
     made-up rewards. The server counts them only up to the daily allowance
     (100,000 coins a day by default, banked up to 3 days), 3 crate items and
     3 keys a day, and each challenge reward once.
   - So a cheater can earn the most expensive skin in a few days instead of
     instantly, but not more than the limit. Lower `DAILY_COIN_CAP` if that is
     too generous for your economy, and turn on Play Integrity `enforce` so
     only the real app can send rewards.
   - The one-time import of old saves is capped, and any new install could
     claim it until you set `LEGACY_IMPORT_UNTIL`.
2. **Play Integrity raises the bar; it isn't proof.**
   - It stops modified copies of the app and most emulators and scripts. Rooted
     phones with hiding tools sometimes still pass, and Google's verdicts can
     change.
   - A modified app can still show items **on its own screen**; the server
     still refuses them online and on the board, refuses every owner request
     and sells nothing without coins.
3. **Scores and ratings are bounded, not proven.**
   - A cheater who keeps a live connection and reports a steadily growing
     score can post a made-up score that fits the real run length (at most
     4,000 points a second). Proving a score would need the server to replay
     the run.
   - A player with a long connection gap gets at most 60 seconds of score
     allowance for the gap, so an honest run that lost its connection for
     minutes may not be accepted on the board.
   - The pair limit stops two accounts from trading wins all day, but someone
     with many accounts can still rotate between them a little.
4. **The recovery code is a bearer secret.**
   - Whoever has it (or copies app data on a rooted phone) has the account.
     **New code** signs everyone else out. Google sign-in or Play Games Services
     would be stronger and is a good next step.
5. **Clock tricks are limited, not impossible.**
   - Setting the clock forward, taking daily rewards, setting it back and going
     online can give an extra daily spin or chest; those rewards still go
     through the daily coin allowance, which runs on the server's clock.
   - Entitlements stay valid offline until they expire (up to 3 days).
6. **Rewarded ad coins are reported by the phone.** The game adds them when
   the Android ad says the reward was earned. A modified app could claim
   them without watching; with the server wallet they count within the same
   daily limit as every other reward. To make them provable, turn on AdMob
   server-side verification (SSV) for the rewarded ad unit and check Google's
   signed callback on the server (not built yet).
7. **claude.ai rooms and boards have no server.**
   - The host's browser runs the duel, and players write their own board rows,
     so results there can't be trusted. The claude.ai build keeps coins on the
     page (no server wallet there).
   - Only matches, boards and wallets on your Node server are trustworthy.
8. **Storage and scale.** One JSON file on one server. Without a disk it resets
   on deploy (see section 2; wallets come back, coins earned after the last
   sync and ratings don't). Large or distributed attacks need a proxy or WAF in
   front (Cloudflare or similar) beyond the built-in limits.
9. **Owner credentials.**
   - Owner access needs your phone's game data, the password and the
     authenticator code. If all three leak, someone else is the owner.
   - Keep the TOTP secret in a password manager; changing it means running
     `tools/owner-totp.js` again and updating the server.
   - Changing `ENTITLEMENT_PRIVATE_KEY` invalidates every signed wallet and
     entitlement (players reconnect and get new ones; the restore after a data
     loss then can't work). Only change it if it leaked.
10. **Untested here:**
   - the Android templates (not compiled);
   - the real Google APIs (Play Developer API, RTDN, Play Integrity);
   - AdMob;
   - your actual manifest, Gradle files and activity (not available).
