# R8 rules for the Star Defender (Rocket Guardian) Android app.
#
# Copy this file over app/proguard-rules.pro in your Android Studio project.
# It is deliberately small: every "keep" rule stops R8 from optimizing,
# shrinking or obfuscating the code it covers, and Google Play's DEX code
# optimization check wants at least 25% of the code covered by each of the three.
#
# Do NOT add any of these, they switch R8 off for large parts of the app:
#   -dontoptimize   -dontshrink   -dontobfuscate   -keep class ** { *; }
#   or package-wide rules such as  -keep class com.yourpackage.** { *; }

# The game (JavaScript) calls BillingBridge's methods by their names through
# window.AndroidBilling, so R8 must keep every @JavascriptInterface method and
# the annotation itself (Android only lets JavaScript call annotated methods).
# The default proguard-android-optimize.txt already has a rule like this; it is
# repeated here so the Star Pass purchase can never be broken by a build.
-keepattributes RuntimeVisibleAnnotations
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep line numbers so crash reports in Play Console point at the right line.
# (Play turns the short R8 names back into real ones with the mapping file
# that Android Studio puts inside your .aab automatically.)
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Google Play Billing, AndroidX and Kotlin ship their own rules inside their
# libraries, so nothing else is needed here.

# Release builds drop verbose, debug and info logging, so nothing about
# purchases or the game account ends up in the phone's log.
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
}

# Credential Manager (Google Sign-In): its Play services provider is loaded by
# name, so R8 must keep it (Google's documented rule).
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** {
  *;
}
