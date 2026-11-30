package com.example.stardefender // Change this to your app's package name (the same one as in BillingBridge.kt).

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.graphics.drawable.ColorDrawable
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * A crash-safe home for the Star Defender (Rocket Guardian) web game.
 *
 * If your app already has a MainActivity that works, you don't have to swap it
 * for this one: copy the three CRASH GUARD parts into yours (ANDROID_RELEASE.md
 * shows where). Keep anything extra your own activity does. The AdMob
 * banner slot and AdsBridge are part of this template (ADMOB_SETUP.md).
 *
 * IMPORTANT: GAME_URL must stay exactly the address your published app loads
 * today. The game keeps saved progress in that address's localStorage, so a
 * different address would start every player from zero.
 */
class MainActivity : ComponentActivity() {

    private var webView: WebView? = null
    private var billing: BillingBridge? = null
    private var integrity: IntegrityBridge? = null
    private var ads: AdsBridge? = null
    private var google: GoogleSignInBridge? = null
    private var voice: VoiceBridge? = null

    // PLAYLIST: the game's "Add songs" button (Settings > Music & Beat) opens
    // the phone's file picker. A WebView shows no picker unless the app does this.
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val pickFiles = registerForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        fileCallback?.onReceiveValue(uris?.toTypedArray() ?: arrayOf())
        fileCallback = null
    }

    // The page the WebView shows right now (set on the UI thread, read by the
    // billing bridge on its own thread). The bridge answers only the game.
    @Volatile
    private var currentUrl: String = ""

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // SCREEN: sideways from the first frame (the manifest says so too),
        // dark behind everything so there is no white flash before the game's
        // loading screen, and the whole screen with the status and navigation
        // bars hidden (a swipe from the edge shows them for a moment).
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window.setBackgroundDrawable(ColorDrawable(GAME_BG))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                else
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        hideSystemBars()

        // CRASH GUARD 1: this phone has no working WebView (missing, switched off
        // or in the middle of an update). Show a message instead of crashing.
        val view = try {
            WebView(this)
        } catch (e: Throwable) {
            showMessage("Rocket Guardian needs Android System WebView. Please update it from Google Play, then open the game again.")
            return
        }
        webView = view
        // ADS: the game on top, the AdMob banner slot under it. The slot is
        // hidden (GONE) except on menu screens, so a banner never covers the game.
        val root = LinearLayout(this)
        root.orientation = LinearLayout.VERTICAL
        root.setBackgroundColor(GAME_BG)
        view.setBackgroundColor(GAME_BG)
        // SCREEN: the camera notch / hole-punch. The dark area reaches into it,
        // but the game itself is kept beside it, so no button or score sits
        // under the camera (WebViews don't all report the notch to the page).
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            v.setPadding(cut.left, cut.top, cut.right, cut.bottom)
            insets
        }
        root.addView(view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        val bannerSlot = FrameLayout(this)
        bannerSlot.visibility = android.view.View.GONE
        root.addView(bannerSlot, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(root, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // SECURITY: inspecting the WebView with Chrome DevTools is for debug
        // builds only. In a release build nobody can open the console on the
        // game's page from a computer.
        WebView.setWebContentsDebuggingEnabled((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0)

        val s = view.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true                 // saved progress lives in localStorage
        s.mediaPlaybackRequiresUserGesture = false // music and sound effects
        // SECURITY: the game needs nothing else from the phone. Bundled files
        // under file:///android_asset still load with file access off.
        s.allowFileAccess = false
        s.allowContentAccess = false
        @Suppress("DEPRECATION")
        s.allowFileAccessFromFileURLs = false
        @Suppress("DEPRECATION")
        s.allowUniversalAccessFromFileURLs = false
        s.setGeolocationEnabled(false)
        s.setSupportMultipleWindows(false)
        s.javaScriptCanOpenWindowsAutomatically = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) s.safeBrowsingEnabled = true
        view.webViewClient = GameClient()
        // PLAYLIST: file picker for <input type="file"> (audio only)
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(webView: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    val type = params.acceptTypes.firstOrNull { it.isNotBlank() } ?: "audio/*"
                    pickFiles.launch(type)
                    true
                } catch (e: Throwable) {
                    fileCallback = null
                    false
                }
            }
        }

        val bridge = BillingBridge(this, view) { currentUrl.startsWith(GAME_HOME) }
        billing = bridge
        view.addJavascriptInterface(bridge, "AndroidBilling")  // must be added before the game loads
        // SECURITY: Play Integrity (blocks modified copies of the app when the
        // server sets INTEGRITY_MODE). Needs the play:integrity library; see IntegrityBridge.kt.
        val proof = IntegrityBridge(this, view) { currentUrl.startsWith(GAME_HOME) }
        integrity = proof
        view.addJavascriptInterface(proof, "AndroidIntegrity")
        // ADS: Google AdMob (banner, interstitial, rewarded). See AdsBridge.kt and ADMOB_SETUP.md.
        val adBridge = AdsBridge(this, view, bannerSlot) { currentUrl.startsWith(GAME_HOME) }
        ads = adBridge
        view.addJavascriptInterface(adBridge, "AndroidAds")
        // ACCOUNTS: "Continue with Google" (Credential Manager). The server checks
        // every Google ID token itself. See GoogleSignInBridge.kt.
        val signIn = GoogleSignInBridge(this, view) { currentUrl.startsWith(GAME_HOME) }
        google = signIn
        view.addJavascriptInterface(signIn, "AndroidGoogle")
        // CAPTAIN NOVA'S VOICE: the phone's text-to-speech for her radio lines. See VoiceBridge.kt.
        val novaVoice = VoiceBridge(this) { currentUrl.startsWith(GAME_HOME) }
        voice = novaVoice
        view.addJavascriptInterface(novaVoice, "AndroidVoice")
        view.loadUrl(GAME_URL)
    }

    // The bars come back after a dialog, the keyboard or switching apps:
    // hide them again whenever the game has the screen.
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    private fun hideSystemBars() {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
        webView?.resumeTimers()
        ads?.onResume()
        billing?.onResume()
    }

    override fun onPause() {
        webView?.onPause()
        webView?.pauseTimers()
        ads?.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        billing?.release()
        billing = null
        integrity?.release()
        integrity = null
        ads?.release()
        ads = null
        google?.release()
        google = null
        voice?.shutdown()
        voice = null
        webView?.let { throwAway(it) }
        webView = null
        super.onDestroy()
    }

    private inner class GameClient : WebViewClient() {

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            currentUrl = url.orEmpty()
            super.onPageStarted(view, url, favicon)
        }

        // SECURITY: never override onReceivedSslError to "proceed": a bad
        // certificate must stop the connection (the default does).

        // CRASH GUARD 2: links that are not part of the game (store pages,
        // websites) open outside it, and a phone that can't open them doesn't crash.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.toString().startsWith(GAME_HOME)) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, request.url))
            } catch (e: ActivityNotFoundException) {
                // Nothing on the phone can open it; stay in the game.
            }
            return true
        }

        // CRASH GUARD 3: the game's page crashed or Android closed it to free
        // memory. Without this, Android closes the whole app, and Play Console
        // counts that as a crash. Throw the dead WebView away and start a fresh
        // one; progress is saved in localStorage, so nothing is lost.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view == webView) {
                billing?.release()
                billing = null
                integrity?.release()
                integrity = null
                ads?.release()
                ads = null
                webView = null
            }
            throwAway(view)
            if (!isFinishing) recreate()
            return true
        }
    }

    private fun throwAway(view: WebView) {
        (view.parent as? ViewGroup)?.removeView(view)
        try {
            view.stopLoading()
            view.removeJavascriptInterface("AndroidBilling")
            view.removeJavascriptInterface("AndroidIntegrity")
            view.removeJavascriptInterface("AndroidAds")
            view.removeJavascriptInterface("AndroidGoogle")
            view.removeJavascriptInterface("AndroidVoice")
            view.destroy()
        } catch (e: Exception) {
            // Already gone.
        }
    }

    private fun showMessage(text: String) {
        val message = TextView(this)
        message.text = text
        message.textSize = 18f
        message.gravity = Gravity.CENTER
        message.setPadding(48, 48, 48, 48)
        setContentView(message)
    }

    companion object {
        // The address your app loads now. Game files bundled in the app live at
        // file:///android_asset/... ; a game you host online uses its https:// address.
        const val GAME_URL = "file:///android_asset/index.html"

        // Everything in the same folder as GAME_URL belongs to the game and stays inside the app.
        val GAME_HOME: String = GAME_URL.substringBeforeLast('/') + "/"

        // The game's dark background (#02050e), behind the WebView and in the notch.
        const val GAME_BG: Int = 0xFF02050E.toInt()
    }
}
