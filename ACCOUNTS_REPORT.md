# Rocket Guardian: Google login, accounts, subscription and cloud save

Report, 4 November 2026. What was built, what was tested, and what still
needs you. Nothing here was deployed or published.

## 0. Audit of the project before the changes

- **Game:** HTML5 canvas and JavaScript (no engine), in an Android WebView.
  Kotlin bridges: Play Billing (`BillingBridge.kt`), AdMob (`AdsBridge.kt`),
  Play Integrity (`IntegrityBridge.kt`).
- **Backend:** Node.js with no npm packages: `server.js` (HTTP + WebSocket),
  `server-security.js`, `server-wallet.js`, `server-ledger.js`. The database is
  a JSON file (`DATA_DIR/accounts.json`, mode 0600, rotating backups).
- **Accounts before:** guest only. A random id plus a 256-bit secret (stored
  as a hash), shown to the player as a recovery code. No Google sign-in.
- **Already secure before:** wallet (coins, diamonds, items, upgrades) kept
  and signed by the server. Star Pass checked with the Play Developer API
  (`subscriptionsv2`), acknowledged on the server, tied to one account with
  `obfuscatedExternalAccountId`. Payment notifications authenticated (OIDC),
  refunds and voided purchases handled. Ledger, account deletion, rate limits.
- **Gaps found:** no Google login; no linking or conflict handling; one
  long-lived secret per device (no short-lived tokens, no rotation);
  progress, XP and settings only on the phone; no login screen; no privacy or
  terms pages; subscription restore after reinstall relied on purchase-token
  matching rules.

## 1. Files changed

| File | Change |
|---|---|
| `server-auth.js` (new) | Google ID token checks; device sessions; Google linking, switching, conflicts |
| `cloud-core.js` (new) | Cloud save: what is saved, checks, merge rules, XP limit (shared by game and server) |
| `server.js` | `auth:nonce`, `auth:google`, `auth:confirm`, `auth:logout`, `cloud:get`, `cloud:put`; `hello` resumes sessions; a new recovery code ends other sessions; privacy/terms pages served |
| `server-security.js` | Wires in sign-in; Google verifier |
| `multiplayer-client.js` | Sends device sessions; `googleNonce`, `googleSignIn`, `googleConfirm`, `logout`, `rehello`; allows `cloud:*` |
| `game.js` | Login screen logic, account card, sessions, logout, switching, per-account progress, cloud sync, restore purchases |
| `index.html`, `styles.css` | Login screen, conflict choice, Account card, document viewer |
| `privacy.html`, `terms.html` (new) | Privacy Policy and Terms (drafts for your review) |
| `delete-account.html` | Points to the new Player ID line |
| `android/GoogleSignInBridge.kt` (new) | Credential Manager "Sign in with Google" |
| `android/MainActivity.kt` | Adds and releases the bridge as `AndroidGoogle` |
| `android/proguard-rules.pro` | Credential Manager keep rule |
| `android/GOOGLE_SIGNIN_SETUP.md` (new) | Setup steps |
| `render.yaml` | `GOOGLE_CLIENT_IDS` setting |
| `auth.test.js`, `cloud.test.js` (new), `package.json` | Tests |
| `tools/build-android-assets.js`, `sw.js` | New files included in the app |

Also fixed: since the drone pets round, the game's most common enemy (the
basic drone) was drawn by the drone pet's drawing code, which made it
invisible. The pet's drawing function is renamed (`drawDronePet`); enemies
draw again.

## 2. Features implemented

- **Continue with Google** (Credential Manager, Google's own account chooser;
  only `openid`/`email`/`profile`). The server checks the ID token itself:
  RS256 signature with Google's published keys (re-fetched when Google
  rotates them), issuer, audience = your web client id, expiry, issue time,
  and a one-time nonce issued to that connection. Players are identified by
  `sub`, never by email.
- **Guest play:** a guest account is made automatically. Guests can link
  Google later: the same player id, everything kept.
- **One Google account = one player:** signing in again (reinstall, new
  phone) loads the same player; no duplicate is ever made.
- **Conflict:** a guest with progress signing in to a Google account that
  already has a player sees both (coins, diamonds, items, Star Pass) and
  chooses. Nothing is merged or deleted; the guest stays saved on the phone and
  under its recovery code.
- **Account switching and logout:** switch Google account from Settings. Log
  out ends this phone's session only (other phones stay signed in) and clears
  Android's remembered choice, so the next sign-in shows the chooser. After
  logout no new guest is made until the player chooses one.
- **Sessions:** a 15-minute access token, and a refresh token that changes on
  every use. An old refresh token presented again (after a 2-minute retry
  window for lost replies) ends that session: someone copied it. Sessions end
  after 60 unused days (`SESSION_DAYS`). A new recovery code ends all other
  sessions.
- **Cloud save:** XP and level, best scores, missions, achievements,
  challenges, discoveries, Paradox run, trophies, picked ship, skin and gun,
  and settings. Merging never loses newer progress, and a claimed reward stays
  claimed. Each account's on-phone progress is kept apart, so two pilots never
  mix.
- **Profile:** Player ID (copy), pilot name, ship picture, linked Google
  email, pilot-since date, plus the existing coins, items and Star Pass status.
- **Settings > Account:** Player ID, linked account, Link/Switch Google,
  Restore purchases, Log out, Privacy Policy, Terms and Conditions; recovery
  code and Delete my account as before.
- **Login screen:** Rocket Guardian logo, orbit rings, one comet; Continue
  with Google, Play as guest, a loading indicator, and clear messages (no
  Google account on the phone, no internet, interrupted, not available).
  Cancelling is silent.

## 3. Database changes

All in `accounts.json` (the same file, the same backups). Additive: no
migration needed, and old accounts load unchanged.
- `account.google = { k, email, at }`: `k` is SHA-256 of the Google `sub`.
  The raw `sub` is never stored.
- `account.sessions = [{ sid, rh, ph, pt, ah, ax, created, used, how }]`:
  only hashes of tokens, at most 8 per account.
- `account.cloud = { rev, savedAt, data }`: the cloud save, at most 64 KB.
- Ledger: new entries `google-link`, `google-signin`, `google-new`,
  `google-refused`, `logout`, `refresh-reuse`, `recovery-rotate`.

## 4. Backend changes

New WebSocket requests (all rate-limited per connection):
`auth:nonce`, `auth:google`, `auth:confirm`, `auth:logout`, `cloud:get`,
`cloud:put`. `hello` now accepts `{ id, sid, access | refresh, token? }`.
New settings: `GOOGLE_CLIENT_IDS` (required for Google), `SESSION_DAYS`
(optional), `GOOGLE_OIDC_CERTS_URL` (tests only).

## 5. Google Cloud configuration required (you)

See `android/GOOGLE_SIGNIN_SETUP.md`:
- Consent screen (branding, privacy and terms links), audience External,
  published.
- An **Android** OAuth client (package name + Play app-signing SHA-1; also
  your upload and debug SHA-1 for testing).
- A **Web** OAuth client; its client id goes in `GOOGLE_CLIENT_IDS`. No client
  secret is used anywhere.

## 6. Google Play Console configuration required (you)

- Data safety: email address and user IDs, for account management.
- Privacy policy URL `https://YOUR-SERVER/privacy.html`; account deletion URL
  `https://YOUR-SERVER/delete-account.html`.
- The service account for the Play Developer API (already needed for the Star
  Pass), and payment notifications (Pub/Sub push with `RTDN_OIDC_*`), as
  before (`SECURITY.md`).

## 7. Subscription configuration required (you)

Unchanged and already in place: the subscription `star_pass_monthly` in Play
Console (base plan; optionally a grace period and account hold, which the
server handles: grace = still active, hold/paused = not active),
`PLAY_PACKAGE_NAME`, `PLAY_SERVICE_ACCOUNT_JSON`, payment notifications.

New: the Star Pass now follows the **account**. After a reinstall or a new
phone, signing in with the same Google account brings premium back at once,
with no purchase token needed. Restore purchases also asks Google Play again.

## 8. Security issues fixed

| Issue | Fix |
|---|---|
| One long-lived secret per device | Device sessions: short-lived access token, rotating refresh token, reuse detection, expiry |
| No way to recover an account except the code | Google account recovery (by `sub`) |
| A leaked recovery code stayed usable on other phones after "New code" | A new code ends every other session |
| Progress could only live on one phone | Cloud save that can't carry coins, items or the pass; XP growth capped |
| Basic enemies invisible (drone pets regression) | Fixed (name clash) |

## 9. Tests

| Suite | Result |
|---|---|
| `auth.test.js` (new): token forgery, wrong audience/issuer/expiry/nonce/signature/algorithm, edited payload, nonce replay, Google unreachable, sessions (access, rotation, retry, reuse, expiry, max 8), new Google account, reinstall and new phone (no duplicate), guest linking, conflict (keep / load), switching, logout (other phones stay), Star Pass restore by account (and not for another account, nor by sending its purchase token), deletion, hashes only on disk, restart, Google off | 17 / 17 pass |
| `cloud.test.js` (new): merge rules, other-day sets, cleaning (no coins/items/pass), size and XP caps, two phones (conflict and merge), no account | 7 / 7 pass |
| Existing server suites (`npm test`): paywall attacks, hardening, wallet, security, economy, ledger... | all pass |
| Browser, against a real local server and a fake Google: first start, cancel, network error, link, account card, reopen (session), logout, reopen while logged out, sign back in (cloud XP back), second phone with a guest (conflict, keep, load, guest kept) | pass |
| Browser regression: layout (4 sizes), crash hunt (9 scenarios, 0 errors), ads, store, Daily Spin ad, Daily Rewards, Royale (18 / 18), Evo (to MAX), drones and bosses, Mythic | all pass |
| Secret scan (files and history) | nothing found |

**Not tested:** the real Google sign-in and real Google Play (no Google
credentials here, and real purchases weren't allowed); the Kotlin code
(not compiled, no Android SDK here); a real device; an external penetration
test.

## 10. Remaining blockers and risks

1. **You:** create the OAuth clients and set `GOOGLE_CLIENT_IDS` (section 5).
   Until then Google sign-in shows "isn't set up" and everyone plays as a guest.
2. **You:** build the Kotlin bridge in Android Studio (not compiled here).
3. **You:** review `privacy.html` and `terms.html` (legal name, country,
   contact email) before publishing.
4. **Server hosting:** the free Render plan has no disk, so accounts,
   sessions, Google links and cloud saves reset on every deploy. Use a paid
   plan with a disk (`DATA_DIR=/var/data`).
5. The refresh token is kept in the WebView's storage, which can be read on a
   rooted phone (as before). Android Keystore storage would be stronger.
6. XP and level are still reported by the phone (as before), now capped per
   day; coins, items and the pass are not.
7. A banned player can still start a new guest or sign in with another Google
   account (ban evasion), as before.
8. New on-screen text is English in the other 49 languages until translated.

## 11. Exact steps to build and release

1. Deploy the server (GitHub + Render, `render.yaml`). Set the secrets in
   Render, never in the code: `ENTITLEMENT_PRIVATE_KEY` (made with
   `node tools/make-keys.js` on your computer), `GOOGLE_CLIENT_IDS`,
   `PLAY_PACKAGE_NAME`, `PLAY_SERVICE_ACCOUNT_JSON`, `RTDN_OIDC_AUDIENCE`,
   `RTDN_OIDC_EMAIL`, `LEDGER_KEY`, `DIAMOND_PRODUCTS`, `COIN_PRODUCTS`, and a
   disk with `DATA_DIR=/var/data`.
2. Put the server address and the public key in `online-config.js`.
3. `npm test` (all must pass), then `node tools/build-android-assets.js`, and
   copy `android-assets/` to `app/src/main/assets/`.
4. In Android Studio: add the three Credential Manager dependencies, copy
   `GoogleSignInBridge.kt`, `MainActivity.kt` and the ProGuard lines, set your
   package name, build a signed release (`.aab`).
5. Upload to the **internal testing** track. Test: sign in, buy the Star Pass
   with a licence tester, uninstall, reinstall, sign in: the pilot and premium
   must come back. Test guest linking, logout and account deletion.
6. Fill in Data safety, the privacy policy URL and the account deletion URL,
   then promote to production when you're ready.
