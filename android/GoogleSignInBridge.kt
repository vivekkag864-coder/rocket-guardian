package com.example.stardefender // Change this to your app's package name (the same one as in MainActivity.kt).

import android.app.Activity
import android.os.CancellationSignal
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialInterruptedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * "Continue with Google" for Rocket Guardian (Star Defender), with Android's
 * Credential Manager (the official replacement for the old Google Sign-In SDK).
 *
 * How it works (SECURITY.md, "Google Sign-In"):
 *  1. The game asks its server for a one-time nonce (auth:nonce). The reply
 *     also carries the server's OAuth web client id (public, not a secret).
 *  2. The game calls window.AndroidGoogle.signIn(nonce, clientId).
 *  3. Android shows Google's own account chooser. The player picks an account
 *     (or cancels). No password ever passes through the app, and nothing more
 *     than basic sign-in (openid, email, profile) is asked for.
 *  4. Google gives the app an ID token for that nonce. It goes to the game
 *     (window.StarDefenderGoogle.onResult), which sends it to the server; the
 *     server checks Google's signature, the client id, the expiry and the
 *     nonce itself. Nothing on the phone decides who the player is.
 *
 * window.AndroidGoogle.signOut() clears Android's remembered choice, so the
 * next sign-in shows the account chooser again (logout, switching accounts).
 *
 * Setup:
 *  - app/build.gradle.kts:
 *      implementation("androidx.credentials:credentials:1.3.0")
 *      implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
 *      implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
 *    (the newest versions when this was written; newer ones are fine.)
 *  - Google Cloud Console, the same project as Play Console: OAuth consent
 *    screen, then two OAuth client ids: "Android" (your package name and the
 *    SHA-1 of the Play app signing key, and of your upload/debug key for
 *    testing) and "Web application". The WEB client id goes on the server as
 *    GOOGLE_CLIENT_IDS. The app needs no client id or secret in its code.
 *  - MainActivity.kt adds this bridge as "AndroidGoogle" (already done).
 *
 * Results sent to the game: { ok: true, idToken } or { ok: false, error } with
 * error one of: cancelled, no_account, interrupted, network, unavailable, error.
 * Tokens are never logged.
 *
 * Crash safety: nothing here can close the app. Every call into Google and
 * into the WebView is guarded, and after release() the bridge goes quiet.
 */
class GoogleSignInBridge(
    private val activity: Activity,
    private val webView: WebView,
    // True while the WebView shows the game's own page (MainActivity tracks it).
    private val isTrusted: () -> Boolean = { true }
) {

    @Volatile
    private var released = false

    @Volatile
    private var busy = false

    private val executor = Executors.newSingleThreadExecutor()
    private var cancel: CancellationSignal? = null

    private val manager: CredentialManager? = try {
        CredentialManager.create(activity)
    } catch (e: Exception) {
        null // no Credential Manager on this phone: the player plays as a guest
    }

    @JavascriptInterface
    fun available(): Boolean = manager != null && !released

    @JavascriptInterface
    fun signIn(nonce: String?, clientId: String?) {
        val n = nonce.orEmpty()
        val id = clientId.orEmpty()
        if (released || busy || !isTrusted()) return
        if (!NONCE.matches(n) || !CLIENT_ID.matches(id)) return send(null, "error")
        val m = manager ?: return send(null, "unavailable")
        busy = true
        activity.runOnUiThread {
            try {
                // The "Sign in with Google" button flow: always shows Google's
                // account chooser, so the player can pick or switch accounts.
                val option = GetSignInWithGoogleOption.Builder(id).setNonce(n).build()
                val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                val signal = CancellationSignal()
                cancel = signal
                m.getCredentialAsync(activity, request, signal, executor, object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                    override fun onResult(result: GetCredentialResponse) {
                        busy = false
                        val credential = result.credential
                        if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                            try {
                                send(GoogleIdTokenCredential.createFrom(credential.data).idToken, "")
                            } catch (e: GoogleIdTokenParsingException) {
                                send(null, "error")
                            }
                        } else send(null, "error")
                    }

                    override fun onError(e: GetCredentialException) {
                        busy = false
                        send(null, kindOf(e))
                    }
                })
            } catch (e: Exception) {
                busy = false
                send(null, "unavailable")
            }
        }
    }

    @JavascriptInterface
    fun signOut() {
        if (released) return
        val m = manager ?: return
        activity.runOnUiThread {
            try {
                m.clearCredentialStateAsync(ClearCredentialStateRequest(), CancellationSignal(), executor, object : CredentialManagerCallback<Void?, ClearCredentialException> {
                    override fun onResult(result: Void?) {}
                    override fun onError(e: ClearCredentialException) {}
                })
            } catch (e: Exception) {
                // nothing remembered, nothing to clear
            }
        }
    }

    fun release() {
        released = true
        try {
            cancel?.cancel()
        } catch (e: Exception) {
            // already finished
        }
        executor.shutdown()
    }

    private fun kindOf(e: GetCredentialException): String = when (e) {
        is GetCredentialCancellationException -> "cancelled"
        is NoCredentialException -> "no_account"
        is GetCredentialInterruptedException -> "interrupted"
        else -> if (e.type.contains("NETWORK", ignoreCase = true) || (e.message ?: "").contains("network", ignoreCase = true)) "network" else "error"
    }

    private fun send(idToken: String?, error: String) {
        activity.runOnUiThread {
            // Never touch a WebView that is closing or thrown away, and never
            // hand a token to a page that isn't the game.
            if (released || activity.isFinishing || activity.isDestroyed || !isTrusted()) return@runOnUiThread
            val out = JSONObject()
            if (idToken != null && error.isEmpty()) {
                out.put("ok", true)
                out.put("idToken", idToken)
            } else {
                out.put("ok", false)
                out.put("error", error.ifEmpty { "error" })
            }
            try {
                webView.evaluateJavascript("window.StarDefenderGoogle && window.StarDefenderGoogle.onResult(${JSONObject.quote(out.toString())})", null)
            } catch (e: Exception) {
                // The WebView is gone; the player can tap the button again.
            }
        }
    }

    companion object {
        // the server's one-time nonce (URL-safe base64)
        private val NONCE = Regex("^[A-Za-z0-9_-]{16,128}$")
        // an OAuth web client id: <number>-<id>.apps.googleusercontent.com
        private val CLIENT_ID = Regex("^[0-9]{6,20}-[a-z0-9]{8,64}\\.apps\\.googleusercontent\\.com$")
    }
}
