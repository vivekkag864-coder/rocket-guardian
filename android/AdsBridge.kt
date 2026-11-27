package com.example.stardefender // Change this to your app's package name (the same one as in MainActivity.kt).

import android.app.Activity
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.FrameLayout
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.gms.ads.rewarded.ServerSideVerificationOptions
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Google AdMob for Star Defender (Rocket Guardian): banner, interstitial and
 * rewarded ads for the web game, which talks to this class as
 * window.AndroidAds and hears back through window.StarDefenderAds.
 *
 * What the game decides (game.js, "ADS"): when a banner may show (menus only,
 * never during a run), when an interstitial may show (a natural break after a
 * run, at most every 3 runs and 3 minutes, never for Star Pass members), and
 * what a rewarded ad gives (only when the player chooses to watch one).
 *
 * What this class does: asks for consent where the law needs it (Google's
 * User Messaging Platform), starts the Mobile Ads SDK once, loads and shows
 * the ads, and tells the game what happened. Nothing here can close the app:
 * every call is guarded, and after release() the bridge goes quiet.
 *
 * Ad unit ids come from BuildConfig (see ADMOB_SETUP.md): debug builds always
 * use Google's test ids, release builds use yours. A release build with no
 * ids set shows no ads instead of test ads.
 */
class AdsBridge(
    private val activity: Activity,
    private val webView: WebView,
    // The place under the game where the banner goes (MainActivity makes it).
    private val bannerSlot: FrameLayout,
    // True while the WebView shows the game's own page (MainActivity tracks it).
    private val isTrusted: () -> Boolean = { true }
) {

    @Volatile
    private var released = false
    private val started = AtomicBoolean(false)
    private var consent: ConsentInformation? = null

    private var banner: AdView? = null
    private var bannerWanted = false
    private var interstitial: InterstitialAd? = null
    private var rewarded: RewardedAd? = null
    private var loadingInterstitial = false
    private var loadingRewarded = false
    private var showingFullScreen = false
    private var retryInterstitial = 0
    private var retryRewarded = 0

    // ---- Called by the game (on a WebView thread: everything moves to the UI thread) ----

    /** Ask for consent if needed, then start the SDK and preload ads. Safe to call again. */
    @JavascriptInterface
    fun init() = ui {
        if (!ID_OK) {
            Log.w(TAG, "No AdMob ad unit ids in this release build: ads are off (see ADMOB_SETUP.md).")
            send("onReady", JSONObject().put("ads", false).put("privacy", false).toString())
            return@ui
        }
        val info = consent ?: UserMessagingPlatform.getConsentInformation(activity).also { consent = it }
        val params = ConsentRequestParameters.Builder().build()
        info.requestConsentInfoUpdate(activity, params, {
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { _ ->
                if (info.canRequestAds()) startAds()
                else send("onReady", JSONObject().put("ads", false).put("privacy", privacyRequired()).toString())
            }
        }, { _ ->
            // Couldn't update consent (offline): the last known answer still counts.
            if (info.canRequestAds()) startAds()
            else send("onReady", JSONObject().put("ads", false).put("privacy", false).toString())
        })
        // An earlier session already gave consent: no need to wait for the form.
        if (info.canRequestAds()) startAds()
    }

    /** Show or hide the banner under the game (the game asks for it on menu screens only). */
    @JavascriptInterface
    fun setBanner(visible: Boolean) = ui {
        bannerWanted = visible
        if (!started.get()) return@ui
        if (visible && banner == null) loadBanner()
        bannerSlot.visibility = if (visible && banner != null) View.VISIBLE else View.GONE
        if (visible) banner?.resume() else banner?.pause()
    }

    @JavascriptInterface
    fun isInterstitialReady(): Boolean = interstitial != null && !showingFullScreen

    @JavascriptInterface
    fun isRewardedReady(): Boolean = rewarded != null && !showingFullScreen

    /** Show the interstitial if one is ready; the game always hears onInterstitialDone. */
    @JavascriptInterface
    fun showInterstitial() = ui {
        val ad = interstitial
        if (ad == null || showingFullScreen || !isTrusted()) {
            send("onInterstitialDone", "false")
            loadInterstitial()
            return@ui
        }
        interstitial = null
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdShowedFullScreenContent() = fullScreen(true)
            override fun onAdDismissedFullScreenContent() {
                fullScreen(false)
                send("onInterstitialDone", "true")
                loadInterstitial()
            }
            override fun onAdFailedToShowFullScreenContent(error: AdError) {
                fullScreen(false)
                send("onInterstitialDone", "false")
                loadInterstitial()
            }
        }
        ad.show(activity)
    }

    /** Show a rewarded ad for a placement ("double", "spin"). */
    @JavascriptInterface
    fun showRewarded(placement: String?) = showRewardedFor(placement, null)

    /**
     * The same, telling AdMob which player is watching, so AdMob can confirm
     * the reward to the game server (server-side verification, ADS_SSV).
     * userTag is the game's purchase tag: a hash, never the account id.
     */
    @JavascriptInterface
    fun showRewardedFor(placement: String?, userTag: String?) = ui {
        val where = placement.orEmpty().filter { it.isLetterOrDigit() }.take(20)
        val tag = userTag.orEmpty().filter { it in '0'..'9' || it in 'a'..'f' }.take(128)
        val ad = rewarded
        if (ad == null || showingFullScreen || !isTrusted() || where.isEmpty()) {
            send("onRewardedDone", "${JSONObject.quote(where)}, false")
            loadRewarded()
            return@ui
        }
        rewarded = null
        if (tag.isNotEmpty()) {
            ad.setServerSideVerificationOptions(
                ServerSideVerificationOptions.Builder().setUserId(tag).setCustomData(where).build()
            )
        }
        var earned = false
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdShowedFullScreenContent() = fullScreen(true)
            override fun onAdDismissedFullScreenContent() {
                fullScreen(false)
                send("onRewardedDone", "${JSONObject.quote(where)}, $earned")
                loadRewarded()
            }
            override fun onAdFailedToShowFullScreenContent(error: AdError) {
                fullScreen(false)
                send("onRewardedDone", "${JSONObject.quote(where)}, false")
                loadRewarded()
            }
        }
        ad.show(activity) { _ ->
            // Google says the player watched enough to earn the reward.
            earned = true
            send("onReward", JSONObject.quote(where))
        }
    }

    /** The "Ad privacy choices" button in Settings (shown only where the law needs it). */
    @JavascriptInterface
    fun privacyOptions() = ui {
        UserMessagingPlatform.showPrivacyOptionsForm(activity) { _ ->
            val info = consent
            if (info != null && info.canRequestAds()) startAds()
        }
    }

    // ---- Lifecycle (MainActivity calls these) -------------------------------------

    fun onResume() {
        if (bannerWanted) banner?.resume()
    }

    fun onPause() {
        banner?.pause()
    }

    fun release() {
        released = true
        try {
            banner?.destroy()
        } catch (e: Exception) {
            // already gone
        }
        banner = null
        interstitial = null
        rewarded = null
    }

    // ---- Inside ----------------------------------------------------------------------

    private fun privacyRequired(): Boolean =
        consent?.privacyOptionsRequirementStatus == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED

    private fun startAds() {
        if (released || !started.compareAndSet(false, true)) return
        // The SDK starts on a background thread (Google's advice), then ads load on the UI thread.
        Thread {
            try {
                MobileAds.initialize(activity.applicationContext) {
                    ui {
                        loadInterstitial()
                        loadRewarded()
                        if (bannerWanted) setBanner(true)
                        send("onReady", JSONObject().put("ads", true).put("privacy", privacyRequired()).toString())
                    }
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Mobile Ads could not start", e)
                started.set(false)
            }
        }.start()
    }

    private fun loadBanner() {
        val view = AdView(activity)
        view.adUnitId = BuildConfig.ADMOB_BANNER_ID
        // A standard 320x50 banner: the game is landscape, so a short banner
        // leaves the most room for the menus.
        view.setAdSize(AdSize.BANNER)
        view.adListener = object : AdListener() {
            override fun onAdFailedToLoad(error: LoadAdError) {
                // Keep the slot closed so the game doesn't lose space to an empty box.
                bannerSlot.visibility = View.GONE
            }
            override fun onAdLoaded() {
                bannerSlot.visibility = if (bannerWanted) View.VISIBLE else View.GONE
            }
        }
        bannerSlot.removeAllViews()
        bannerSlot.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER))
        banner = view
        view.loadAd(AdRequest.Builder().build())
    }

    private fun loadInterstitial() {
        if (released || !started.get() || interstitial != null || loadingInterstitial) return
        loadingInterstitial = true
        InterstitialAd.load(activity, BuildConfig.ADMOB_INTERSTITIAL_ID, AdRequest.Builder().build(), object : InterstitialAdLoadCallback() {
            override fun onAdLoaded(ad: InterstitialAd) {
                loadingInterstitial = false
                retryInterstitial = 0
                interstitial = ad
            }
            override fun onAdFailedToLoad(error: LoadAdError) {
                loadingInterstitial = false
                // try again later, waiting longer each time (30 s, 60 s ... up to 5 minutes)
                retryInterstitial = (retryInterstitial + 1).coerceAtMost(10)
                webView.postDelayed({ loadInterstitial() }, (30_000L * retryInterstitial).coerceAtMost(300_000L))
            }
        })
    }

    private fun loadRewarded() {
        if (released || !started.get() || rewarded != null || loadingRewarded) return
        loadingRewarded = true
        RewardedAd.load(activity, BuildConfig.ADMOB_REWARDED_ID, AdRequest.Builder().build(), object : RewardedAdLoadCallback() {
            override fun onAdLoaded(ad: RewardedAd) {
                loadingRewarded = false
                retryRewarded = 0
                rewarded = ad
                send("onRewardedReady", "true")
            }
            override fun onAdFailedToLoad(error: LoadAdError) {
                loadingRewarded = false
                retryRewarded = (retryRewarded + 1).coerceAtMost(10)
                webView.postDelayed({ loadRewarded() }, (30_000L * retryRewarded).coerceAtMost(300_000L))
            }
        })
    }

    private fun fullScreen(open: Boolean) {
        showingFullScreen = open
        send("onFullScreen", open.toString())
    }

    private fun ui(block: () -> Unit) {
        activity.runOnUiThread {
            if (released || activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            try {
                block()
            } catch (e: Exception) {
                Log.w(TAG, "ad call failed", e)
            }
        }
    }

    private fun send(method: String, argument: String) {
        ui {
            if (!isTrusted()) return@ui
            try {
                webView.evaluateJavascript("window.StarDefenderAds && window.StarDefenderAds.$method($argument)", null)
            } catch (e: Exception) {
                // The WebView is gone.
            }
        }
    }

    companion object {
        private const val TAG = "StarDefenderAds"
        // Release builds with the ids left empty show no ads (never test ads in production).
        private val ID_OK = listOf(BuildConfig.ADMOB_BANNER_ID, BuildConfig.ADMOB_INTERSTITIAL_ID, BuildConfig.ADMOB_REWARDED_ID)
            .all { it.startsWith("ca-app-pub-") && it.contains('/') }
    }
}
