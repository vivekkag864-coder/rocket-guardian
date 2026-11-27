# Star Pass setup (Google Play subscription)

The game already has the whole Star Pass on the web side: the screen, the
unlock-everything rule (every skin, gun and ship), the premium collection of 13
Celestial skins and 7 exclusive guns, and the perks. Google Play does the charging. This
folder holds the small Android piece that connects the two, for the WebView
app you build in Android Studio.

## 1. Create the subscription in Play Console

1. Play Console > your app > **Monetize > Products > Subscriptions** > Create subscription.
2. Product ID: `star_pass_monthly` (it must match `PASS_PRODUCT` in `game.js`).
3. Add a **base plan**: auto-renewing, billing period 1 month, set your price, then **Activate** it.
4. The game shows the price Google Play sends, so you don't type it into the code. `PASS_PRICE_LABEL` in `game.js` is only the placeholder shown outside the app.

Play only lets you create products after the app has been uploaded to a testing track.

## 2. Add the billing library

In `app/build.gradle.kts`:

```kotlin
dependencies {
    // Billing 8 or newer is required by Google Play for new apps and updates
    // (since 31 August 2026). 8.3.0 needs minSdk 23.
    implementation("com.android.billingclient:billing-ktx:8.3.0")
    // Play Integrity, for blocking modified copies of the app (IntegrityBridge.kt,
    // SECURITY.md "Blocking modified apps")
    implementation("com.google.android.play:integrity:1.6.0")
}
```

If your app used Billing 7 before: remove any other `billingclient` line, then
copy the new `BillingBridge.kt`. Its changes for Billing 8: the product
details answer is a `QueryProductDetailsResult` (`productDetailsList`), the
client reconnects by itself (`enableAutoServiceReconnection`), and suspended
subscriptions (paused, or a failed renewal payment) count as not active.
Product id, prices and the game screens stay the same.

## 3. Add the bridge

Copy `BillingBridge.kt` into your app's source folder and change the `package`
line at the top to your package name. `MainActivity.kt` in this folder is a
complete, crash-safe example that already does everything below. Or add it to
your own `MainActivity`:

```kotlin
private lateinit var billing: BillingBridge

override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // ... your existing WebView setup ...
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true   // the game saves progress in localStorage
    billing = BillingBridge(this, webView)
    webView.addJavascriptInterface(billing, "AndroidBilling")
    // Play Integrity bridge (copy IntegrityBridge.kt too)
    webView.addJavascriptInterface(IntegrityBridge(this, webView), "AndroidIntegrity")
    // load the game after adding the interface
}

override fun onResume() {
    super.onResume()
    if (::billing.isInitialized) billing.onResume()
}

override fun onDestroy() {
    if (::billing.isInitialized) billing.release()
    super.onDestroy()
}
```

Only load your own game files in this WebView, because any page it shows can call `AndroidBilling`.

The game is played sideways, so lock the activity to landscape in `AndroidManifest.xml`:

```xml
<activity
    android:name=".MainActivity"
    android:screenOrientation="sensorLandscape"
    android:configChanges="orientation|screenSize|keyboardHidden"
    ... >
```

For online play and the live scoreboard, set your server address in `online-config.js` (see `MULTIPLAYER.md`) and add `<uses-permission android:name="android.permission.INTERNET" />` to the manifest.

## 4. Test it

1. Play Console > **Setup > License testing**: add your Gmail address.
2. Install the app from your closed testing track (the Play Store install, not a sideloaded APK).
3. Open Star Pass and tap Subscribe. License testers are not charged, and test subscriptions renew every few minutes so you can watch renewals and cancellations.

## How the game behaves

- **In the Android app:** Subscribe opens the real Google Play purchase sheet. Once Google Play confirms, the pass turns on. Manage subscription opens the subscription page in Google Play.
- **When a subscription ends:** Google Play stops listing it, the game turns the pass off the next time it checks, and anything the player did not buy with coins or win in a challenge goes back to the defaults (skin, gun and ship). Coins, upgrades and normal progress are kept, and items they bought themselves stay theirs.
- **In a browser (no Android app):** there is no billing, so the pass can't be bought there. The button says "Subscribe in the Android app" and stays disabled. There is no free trial or test switch anywhere: the only way to turn the pass on is a paid Google Play purchase (or a license-tester purchase while you test, see step 4). Passes from the old free test mode are switched off automatically when the game loads.
- **Pending payments:** a purchase that Google Play reports as pending (for example cash or bank payments that haven't cleared yet) does not unlock anything. The pass turns on once the payment is confirmed.

## Before real money is involved: check purchases on the server

On its own, the app only checks the pass on the phone, and anyone who can edit
app data can turn it on. The game server can check every purchase with Google
instead:

- the bridge passes Google's purchase tokens to the game,
- the game sends them to your server (`pass:verify`),
- the server asks the Google Play Developer API (`purchases.subscriptionsv2.get`),
  ties the purchase to one game account and acknowledges it,
- the server returns a signed entitlement, and the game checks the signature
  before unlocking anything.

Cancellations, refunds, revokes and expiry reach the server through real-time
developer notifications. Setup steps: `SECURITY.md`, sections 2 to 4.

## Before you publish

Read `ANDROID_RELEASE.md` in this folder. It turns on R8 for Google Play's DEX
code optimization numbers (optimization, shrinking, obfuscation), uses the small
`proguard-rules.pro` that keeps the Star Pass bridge working, and adds the crash
guards that stop a WebView game from being closed by Android.
