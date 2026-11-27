# Firebase Crashlytics + Analytics setup (Rocket Guardian)

Crash reports and opt-in usage stats are built in. They stay idle until you
add `google-services.json`. Without it the app builds and plays exactly as
before.

Accounts, cloud saves and the wallet do **not** use Firebase. They run on the
game's own server (see `AUTH_REPORT.md` for why).

## 1. Create or link the Firebase project

1. Go to <https://console.firebase.google.com> and **Add project**. If Firebase
   offers your existing Google Cloud project (the one linked to Play Console),
   pick it, so everything stays in one place.
2. Keep **Google Analytics** turned on for the project. The game itself keeps
   usage stats off until the player opts in.

## 2. Add the Android app

1. Project overview > **Add app > Android**.
2. **Package name**: `com.stardeender`
3. **SHA-1**: add the Play App Signing SHA-1 (Play Console > Test and release >
   App integrity) and your upload-key SHA-1.
4. Download **google-services.json** and put it in the **`app/`** folder (next
   to `app/build.gradle`).

That's all the code needs. `app/build.gradle` sees the file and switches on
the Google Services and Crashlytics Gradle plugins by itself.

## 3. Turn on Crashlytics

Firebase console > **Run > Crashlytics > Enable**. Build and run a release
build once. The first report appears within a few minutes.

## 4. What the game sends

| Data | When | Player control |
|---|---|---|
| Crash reports (stack trace, phone model, Android version), plus game script errors as non-fatal reports | Always, unless turned off | Settings > Account & sign-in > **Send crash reports** |
| `run_end` event (score, wave, level) | Only after opting in | Settings > Account & sign-in > **Share anonymous usage stats** (off by default) |

It never sends names, emails, player ids or tokens. The advertising id is never
collected by Analytics (`google_analytics_adid_collection_enabled = false`),
and Consent Mode keeps every ad-related consent denied.

## 5. Update the Play Console Data safety form

Under **App content > Data safety**, add:

- **App info and performance > Crash logs and Diagnostics**: collected,
  not shared, used for analytics/app functionality.
- **App activity > App interactions**: collected only when the player opts
  in (optional), used for analytics.
- **Personal info > Name**: collected (the Facebook or Google profile name
  shown on the account screen), used for account management.

The privacy policy (`privacy.html`) already describes all of this.
