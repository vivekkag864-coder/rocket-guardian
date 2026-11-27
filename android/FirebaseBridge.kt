package com.codex.rocketguardian

import android.app.Activity
import android.os.Bundle
import android.webkit.JavascriptInterface
import com.google.firebase.FirebaseApp
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.crashlytics.FirebaseCrashlytics
import org.json.JSONObject

/**
 * Firebase Crashlytics (crash reports) and Firebase Analytics (usage stats)
 * for Rocket Guardian, with the player's choice respected.
 *
 *  - Nothing runs until app/google-services.json is in the project (see
 *    FIREBASE_SETUP.md); without it available() is false and every call is
 *    ignored, so the game builds and plays exactly as before.
 *  - Analytics starts OFF (AndroidManifest: firebase_analytics_collection_enabled
 *    = false) and is switched on only if the player turns on "Share anonymous
 *    usage stats" in Settings. Ad-related consent is always denied here and
 *    the advertising id is never collected by Analytics.
 *  - Crash reports are on unless the player turns them off.
 *  - The game sends only fixed event names with numbers, and never names,
 *    emails, ids or tokens.
 */
class FirebaseBridge(
    private val activity: Activity,
    private val isTrusted: () -> Boolean = { true }
) {

    private val app: FirebaseApp? = try {
        FirebaseApp.getApps(activity).firstOrNull() ?: FirebaseApp.initializeApp(activity)
    } catch (e: Throwable) {
        null
    }

    private val analytics: FirebaseAnalytics? = if (app == null) null else try {
        FirebaseAnalytics.getInstance(activity)
    } catch (e: Throwable) {
        null
    }

    private val crashlytics: FirebaseCrashlytics? = if (app == null) null else try {
        FirebaseCrashlytics.getInstance()
    } catch (e: Throwable) {
        null
    }

    @JavascriptInterface
    fun available(): Boolean = app != null

    @JavascriptInterface
    fun setConsent(usageStats: Boolean, crashReports: Boolean) {
        if (!isTrusted()) return
        try {
            analytics?.setAnalyticsCollectionEnabled(usageStats)
            analytics?.setConsent(
                mapOf(
                    FirebaseAnalytics.ConsentType.ANALYTICS_STORAGE to if (usageStats) FirebaseAnalytics.ConsentStatus.GRANTED else FirebaseAnalytics.ConsentStatus.DENIED,
                    FirebaseAnalytics.ConsentType.AD_STORAGE to FirebaseAnalytics.ConsentStatus.DENIED,
                    FirebaseAnalytics.ConsentType.AD_USER_DATA to FirebaseAnalytics.ConsentStatus.DENIED,
                    FirebaseAnalytics.ConsentType.AD_PERSONALIZATION to FirebaseAnalytics.ConsentStatus.DENIED
                )
            )
        } catch (e: Throwable) {
            // Analytics missing: nothing to switch
        }
        try {
            crashlytics?.setCrashlyticsCollectionEnabled(crashReports)
        } catch (e: Throwable) {
            // Crashlytics missing
        }
    }

    // Only names like "run_end" and number values (the game keeps the list short).
    @JavascriptInterface
    fun logEvent(name: String?, json: String?) {
        val a = analytics ?: return
        val n = name.orEmpty()
        if (!isTrusted() || !EVENT.matches(n)) return
        try {
            val b = Bundle()
            val o = JSONObject(json.orEmpty().ifEmpty { "{}" }.take(2000))
            val keys = o.keys()
            var count = 0
            while (keys.hasNext() && count < 10) {
                val k = keys.next()
                val v = o.opt(k)
                if (PARAM.matches(k) && v is Number) {
                    b.putDouble(k, v.toDouble())
                    count += 1
                }
            }
            a.logEvent(n, b)
        } catch (e: Throwable) {
            // a bad event is dropped
        }
    }

    // A script error in the game, kept as a non-fatal crash report.
    @JavascriptInterface
    fun reportError(message: String?) {
        val c = crashlytics ?: return
        if (!isTrusted()) return
        try {
            c.recordException(RuntimeException("JS: " + message.orEmpty().take(400)))
        } catch (e: Throwable) {
            // nothing
        }
    }

    companion object {
        private val EVENT = Regex("^[a-z][a-z0-9_]{1,39}$")
        private val PARAM = Regex("^[a-z][a-z0-9_]{0,39}$")
    }
}
