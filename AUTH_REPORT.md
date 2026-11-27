# Rocket Guardian: sign-in, accounts and cloud save. Report, 26 November 2026

This round adds Facebook Login, account linking (Google + Facebook on one
pilot), a new sign-in screen, an Account screen, encrypted token storage on
the phone, and Crashlytics/Analytics with consent. It also fixes a bug that
copied coins between pilots.

The Facebook and Firebase parts are **built and tested against stand-ins**.
They are **not live** until you add the credentials in section 5. Nothing has
been tested with real Meta, Google or Firebase accounts yet, and the Kotlin
code has not been compiled here (no Android SDK in this workspace).

## 1. What was there before (inspection)

- **Game:** HTML5 canvas/JavaScript in an Android WebView (`com.stardeender`,
  Kotlin package `com.codex.rocketguardian`, AGP 8.7.3, Kotlin 2.2,
  minSdk 26, targetSdk 36).
- **Backend:** your own Node.js server (`server.js`), already doing Google
  Sign-In (Credential Manager; the server verifies Google ID tokens itself),
  guest accounts, linking with conflict choice, per-device sessions with
  rotating refresh tokens, cloud save with merge rules, a server-signed wallet,
  Play Billing checks, Play Integrity, rate limits and account deletion.
- **Save system:** `localStorage` (`star-defender-save-v1`) with a sealed vault
  copy (previous round), a per-pilot progress stash, and cloud sync.

**Decision (yours):** keep that server instead of moving to Firebase Auth and
Firestore. Moving would have replaced a working, tested system and risked
existing player saves. Here's how the spec's Firebase items map onto it:

| Spec item | Implemented as |
|---|---|
| Firebase ID token verification | Server verifies Google ID tokens (signature, audience, expiry, nonce) and Facebook tokens (Meta `debug_token` + `appsecret_proof`) |
| App Check | Play Integrity (`IntegrityBridge.kt`, server `INTEGRITY_MODE`) |
| Firestore + Security Rules | Server-side store. Every request is tied to the connection's own pilot, so one pilot can't read or write another's data (tested) |
| Cloud Functions | The game server's handlers (`auth:*`, `cloud:*`, `wallet:*`) |
| Crashlytics, Analytics | Firebase, with consent (`FirebaseBridge.kt`) |

## 2. What was built

**Server**
- `server-auth.js`: `createFacebookVerifier`. Linking now works for any
  provider (`plan`, `signIn`, `linkProvider`, `unlink`). A pilot can hold Google
  and Facebook at once. "Link" from the Account screen refuses an account that
  already belongs to another pilot. Unlinking is refused if it would leave no
  sign-in method.
- `server.js`: `auth:facebook`, `auth:unlink`, `intent: "link"` on
  `auth:google`. Conflicts carry the provider. The server reports
  `facebookAppId`. Fixed the static file list, which had been blocking the
  game's art, the language files and the new scripts on the web version.
  MP3 files now get an audio type.
- `render.yaml`, `DEPLOY.md`: `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`.

**Android** (in `android/` and copied into the Android Studio project)
- `FacebookLoginBridge.kt` (new): Meta's official SDK, `public_profile` only.
  Reuses a valid Facebook session, or forces a fresh login (switching accounts,
  expired or revoked sessions). Switched off until `facebook.properties` exists.
- `FirebaseBridge.kt` (new): crash reports (on, player can turn off), usage
  stats (off until the player opts in), ad consent always denied, script errors
  sent as non-fatal reports.
- `VaultBridge.kt`: adds `seal`/`open` (AES-256-GCM with a hardware keystore
  key), so session tokens and guest secrets are never stored in plain text.
- `MainActivity.kt`: registers `AndroidFacebook` and `AndroidFirebase`, and
  releases them with the others.
- `AndroidManifest.xml`: Facebook activities and meta-data (automatic event
  logging and advertiser id OFF), `<queries>` for the Facebook app, and
  Firebase defaults (usage stats off, no advertising id).
- `app/build.gradle`, root `build.gradle`: `facebook-login`, Firebase BoM
  (Crashlytics, Analytics). The Google Services and Crashlytics plugins apply
  only when `app/google-services.json` exists. `facebook.properties.example`
  is included.

**Game**
- New sign-in screen: the Rocket Guardian logo, the painted battle sky, the
  Star Vortex ship drifting with engine light, Google / Facebook / Play as
  guest (each brand's own button style), a spinner on the pressed button,
  plain-language errors, and a "Switch account" mode that shows who is playing.
- New **Account** screen (Settings > Account & sign-in):
  - Player ID with Copy
  - Google and Facebook rows (Connect / Remove)
  - Switch account
  - Cloud save status (Synced at…, Syncing…, Offline…) with Sync now
  - Restore purchases and Log out
  - Recovery code
  - Delete my account
  - Crash reports and usage stats switches
  - Privacy Policy and Terms
- Expired Facebook session: the game asks Facebook again by itself. A
  cancelled login changes nothing and shows no error.
- **Bug fixed:** with the server wallet off (as now), switching to a brand-new
  pilot copied the current pilot's coins and items into it. Each pilot now
  keeps its own wallet copy on the phone, sealed against editing.
- `privacy.html`, `terms.html`, `delete-account.html`: Facebook,
  Crashlytics/Analytics, the new menu paths.

## 3. Testing report

| Suite | Result |
|---|---|
| `facebook.test.js` (new: Facebook checks and scenarios on a real server, with a Graph API stand-in) | **18 / 18** |
| Browser flow in the real game (stand-in Google, Meta and Android bridges, real server) | **24 / 24** |
| `auth.test.js` (Google, sessions, conflicts) | 17 / 17 |
| All other suites (`npm test`: wallet, security, hardening, paywall, cloud, server, persistence, store…) | all pass |

Your scenarios:

| Scenario | Where tested | Result |
|---|---|---|
| First-time Google login | auth.test | Pass |
| Existing Google account login (reinstall / new phone) | auth.test | Pass |
| Facebook login (first time, again on another phone, no duplicate) | facebook.test | Pass |
| Guest login | browser flow | Pass |
| Guest → Google / Facebook upgrade, progress kept | auth.test, facebook.test, browser flow | Pass |
| Account linking (Google + Facebook on one pilot) | facebook.test, browser flow | Pass |
| Login on another device | auth.test, facebook.test | Pass |
| Cloud save restoration (log out, log back in, progress returns) | browser flow, cloud.test | Pass |
| Network interruption (clear message, pilot kept, offline sync state) | browser flow | Pass |
| Expired session (server-side session expiry; expired or revoked Facebook token) | auth.test, facebook.test, browser flow | Pass |
| Duplicate account conflict (choose, nothing merged or lost; linking a taken account refused) | auth.test, facebook.test | Pass |
| Logout and account switching (no coins carried between pilots) | browser flow | Pass (after the fix above) |
| Account deletion (Facebook link removed, next login is a new pilot) | facebook.test | Pass |
| Unauthorized access (unlink or link with no pilot, reading another pilot's cloud save, no pilot → no cloud save) | facebook.test | Pass |
| Rate limiting of logins | facebook.test | Pass |
| No token, secret or user id stored on the server | facebook.test | Pass |
| Tokens encrypted on the phone, restart resumes the session | browser flow (keystore stand-in) | Pass |

**Not tested yet. These need your credentials or a real phone:**
- Real Meta login, key hashes and Live mode.
- Real Google account chooser on a device.
- Real Firebase project.
- A compile of the Kotlin and Gradle changes.

## 4. Security notes

- No client value decides who a player is. Google and Facebook tokens are
  verified on the server only.
- **Coins, diamonds and XP:** the server wallet (signed by the server) is the
  real authority once `ENTITLEMENT_PRIVATE_KEY` is set and its public key is in
  `online-config.js`. **Right now it is not set**, so the wallet lives on the
  phone, protected by the sealed vault. That makes editing hard, but a
  determined cheater with a modified app can still get around client-side
  checks. Turn the server wallet on before launch (section 5).
- Secrets: the Facebook App Secret is read only from the server environment.
  Nothing secret is in the app or the source.
- HTTPS only (network security config). Tokens are encrypted at rest on the
  phone. Refresh tokens rotate, and a copied one ends its session.

## 5. Production deployment checklist

1. **Game server online.** Deploy `server.js` (`DEPLOY.md`), then put its
   address in `online-config.js` → `STAR_DEFENDER_SERVER`.
2. **Server wallet on.** Run `node tools/make-keys.js`. Set
   `ENTITLEMENT_PRIVATE_KEY` on the server, and put the public key in
   `online-config.js` → `STAR_DEFENDER_PUBLIC_KEY`.
3. **Google Sign-In.** `android/GOOGLE_SIGNIN_SETUP.md`, then set
   `GOOGLE_CLIENT_IDS` on the server.
4. **Facebook Login.** `android/FACEBOOK_LOGIN_SETUP.md`: create the Meta app,
   add key hashes and policy URLs, go Live, fill in `facebook.properties`, and
   set `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET` on the server.
5. **Firebase.** `android/FIREBASE_SETUP.md`: put `google-services.json` in
   `app/` and enable Crashlytics.
6. **Play Integrity.** Set `INTEGRITY_MODE=enforce` on the server once real
   devices pass (`SECURITY.md`).
7. **Pin versions.** In `app/build.gradle`, replace `facebook-login:18.+` with
   the exact version Android Studio suggests.
8. **Build.** Raise `versionCode`, then build the `.aab` (Build > Generate
   Signed Bundle).
9. **Test on a real phone** (internal testing track): Google login, Facebook
   login, guest → link, log out / log in, switch, delete account, airplane mode.
10. **Play Console.** Update the Data safety form (`FIREBASE_SETUP.md` §5)
    and the privacy policy URL, then confirm the account deletion URL is
    `https://YOUR-SERVER/delete-account.html`.
