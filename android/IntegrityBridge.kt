package com.example.stardefender // Change this to your app's package name (the same one as in MainActivity.kt).

import android.app.Activity
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.IntegrityTokenRequest
import org.json.JSONObject

/**
 * Play Integrity for Star Defender (Rocket Guardian): lets the game server
 * check that it is talking to the real app from Google Play, on a real
 * Android device, not a modified copy or an emulator script.
 *
 * How it works (SECURITY.md, "Blocking modified apps"):
 *  1. The game asks the server for a one-time nonce.
 *  2. The game calls window.AndroidIntegrity.request(nonce) (this class).
 *  3. Google Play gives this app an encrypted integrity token for that nonce.
 *  4. The token goes back to the game (window.StarDefenderIntegrity.onToken),
 *     which sends it to the server; the server asks Google to decode it and
 *     checks the verdict itself. Nothing on the phone decides anything.
 *
 * Setup:
 *  - app/build.gradle.kts:  implementation("com.google.android.play:integrity:1.6.0")
 *    (1.6.0 was the newest version when this was written; a newer one is fine.)
 *  - Play Console > Test and release > App integrity > Play Integrity API:
 *    link a Google Cloud project, and turn on the Play Integrity API in it.
 *  - Give the same service account the server uses for the Star Pass access
 *    to that Cloud project (SECURITY.md lists the steps).
 *  - MainActivity.kt adds this bridge as "AndroidIntegrity" next to
 *    "AndroidBilling" (already done in the template).
 *
 * Crash safety: nothing here can close the app. Every call into Google Play
 * and into the WebView is guarded, and after release() the bridge goes quiet.
 * R8 keeps the @JavascriptInterface method (see proguard-rules.pro).
 */
class IntegrityBridge(
    private val activity: Activity,
    private val webView: WebView,
    // True while the WebView shows the game's own page (MainActivity tracks it).
    private val isTrusted: () -> Boolean = { true }
) {

    @Volatile
    private var released = false

    @Volatile
    private var busy = false

    private val manager = try {
        IntegrityManagerFactory.create(activity.applicationContext)
    } catch (e: Exception) {
        null // Google Play services missing or too old: the game just doesn't get a token
    }

    @JavascriptInterface
    fun request(nonce: String?) {
        val n = nonce.orEmpty()
        if (released || busy || !isTrusted() || !NONCE.matches(n)) return
        val m = manager ?: return send("", "unavailable")
        busy = true
        try {
            val builder = IntegrityTokenRequest.builder().setNonce(n)
            // Only for an app that is NOT installed from Google Play (see the comment below).
            if (CLOUD_PROJECT_NUMBER > 0L) builder.setCloudProjectNumber(CLOUD_PROJECT_NUMBER)
            m.requestIntegrityToken(builder.build())
                .addOnSuccessListener { response ->
                    busy = false
                    send(response.token(), "")
                }
                .addOnFailureListener { error ->
                    busy = false
                    // Only the kind of error goes to the page, never details.
                    send("", error.javaClass.simpleName)
                }
        } catch (e: Exception) {
            busy = false
            send("", "unavailable")
        }
    }

    fun release() {
        released = true
    }

    private fun send(token: String, error: String) {
        activity.runOnUiThread {
            // Never touch a WebView that is closing or thrown away, and never
            // hand a token to a page that isn't the game.
            if (released || activity.isFinishing || activity.isDestroyed || !isTrusted()) return@runOnUiThread
            try {
                webView.evaluateJavascript(
                    "window.StarDefenderIntegrity && window.StarDefenderIntegrity.onToken(${JSONObject.quote(token)}, ${JSONObject.quote(error)})",
                    null
                )
            } catch (e: Exception) {
                // The WebView is gone; the game asks again later.
            }
        }
    }

    companion object {
        // Google's rule for classic requests: URL-safe base64, 16 to 500 characters.
        private val NONCE = Regex("^[A-Za-z0-9_-]{16,500}$")

        // Leave 0 for an app installed from Google Play (Play links the Cloud
        // project for you). Set it only for copies distributed elsewhere.
        const val CLOUD_PROJECT_NUMBER = 0L
    }
}
