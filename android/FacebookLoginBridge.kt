package com.codex.rocketguardian

import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.ComponentActivity
import com.facebook.AccessToken
import com.facebook.CallbackManager
import com.facebook.FacebookCallback
import com.facebook.FacebookException
import com.facebook.login.LoginManager
import com.facebook.login.LoginResult
import org.json.JSONObject

/**
 * "Continue with Facebook" for Rocket Guardian, with Meta's official
 * Facebook Login SDK (com.facebook.android:facebook-login).
 *
 * How it works (FACEBOOK_LOGIN_SETUP.md):
 *  1. The game calls window.AndroidFacebook.signIn(fresh).
 *  2. If this phone already has a valid Facebook session for the game and
 *     fresh is false, that session is used (no screen at all). Otherwise
 *     Facebook's own login screen opens (the Facebook app if installed, or a
 *     secure browser tab). Only "public_profile" is asked for.
 *  3. Facebook gives the app a user access token. It goes to the game
 *     (window.StarDefenderFacebook.onResult), which sends it to the game
 *     server; the server asks Meta whether the token is valid and was issued
 *     to THIS app, and for which user. Nothing on the phone decides who the
 *     player is. No Facebook password ever passes through the app.
 *
 * window.AndroidFacebook.signOut() ends the app's Facebook session (logout,
 * switching accounts). signIn(true) always shows Facebook's login screen,
 * which is how a player switches Facebook accounts or renews an expired or
 * revoked session.
 *
 * The bridge stays switched off (available() is false) until facebook.properties
 * holds your App ID and Client Token (BuildConfig.FACEBOOK_ENABLED).
 *
 * Results: { ok: true, accessToken } or { ok: false, error } with error one of
 * cancelled, network, unavailable, error. Tokens are never logged.
 * Crash safety: every call into the SDK and the WebView is guarded.
 */
class FacebookLoginBridge(
    private val activity: ComponentActivity,
    private val webView: WebView,
    // True while the WebView shows the game's own page (MainActivity tracks it).
    private val isTrusted: () -> Boolean = { true }
) {

    @Volatile
    private var released = false

    @Volatile
    private var busy = false

    private val callbacks: CallbackManager? = if (!BuildConfig.FACEBOOK_ENABLED) null else try {
        CallbackManager.Factory.create()
    } catch (e: Throwable) {
        null
    }

    init {
        val cb = callbacks
        if (cb != null) {
            try {
                LoginManager.getInstance().registerCallback(cb, object : FacebookCallback<LoginResult> {
                    override fun onSuccess(result: LoginResult) {
                        busy = false
                        send(result.accessToken.token, "")
                    }

                    override fun onCancel() {
                        busy = false
                        send(null, "cancelled")
                    }

                    override fun onError(error: FacebookException) {
                        busy = false
                        send(null, kindOf(error))
                    }
                })
            } catch (e: Throwable) {
                // the SDK could not start: available() still reports it
            }
        }
    }

    @JavascriptInterface
    fun available(): Boolean = callbacks != null && !released

    @JavascriptInterface
    fun signIn(fresh: Boolean) {
        if (released || busy || !isTrusted()) return
        val cb = callbacks ?: return send(null, "unavailable")
        busy = true
        activity.runOnUiThread {
            try {
                val current = AccessToken.getCurrentAccessToken()
                if (!fresh && current != null && !current.isExpired && !current.isDataAccessExpired) {
                    busy = false
                    send(current.token, "")
                    return@runOnUiThread
                }
                if (fresh || current != null) LoginManager.getInstance().logOut()
                // AndroidX activity: the SDK uses the activity's result registry,
                // so MainActivity needs no onActivityResult override.
                LoginManager.getInstance().logIn(activity, cb, listOf("public_profile"))
            } catch (e: Throwable) {
                busy = false
                send(null, "unavailable")
            }
        }
    }

    @JavascriptInterface
    fun signOut() {
        if (released || callbacks == null) return
        activity.runOnUiThread {
            try {
                LoginManager.getInstance().logOut()
            } catch (e: Throwable) {
                // no session to end
            }
        }
    }

    fun release() {
        released = true
        val cb = callbacks ?: return
        try {
            LoginManager.getInstance().unregisterCallback(cb)
        } catch (e: Throwable) {
            // already gone
        }
    }

    private fun kindOf(e: FacebookException): String {
        val m = (e.message ?: "").lowercase()
        return if (m.contains("connection") || m.contains("network") || m.contains("net::")) "network" else "error"
    }

    private fun send(token: String?, error: String) {
        activity.runOnUiThread {
            if (released || activity.isFinishing || activity.isDestroyed || !isTrusted()) return@runOnUiThread
            val out = JSONObject()
            if (token != null && error.isEmpty()) {
                out.put("ok", true)
                out.put("accessToken", token)
            } else {
                out.put("ok", false)
                out.put("error", error.ifEmpty { "error" })
            }
            try {
                webView.evaluateJavascript("window.StarDefenderFacebook && window.StarDefenderFacebook.onResult(${JSONObject.quote(out.toString())})", null)
            } catch (e: Exception) {
                // the WebView is gone; the player can tap the button again
            }
        }
    }
}
