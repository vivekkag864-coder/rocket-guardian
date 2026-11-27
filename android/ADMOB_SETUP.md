# Google AdMob in Star Defender (Rocket Guardian)

**Engine:** Star Defender has no game engine (no Unity, Godot or Flutter). It
is an HTML5 canvas game in plain JavaScript (`game.js` and the `*-core.js`
files) that runs inside an Android **WebView** (`MainActivity.kt`). So AdMob
is added the native Android way: the official **Google Mobile Ads SDK** in the
Android app, with a small JavaScript bridge (`AdsBridge.kt`, seen by the game
as `window.AndroidAds`). No plugin is needed.

The web version and the claude.ai version have no bridge, so they show no ads
and behave exactly as before.

---

## What the player sees

| Ad | Where | Rules |
|---|---|---|
| **Banner** (320x50) | Under the game, on menu screens: main menu, shop, missions, leaderboard, settings, results | Never during a run, an online match, the pause screen or the Star Pass screen. It sits *under* the game (the game area gets 50dp shorter), so it never covers a button. |
| **Interstitial** (ad break) | When the player leaves the results of a **solo** run (Restart or Main Menu) | Not in the first 2 runs of a session; then at most once every 3 runs **and** 3 minutes. Never after online matches, never in the middle of play. |
| **Rewarded** | Results screen: "Watch an ad: +N coins" (doubles that run's coins, up to 10,000) · Daily spin: "Watch an ad: +1 spin", any time the wheel is open, also with spins left (5 a day; the menu's spin button says "Watch ad: +1 spin" when no spins are left) | Only when the player taps it. 12 rewarded ads a day at most. Closing the ad early gives nothing. |

**Star Pass members** see no banner and no ad breaks (a new perk, "No Ads",
on the Star Pass screen). Rewarded ads stay available to them, by choice.

**Consent:** players in the EEA, the UK and Switzerland (and where US state
privacy laws apply) get Google's consent form first (User Messaging Platform).
Where the law requires it, **Settings > Ad privacy choices** lets them change
their answer.

**Sound** pauses while a full-screen ad is open.

**Saved data, gameplay, multiplayer and the subscription** are untouched. With
the server wallet on, coins from rewarded ads go through the wallet like every
other reward (they count within the daily limit, see SECURITY.md).

---

## Files

| File | What it does |
|---|---|
| `android/AdsBridge.kt` | **New.** Consent (UMP), starts the SDK once, loads and shows banner, interstitial and rewarded ads, retries failed loads, tells the game what happened. Crash-safe: every call is guarded. |
| `android/MainActivity.kt` | **Changed.** The WebView now sits in a vertical layout with a banner slot under it; adds the `AndroidAds` bridge; passes pause/resume/destroy to it. |
| `android/admob.gradle.kts` | **New.** The SDK and UMP dependencies, the ad ids per build type (test ids in debug, yours in release). Merge into `app/build.gradle.kts`. |
| `android/AndroidManifest-security.xml` | **Changed.** The AdMob `APPLICATION_ID` meta-data, filled in from Gradle. |
| `game.js` | **Changed.** The ADS section (banner rules, ad breaks, rewarded ads, privacy button, Star Pass = no ads), hooked into screen changes, the end of a run, the results buttons and the spin wheel. |
| `index.html`, `styles.css` | **Changed.** The two "Watch an ad" buttons and the "Ad privacy choices" button (hidden unless the Android app has ads). |
| `economy-core.js` | **Changed.** A new reward kind `ad` (10,000 coins at most) for the server wallet. |

---

## Set it up

### 1. Gradle (app/build.gradle.kts)

Merge `android/admob.gradle.kts` into your app's `build.gradle.kts`:
- the `buildTypes` `debug` / `release` parts (manifest placeholder and the three
  `buildConfigField` lines), and `buildConfig = true`;
- the two dependencies:
  ```kotlin
  implementation("com.google.android.gms:play-services-ads:25.4.0")
  implementation("com.google.android.ump:user-messaging-platform:4.0.0")
  ```
  `25.4.0` works from Android 6 (minSdk 23). If your `minSdk` is 24 or higher
  you can use `25.5.0` instead. The SDK needs `compileSdk` 34 or higher
  (Android Studio says so if a newer version asks for more).

If your project **already has AdMob**, keep only one copy of the dependency
(the newer version) and only one `APPLICATION_ID` line.

### 2. Manifest

Add the `meta-data` block from `android/AndroidManifest-security.xml` inside
`<application>`:
```xml
<meta-data
    android:name="com.google.android.gms.ads.APPLICATION_ID"
    android:value="${admobAppId}" />
```
Without an app id the SDK stops the app at start, so this line matters.

### 3. Kotlin

- Copy `android/AdsBridge.kt` next to `MainActivity.kt` and change its
  `package` line to your package name (the same package as your app, so
  `BuildConfig` is found).
- Merge the `ADS:` parts of `android/MainActivity.kt` into your activity (the
  banner slot layout, `AdsBridge(...)`, `addJavascriptInterface(..., "AndroidAds")`
  **before** `loadUrl`, and the `onResume` / `onPause` / `onDestroy` lines).
- `proguard-rules.pro` already keeps every `@JavascriptInterface` method; the
  AdMob libraries bring their own R8 rules.

### 4. Game files

Run `node tools/build-android-assets.js` and copy everything in
`android-assets/` into `app/src/main/assets/` (as for every update).

### 5. Your real ad ids (before release only)

1. In AdMob (https://apps.admob.com): **Apps > Add app** (Android, linked to
   your Play listing). Copy the **App ID** (`ca-app-pub-...~...`).
2. **Ad units > Add ad unit**, three times: **Banner**, **Interstitial**,
   **Rewarded** (reward: 1 "bonus" is fine; the game decides the amount).
3. Make `admob.properties` next to `settings.gradle.kts`:
   ```
   appId=ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY
   bannerId=ca-app-pub-XXXXXXXXXXXXXXXX/1111111111
   interstitialId=ca-app-pub-XXXXXXXXXXXXXXXX/2222222222
   rewardedId=ca-app-pub-XXXXXXXXXXXXXXXX/3333333333
   ```
   These ids aren't secrets, but keep them in that one file. **Debug builds
   ignore it and always use Google's test ids.** A release build without the
   file shows no ads at all (never test ads to real players).
4. **Privacy & messaging** in AdMob: create a **European regulations (GDPR)**
   message (and a **US states** message if you want one) for the app, and
   publish them. The consent form in the game comes from there.
5. **app-ads.txt:** AdMob shows a line like
   `google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0`. Put it in a
   file `app-ads.txt` at the root of the developer website listed on your Play
   Store page.
6. **Play Console > Policy > App content:** answer **Ads: yes**, and in **Data
   safety** declare the data the Mobile Ads SDK collects (device or other ids,
   app interactions, diagnostics); Google's "Mobile Ads SDK data disclosure"
   page lists them. The SDK adds the `AD_ID` permission by itself.
7. **Children:** if your target audience in Play Console includes children
   under 13, AdMob's Families rules apply (certified ad settings and
   child-directed treatment). Tell me and I'll add that part.

---

## Test the ads before release

Google's test ids are used automatically in **debug** builds:

| | Test id |
|---|---|
| App ID | `ca-app-pub-3940256099942544~3347511713` |
| Banner | `ca-app-pub-3940256099942544/9214589741` |
| Interstitial | `ca-app-pub-3940256099942544/1033173712` |
| Rewarded | `ca-app-pub-3940256099942544/5224354917` |

Test ads carry a **"Test Ad"** label. Clicking them is safe.

### On a phone or emulator (debug build)

1. **Run** the debug build from Android Studio. Watch Logcat with the filter
   `Ads` or `StarDefenderAds`.
2. **Consent (EEA test):** to see the consent form outside Europe, temporarily
   add Google's debug geography to `AdsBridge.init()`:
   ```kotlin
   val debug = ConsentDebugSettings.Builder(activity)
       .setDebugGeography(ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_EEA)
       .addTestDeviceHashedId("YOUR-HASHED-ID") // printed in Logcat on first run
       .build()
   val params = ConsentRequestParameters.Builder().setConsentDebugSettings(debug).build()
   ```
   Remove it again before release.
   - The form appears on first start. After answering, **Settings > Ad privacy
     choices** appears and opens it again.
3. **Banner:** on the main menu a "Test Ad" banner shows under the game. Start
   a run: the banner disappears and the game uses the full screen. Open the
   results, the shop, settings: the banner is back. It never covers a button.
4. **Interstitial:** play three short solo runs. Leaving the results of the 3rd
   one (Restart or Main Menu) shows a full-screen test ad; sound pauses; after
   closing it the game carries on where you tapped. The next one can only come
   after 3 more runs and 3 minutes. Online matches never show one.
5. **Rewarded, coins:** on the results of a solo run, tap **Watch an ad: +N
   coins**, watch to the end, close: the coins are added once and the button
   goes away. Watch another and close it early: nothing is added.
6. **Rewarded, spin:** open the wheel: **Watch an ad: +1 spin** gives one extra
   spin, 5 a day (the button counts down "N left today").
7. **Star Pass:** with a license-tester subscription active, there is no banner
   and no ad break; the rewarded buttons stay.
8. **No internet:** in airplane mode no ads load and nothing waits for them:
   Restart and Main Menu still work at once.
9. **Crash checks:** rotate, background the app during an ad, come back; the
   game must not crash. Play Console's pre-launch report is a good extra check.
10. **Release candidate:** build the release with `admob.properties` set, install
    it from **internal testing**, and check that real ads load (they can take a
    while for a new app). **Don't click your own real ads.** To keep testing a
    release build safely, add your phone as a **test device** in AdMob
    (Settings > Test devices).

### What was tested here, and what wasn't

- **Tested here (automatically, in Chromium):** the game side with a stand-in
  for `AdsBridge`: banner only on menus and hidden during runs; ad breaks only
  from the 3rd run, every 3 runs and 3 minutes; rewarded coins added once,
  nothing when closed early, 5 ad spins a day (offered with spins left too), 12 rewarded ads a day; Star
  Pass = no banner and no ad breaks; the privacy button; a broken bridge
  causes no errors; without a bridge nothing about ads shows; with the server
  wallet the ad coins arrive on the server; menus and results still fit and
  scroll on 310px-tall phone screens (a phone with the banner). Random-tap
  crash tests with the stand-in bridge and with a broken one.
- **Not tested here:** the Kotlin code was not compiled (no Android SDK here,
  and your Android project isn't in this folder), and no real ad was loaded.
  Steps 1 to 10 above are how to check them on your phone.
