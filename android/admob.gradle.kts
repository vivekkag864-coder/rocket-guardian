// Google AdMob: the parts to merge into app/build.gradle.kts (see ADMOB_SETUP.md).
//
// Debug builds ALWAYS use Google's official test ids, so you can never click a
// real ad by accident while testing (that can get an AdMob account banned).
// Release builds use your own ids from admob.properties (next to
// settings.gradle.kts). Ad ids are not secrets, but keeping them in one file
// makes it hard to ship the wrong ones:
//
//   appId=ca-app-pub-1234567890123456~1234567890
//   bannerId=ca-app-pub-1234567890123456/1111111111
//   interstitialId=ca-app-pub-1234567890123456/2222222222
//   rewardedId=ca-app-pub-1234567890123456/3333333333
//
// If admob.properties is missing, a release build still starts (with the test
// app id) but AdsBridge shows NO ads, rather than test ads in production.
import java.util.Properties

// Google's demo ids: https://developers.google.com/admob/android/test-ads
val testAppId = "ca-app-pub-3940256099942544~3347511713"
val testBannerId = "ca-app-pub-3940256099942544/9214589741"
val testInterstitialId = "ca-app-pub-3940256099942544/1033173712"
val testRewardedId = "ca-app-pub-3940256099942544/5224354917"

val admobProps = Properties().apply {
    val f = rootProject.file("admob.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun admob(key: String): String = admobProps.getProperty(key, "").trim()

android {
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["admobAppId"] = testAppId
            buildConfigField("String", "ADMOB_BANNER_ID", "\"$testBannerId\"")
            buildConfigField("String", "ADMOB_INTERSTITIAL_ID", "\"$testInterstitialId\"")
            buildConfigField("String", "ADMOB_REWARDED_ID", "\"$testRewardedId\"")
        }
        getByName("release") {
            manifestPlaceholders["admobAppId"] = admob("appId").ifEmpty { testAppId }
            buildConfigField("String", "ADMOB_BANNER_ID", "\"${admob("bannerId")}\"")
            buildConfigField("String", "ADMOB_INTERSTITIAL_ID", "\"${admob("interstitialId")}\"")
            buildConfigField("String", "ADMOB_REWARDED_ID", "\"${admob("rewardedId")}\"")
        }
    }
    buildFeatures {
        buildConfig = true // AdsBridge reads the ids from BuildConfig
    }
}

dependencies {
    // Google Mobile Ads SDK. 25.4.0 works from Android 6 (minSdk 23); if your
    // minSdk is 24 or higher you can use 25.5.0, the newest when this was written.
    implementation("com.google.android.gms:play-services-ads:25.4.0")
    // Google's consent form (User Messaging Platform), needed for players in the
    // EEA, the UK and Switzerland, and for US state privacy laws.
    implementation("com.google.android.ump:user-messaging-platform:4.0.0")
}
