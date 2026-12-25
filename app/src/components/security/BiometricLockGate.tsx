import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, AppStateStatus, Platform, Text, View } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { Lock } from "lucide-react-native";
import { Ctx, GhostButton, Glass, PrimaryButton } from "../glass/primitives";
import { TYPOGRAPHY } from "../../theme/glass";

/**
 * Wraps the authenticated application when biometric app lock is enabled on mobile.
 * Locks automatically when returning from background and gracefully falls back if hardware is unavailable.
 */
export function BiometricLockGate({
  ctx,
  enabled,
  onSignOut,
  children,
}: {
  ctx: Ctx;
  enabled: boolean;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const [locked, setLocked] = useState(Boolean(enabled && Platform.OS !== "web"));
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  const unlock = useCallback(async () => {
    if (Platform.OS === "web") {
      setLocked(false);
      return;
    }
    setChecking(true);
    setMessage("");
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!hasHardware || !enrolled) {
        // Never trap users if biometrics are not enrolled on the device
        setLocked(false);
        return;
      }
      const res = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock FinSight",
        cancelLabel: "Cancel",
        fallbackLabel: "Use device passcode",
      });
      if (res.success) {
        setLocked(false);
      } else {
        setMessage(res.error === "user_cancel" ? "Authentication cancelled. Tap below to unlock." : "Verification did not succeed. Try again.");
      }
    } catch {
      setMessage("Unable to reach device biometric sensor. Try again.");
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || Platform.OS === "web") {
      setLocked(false);
      return;
    }
    setLocked(true);
    void unlock();
  }, [enabled, unlock]);

  useEffect(() => {
    if (!enabled || Platform.OS === "web") return;
    const sub = AppState.addEventListener("change", (next) => {
      const prev = appStateRef.current;
      appStateRef.current = next;
      if ((prev === "background" || prev === "inactive") && next === "active") {
        setLocked(true);
        void unlock();
      }
    });
    return () => sub.remove();
  }, [enabled, unlock]);

  if (!locked) return <>{children}</>;

  return (
    <View style={{ flex: 1, backgroundColor: ctx.T.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
      <Glass ctx={ctx} style={{ width: "100%", maxWidth: 400 }}>
        <View style={{ alignItems: "center", gap: 12, paddingVertical: 8 }}>
          <View style={[ctx.s.rowIcon, { width: 56, height: 56, borderRadius: 28 }]}>
            <Lock size={24} color={ctx.T.onPrimaryContainer} />
          </View>
          <Text style={[TYPOGRAPHY.headlineMd, { color: ctx.T.onSurface }]}>FinSight is Locked</Text>
          <Text style={[ctx.s.meta, { textAlign: "center" }]}>
            Verify with biometrics or device passcode to view your financial ledger.
          </Text>
          {!!message && <Text style={[ctx.s.meta, { color: ctx.T.error, textAlign: "center" }]}>{message}</Text>}
          <View style={{ width: "100%", marginTop: 6, gap: 10 }}>
            <PrimaryButton ctx={ctx} label="Unlock FinSight" loading={checking} onPress={() => void unlock()} />
            <GhostButton ctx={ctx} label="Sign out instead" onPress={onSignOut} />
          </View>
        </View>
      </Glass>
    </View>
  );
}
