# Android release: DEX optimization (R8) and crash safety

This is for the Android Studio app that runs the game in a WebView.

## What Google Play measures

Android vitals shows a **DEX code optimization** finding for each app bundle,
with three percentages:

- **Optimization**: how much of the app's code R8 is allowed to optimize.
- **Shrinking**: how much of the code R8 is allowed to remove if it's unused.
- **Obfuscation**: how much of the code R8 is allowed to rename to short names.

Google's minimum is **25% for each of the three**. The check only applies once
the app's DEX code is over 10 MB (or over 50 MB for a game). From February 2027,
apps that are over that size and still below 25% may get less visibility on
Google Play.

**DEX** is only the Android part of the app: `MainActivity`, `BillingBridge`
and the libraries they use (AndroidX, Google Play Billing, Kotlin). The game
itself is JavaScript in the app's `assets` folder. That is not DEX and doesn't
count toward these numbers. A WebView game's DEX is only a few MB, far below
the 50 MB line for games, so Play won't flag it. Turning R8 on is still worth it:
the download gets smaller, the code gets faster and it uses less memory. Without
R8, all three numbers sit near 0%. With R8 on and no broad keep rules, they
should end up well above 25%.

## 1. Turn R8 on

Open `app/build.gradle.kts`. To find your Android Gradle Plugin (AGP)
version, look in `gradle/libs.versions.toml` for the line `agp = "..."`.

**AGP lower than 9.3:**

```kotlin
android {
    buildTypes {
        release {
            isMinifyEnabled = true      // R8: optimize, shrink and obfuscate the code
            isShrinkResources = true    // also drop unused images, layouts and strings
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
}
```

Use `proguard-android-optimize.txt`. **Don't** use `proguard-android.txt`: it
switches optimization off.

**AGP 9.3 or newer:**

```kotlin
android {
    buildTypes {
        release {
            optimization {
                enable = true           // code and resource optimization, with Android's default rules
            }
        }
    }
}
```

On AGP 9.3 or newer, put the rules from `proguard-rules.pro` in
`app/src/main/keepRules/game.keep`.

Then open `gradle.properties` (in the project's top folder):

- If it has `android.enableR8.fullMode=false`, delete that line. Full mode is
  R8's strongest setting and is on by default.
- On AGP 8.12 up to 8.x, add `android.r8.optimizedResourceShrinking=true`.
  On AGP 9.0 or newer this is automatic.

## 2. Use the small rules file

Copy `proguard-rules.pro` from this folder over `app/proguard-rules.pro`. It
keeps only the methods the game calls through `window.AndroidBilling`, plus line
numbers so crash reports are readable. Every extra `-keep` rule lowers your
percentages, so don't add broad ones like `-keep class com.yourpackage.** { *; }`.
Also make sure nothing anywhere in the project contains `-dontoptimize`,
`-dontshrink` or `-dontobfuscate`.

## 3. Check your three percentages

- **Before uploading (AGP 9.3 or newer):** in Android Studio's Terminal, run
  `.\gradlew :app:analyzeReleaseR8Config`, then open
  `app\build\reports\r8\r8-config-analyzer-release.html`. It shows the
  Shrinking, Optimization and Obfuscation scores and lists the keep rules that
  hold them back. It counts before R8 runs, so its numbers can be a little
  different from Play's.
- **After uploading:** Play Console shows the same three numbers in the DEX
  code optimization finding in Android vitals. It reads them from
  `BUNDLE-METADATA/com.android.tools/r8.json` inside your `.aab` (AGP 8.10 or newer).
- **Or ask Claude:** attach the `app-release.aab` (it's in `app\release\` after
  Build > Generate Signed App Bundle) and ask for the numbers.

### Quick numbers on your PC (any AGP version)

`dex-report.ps1` in this folder builds the debug and release APKs and prints
the DEX size without R8 and with R8, how much smaller it got, how many classes
R8 removed (shrinking) and renamed (obfuscation), and how many your keep rules
lock in place. Copy it into your project folder (next to `gradlew.bat`), then
in Android Studio's Terminal run:

```
powershell -ExecutionPolicy Bypass -File dex-report.ps1
```

If you've built an app bundle, it also saves the bundle's R8 summary (the file
Google Play reads) as `r8-summary.json`. Send that file to Claude for the exact
Optimization, Shrinking and Obfuscation percentages.

## 3b. Smaller game files in the app

The game itself (JavaScript, CSS) isn't DEX, but it is most of the app. To ship
it minified:

1. In the game folder, run `npm install --no-save esbuild` once.
2. Run `node tools/build-android-assets.js`.
3. Copy everything inside `android-assets/` into `app/src/main/assets/`. Copy
   the contents, not the folder itself, and replace the old files.

This makes the game's files about 37% smaller (about 22% smaller once zipped
inside the APK). It also rewrites the newest JavaScript syntax so older Android
WebViews (Chrome 64 and up) can run the game instead of showing a blank screen.
`online-config.js` is copied unchanged, so the server address stays easy to edit.
Keep editing the normal files; rebuild `android-assets/` before each release.

## 4. Crash guards in the app

Google Play counts a crash every time Android closes the app because of an
error. A WebView game has three common causes, and `MainActivity.kt` in this
folder guards against all three. If you keep your own MainActivity, add these
three parts to it:

1. **No working WebView on the phone** (missing, switched off or updating):
   create the WebView inside `try { ... } catch (e: Throwable) { ... }` and show
   a message instead of crashing (CRASH GUARD 1).
2. **Links that open other apps**: wrap `startActivity(...)` in
   `try { ... } catch (e: ActivityNotFoundException) { }` (CRASH GUARD 2;
   `BillingBridge.manage` already does this).
3. **The page's renderer crashes or Android closes it to free memory.** This is
   the big one on cheap phones. Without `onRenderProcessGone`, Android closes the
   whole app. With it, the app throws the dead WebView away and starts a fresh
   one. Progress is saved in localStorage, so nothing is lost (CRASH GUARD 3).

`BillingBridge.kt` is also crash-proofed. Every call into Google Play, other
apps and the WebView is guarded, and once `release()` has run (the screen is
closing, or the WebView was thrown away) the bridge goes quiet.

So the game isn't restarted when the phone changes keyboard, dark mode or
screen size (folding phones), give the activity in `AndroidManifest.xml`:

```xml
android:screenOrientation="sensorLandscape"
android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboard|keyboardHidden|navigation|uiMode"
```

**Keep your GAME_URL exactly as it is now.** The game saves progress in that
address's localStorage, so a different address would wipe every player's save.

## 4b. Opens sideways, full screen, on every phone

The game opens straight into landscape with its loading screen (key art,
loading bar, tips, "Tap to start"), like Free Fire. Three pieces do it:

1. **`AndroidManifest-security.xml`**: on your `<activity>` copy
   `android:screenOrientation="sensorLandscape"` and the `android:configChanges`
   line; on `<application>` copy `android:appCategory="game"`. Without
   `appCategory="game"`, Android 16 (API 36) ignores the landscape lock on
   tablets and foldables (screens 600 dp wide or more). Phones are not affected.
2. **`MainActivity.kt`**: landscape from the first frame, the status and
   navigation bars hidden (a swipe from the edge shows them for a moment),
   a dark background instead of a white flash, and the game kept beside the
   camera notch. Uses `androidx.core` (already there with `androidx.activity`).
3. **Your theme** must have no action bar (for example
   `Theme.Material.NoActionBar` or `Theme.AppCompat.NoActionBar`); otherwise a
   title bar sits above the game.

Test on a phone with a notch, a 20:9 phone, a tablet and, if you can, a
foldable (open and close it during a run: the game should keep running).
The web version's layout was checked at 13 screen sizes (568x320 up to
1920x1080, phones, tablets, upright and sideways); the Android code above was
not compiled here (Google's Maven repository can't be reached from this workspace).

## 5. Test the release build before uploading

R8 problems only show up in the release build, so test that one:

1. Install the release build on your phone: Build > Generate Signed App Bundle
   or APK > APK > release, then install it. Or upload it to the closed testing track.
2. On the phone: start a run, play to a boss, open the shop and Star Pass,
   rotate the phone, press Home and come back, lock and unlock, then turn on
   airplane mode and play again.
3. If something works in debug but not in release, R8 removed something it
   shouldn't have. Add one narrow keep rule for that one class (never a whole
   package), or send Claude the red error lines from Logcat.
4. When you upload to a testing track, Play's **pre-launch report** runs the app
   on real phones and lists any crashes. Look at it before going to production.

App bundles built with AGP 4.1 or newer carry their own deobfuscation file, so
crash reports in Play Console show your real class and method names without
uploading anything extra.

## 6. After release

Watch Play Console > Android vitals > Crashes and ANRs. Google's
"bad behavior" lines are:

- **Crashes:** 1.09% of daily users overall, or 8% on any one phone model.
- **ANRs (app frozen):** 0.47% overall, or 8% on any one phone model.

Stay well under both.
