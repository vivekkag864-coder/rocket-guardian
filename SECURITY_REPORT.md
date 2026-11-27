# Rocket Guardian (Star Defender) — security audit report, November 2026

This report covers the audit done on 1 November 2026 against the 21-phase
hardening brief, what was fixed, how it was tested, and what is still open.
It complements `SECURITY.md` (how the security works and how to set it up)
and `SECURITY_AUDIT.md` (the earlier rounds).

**No system is unhackable.** The game runs on players' phones, so the goal is
that cheating and fraud can't create value the server doesn't allow, can't be
hidden, and can be undone.

---

## 1. What was audited, and how

| Area | How |
|---|---|
| Server (`server.js`, `server-security.js`, `server-wallet.js`, `security-core.js`, `economy-core.js`, `arena-core.js`) | Read every request handler (46 WebSocket request types, 4 HTTP API routes plus static files) and every place money or items change |
| Game (`game.js`, `multiplayer-client.js`, `index.html`) | Read the wallet, shop, Royale, Store, ads, billing, account and recovery code paths |
| Android (`android/*.kt`, manifest, network config, backup rules, R8 rules) | Read; **not compiled** (Google's Maven servers are blocked in this environment) |
| Payments | Star Pass subscription, diamond and coin packs, refunds, Google notifications |
| Secrets | Every file git tracks, and every version of every file in the whole history (66 commits) |
| Hosting | `render.yaml` read. **The live Render service and its settings were not inspected** (no access) |

**Testing:** automated tests on this machine (unit tests, real-server tests with
a fake Google and fake AdMob, browser tests of the real page). **No external
penetration test was done**, and nothing was tested against the live server
or real Google Play.

---

## 2. Architecture and trust boundaries

```
 Phone (Android app)                         Game server (Node, Render)                 Google
 ┌───────────────────────────┐   WSS/HTTPS   ┌──────────────────────────────┐   HTTPS   ┌────────────────────┐
 │ WebView: game.js          │──────────────▶│ server.js (WebSocket + HTTP) │──────────▶│ Play Developer API │
 │  (UNTRUSTED: can be       │  account id + │  accounts, wallets, ratings, │           │  (purchases, voided│
 │   modified)               │  secret token │  leaderboard, matches        │◀──────────│   list, consume)   │
 │ Kotlin bridges:           │               │ server-security.js           │  OIDC push│ Pub/Sub (RTDN)     │
 │  BillingBridge (Play)     │               │  purchase checks, owner,     │◀──────────│ AdMob SSV callback │
 │  AdsBridge (AdMob)        │               │  integrity, refunds          │           │ Play Integrity     │
 │  IntegrityBridge          │               │ server-wallet.js (economy)   │           └────────────────────┘
 └───────────────────────────┘               │ server-ledger.js (audit log) │
                                             │ DATA_DIR: accounts.json,     │
                                             │  backups/, ledger.jsonl      │
                                             └──────────────────────────────┘
```

**Where outside data enters** (each one is checked on the server):
- WebSocket messages from the game (every request type has a size cap, a per-kind rate limit and an input check).
- `POST /api/play/rtdn`: Google payment notifications.
- `GET /api/admob/ssv`: AdMob reward confirmations (new).
- `GET /api/status`, `/api/leaderboard`: public, read-only.
- Static files: an allowlist only.
- Answers from Google's APIs (purchase state, account tag, package name).

**What the server decides alone:** balances, prices, what is owned, purchase
validity, Royale prizes, upgrade levels, match results, ratings, leaderboard
acceptance, owner rights.

---

## 3. Vulnerability inventory

Severity: **Critical** (direct money loss or full takeover), **High**, **Medium**, **Low**.

### Fixed in this round

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | **High** | **Refund abuse.** A refunded or charged-back diamond or coin pack was never taken back: buy, spend, refund, keep the items. Google's refund notification was only applied to the Star Pass. | Refunds of packs are reversed (from a notification **or** from a 6-hourly check of Google's voided-purchases list, in case a notification is missed). What was already spent is recorded as owed and taken from the next pack. The account gets a risk flag. Nobody is banned automatically. |
| 2 | **High** | **No tamper-evident record** of payments and economy changes, so fraud couldn't be investigated or proven. | New append-only audit ledger (`server-ledger.js`): every purchase credit, refund, shop buy, upgrade, Royale spin, evolve, ship level, owner change and account deletion. Each line is hash-chained (HMAC-SHA256 with `LEDGER_KEY`). `npm run verify-ledger` shows any changed, removed or reordered line. No tokens or secrets are written. |
| 3 | Medium | **Payment notifications** were authenticated only with a shared secret in the URL (it can leak through logs and referrers). | Google's documented Pub/Sub push authentication: a Google-signed OIDC token is checked (signature with Google's published keys, issuer, audience, service-account email, expiry). The old secret still works for existing setups. With neither set, every push is refused. |
| 4 | Medium | **No account deletion.** Google Play requires apps with accounts to offer it in the app and on the web. | **Settings > Delete my account** (type DELETE to confirm). It deletes the account, wallet and leaderboard place, and signs out other phones. A deleted account can't be brought back with a saved wallet copy. Web page: `/delete-account.html`. |
| 5 | Medium | **Rewarded ads were trusted from the phone.** | AdMob server-side verification: `/api/admob/ssv` checks AdMob's ECDSA signature against Google's published keys, rejects replays, old callbacks and other ad units, and credits the right player. With `ADS_SSV=enforce`, ad rewards count only after AdMob's confirmation. The app now tells AdMob which player is watching (a hash, not the account id). |
| 6 | Low | No HSTS header behind HTTPS. | `Strict-Transport-Security` is sent when behind Render's HTTPS proxy. |
| 7 | Low | No automatic security checks on code changes. | `.github/workflows/ci.yml`: tests plus a secret scan of the files and the whole history on every push. It has no deploy step and no production secrets. `npm run secrets` does the same scan locally. |
| 8 | Medium (found while testing) | Taps inside pop-up windows could be swallowed by the menu intro, so a Royale spin or Store purchase tap sometimes did nothing. | Fixed (earlier in this session). |

### Checked and found sound (from earlier rounds, re-verified)

These are not new work. They were re-read in this audit, and their tests run and pass.

- **Purchases:** server-side token checks with the Google Play Developer API; package and product checks; purchase state (pending and cancelled are refused); the token is tied to the buyer's account through `obfuscatedExternalAccountId`; a token is used once and can't move to another account; quantity is capped; packs are consumed and the pass is acknowledged by the server.
- **Star Pass:** active, grace and hold states, renewals, expiry, cancel-but-paid, refund and revoke through notifications; re-checked every 30 minutes before it runs out.
- **Economy:** the server prices everything; balances can't go negative; every reward event has an id and counts once; daily caps apply. Royale, Evo and ship levels are all decided by the server and signed.
- **Accounts:** server-issued random ids and 256-bit secrets, stored only as hashes; recovery codes; "new code" signs out other phones; account creation is rate-limited per address.
- **Owner tools:** owner account list, scrypt password, TOTP two-step code, lockout after 10 failed tries, every action logged (and now in the ledger).
- **Multiplayer:** matches run on the server; players only send controls. Ratings are server-side, with a limit on games between the same pair. Leaderboard scores need a server ticket and real-time checkpoints.
- **HTTP:** file allowlist, path traversal blocked, CSP, nosniff, frame and referrer headers, 64 KB message cap, per-address connection cap, flood guards.
- **Android:** no backups of app data; HTTPS only; user-installed CAs not trusted in release; WebView file and content access off; no mixed content; Safe Browsing on; JavaScript bridges answer only the game's own page; DevTools only in debug builds; one exported activity; R8 on; release logs stripped; signing keys kept out of git.
- **Secrets:** none found in any file or in the history. Only Google's public AdMob test ids and placeholders appear.

### Still open (not fixed: accepted, or needs your action)

| # | Severity | Risk | What would close it |
|---|---|---|---|
| A | Medium | **Offline rewards are reported by the phone**, up to the daily allowance (100,000 coins, 6 keys, 3 crate items a day by default). A modified app can claim up to that without playing. This is the price of offline play. | Lower `DAILY_COIN_CAP`; set `INTEGRITY_MODE=enforce` so only the real Play app can report; in the long run, server-replayed runs |
| B | Medium | **Items bought with refunded diamonds stay owned** (only the diamonds are taken back or owed). | Review flagged accounts (owner:find shows refunds) and remove items by hand where it's clearly abuse |
| C | Medium | **Free Render plan has no disk**: accounts, backups and the ledger reset on every deploy. Backups are not encrypted and have never been restored in production. | Paid plan with a disk (`DATA_DIR=/var/data`); do one test restore (section 7) |
| D | Medium | The recovery code is a bearer secret. Anyone who has it owns the account. | Google sign-in or Play Games Services sign-in |
| E | Low | Account secret lives in the WebView's localStorage. It's readable on a rooted phone. | Android Keystore-backed storage through a bridge |
| F | Low | **Kotlin changes not compiled here** (BillingBridge, AdsBridge). | Build in Android Studio before upload |
| G | Low | No DDoS protection beyond the built-in limits. | Cloudflare (free plan) in front of Render |
| I | Low | **A Star Pass can be handed to another account.** If the buyer gives their purchase to someone else, it moves to the other account once the buyer has been away 30 minutes or the link is a day old. The buyer then loses it, so it moves but never doubles. This is how a reinstall gets its pass back. | Accept, or require the recovery code for reinstalls and drop the transfer |
| H | Info | No external penetration test. | Optional paid test before a large launch |

**No known Critical issue is open.** Both High issues found were fixed and tested.

---

## 4. New server settings (Render > Environment)

| Setting | What to put | Why |
|---|---|---|
| `LEDGER_KEY` | A long random secret (e.g. `openssl rand -hex 32`). Keep it in Render only | Keyed audit trail |
| `RTDN_OIDC_AUDIENCE` | The audience on your Pub/Sub push subscription (by default its push URL) | Notification authentication |
| `RTDN_OIDC_EMAIL` | The service account set on that push subscription | Notification authentication |
| `ADS_SSV` | `off` now, `log` to try it, `enforce` once callbacks arrive | Ad reward verification |
| `ADMOB_REWARDED_UNITS` | Your rewarded ad unit id(s), comma-separated | Ignore callbacks for other units |
| `DIAMOND_PRODUCTS`, `COIN_PRODUCTS` | Your Play Console product ids with amounts | Store packs |

In AdMob, set the rewarded ad unit's **server-side verification URL** to
`https://<your-server>/api/admob/ssv`. In Google Cloud, turn on
**authentication** on the Pub/Sub push subscription, using a service account
you choose.

---

## 5. Monitoring and incident response

**What to watch** (Render > Logs):
- `[risk]`: an account with 3 or more refunds.
- `[rtdn] push refused`: forged or misconfigured notifications.
- `[ads] AdMob callback refused`: forged ad callbacks.
- `[owner] login refused`: someone trying the owner password.
- `Could not save accounts`: storage trouble.

| Incident | First steps |
|---|---|
| **Payment fraud / refund abuse** | `owner:find` the account (shows refund count) → check `ledger.jsonl` entries for it → remove items with owner tools if clearly abusive → ban only after a human review |
| **Credential exposure** (`ENTITLEMENT_PRIVATE_KEY`, `PLAY_SERVICE_ACCOUNT_JSON`, `LEDGER_KEY`, owner password/TOTP) | Treat as leaked: make a new one (`tools/make-keys.js`, new service-account key in Google Cloud then delete the old one, `tools/owner-password.js`, `tools/owner-totp.js`), update Render, redeploy. A new signing key re-signs everyone's wallet on their next connection |
| **Account takeover** (player report) | Have the player use **New code** on their own phone (signs everyone else out); if they lost access, verify ownership from the ledger before restoring |
| **Database loss / corruption** | The server keeps a damaged file aside and loads the newest backup itself; if all are gone, players' signed wallets come back once on reconnect |
| **API abuse / DDoS** | Check Render's metrics and logs for the flood; lower `MAX_CONN_PER_IP`; put Cloudflare in front |
| **Unauthorized premium access** | Revoke grants with owner tools; check `pass-voided` and `owner-grant` lines in the ledger |
| **Data breach** | Rotate all secrets (above); account secrets are stored only as hashes, so players don't need new codes unless their phones were compromised; tell affected players and follow the Indian DPDP Act breach rules |

---

## 6. Privacy and Play policy checklist

- **Account deletion:** in-app (Settings) and web (`/delete-account.html`). Put the web URL in Play Console > App content > Data deletion.
- **Kept after deletion:** hashed purchase records (for refunds, tax, chargebacks) and ledger entries without personal details. This is stated on the deletion page.
- **Data collected:** a random account id, a chosen nickname, game progress, purchase records, an advertising id (by AdMob). No email, phone number, location or contacts. Declare this in Data safety.
- **Paid random items (Royale):** odds are shown before every spin. Answer the IARC questionnaire accordingly; some countries restrict paid loot boxes.
- **Children:** if the target audience includes under-13s, Families policy rules apply to ads and paid random items. Review before choosing the audience.
- **A privacy policy URL is needed in Play Console.** It wasn't found in the repository.

---

## 7. Backup and disaster recovery

- **Now:** an hourly copy of `accounts.json` (48 kept), written atomically with owner-only permissions. The server loads the newest good backup automatically when the main file is damaged (tested).
- **Gap:** on the free Render plan there is no disk, so nothing survives a deploy.
- **Recovery objectives (suggested):** at most 1 hour of data loss, back online within 1 hour.
- **Restore test (do this once on the paid plan):**
  1. Stop the service.
  2. Copy a file from `backups/` over `accounts.json`.
  3. Start the service.
  4. Run `npm run verify-ledger`.
  5. Log in with a test account and check its wallet.

  Until this has been done, **backups are not verified**.

---

## 8. Deploying this round, and rolling back

1. Set the new settings (section 4). All are optional: without them, behaviour is the same as before, except that pack refunds are now reversed.
2. Deploy the new server code.
3. Build the Android app in Android Studio: `AdsBridge.kt` changed. Upload to the closed test track first.
4. Test with Play's license testers: buy a pack, refund it in Play Console, and check the coins or diamonds are taken back within a few hours.
5. Turn `ADS_SSV` to `log`, check the callbacks arrive, then to `enforce`.

**Rollback:** redeploy the previous commit. New data fields are ignored by the old code. The ledger file is just left behind.

---

## 9. Tests run in this round (all on this machine)

| Suite | Result |
|---|---|
| `npm test` (13 test files, including the new `hardening.test.js`) | all pass |
| `hardening.test.js`: ledger (3), refunds (3), OIDC notifications (2), AdMob SSV (1), account deletion (1) | 10 / 10 pass |
| Secret scan of files and full history | nothing found |
| `paywall.test.js`: 21 attacks on the payment wall (fake, pending, cancelled, expired, other-product, other-account, replayed, untagged and cheap-for-big tokens; edited entitlements and wallets; fake notifications; diamonds from events; paid features without diamonds; refund) | 21 / 21 attacks fail as they should |
| Browser: a hacked app fakes Google Play "purchased", edits its save and its memory | nothing unlocks; the server refuses |
| Browser: delete account from Settings against a real server | pass |
| Browser: layout check (tiny, phone, 7" tablet) | no problems |
| Browser: crash hunt (9 scenarios) | 0 errors in all 9 |
| Browser: rewarded ads (web, app, secure server) | pass |
| Browser: secure wallet against a real server (incl. Play Integrity with a modified app) | pass, no errors |
| Browser: Store purchases with a fake Google Play | pass (credited once) |

**Not run:** compiling the Android app; anything against real Google Play,
real AdMob or the live server; an external penetration test.

---

## 10. Follow-up review, 3 November 2026 (Daily Spin ad button, rename)

| # | Severity | Finding | Fix |
|---|---|---|---|
| 10.1 | Medium | **Daily Spin spins were counted only on the phone.** A changed app could hand itself any number of spins and report a prize for each (coins were still held to the daily coin limit, but the number of spin prizes was not). | The server now allows at most 15 Daily Spin prizes a day (`SPINS_PER_DAY`, 1 free + 5 by ad + pilot-level spins), refilled daily, up to 2 days banked. Coin and key prizes both count; extra ones are refused. Test: `wallet.test.js` "daily spin: prizes past the day's spins are refused". |
| 10.2 | Low | The Royale ad spin was removed from the game but its server path was still there (switched off). | Removed from the server: `wallet:royale` now takes only 1, 10 or the daily free spin. Test: "royale: no ad spins on the Royale Wheel". |
| 10.3 | Medium (open, needs you) | `render.yaml` still has `ADS_SSV=off`, so ad rewards are trusted from the phone (within the daily limits). | After the app with `AdsBridge.kt` is live: `ADS_SSV=log`, check that `ad-reward` lines appear in the ledger, then `enforce`. Not switched here: turning on `enforce` before AdMob's callbacks arrive would stop every honest player's ad rewards. |

Tests run for this review: `npm test` (all pass, `wallet.test.js` 42/42,
`paywall.test.js` 22/22, `hardening.test.js` 10/10), the secret scan
(nothing found). The server has no outside npm packages, so there is nothing
for `npm audit` to check. Not run: anything against the live server, real
Google Play or real AdMob; no external penetration test.

---

## 11. New content, 3 November 2026: drone pets, daily rewards, more Royale items

| Area | How it is protected | Test |
|---|---|---|
| Drone pets (5) | A new server-held, signed wallet list (`drones`, levels in `dlv`). Only the Royale wheel (server picks) or the Token Exchange (server checks tokens) adds one. Levels go up only through `wallet:droneup`, which takes diamonds on the server. Not for coins, not from crate/challenge events, not from an old save, not from the Star Pass. Drones only fly in solo runs; nothing about them is sent to other players. | `wallet.test.js` "drones: ...", `paywall.test.js` (Star Pass account: no drones, no level-up, no trade) |
| Daily login calendar | `wallet:login`: the server adds the day's reward to the wallet itself, once per server (UTC) day, logged in the ledger as `login`. The phone only asks; it can't choose the day or the reward. | `wallet.test.js` "login calendar: ...", `paywall.test.js` (second claim the same day refused), browser test against a local server |
| More Royale items (4 skins, 5 guns, 1 ship) | Same rules as the other Royale exclusives (server-picked, never from the Star Pass; online, the security policy hides them unless owned). The odds were rebalanced so an exclusive still comes about 1 spin in 9 (the odds table in the game shows every chance). | `paywall.test.js` loops over every Royale item |
| New bosses and trophies | Gameplay and a cosmetic trophy on the phone only; no coins, diamonds or items attached. | browser test |

The game's request list (`multiplayer-client.js`) now allows `wallet:droneup`
and `wallet:login`; nothing else changed in what the game may ask.

## 12. Mythic tier, 3 November 2026

Five Mythic prizes (3 guns, 2 ships), about 1 spin in 1,800 each. They come
only from a server-picked wheel spin: `exchangePrice` returns nothing for them
(the server refuses a Token Exchange trade), they aren't in any milestone,
they can't be bought with coins, and the Star Pass doesn't unlock them
(Mythic ships are in the `royale` class of the online security policy).
Test: `wallet.test.js` "mythic: ..."; `paywall.test.js` covers them through
its loop over every Royale item.

## 13. Google login, sessions and cloud save, 4 November 2026

See ACCOUNTS_REPORT.md for the full report. In short: Google ID tokens are
checked on the server (signature, issuer, audience, expiry, one-time nonce;
players identified by `sub`, stored hashed); per-device sessions with a
15-minute access token and a rotating refresh token (reuse ends the session);
a new recovery code ends all other sessions; the cloud save can't carry
coins, items or the Star Pass, and XP growth is capped. Tests: auth.test.js
(17), cloud.test.js (7), a browser sign-in test against a local server.

## 14. Cosmic tier, 4 November 2026

Four Cosmic prizes (3 guns, 1 ship), about 1 spin in 5,000 each, above
Mythic. Same rules as Mythic: only from a server-picked spin, no Token
Exchange price, not for coins, not from the Star Pass (the ship is in the
`royale` class online). Test: wallet.test.js "mythic: ..." (now also checks
Cosmic); browser test cosmic.js.
