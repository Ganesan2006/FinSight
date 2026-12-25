import React, { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { ShieldCheck, TrendingUp, Wallet, X } from "lucide-react-native";
import { Chips, Ctx, Field, GhostButton, Glass, PrimaryButton } from "../glass/primitives";
import type { Engine } from "../../lib/engine";
import { requestNotificationPermission } from "../../lib/notifications";
import { EMERALD, TYPOGRAPHY } from "../../theme/glass";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

/**
 * First-time onboarding experience for new FinSight workspaces.
 * Explains core features, optional permissions, and lets users set initial preferences or skip cleanly.
 */
export function OnboardingFlow({
  ctx,
  e,
  visible,
  onDone,
}: {
  ctx: Ctx;
  e: Engine;
  visible: boolean;
  onDone: () => void;
}) {
  const [step, setStep] = useState(0);
  const [currency, setCurrency] = useState(e.currency || "INR");
  const [income, setIncome] = useState(e.monthlyIncome > 0 ? String(e.monthlyIncome) : "");
  const [accountName, setAccountName] = useState("Primary Bank");
  const [accountBalance, setAccountBalance] = useState("");
  const [hideBalances, setHideBalances] = useState(Boolean(e.privacyHideBalances));
  const [enableAlerts, setEnableAlerts] = useState(false);
  const [saving, setSaving] = useState(false);

  const finishOnboarding = async (skip = false) => {
    setSaving(true);
    try {
      if (!skip) {
        if (currency && currency !== e.currency) {
          await e.changeCurrency(currency);
        }
        const parsedIncome = Number(income);
        if (Number.isFinite(parsedIncome) && parsedIncome > 0) {
          await e.updateMonthlyIncome(parsedIncome, currency);
        }
        const parsedBal = Number(accountBalance);
        if (e.accounts.length === 0 && accountName.trim() && Number.isFinite(parsedBal) && accountBalance.trim() !== "") {
          await e.addAccount({ name: accountName.trim(), type: "bank", balance: parsedBal, currency });
        }
        if (enableAlerts && Platform.OS !== "web") {
          await requestNotificationPermission();
        }
      }
      await e.updateProfile({
        onboardingCompleted: true,
        ...(skip ? {} : { privacyHideBalances: hideBalances }),
      });
      e.setOnboardingCompleted(true);
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => void finishOnboarding(true)}>
      <View style={ctx.s.modalRoot}>
        <Pressable style={ctx.s.scrim} onPress={() => void finishOnboarding(true)} />
        <View style={[ctx.s.modal, { maxHeight: "90%" }]}>
          <View style={ctx.s.modalHandle} />
          <View style={[ctx.s.herotop, { marginBottom: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={ctx.s.modalTitle}>Welcome to FinSight</Text>
              <Text style={ctx.s.meta}>Step {step + 1} of 3 · Private personal finance workspace</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Skip onboarding" onPress={() => void finishOnboarding(true)} hitSlop={10}>
              <X size={18} color={ctx.T.onSurfaceVariant} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {step === 0 && (
              <View style={{ gap: 10 }}>
                <Glass ctx={ctx} tone="primaryContainer">
                  <Text style={{ ...TYPOGRAPHY.titleMd, color: ctx.T.onPrimaryContainer }}>Everything you track, verified from your ledger</Text>
                  <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer, marginTop: 4 }]}>
                    FinSight keeps accounts, budgets, net worth, goals, bills, and investments in one encrypted workspace.
                  </Text>
                </Glass>
                <View style={{ gap: 8 }}>
                  <View style={ctx.s.row}>
                    <View style={ctx.s.rowIcon}><Wallet size={16} color={ctx.T.onPrimaryContainer} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Accounts & Net Worth</Text>
                      <Text style={ctx.s.meta}>Track bank accounts, credit cards, cash, loans, and assets separately.</Text>
                    </View>
                  </View>
                  <View style={ctx.s.row}>
                    <View style={ctx.s.rowIcon}><TrendingUp size={16} color={ctx.T.onPrimaryContainer} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Financial Health & Analytics</Text>
                      <Text style={ctx.s.meta}>Transparent cashflow, savings rate, recurring bill alerts, and 0–100 health score.</Text>
                    </View>
                  </View>
                  <View style={ctx.s.row}>
                    <View style={ctx.s.rowIcon}><ShieldCheck size={16} color={ctx.T.onPrimaryContainer} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Privacy & Optional Permissions</Text>
                      <Text style={ctx.s.meta}>All permissions are optional. Manual entry works fully even if SMS or reminders stay off.</Text>
                    </View>
                  </View>
                </View>
              </View>
            )}

            {step === 1 && (
              <View style={{ gap: 10 }}>
                <Text style={ctx.s.h2}>Currency & Starting Ledger</Text>
                <Text style={ctx.s.meta}>Choose your reporting currency and optionally add monthly income or your first account.</Text>
                <Chips ctx={ctx} options={CURRENCIES} value={currency} onChange={setCurrency} />
                <Field ctx={ctx} label="Estimated monthly income (optional)" value={income} onChangeText={setIncome} placeholder="e.g. 85000" keyboardType="decimal-pad" />
                {e.accounts.length === 0 && (
                  <>
                    <Field ctx={ctx} label="First bank/cash account (optional)" value={accountName} onChangeText={setAccountName} placeholder="HDFC Savings" />
                    <Field ctx={ctx} label="Opening balance (optional)" value={accountBalance} onChangeText={setAccountBalance} placeholder="e.g. 25000" keyboardType="decimal-pad" />
                  </>
                )}
              </View>
            )}

            {step === 2 && (
              <View style={{ gap: 10 }}>
                <Text style={ctx.s.h2}>Privacy & Optional Permissions</Text>
                <Text style={ctx.s.meta}>FinSight never forces permissions. Change any setting later in Settings → Security & Privacy.</Text>
                <Glass ctx={ctx}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Hide Balances by Default</Text>
                      <Text style={ctx.s.meta}>Mask amounts on dashboard overview cards when opening the app in public.</Text>
                    </View>
                    <Switch value={hideBalances} onValueChange={setHideBalances} trackColor={{ true: EMERALD }} />
                  </View>
                </Glass>
                {Platform.OS !== "web" && (
                  <Glass ctx={ctx}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={ctx.s.title}>Bill Due Reminders</Text>
                        <Text style={ctx.s.meta}>Request local notification permission for upcoming bill & rent reminders.</Text>
                      </View>
                      <Switch value={enableAlerts} onValueChange={setEnableAlerts} trackColor={{ true: EMERALD }} />
                    </View>
                  </Glass>
                )}
                <Glass ctx={ctx} tone="low">
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <ShieldCheck size={16} color={ctx.T.link} />
                    <Text style={[ctx.s.meta, { flex: 1 }]}>
                      SMS alert parsing (Android) stays strictly opt-in from Spend → Accounts / SMS Import with explicit disclosure and review before import.
                    </Text>
                  </View>
                </Glass>
              </View>
            )}

            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 18, gap: 10 }}>
              <GhostButton
                ctx={ctx}
                label={step === 0 ? "Skip setup" : "Back"}
                onPress={() => {
                  if (step === 0) void finishOnboarding(true);
                  else setStep((s) => Math.max(0, s - 1));
                }}
              />
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  ctx={ctx}
                  loading={saving}
                  label={step < 2 ? "Continue" : "Finish setup"}
                  onPress={() => {
                    if (step < 2) setStep((s) => s + 1);
                    else void finishOnboarding(false);
                  }}
                />
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
