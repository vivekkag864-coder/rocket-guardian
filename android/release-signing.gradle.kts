// The release part of app/build.gradle.kts, with the signing key kept out of
// the code. Merge it into your android { } block.
//
// keystore.properties (next to settings.gradle.kts, NEVER committed; it is in
// .gitignore):
//   storeFile=C:/Users/you/keys/rocket-guardian-upload.jks
//   storePassword=...
//   keyAlias=upload
//   keyPassword=...
import java.util.Properties

val keyProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    signingConfigs {
        create("release") {
            if (keyProps.isNotEmpty()) {
                storeFile = file(keyProps.getProperty("storeFile"))
                storePassword = keyProps.getProperty("storePassword")
                keyAlias = keyProps.getProperty("keyAlias")
                keyPassword = keyProps.getProperty("keyPassword")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true        // R8: shrink, optimize, obfuscate
            isShrinkResources = true
            isDebuggable = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures {
        buildConfig = true
    }
}
// Never put API keys, passwords or the server's private key in buildConfigField,
// resValue, strings.xml, assets or online-config.js: anything in the APK can
// be read by anyone who downloads it.
