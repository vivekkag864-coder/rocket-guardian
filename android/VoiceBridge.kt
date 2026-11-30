package com.example.stardefender // Change this to your app's package name (the same one as in MainActivity.kt).

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import android.webkit.JavascriptInterface
import java.util.Locale

/**
 * CAPTAIN NOVA'S VOICE: Android's own text-to-speech, for the in-flight radio
 * lines (extras.js). A WebView has no speech of its own, so the game calls
 * window.AndroidVoice.speak(text). Works offline with the phone's built-in
 * voices; nothing is sent anywhere. If the phone has no voice installed the
 * game still shows the text.
 *
 * Add to MainActivity (next to the other bridges):
 *     private var voice: VoiceBridge? = null
 *     ...
 *     val novaVoice = VoiceBridge(this) { currentUrl.startsWith(GAME_HOME) }
 *     voice = novaVoice
 *     view.addJavascriptInterface(novaVoice, "AndroidVoice")
 * and in onDestroy():  voice?.shutdown()
 * and in throwAway():  view.removeJavascriptInterface("AndroidVoice")
 */
class VoiceBridge(context: Context, private val trusted: () -> Boolean) : TextToSpeech.OnInitListener {

    private var ready = false
    private val tts: TextToSpeech = TextToSpeech(context.applicationContext, this)

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) return
        // English, India first (the game's home), then any English voice
        val locales = listOf(Locale("en", "IN"), Locale.UK, Locale.US, Locale.ENGLISH)
        for (l in locales) {
            val r = tts.setLanguage(l)
            if (r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED) break
        }
        // prefer a female, offline voice for Captain Nova when the phone has one
        try {
            val lang = tts.voice?.locale?.language ?: "en"
            val pick = tts.voices
                ?.filter { it.locale.language == lang && !it.isNetworkConnectionRequired && !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }
                ?.sortedByDescending { v: Voice -> (if (v.name.contains("female", true)) 2 else 0) + v.quality / 100 }
                ?.firstOrNull()
            if (pick != null) tts.voice = pick
        } catch (e: Exception) {
            // keep the default voice
        }
        tts.setSpeechRate(1.08f)
        tts.setPitch(1.08f)
        ready = true
    }

    @JavascriptInterface
    fun speak(text: String?) {
        if (!ready || !trusted() || text.isNullOrBlank()) return
        tts.speak(text.take(220), TextToSpeech.QUEUE_FLUSH, null, "nova")
    }

    @JavascriptInterface
    fun stop() {
        if (ready) tts.stop()
    }

    fun shutdown() {
        try {
            tts.stop()
            tts.shutdown()
        } catch (e: Exception) {
            // already gone
        }
    }
}
