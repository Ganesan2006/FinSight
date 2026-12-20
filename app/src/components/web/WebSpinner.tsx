import React from "react";
import { ActivityIndicator, Platform } from "react-native";

export function WebSpinner({ label = "Loading", color = "#148251" }: { label?: string; color?: string }) {
  if (Platform.OS === "web") {
    const ProgressTag = "progress" as any;
    return <ProgressTag aria-label={label} className="fs-spinner" />;
  }
  return <ActivityIndicator size="small" color={color} accessibilityLabel={label} />;
}
