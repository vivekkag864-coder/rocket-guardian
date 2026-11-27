# Star Defender security audit

Scope: everything in this repository: the web game (`game.js` and the
`*-core.js` modules), the Node game server (`server.js`), the multiplayer client
(`multiplayer-client.js`) and the Android templates in `android/`.

**Not in scope, because it was not available:** your real Android Studio
project (AndroidManifest.xml, Gradle files, MainActivity, AdMob setup). The
Android findings below are about the templates in `android/` and what to check
in your project. Send those files to have them reviewed as well.

How the game works today, as it affects security:

- **Solo play is all on the device.** Runs, coins, purchases with coins,
  unlocks, upgrades and the Star Pass flag live in the WebView's localStorage.
- **Online matches run on the server.** On the Node server (`server.js` +
  `arena-core.js`) players only send controls (stick direction and fire), and
  the server works out movement, damage, kills and results.
- **claude.ai rooms are hosted by a player.** Rooms on the published claude.ai
  page run in one player's browser (the host), so that player decides the result.
- **The Star Pass is checked only on the phone.** Google Play Billing runs in
  `BillingBridge.kt`, and the game unlocks the pass when the bridge says
  "purchased". No server checks it.

## Findings, most severe first

| # | Severity | Finding | Evidence | Status |
|---|---|---|---|---|
| 1 | Critical | **Star Pass can be unlocked without paying.** The pass is the boolean `save.pass.active` in localStorage, and `window.StarDefenderBilling.onPurchases([{productId:"star_pass_monthly",state:"purchased"}])` turns it on. In the web version anyone can do either in the browser console; on Android a debuggable build, a rooted phone or an edited backup can. | `game.js` `cleanPass`, `setPass`, `StarDefenderBilling.onPurchases` | Fixed (needs the server set up, see below) |
| 2 | Critical | **One request crashes the server.** `GET /%E0%A4%A` makes `decodeURIComponent` throw outside any handler, and the whole process exits, so every match and the leaderboard go down. Reproduced. | `server.js` `serveStatic` | Fixed |
| 3 | High | **Anyone can take over someone else's leaderboard entry.** The board is keyed by a player id the client sends in `hello`, and `/api/leaderboard` publishes every id. Sending a victim's id with a new name renames their entry and submits scores under it. | `server.js` `hello`, `score`; `scoreboard-core.js` `row()` | Fixed: the board is keyed by server-issued accounts, and public rows carry an opaque id |
| 4 | High | **Forged scores.** The score and the run length both come from the client. The only check is `score <= duration*4000+20000`, and the client chooses the duration. Reconnecting gets around the 4-second limit, and every new `hello` id creates a new board entry, so the board can be flooded. | `scoreboard-core.js` `plausibleRun`; `server.js` `score` | Fixed: run tickets with the run length measured by the server, one score per ticket, per-account and per-IP limits |
| 5 | High | **Online profiles can claim things the player doesn't have.** The `pass` flag (VIP crown) and pass-only or owner-only skins are taken from the client and shown to everyone online and on the board. | `arena-core.js` `cleanProfile` (`pass: Boolean(p.pass)`) | Fixed: the server sets `pass` and checks each skin against the account's entitlements |
| 6 | High | **No accounts, roles or server inventory**, so owner-only tools and items were impossible to protect. | — | Fixed: server-issued accounts, an owner role taken from server configuration, an item policy that is owner-only by default, signed entitlements, owner tools checked on every request |
| 7 | High | **Matchmaking rating comes from the client.** The queue pairs players by the rating they report, and the rating is kept only on the device. | `server.js` `queue` (`cleanRating(d.rating)`) | Fixed: the server keeps each account's rating and updates it once per finished duel |
| 8 | Medium | **Memory denial of service.** WebSocket fragments add up with no limit (each frame is capped at 64 KB, but the number of frames isn't). There is no limit on connections per IP. | `server.js` `onData` | Fixed |
| 9 | Medium | **The server publishes its own source and tests.** Static files are served from the project folder, including `server.js`, `*.test.js`, `tools/`, `package.json` and `render.yaml`. | `server.js` `serveStatic` | Fixed: only an allowlist of game files is served |
| 10 | Medium | **No security headers** (no CSP, `nosniff`, referrer policy or frame rules). | `server.js` | Fixed |
| 11 | Medium | **Android: data can be edited through backups.** If `android:allowBackup` is on (the default), adb or cloud backups let a user take out the game data, edit it and put it back. | Manifest (not in the repo) | Template and checklist in `android/SECURITY.md` |
| 12 | Medium | **Android: the billing bridge works for any page.** `addJavascriptInterface` answers any page loaded in the WebView, and `shouldOverrideUrlLoading` only covers top-level navigations. | `android/MainActivity.kt`, `BillingBridge.kt` | Hardened template: the bridge checks the page origin, and debugging is on only in debug builds |
| 13 | Medium | **Purchases are not tied to an account.** The same Play purchase could unlock the pass for many accounts. | `BillingBridge.kt` | Fixed: an obfuscated account id is set on the purchase, and the server ties each purchase token to one account |
| 14 | Low | The live "flying now" feed takes the score and skin from the client. It only appears on the live list and is cleared when the run ends. | `server.js` `live` | Limited: needs an account, and the skin is checked against entitlements |
| 15 | Low | WebSocket `Origin` is not checked. There is no cookie authentication, so cross-site WebSocket hijacking has nothing to steal. | `server.js` `upgrade` | Optional `ALLOWED_ORIGINS` setting |
| 16 | Info | **claude.ai rooms trust the host.** On the claude.ai page there is no server, so the host's browser simulates the duel and could cheat. Its scores are written by each player into their own database row. | `multiplayer-client.js` room transport | Can't be fixed without a server. Documented: only results from the Node server count as trustworthy |
| 17 | Info | **Coins and coin purchases stay on the device.** Solo runs happen on the phone, so the server can't check coins earned offline. A user who can edit app data can give themselves coins and coin-shop items **on their own phone only**. | design | Fixed in the second round (finding 18) |

## Second round: the remaining risks from the first round

| # | Severity | Finding | Status |
|---|---|---|---|
| 18 | High | **Coins, keys, shop items and upgrades lived only on the phone** (finding 17), so an edited save could buy anything, and online the server had to allow every coin-shop skin. | Fixed: a server wallet (`server-wallet.js`, `economy-core.js`). The server sells items at its own prices from its own coin count, and signs the wallet the game shows. Rewards earned offline count up to a daily limit; the one-time import of old saves is capped. Online, shop skins not in the wallet show as Nova Wing. |
| 19 | High | **Modified apps weren't detected.** A re-signed or edited APK could talk to the server like the real one. | Fixed (optional, `INTEGRITY_MODE`): Play Integrity verdicts checked on the server (our app from Play, a real device, a one-time nonce, fresh). With `enforce`, scores, ranked play and offline rewards need a passing check. Template `android/IntegrityBridge.kt`. |
| 20 | Medium | **Turning the clock back** kept an expired Star Pass working offline and could bring daily rewards back. | Fixed: trusted time (never earlier than the newest clock seen or the server's signed time) for the pass, entitlements and daily rewards; the wallet's daily allowance runs on the server's clock. |
| 21 | Medium | **Owner login had one factor** (the password, plus the phone's account secret). | Fixed: optional TOTP two-step code (`OWNER_TOTP_SECRET`, `tools/owner-totp.js`), each code usable once. |
| 22 | Medium | **Scores were only checked against the total run length**, so a score could be made up at the end of a long idle run. | Fixed: live checkpoints timed by the server; the score must grow in real time between them. Still bounded, not proven (see SECURITY.md). |
| 23 | Medium | **Win trading:** two accounts could play each other all day to push a rating or farm coins. | Fixed: at most `PAIR_GAMES_PER_DAY` rated and paid duels a day between the same two accounts. |
| 24 | Medium | **No account recovery:** a reinstall or a new phone lost the account (and, with the wallet, everything in it). | Fixed: recovery code (show, use on another phone, make a new one that signs the old one out). |
| 25 | High | **A damaged `accounts.json` was treated as a first start**, so the next save would have overwritten every account with an empty list. Found while adding backups. | Fixed: the damaged file is kept, the newest hourly backup is loaded; atomic writes. |
| 26 | Medium | **A save without mission data reset the whole save** (an exception in loading started a fresh save, losing coins and items). Found by the new browser test. | Fixed: missing mission and progression data load as empty instead of throwing. |
| 27 | Medium | **A host without a disk loses every wallet on redeploy.** | Mitigated: the game keeps the last wallet the server signed; a new account gets it back once, only when the old account is really gone. A disk is still the real fix. |
| 28 | Low | **After a dropped connection, a resumed Quick Match seat was told the wrong player id** (a slip in the first round's account changes; the match itself carried on). Found by the regression tests. | Fixed |

## What "secure mode" means

Fixes 1, 5, 6 and 18 depend on the server and its signing key. They turn on when:

1. the server runs with `ENTITLEMENT_PRIVATE_KEY` set (and, for the Star Pass,
   `PLAY_PACKAGE_NAME` and `PLAY_SERVICE_ACCOUNT_JSON`), and
2. `online-config.js` in the app has `STAR_DEFENDER_PUBLIC_KEY` set to the
   matching public key.

Until then the game keeps the old phone-only Star Pass check and on-phone
coins, so billing and the shop keep working, but findings 1 and 17 stay open. Owner-only items need secure mode in every
case; without it they stay locked for everyone.

See `SECURITY.md` for how the protections work, the remaining risks and the
setup steps.
