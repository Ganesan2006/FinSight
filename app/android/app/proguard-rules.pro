# Add project specific ProGuard rules here.
# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Keep custom FinSight native modules (SmsReaderModule, SmsReaderPackage)
-keep class com.anonymous.financecopilot.** { *; }
-keepclassmembers class com.anonymous.financecopilot.** {
    @com.facebook.react.bridge.ReactMethod <methods>;
}

# Keep Biometric, WorkManager, OkHttp/Okio classes used in release builds
-keep class androidx.biometric.** { *; }
-keep class androidx.work.** { *; }
-dontwarn okhttp3.**
-dontwarn okio.**
