# Add project specific ProGuard rules here.
# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Keep custom FinSight native modules (SmsReaderModule, SmsReaderPackage)
-keep class com.anonymous.financecopilot.** { *; }
-keepclassmembers class com.anonymous.financecopilot.** {
    @com.facebook.react.bridge.ReactMethod <methods>;
}
