# Google Sign-In for Rocket Guardian: setup

Players can **Continue with Google** or **Play as guest**. The app gets a
Google ID token through Android's Credential Manager; the game server checks
it (Google's signature, your client id, expiry, a one-time nonce) and
identifies the player by Google's permanent account id (`sub`). No client
secret, password or private key is ever in the app.

You need: the Google Cloud project linked to your Play Console account, your
app's package name, and your deployed game server (Render).

## 1. Google Cloud: consent screen

1. Open https://console.cloud.google.com and pick the project linked to Play
   Console (Play Console > Setup > API access shows which one).
2. **Google Auth Platform > Branding** (older consoles: *APIs & Services >
   OAuth consent screen*):
   - App name: `Rocket Guardian`
   - User support email: your email
   - App home page, **Privacy policy**: `https://YOUR-SERVER/privacy.html`,
     **Terms of service**: `https://YOUR-SERVER/terms.html`
   - Authorized domains: the domain your privacy and terms pages are on
     (Google asks you to verify it in Search Console if it is your own domain).
3. **Audience**: External. Then **Publish app** (sign-in uses only `openid`,
   `email` and `profile`, which need no Google security review).

## 2. Google Cloud: two OAuth client ids

**Google Auth Platform > Clients > Create client**:

1. **Android** client:
   - Package name: your app's package name (the one in `MainActivity.kt`).
   - SHA-1: Play Console > Test and release > Setup > **App signing** > *App
     signing key certificate* > SHA-1.
   - Make a second Android client with your **upload key** SHA-1 (and a third
     with your debug key, `./gradlew signingReport`) so test builds can sign in.
2. **Web application** client:
   - Name: `Rocket Guardian server`. No redirect URIs.
   - Copy its **Client ID** (`1234567890-abc...apps.googleusercontent.com`).
   - Google also shows a client secret: you don't need it. Don't put it
     anywhere.

## 3. The server (Render > your service > Environment)

| Setting | Value |
|---|---|
| `GOOGLE_CLIENT_IDS` | the **Web** client id from step 2 (several: comma-separated) |
| `SESSION_DAYS` | optional, default `60`: a phone that isn't used this long must sign in again |

The client id is public (it is sent to the app by the server), but set it only
on the server so there is one place to change it. Without it the server logs
"Google Sign-In is off" and everyone plays as a guest.

## 4. The Android app

1. `app/build.gradle.kts`:
   ```kotlin
   implementation("androidx.credentials:credentials:1.3.0")
   implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
   implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
   ```
   (newest versions when this was written; newer ones are fine.)
2. Copy `GoogleSignInBridge.kt` next to `MainActivity.kt` and set its first
   line to your package name. `MainActivity.kt` already adds it as
   `AndroidGoogle` and releases it.
3. Copy the new lines at the end of `proguard-rules.pro` (Credential Manager).
4. Rebuild the game files: `node tools/build-android-assets.js`, copy
   `android-assets/` into `app/src/main/assets/`.
5. **These Kotlin changes were not compiled where they were written.** Build
   in Android Studio and fix anything your project's versions need.

## 5. Play Console

- **App content > Data safety**: add *Personal info > Email address* and
  *App activity / App info: User IDs*, collected, used for *Account
  management*, not shared, encrypted in transit, deletable.
- **App content > Privacy policy**: `https://YOUR-SERVER/privacy.html`.
- **Account deletion URL**: `https://YOUR-SERVER/delete-account.html`.
- Test on the **internal testing** track first: sign in, close the app,
  uninstall, reinstall, sign in again: the same pilot, coins and Star Pass
  must come back.

## What players see

- First start: the sign-in screen (Continue with Google, Play as guest).
- Existing players see it once too; choosing Google links their current pilot,
  nothing is lost.
- Settings > Account: Player ID, linked Google account, Switch Google account,
  Restore purchases, Log out, Privacy Policy, Terms, recovery code, Delete my
  account.
