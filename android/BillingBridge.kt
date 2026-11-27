package com.example.stardefender // Change this to your app's package name.

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.ConsumeParams
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import org.json.JSONArray
import org.json.JSONObject

/**
 * Connects the Star Defender web game to Google Play Billing for the Star Pass
 * subscription.
 *
 * The game (game.js) calls:
 *   window.AndroidBilling.init(productId)       when it starts
 *   window.AndroidBilling.subscribe(productId, accountTag)  when the player taps Subscribe
 *   window.AndroidBilling.manage(productId)     when the player taps Manage subscription
 *
 * and this class answers through:
 *   window.StarDefenderBilling.onReady({ price })   with Google Play's local price
 *   window.StarDefenderBilling.onPurchases([...])   with the active subscriptions
 *   window.StarDefenderBilling.onError("message")
 *
 * Diamond packs (one-time, consumable products) for the Royale wheel:
 *   window.AndroidBilling.initProducts("id1,id2")   the pack ids the game server sells
 *   window.AndroidBilling.buyProduct(id, accountTag)
 *   window.AndroidBilling.consume(token)            after the server has credited it
 * answered through:
 *   window.StarDefenderBilling.onProducts([{ id, price, title }])
 *   window.StarDefenderBilling.onProductPurchases([{ productId, state, token }])
 * As with the Star Pass, the server checks every diamond purchase with Google;
 * this bridge only carries the purchase tokens.
 *
 * Written for Play Billing Library 8.x (com.android.billingclient:billing-ktx:8.3.0).
 * Google Play requires version 8 or newer for new apps and updates.
 *
 * Security: this bridge never decides that the Star Pass is active. It only
 * passes Google's purchase tokens to the game, which sends them to the game
 * server; the server checks each token with the Google Play Developer API and
 * returns a signed entitlement (see SECURITY.md). The bridge only answers the
 * game's own page (isTrusted), never another page loaded in the WebView, and
 * it never logs purchase tokens.
 *
 * Crash safety: nothing here can close the app. Every call into Google Play,
 * into another app or into the WebView is guarded, and once release() has run
 * (the screen is closing, or the WebView was thrown away) the bridge goes quiet.
 * R8 keeps the @JavascriptInterface methods (see proguard-rules.pro).
 */
class BillingBridge(
    private val activity: Activity,
    private val webView: WebView,
    // True while the WebView shows the game's own page (MainActivity tracks it).
    private val isTrusted: () -> Boolean = { true }
) : PurchasesUpdatedListener {

    private var productId = "star_pass_monthly"
    private var productDetails: ProductDetails? = null

    // Diamond packs (INAPP products) the game asked for, and Google's details.
    @Volatile
    private var inappIds: List<String> = emptyList()
    private val inappDetails = mutableMapOf<String, ProductDetails>()

    @Volatile
    private var released = false

    private val client: BillingClient = BillingClient.newBuilder(activity)
        .setListener(this)
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
        // Billing 8: the library reconnects to Google Play by itself after a disconnect.
        .enableAutoServiceReconnection()
        .build()

    // The tag Google Play stores with the purchase (obfuscatedAccountId): a hash
    // of the player's game account id, made by the game. The server uses it to
    // tell which account a purchase belongs to.
    @Volatile
    private var accountTag: String? = null

    @JavascriptInterface
    fun init(id: String) {
        if (!isTrusted()) return
        productId = id
        activity.runOnUiThread { connect { loadProduct(null); refreshPurchases() } }
    }

    @JavascriptInterface
    fun subscribe(id: String) = subscribe(id, "")

    @JavascriptInterface
    fun subscribe(id: String, tag: String) {
        if (!isTrusted()) return
        productId = id
        accountTag = tag.takeIf { it.matches(Regex("^[0-9a-f]{64}$")) }
        activity.runOnUiThread {
            connect {
                val details = productDetails
                if (details != null) launch(details) else loadProduct { launch(it) }
            }
        }
    }

    @JavascriptInterface
    fun manage(id: String) {
        if (!isTrusted()) return
        // The page's value is never pasted into the address: it is encoded.
        val uri = Uri.parse("https://play.google.com/store/account/subscriptions").buildUpon()
            .appendQueryParameter("sku", id)
            .appendQueryParameter("package", activity.packageName)
            .build()
        activity.runOnUiThread {
            // A phone with no Play Store or browser cannot open the link; tell the game instead of crashing.
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
            } catch (e: ActivityNotFoundException) {
                sendError("Could not open Google Play.")
            }
        }
    }

    @JavascriptInterface
    fun initProducts(idsCsv: String) {
        if (!isTrusted()) return
        // Play product ids: lowercase letters, digits, underscores and periods.
        val ids = idsCsv.split(",").map { it.trim() }.filter { it.matches(Regex("^[a-z0-9][a-z0-9_.]{0,99}$")) }.distinct().take(20)
        inappIds = ids
        if (ids.isEmpty()) return
        activity.runOnUiThread { connect { loadInapp(null); refreshInappPurchases() } }
    }

    @JavascriptInterface
    fun buyProduct(id: String, tag: String) {
        if (!isTrusted() || id !in inappIds) return
        accountTag = tag.takeIf { it.matches(Regex("^[0-9a-f]{64}$")) }
        activity.runOnUiThread {
            connect {
                val details = inappDetails[id]
                if (details != null) launchInapp(details) else loadInapp { found -> found[id]?.let { launchInapp(it) } ?: sendError("This diamond pack is not available in the store yet.") }
            }
        }
    }

    // Called by the game only after the server has credited the diamonds, so a
    // purchase is never used up before it counted.
    @JavascriptInterface
    fun consume(token: String) {
        if (!isTrusted() || token.length !in 10..600) return
        activity.runOnUiThread {
            connect {
                try {
                    client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build()) { _, _ -> }
                } catch (e: Exception) {
                    // Already consumed (the server does it too).
                }
            }
        }
    }

    /** Call this from Activity.onResume so renewals and cancellations show up in the game. */
    fun onResume() {
        if (client.isReady) {
            refreshPurchases()
            refreshInappPurchases()
        }
    }

    /** Call this from Activity.onDestroy (and before throwing the WebView away). Safe to call twice. */
    fun release() {
        if (released) return
        released = true
        try {
            client.endConnection()
        } catch (e: Exception) {
            // Already disconnected.
        }
    }

    private fun connect(onReady: () -> Unit) {
        if (released) return
        if (client.isReady) {
            onReady()
            return
        }
        try {
            client.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(result: BillingResult) {
                    if (released) return
                    if (result.responseCode == BillingClient.BillingResponseCode.OK) onReady()
                    else sendError("Google Play Billing is not available right now.")
                }

                override fun onBillingServiceDisconnected() {
                    // The next call to connect() opens a fresh connection.
                }
            })
        } catch (e: Exception) {
            sendError("Google Play Billing is not available right now.")
        }
    }

    private fun loadProduct(then: ((ProductDetails) -> Unit)?) {
        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(
                listOf(
                    QueryProductDetailsParams.Product.newBuilder()
                        .setProductId(productId)
                        .setProductType(BillingClient.ProductType.SUBS)
                        .build()
                )
            )
            .build()
        // Billing 8: the answer is a QueryProductDetailsResult. Products Google
        // couldn't return come back in unfetchedProductList instead of vanishing.
        client.queryProductDetailsAsync(params) { result, productResult ->
            if (released) return@queryProductDetailsAsync
            val details = productResult.productDetailsList.firstOrNull { it.productId == productId }
            if (result.responseCode != BillingClient.BillingResponseCode.OK || details == null) {
                sendError("Star Pass is not available in the store yet.")
                return@queryProductDetailsAsync
            }
            productDetails = details
            val price = details.subscriptionOfferDetails?.firstOrNull()
                ?.pricingPhases?.pricingPhaseList?.lastOrNull()?.formattedPrice.orEmpty()
            send("onReady", JSONObject().put("price", if (price.isEmpty()) "" else "$price / month").toString())
            then?.invoke(details)
        }
    }

    private fun launch(details: ProductDetails) {
        val offerToken = details.subscriptionOfferDetails?.firstOrNull()?.offerToken
        if (offerToken == null) {
            sendError("Star Pass has no active plan in Play Console.")
            return
        }
        val builder = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(
                listOf(
                    BillingFlowParams.ProductDetailsParams.newBuilder()
                        .setProductDetails(details)
                        .setOfferToken(offerToken)
                        .build()
                )
            )
        accountTag?.let { builder.setObfuscatedAccountId(it) }
        val flow = builder.build()
        activity.runOnUiThread {
            if (released || activity.isFinishing) return@runOnUiThread
            val result = try {
                client.launchBillingFlow(activity, flow)
            } catch (e: Exception) {
                null
            }
            if (result == null || result.responseCode != BillingClient.BillingResponseCode.OK) sendError("Could not open Google Play.")
        }
    }

    private fun loadInapp(then: ((Map<String, ProductDetails>) -> Unit)?) {
        val ids = inappIds
        if (ids.isEmpty()) return
        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(ids.map {
                QueryProductDetailsParams.Product.newBuilder().setProductId(it).setProductType(BillingClient.ProductType.INAPP).build()
            })
            .build()
        client.queryProductDetailsAsync(params) { result, productResult ->
            if (released) return@queryProductDetailsAsync
            if (result.responseCode != BillingClient.BillingResponseCode.OK) {
                sendError("Diamond packs are not available right now.")
                return@queryProductDetailsAsync
            }
            val list = JSONArray()
            for (d in productResult.productDetailsList) {
                inappDetails[d.productId] = d
                val price = d.oneTimePurchaseOfferDetails?.formattedPrice.orEmpty()
                list.put(JSONObject().put("id", d.productId).put("price", price).put("title", d.name))
            }
            send("onProducts", list.toString())
            then?.invoke(inappDetails.toMap())
        }
    }

    private fun launchInapp(details: ProductDetails) {
        val builder = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(listOf(BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(details).build()))
        accountTag?.let { builder.setObfuscatedAccountId(it) }
        val flow = builder.build()
        activity.runOnUiThread {
            if (released || activity.isFinishing) return@runOnUiThread
            val result = try {
                client.launchBillingFlow(activity, flow)
            } catch (e: Exception) {
                null
            }
            if (result == null || result.responseCode != BillingClient.BillingResponseCode.OK) sendError("Could not open Google Play.")
        }
    }

    // Diamond purchases not yet consumed (bought while offline, or the app
    // closed before the server answered): the game sends them to the server.
    private fun refreshInappPurchases() {
        if (released || inappIds.isEmpty()) return
        val params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build()
        client.queryPurchasesAsync(params) { result, purchases ->
            if (released || result.responseCode != BillingClient.BillingResponseCode.OK) return@queryPurchasesAsync
            sendInapp(purchases)
        }
    }

    private fun sendInapp(purchases: List<Purchase>) {
        val list = JSONArray()
        for (purchase in purchases) {
            val state = when (purchase.purchaseState) {
                Purchase.PurchaseState.PURCHASED -> "purchased"
                Purchase.PurchaseState.PENDING -> "pending"
                else -> "unknown"
            }
            for (id in purchase.products) if (id in inappIds) list.put(JSONObject().put("productId", id).put("state", state).put("token", purchase.purchaseToken))
        }
        if (list.length() > 0) send("onProductPurchases", list.toString())
    }

    override fun onPurchasesUpdated(result: BillingResult, purchases: MutableList<Purchase>?) {
        if (released) return
        when (result.responseCode) {
            BillingClient.BillingResponseCode.OK -> {
                val diamonds = purchases?.filter { p -> p.products.any { it in inappIds } }.orEmpty()
                // Diamond packs are consumed (after the server credits them), not acknowledged here.
                purchases?.filter { it !in diamonds }?.forEach { acknowledge(it) }
                if (diamonds.isNotEmpty()) sendInapp(diamonds)
                refreshPurchases()
            }
            BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> {
                refreshPurchases()
                refreshInappPurchases()
            }
            BillingClient.BillingResponseCode.USER_CANCELED -> sendError("Purchase cancelled.")
            else -> sendError("The purchase did not go through.")
        }
    }

    // Google refunds subscriptions that are not acknowledged within 3 days.
    // The game server acknowledges too, after it has checked the purchase;
    // doing it here as well only keeps a purchase from being refunded while the
    // server is unreachable. It never turns anything on by itself.
    private fun acknowledge(purchase: Purchase) {
        if (purchase.purchaseState == Purchase.PurchaseState.PURCHASED && !purchase.isAcknowledged) {
            val params = AcknowledgePurchaseParams.newBuilder().setPurchaseToken(purchase.purchaseToken).build()
            client.acknowledgePurchase(params) { }
        }
    }

    // Play only returns subscriptions that are currently active, so an empty
    // list means the pass has ended and the game switches the perks off.
    private fun refreshPurchases() {
        if (released) return
        val params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build()
        client.queryPurchasesAsync(params) { result, purchases ->
            if (released || result.responseCode != BillingClient.BillingResponseCode.OK) return@queryPurchasesAsync
            val list = JSONArray()
            for (purchase in purchases) {
                if (!purchase.isSuspended) acknowledge(purchase)
                val state = when {
                    // Billing 8.1+: paused, or the renewal payment failed. Still the
                    // player's, but not active: no perks until it is fixed in Google Play.
                    purchase.isSuspended -> "suspended"
                    purchase.purchaseState == Purchase.PurchaseState.PURCHASED -> "purchased"
                    purchase.purchaseState == Purchase.PurchaseState.PENDING -> "pending"
                    else -> "unknown"
                }
                for (id in purchase.products) {
                    list.put(JSONObject().put("productId", id).put("state", state).put("token", purchase.purchaseToken))
                }
            }
            send("onPurchases", list.toString())
        }
    }

    private fun sendError(message: String) = send("onError", JSONObject.quote(message))

    private fun send(method: String, argument: String) {
        activity.runOnUiThread {
            // Never touch a WebView that is closing or already thrown away, and
            // never hand purchase data to a page that isn't the game.
            if (released || activity.isFinishing || activity.isDestroyed || !isTrusted()) return@runOnUiThread
            try {
                webView.evaluateJavascript("window.StarDefenderBilling && window.StarDefenderBilling.$method($argument)", null)
            } catch (e: Exception) {
                // The WebView is gone; the game asks again when it starts.
            }
        }
    }
}
