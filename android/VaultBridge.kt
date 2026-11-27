package com.codex.rocketguardian

import android.security.keystore.KeyGenParameterSpec
import android.util.Base64
import android.security.keystore.KeyProperties
import android.webkit.JavascriptInterface
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * SAVE VAULT: seals the game's saved coins, diamonds, keys and owned items.
 *
 * The game calls window.AndroidVault.sign(digest) with a SHA-512 digest (hex)
 * of those values and stores the answer next to the save. The answer is an
 * HMAC-SHA256 made with a key created inside the phone's Android Keystore:
 * the key never leaves the secure hardware, so nobody can read it out of the
 * app's files, even on a rooted phone. A hand-edited save then can't get a
 * matching seal, and the game puts the sealed values back on the next start.
 *
 * TOKEN BOX: seal(text) / open(box) encrypt the game's sign-in tokens
 * (device session refresh and access tokens, a guest's recovery secret) with
 * AES-256-GCM, using a second keystore key, so they are never stored in plain
 * text on the phone.
 *
 * Only the game's own page may call it (MainActivity passes isTrusted).
 * Crash safety: every keystore call is guarded; on any failure the answer is
 * "" and the game falls back to its own seal. R8 keeps the method
 * (@JavascriptInterface rule in proguard-rules.pro).
 */
class VaultBridge(private val isTrusted: () -> Boolean = { true }) {

    @Volatile
    private var key: SecretKey? = null

    @Synchronized
    private fun key(): SecretKey? {
        key?.let { return it }
        return try {
            val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
            val found = store.getKey(ALIAS, null) as? SecretKey
            val made = found ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, KEYSTORE).run {
                init(
                    KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
                        .build()
                )
                generateKey()
            }
            key = made
            made
        } catch (e: Exception) {
            null
        }
    }

    @Volatile
    private var boxKey: SecretKey? = null

    @Synchronized
    private fun boxKey(): SecretKey? {
        boxKey?.let { return it }
        return try {
            val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
            val found = store.getKey(BOX_ALIAS, null) as? SecretKey
            val made = found ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
                init(
                    KeyGenParameterSpec.Builder(BOX_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .build()
                )
                generateKey()
            }
            boxKey = made
            made
        } catch (e: Exception) {
            null
        }
    }

    // -> base64(iv + ciphertext + tag), or "" on any failure
    @JavascriptInterface
    fun seal(text: String?): String {
        val t = text.orEmpty()
        if (!isTrusted() || t.isEmpty() || t.length > 4096) return ""
        val k = boxKey() ?: return ""
        return try {
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.ENCRYPT_MODE, k)
            val iv = c.iv
            val body = c.doFinal(t.toByteArray(Charsets.UTF_8))
            Base64.encodeToString(iv + body, Base64.NO_WRAP)
        } catch (e: Exception) {
            ""
        }
    }

    // -> the text, or "" if the box was changed, made on another phone or can't be opened
    @JavascriptInterface
    fun open(box: String?): String {
        val b = box.orEmpty()
        if (!isTrusted() || b.isEmpty() || b.length > 8192) return ""
        val k = boxKey() ?: return ""
        return try {
            val raw = Base64.decode(b, Base64.NO_WRAP)
            if (raw.size < 12 + 16) return ""
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, raw, 0, 12))
            String(c.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8)
        } catch (e: Exception) {
            ""
        }
    }

    @JavascriptInterface
    fun sign(digest: String?): String {
        val d = digest.orEmpty()
        if (!isTrusted() || !DIGEST.matches(d)) return ""
        val k = key() ?: return ""
        return try {
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(k)
            val out = mac.doFinal(d.toByteArray(Charsets.US_ASCII))
            val sb = StringBuilder(out.size * 2)
            for (b in out) {
                val v = b.toInt() and 0xff
                sb.append(HEX[v ushr 4]).append(HEX[v and 0x0f])
            }
            sb.toString()
        } catch (e: Exception) {
            ""
        }
    }

    companion object {
        private const val KEYSTORE = "AndroidKeyStore"
        private const val ALIAS = "rg_save_vault_v1"
        private const val BOX_ALIAS = "rg_token_box_v1"
        private val DIGEST = Regex("^[0-9a-f]{128}$")
        private val HEX = "0123456789abcdef".toCharArray()
    }
}
