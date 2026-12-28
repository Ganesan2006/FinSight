import React, { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { CreditCard, Landmark, Plus, ShieldCheck, Target, Wallet, X } from "lucide-react-native";
import { Badge, Bar, Chips, Ctx, Field, GhostButton, Glass, PrimaryButton } from "../glass/primitives";
import type { Engine } from "../../lib/engine";
import { localIsoDate } from "../../lib/format";
import { requestNotificationPermission } from "../../lib/notifications";
import { EMERALD, TYPOGRAPHY } from "../../theme/glass";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

const ACCOUNT_TYPES: Array<{ key: "bank" | "cash" | "credit"; title: string; hint: string }> = [
  { key: "bank", title: "Bank Account", hint: "Savings or checking balance (assets)" },
  { key: "cash", title: "Cash Wallet", hint: "Physical cash on hand (assets)" },
  { key: "credit", title: "Credit Card", hint: "Negative balance tracks unpaid dues (liability)" },
];

/**
 * Progressive, skippable 4-step first-time setup wizard.
 * Guides new users through currency, first account, optional income/budget/goal,
 * Quick Add tour, and privacy controls without forcing permissions or extra info.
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

  // Step 1: Optional First Account
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState<"bank" | "cash" | "credit">("bank");
  const [accountBalance, setAccountBalance] = useState("");

  // Step 2: Optional Income + Suggested Budget + Guided Transaction Example
  const [income, setIncome] = useState(e.monthlyIncome > 0 ? String(e.monthlyIncome) : "");
  const [sampleCat, setSampleCat] = useState("Food & Dining");
  const [sampleBudgetLimit, setSampleBudgetLimit] = useState("");
  const [logSampleTx, setLogSampleTx] = useState(false);

  // Step 3: Optional Goal + Dashboard Tour + Privacy/Alerts
  const [createGoal, setCreateGoal] = useState(false);
  const [goalName, setGoalName] = useState("Emergency Fund");
  const [goalTarget, setGoalTarget] = useState("");
  const [hideBalances, setHideBalances] = useState(Boolean(e.privacyHideBalances));
  const [enableAlerts, setEnableAlerts] = useState(false);
  const [saving, setSaving] = useState(false);

  const totalSteps = 4;
  const progressPct = ((step + 1) / totalSteps) * 100;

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
        if (e.accounts.length === 0 && accountName.trim() && accountBalance.trim() !== "" && Number.isFinite(parsedBal)) {
          await e.addAccount({ name: accountName.trim(), type: accountType, balance: parsedBal, currency });
        }
        const parsedBudget = Number(sampleBudgetLimit);
        if (sampleCat && Number.isFinite(parsedBudget) && parsedBudget > 0) {
          await e.saveBudget({
            category: sampleCat,
            period_start: `${localIsoDate().slice(0, 7)}-01`,
            amount: parsedBudget,
            currency,
            rollover_enabled: false,
          });
        }
        if (logSampleTx && (e.accounts.length > 0 || (accountName.trim() && accountBalance.trim() !== ""))) {
          await e.quickAdd({
            kind: "Expense",
            name: "Morning coffee (sample)",
            amount: 120,
            extra: "Food & Dining",
            date: localIsoDate(0),
            currency,
          });
        }
        const parsedGoalTarget = Number(goalTarget);
        if (createGoal && goalName.trim() && Number.isFinite(parsedGoalTarget) && parsedGoalTarget > 0) {
          await e.quickAdd({
            kind: "Goal",
            name: goalName.trim(),
            amount: parsedGoalTarget,
            extra: "",
            priority: "Essential",
            currency,
          });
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
        <Pressable accessibilityLabel="Close onboarding" style={ctx.s.scrim} onPress={() => void finishOnboarding(true)} />
        <View style={[ctx.s.modal, { maxHeight: "92%" }]}>
          <View style={ctx.s.modalHandle} />
          <View style={[ctx.s.herotop, { marginBottom: 8 }]}>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={ctx.s.modalTitle}>Welcome to FinSight</Text>
              <Text style={ctx.s.meta}>Step {step + 1} of {totalSteps} · Everything here is optional & editable</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Skip setup" onPress={() => void finishOnboarding(true)} hitSlop={10}>
              <X size={18} color={ctx.T.onSurfaceVariant} />
            </Pressable>
          </View>
          <View style={{ marginBottom: 14 }}>
            <Bar ctx={ctx} value={progressPct} />
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {step === 0 && (
              <View style={{ gap: 10 }}>
                <Glass ctx={ctx} tone="primaryContainer">
                  <Text style={{ ...TYPOGRAPHY.titleMd, color: ctx.T.onPrimaryContainer }}>Track spending, bills, lending, goals & wealth</Text>
                  <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer, marginTop: 4, lineHeight: 19 }]}>
                    FinSight keeps your money organized around clear questions: what you have available, what you spent, what is due soon, and how your net worth changes.
                  </Text>
                </Glass>
                <View style={ctx.s.row}>
                  <View style={ctx.s.rowIcon}><Wallet size={16} color={ctx.T.onPrimaryContainer} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={ctx.s.title}>Overview & Activity</Text>
                    <Text style={ctx.s.meta}>Daily to yearly cash flow, bank/card/cash accounts, and personal IOUs.</Text>
                  </View>
                </View>
                <View style={ctx.s.row}>
                  <View style={ctx.s.rowIcon}><Target size={16} color={ctx.T.onPrimaryContainer} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={ctx.s.title}>Planning & Wealth</Text>
                    <Text style={ctx.s.meta}>Budgets, recurring bills, goal conflict resolution, investments, and net worth.</Text>
                  </View>
                </View>
                <View style={ctx.s.row}>
                  <View style={ctx.s.rowIcon}><ShieldCheck size={16} color={ctx.T.onPrimaryContainer} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={ctx.s.title}>Zero Forced Permissions</Text>
                    <Text style={ctx.s.meta}>Use every manual ledger feature immediately—no bank linking, SMS access, or paid plan required.</Text>
                  </View>
                </View>
              </View>
            )}

            {step === 1 && (
              <View style={{ gap: 10 }}>
                <Text style={ctx.s.h2}>Currency & First Account (Optional)</Text>
                <Text style={ctx.s.meta}>Pick your home currency and optionally add your main account, or leave blank to explore manually first.</Text>
                <Chips ctx={ctx} options={CURRENCIES} value={currency} onChange={setCurrency} />
                {e.accounts.length === 0 ? (
                  <>
                    <Text style={[ctx.s.meta, { fontWeight: "600", marginTop: 4 }]}>Account type guide</Text>
                    <View style={{ gap: 6 }}>
                      {ACCOUNT_TYPES.map((t) => {
                        const active = accountType === t.key;
                        return (
                          <Pressable
                            key={t.key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => setAccountType(t.key)}
                            style={[ctx.s.row, { paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: active ? ctx.T.primary : ctx.T.divider, backgroundColor: active ? ctx.T.primaryContainer : ctx.T.surfaceContainerLow }]}
                          >
                            <View style={ctx.s.rowIcon}>
                              {t.key === "credit" ? <CreditCard size={15} color={ctx.T.onPrimaryContainer} /> : t.key === "cash" ? <Wallet size={15} color={ctx.T.onPrimaryContainer} /> : <Landmark size={15} color={ctx.T.onPrimaryContainer} />}
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={[ctx.s.title, active && { color: ctx.T.onPrimaryContainer }]}>{t.title}</Text>
                              <Text style={[ctx.s.meta, active && { color: ctx.T.onPrimaryContainer }]}>{t.hint}</Text>
                            </View>
                            {active && <Badge ctx={ctx} label="Selected" tone="primary" />}
                          </Pressable>
                        );
                      })}
                    </View>
                    <Field ctx={ctx} label="Account nickname (leave empty to skip)" value={accountName} onChangeText={setAccountName} placeholder="e.g. HDFC Savings or Cash" />
                    <Field ctx={ctx} label={accountType === "credit" ? "Current balance (negative if dues owed)" : "Opening balance"} value={accountBalance} onChangeText={setAccountBalance} placeholder="e.g. 25000" keyboardType="decimal-pad" />
                  </>
                ) : (
                  <Glass ctx={ctx} tone="low">
                    <Text style={ctx.s.title}>You already have {e.accounts.length} account(s) set up.</Text>
                    <Text style={ctx.s.meta}>Manage them anytime in Activity → Accounts.</Text>
                  </Glass>
                )}
              </View>
            )}

            {step === 2 && (
              <View style={{ gap: 10 }}>
                <Text style={ctx.s.h2}>Monthly Income, Budget & Quick Add</Text>
                <Text style={ctx.s.meta}>Optionally configure your monthly reference, one starter category budget, or see how Quick Add works.</Text>
                <Field ctx={ctx} label="Monthly take-home income (optional)" value={income} onChangeText={setIncome} placeholder="e.g. 85000" keyboardType="decimal-pad" />
                <Text style={[ctx.s.meta, { fontWeight: "600", marginTop: 2 }]}>Starter monthly budget (optional)</Text>
                <Chips ctx={ctx} options={["Food & Dining", "Groceries", "Bills & Utilities", "Transport"]} value={sampleCat} onChange={setSampleCat} />
                <Field ctx={ctx} label={`${sampleCat} monthly limit (${currency})`} value={sampleBudgetLimit} onChangeText={setSampleBudgetLimit} placeholder="Optional, e.g. 8000" keyboardType="decimal-pad" />
                <Glass ctx={ctx} tone="low">
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Plus size={15} color={ctx.T.link} />
                        <Text style={ctx.s.title}>Try Quick Add: &ldquo;Morning coffee 120&rdquo;</Text>
                      </View>
                      <Text style={ctx.s.meta}>Turn this on to record one example expense on your account (easy to Undo/delete).</Text>
                    </View>
                    <Switch value={logSampleTx} onValueChange={setLogSampleTx} trackColor={{ true: EMERALD }} />
                  </View>
                </Glass>
              </View>
            )}

            {step === 3 && (
              <View style={{ gap: 10 }}>
                <Text style={ctx.s.h2}>Goal Starter, Dashboard Guide & Privacy</Text>
                <Glass ctx={ctx}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Create a starter goal (optional)</Text>
                      <Text style={ctx.s.meta}>Example: Emergency Fund or upcoming purchase target.</Text>
                    </View>
                    <Switch value={createGoal} onValueChange={setCreateGoal} trackColor={{ true: EMERALD }} />
                  </View>
                  {createGoal && (
                    <View style={{ marginTop: 10 }}>
                      <Field ctx={ctx} label="Goal name" value={goalName} onChangeText={setGoalName} placeholder="Emergency Fund" />
                      <Field ctx={ctx} label={`Target amount (${currency})`} value={goalTarget} onChangeText={setGoalTarget} placeholder="e.g. 100000" keyboardType="decimal-pad" />
                    </View>
                  )}
                </Glass>

                <Glass ctx={ctx} tone="low">
                  <Text style={ctx.s.title}>Understanding your Overview dashboard</Text>
                  <View style={{ gap: 6, marginTop: 6 }}>
                    <Text style={ctx.s.meta}>• <Text style={{ fontWeight: "700", color: ctx.T.onSurface }}>Available Cash</Text>: Spendable bank & cash balances today.</Text>
                    <Text style={ctx.s.meta}>• <Text style={{ fontWeight: "700", color: ctx.T.onSurface }}>Spending & Budgets</Text>: Excludes internal transfers & pending items.</Text>
                    <Text style={ctx.s.meta}>• <Text style={{ fontWeight: "700", color: ctx.T.onSurface }}>Wealth & Health</Text>: Net worth minus debt + transparent 0–100 score.</Text>
                  </View>
                </Glass>

                <Glass ctx={ctx}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Hide monetary balances on launch</Text>
                      <Text style={ctx.s.meta}>Mask totals across screens; toggle anytime in More → Settings.</Text>
                    </View>
                    <Switch value={hideBalances} onValueChange={setHideBalances} trackColor={{ true: EMERALD }} />
                  </View>
                </Glass>

                {Platform.OS !== "web" && (
                  <Glass ctx={ctx}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={ctx.s.title}>Local Bill Reminders (Optional)</Text>
                        <Text style={ctx.s.meta}>Requests OS notification access only if enabled here.</Text>
                      </View>
                      <Switch value={enableAlerts} onValueChange={setEnableAlerts} trackColor={{ true: EMERALD }} />
                    </View>
                  </Glass>
                )}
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
              {step > 0 && step < totalSteps - 1 && (
                <Pressable accessibilityRole="button" onPress={() => void finishOnboarding(true)} style={{ paddingHorizontal: 8, paddingVertical: 10 }}>
                  <Text style={ctx.s.link}>Skip</Text>
                </Pressable>
              )}
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  ctx={ctx}
                  loading={saving}
                  label={step < totalSteps - 1 ? "Continue" : "Finish & open Overview"}
                  onPress={() => {
                    if (step < totalSteps - 1) setStep((s) => s + 1);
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
