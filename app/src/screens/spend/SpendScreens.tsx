// ============================================================
// SPEND TAB — Dashboard + Transactions + Accounts + Categories + Connections
// ============================================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Bell, CheckCircle2, ChevronRight,
  CreditCard, Landmark, Pencil, Plus, Search, ShieldCheck, SlidersHorizontal, Sparkles, Tags, Trash2, Wallet,
} from "lucide-react-native";
import { ScreenProps } from "../types";
import {
  Accordion, AmountField, Badge, Bar, Chips, DateField, EmptyState, Field, GhostButton, Glass, Header, PrimaryButton, Row, Section,
} from "../../components/glass/primitives";
import { CashflowTrendChart } from "../../components/charts/FinanceCharts";
import { AdaptiveDialog } from "../../components/web/WebDialog";
import { Tx } from "../../lib/engine";
import { computeFinancialHealthScore, computeNetWorth, computePeriodMetrics, TimeframeKey } from "../../lib/financeEngine";
import { formatAccountLabel } from "../../lib/format";
import * as rest from "../../lib/restClient";
import { buildFrequentThoughts } from "../../lib/thoughtCatcher";
import { FONT_FAMILY, RADII, TYPOGRAPHY } from "../../theme/glass";

const DEFAULT_EXPENSE_CATS = ["Food & Dining", "Shopping", "Transport", "Entertainment", "Healthcare", "Education", "Bills & Utilities", "Groceries", "Rent", "Insurance", "Other"];
const DEFAULT_INCOME_CATS = ["Salary", "Freelance", "Interest", "Gift", "Other Income"];

const PROVIDER_LOGOS: Record<string, any> = {
  groww: require("../../../assets/groww.jpeg"),
  kite: require("../../../assets/kite.png"),
  angelone: require("../../../assets/angelone.png"),
  amex: require("../../../assets/american-express.png"),
  visa: require("../../../assets/visa.png"),
  mastercard: require("../../../assets/mastercard.png"),
};

const FALLBACK_CATALOGUE: rest.SourceCatalogue = {
  brokers: [
    { provider: "groww", label: "Groww", desc: "Stocks, MF & ETF portfolio sync", active: false },
    { provider: "kite", label: "Kite (Zerodha)", desc: "Live holdings & order book", active: false },
    { provider: "angelone", label: "AngelOne SmartAPI", desc: "Positions & holdings", active: false },
  ],
  cards: [
    { provider: "mastercard", label: "Mastercard", desc: "Card statements via tokenized feed", active: false },
    { provider: "visa", label: "Visa", desc: "Visa Transaction Services feed", active: false },
    { provider: "amex", label: "American Express", desc: "Amex statement sync", active: false },
  ],
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isValidIsoDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export function SpendTab({ E, ctx }: ScreenProps) {
  const [accountBreakdownOpen, setAccountBreakdownOpen] = useState(false);
  const [expandedCurrency, setExpandedCurrency] = useState<string | null>(null);
  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<TimeframeKey>("month");
  const first = E.profile?.fullName.trim().split(/\s+/)[0];
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthName = now.toLocaleDateString("en-IN", { month: "long" });
  const maskMoney = (amount: number, curr?: string) => (E.privacyHideBalances ? "••••••" : ctx.money(amount, curr));
  const spendCurrencies = [...new Set([
    ...E.monthCurrencyTotals.map((item) => item.currency),
    ...E.accounts.map((account) => account.currency),
  ])].sort((a, b) => a.localeCompare(b));
  const toggleAccountBreakdown = () => {
    const open = !accountBreakdownOpen;
    setAccountBreakdownOpen(open);
    setExpandedCurrency(open ? E.currency : null);
    setExpandedAccountId(null);
  };
  const frequentThoughts = useMemo(() => buildFrequentThoughts(E.tx), [E.tx]);

  const period = useMemo(
    () => computePeriodMetrics(E.tx, timeframe, E.currency, E.rateFor, { referenceDate: now, fallbackMonthlyIncome: E.income }),
    [E.tx, timeframe, E.currency, E.exchangeRates, E.income],
  );
  const nw = useMemo(
    () => computeNetWorth(E.accounts, E.assets, E.dues, E.tx, E.currency, E.rateFor, E.netWorthSnapshots),
    [E.accounts, E.assets, E.dues, E.tx, E.currency, E.exchangeRates, E.netWorthSnapshots],
  );
  const health = useMemo(
    () =>
      computeFinancialHealthScore({
        monthlyIncome: timeframe === "month" ? period.income : E.income,
        monthlySpent: timeframe === "month" ? period.spent : E.spent,
        monthlyBills: E.monthlyBills,
        availableCash: nw.availableCashAndBank,
        totalAssets: nw.totalAssets,
        totalLiabilities: nw.totalLiabilities,
        budgets: E.budgetProgress,
        goals: E.goals,
        baseCurrency: E.currency,
      }),
    [period, timeframe, E.income, E.spent, E.monthlyBills, nw, E.budgetProgress, E.goals, E.currency],
  );

  const netFlow = timeframe === "month" ? E.income - E.spent : period.savings;
  const periodIncome = timeframe === "month" ? E.income : period.income;
  const periodSpent = timeframe === "month" ? E.spent : period.spent;
  const savingsPct = periodIncome > 0 ? Math.round((netFlow / periodIncome) * 100) : 0;
  const activeGoalsList = E.goals.filter((g) => !g.isCompleted && g.saved < g.target);
  const totalGoalSaved = E.goals.reduce((s, g) => s + g.saved, 0);
  const totalGoalTarget = E.goals.reduce((s, g) => s + Math.max(0, g.target), 0);
  const goalPct = totalGoalTarget > 0 ? Math.round((totalGoalSaved / totalGoalTarget) * 100) : 0;
  const unpaidUpcomingBills = E.bills.filter((b) => b.status.toLowerCase() !== "paid");
  const timeframeLabel: Record<TimeframeKey, string> = {
    day: "Today",
    week: "Last 7 Days",
    month: monthName,
    quarter: "This Quarter",
    year: "This Year",
    custom: "Selected Range",
  };

  const thoughtCard = (
    <Glass ctx={ctx} tone="low" style={{ marginBottom: 14 }}>
      <View style={[ctx.s.herotop, { marginBottom: 8 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Plus size={16} color={ctx.T.link} />
          <Text style={ctx.s.title}>Quick Add · Thought Catcher</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={() => E.openQuickAdd("")}>
          <Text style={ctx.s.link}>{ctx.layout.isDesktop ? "Alt+N · Open form" : "Open form →"}</Text>
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open Quick Add to record an expense, income, transfer, lending, bill, goal contribution, or investment"
        onPress={() => E.openQuickAdd("")}
        style={[ctx.s.input, { marginBottom: frequentThoughts.length ? 8 : 0, justifyContent: "center" }]}
      >
        <Text style={ctx.s.meta}>Try &ldquo;Coffee 180&rdquo;, &ldquo;Maya owes me 1500&rdquo;, or &ldquo;Rent 18000 monthly&rdquo;…</Text>
      </Pressable>
      {!!frequentThoughts.length && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {frequentThoughts.map((chip) => (
            <Pressable
              key={chip.label}
              accessibilityRole="button"
              onPress={() => E.openQuickAdd(`${chip.name} ${chip.amount}`)}
              style={{
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: RADII.full,
                borderWidth: 1,
                borderColor: ctx.T.outlineVariant,
                backgroundColor: ctx.T.surface,
              }}
            >
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>+ {chip.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </Glass>
  );

  const onboardingCard = E.accounts.length === 0 && (
    <Glass ctx={ctx} tone="primaryContainer" style={{ marginBottom: 14 }}>
      <Text style={[ctx.s.title, { color: ctx.T.onPrimaryContainer }]}>Add your first account to unlock live balances</Text>
      <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer, marginTop: 4, lineHeight: 19 }]}>
        Add a bank account, cash wallet, or credit card to track available balance, transactions, and net worth accurately.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => { E.setTab("Activity"); E.setActivityView("accounts"); }}
          style={[ctx.s.save, { marginTop: 0, flex: 1, minWidth: 140 }]}
        >
          <Text style={ctx.s.saveText}>Add first account</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => E.setSubpage("Export data")}
          style={[ctx.s.ghostBtn, { marginTop: 0 }]}
        >
          <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>Import CSV</Text>
        </Pressable>
      </View>
    </Glass>
  );

  const balanceHero = (
    <LinearGradient colors={ctx.T.heroGrad} style={ctx.s.hero}>
      <View style={ctx.s.herotop}>
        <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Available cash & bank · {E.currency}</Text>
        <Pressable accessibilityRole="button" onPress={() => { E.setTab("Activity"); E.setActivityView("accounts"); }} hitSlop={8}>
          <Text style={[TYPOGRAPHY.labelSm, { color: ctx.T.heroText }]}>Accounts ({E.accounts.length}) →</Text>
        </Pressable>
      </View>
      {Object.entries(E.balanceByCurrency).length ? (
        <>
          <Text adjustsFontSizeToFit numberOfLines={1} style={ctx.s.big}>{maskMoney(nw.availableCashAndBank, E.currency)}</Text>
          {Object.entries(E.balanceByCurrency).filter(([code]) => code !== E.currency).length > 0 && (
            <Text style={[TYPOGRAPHY.monoMd, { color: ctx.T.heroText }]}>
              {Object.entries(E.balanceByCurrency).filter(([code]) => code !== E.currency).map(([code, val]) => `${maskMoney(val, code)} ${code}`).join(" · ")}
            </Text>
          )}
        </>
      ) : (
        <Text adjustsFontSizeToFit numberOfLines={1} style={ctx.s.big}>{maskMoney(0, E.currency)}</Text>
      )}
      {E.convertedBalanceTotal !== null && Object.keys(E.balanceByCurrency).length > 1 && (
        <Text style={[ctx.s.meta, { color: ctx.T.heroMuted, marginTop: 6 }]}>Combined accounts: {maskMoney(E.convertedBalanceTotal, E.currency)} (saved rates)</Text>
      )}
      {!!E.missingBalanceCurrencies.length && (
        <Text style={[ctx.s.meta, { color: ctx.T.heroMuted, marginTop: 4 }]}>Add rates for {E.missingBalanceCurrencies.join(", ")} to combine currencies</Text>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => { E.setTab("Wealth"); E.setWealthView("networth"); }}
        style={{ marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.18)", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
      >
        <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>
          Net worth: <Text style={{ color: ctx.T.heroText, fontWeight: "700" }}>{maskMoney(nw.netWorth, E.currency)}</Text>
          {nw.creditCardOutstanding > 0 ? ` · Card debt ${maskMoney(nw.creditCardOutstanding, E.currency)}` : ""}
        </Text>
        <Text style={[TYPOGRAPHY.labelSm, { color: ctx.T.heroText }]}>Details →</Text>
      </Pressable>
    </LinearGradient>
  );

  const spentCard = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Period spending total ${maskMoney(periodSpent, E.currency)}. Tap to inspect by account.`}
      onPress={toggleAccountBreakdown}
    >
      <Glass ctx={ctx} style={{ marginBottom: 12 }}>
        <View style={[ctx.s.herotop, { alignItems: "center" }]}>
          <Text style={[TYPOGRAPHY.labelSm, { color: ctx.T.onSurfaceVariant }]}>{`SPENDING · ${timeframeLabel[timeframe].toUpperCase()} (${period.range.start} → ${period.range.end})`}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Text style={ctx.s.link}>{accountBreakdownOpen ? "Hide accounts" : "By account"}</Text>
            <ChevronRight size={15} color={ctx.T.link} style={{ transform: [{ rotate: accountBreakdownOpen ? "90deg" : "0deg" }] }} />
          </View>
        </View>
        <Text adjustsFontSizeToFit numberOfLines={1} style={[TYPOGRAPHY.headlineLg, { color: ctx.T.onSurface, fontFamily: FONT_FAMILY.mono, fontVariant: ["tabular-nums"], marginTop: 6 }]}>
          {maskMoney(periodSpent, E.currency)}
        </Text>
        {period.pendingCount > 0 && (
          <Text style={[ctx.s.meta, { marginTop: 4, color: ctx.T.warning }]}>
            Excludes {period.pendingCount} pending item(s) totaling {maskMoney(period.pendingExpenseTotal, E.currency)}
          </Text>
        )}
        {!ctx.layout.isDesktop && (
          <View style={{ flexDirection: "row", gap: 16, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: ctx.T.divider }}>
            <View style={{ flex: 1 }}>
              <Text style={ctx.s.meta}>Income</Text>
              <Text style={[ctx.s.value, { color: ctx.T.link, marginTop: 2 }]}>{maskMoney(periodIncome, E.currency)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={ctx.s.meta}>Net cash flow</Text>
              <Text style={[ctx.s.value, { color: netFlow >= 0 ? ctx.T.link : ctx.T.error, marginTop: 2 }]}>
                {netFlow >= 0 ? "+" : "−"}{maskMoney(Math.abs(netFlow), E.currency)}{periodIncome > 0 ? ` (${savingsPct}%)` : ""}
              </Text>
            </View>
          </View>
        )}
      </Glass>
    </Pressable>
  );

  const spendingTreeCard = accountBreakdownOpen && (
    <Glass ctx={ctx} style={[ctx.s.card, { marginBottom: 12 }]}>
      {spendCurrencies.map((code) => {
        const currencyTotal = E.monthCurrencyTotals.find((item) => item.currency === code)?.spent || 0;
        const currencyAccounts = E.spendByAccount.filter((account) => account.currency === code).sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));
        const currencyOpen = expandedCurrency === code;
        return (
          <View key={code} style={{ borderBottomWidth: 1, borderBottomColor: ctx.T.divider, paddingVertical: 5 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => { setExpandedCurrency((current) => current === code ? null : code); setExpandedAccountId(null); }}
              style={[ctx.s.row, { paddingHorizontal: 2 }]}
            >
              <ChevronRight size={16} color={ctx.T.link} style={{ transform: [{ rotate: currencyOpen ? "90deg" : "0deg" }] }} />
              <View style={{ flex: 1 }}>
                <Text style={ctx.s.title}>{`${code} total`}</Text>
                <Text style={ctx.s.meta}>{`${currencyAccounts.length} account${currencyAccounts.length === 1 ? "" : "s"}`}</Text>
              </View>
              <Text style={ctx.s.value}>{ctx.money(currencyTotal, code)}</Text>
            </Pressable>
            {currencyOpen && (
              <View style={{ marginLeft: 12, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: ctx.T.primary }}>
                {currencyAccounts.map((account) => {
                  const accountTx = E.tx.filter((item) => item.kind === "expense" && item.accountId === account.accountId && item.currency === account.currency && String(item.date).slice(0, 7) === currentMonthKey).sort((a, b) => b.date.localeCompare(a.date));
                  const accountOpen = expandedAccountId === account.accountId;
                  return (
                    <View key={account.accountId}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setExpandedAccountId((id) => id === account.accountId ? null : account.accountId)}
                        style={[ctx.s.row, { paddingHorizontal: 2 }]}
                      >
                        <ChevronRight size={14} color={ctx.T.link} style={{ transform: [{ rotate: accountOpen ? "90deg" : "0deg" }] }} />
                        <View style={{ flex: 1 }}>
                          <Text style={ctx.s.title}>{account.name}</Text>
                          <Text style={ctx.s.meta}>{`${cap(account.type)}${account.accountMask ? ` · ••${account.accountMask}` : ""} · ${account.count} tx`}</Text>
                        </View>
                        <Text style={ctx.s.value}>{ctx.money(account.spent, account.currency)}</Text>
                      </Pressable>
                      {accountOpen && (
                        <View style={{ marginLeft: 10, paddingLeft: 9, borderLeftWidth: 1, borderLeftColor: ctx.T.divider }}>
                          {accountTx.length ? accountTx.map((item) => <TxRow key={item.id} ctx={ctx} E={E} t={item} />) : <Text style={[ctx.s.meta, { paddingVertical: 8 }]}>No expense transactions this month.</Text>}
                        </View>
                      )}
                    </View>
                  );
                })}
                {!currencyAccounts.length && <Text style={[ctx.s.meta, { paddingVertical: 8 }]}>No accounts in {code}.</Text>}
              </View>
            )}
          </View>
        );
      })}
      {!spendCurrencies.length && <EmptyState ctx={ctx} text="Add an account to see spending here." />}
    </Glass>
  );

  return (
    <>
      {!ctx.layout.isDesktop && (
        <Header ctx={ctx} title={first ? `Hi, ${first}` : "Overview"} sub={`${timeframeLabel[timeframe]} · Financial Snapshot`} />
      )}
      {onboardingCard}

      {/* 1. Core Financial Standing & Period Controls */}
      <Chips
        ctx={ctx}
        options={["Day", "Week", "Month", "Quarter", "Year"]}
        value={cap(timeframe)}
        onChange={(val) => setTimeframe(val.toLowerCase() as TimeframeKey)}
      />

      {ctx.layout.isDesktop ? (
        <>
          <View style={ctx.s.bentoThreeCol}>
            <View style={{ flex: 1 }}>{balanceHero}</View>
            <View style={{ flex: 1 }}>{spentCard}</View>
            <Glass ctx={ctx} style={{ flex: 1, marginBottom: 12, justifyContent: "space-between" }}>
              <Text style={[TYPOGRAPHY.labelSm, { color: ctx.T.onSurfaceVariant }]}>{`NET CASH FLOW · ${timeframeLabel[timeframe].toUpperCase()}`}</Text>
              <Text style={[TYPOGRAPHY.headlineLg, { color: netFlow >= 0 ? ctx.T.link : ctx.T.error, fontFamily: FONT_FAMILY.mono, fontVariant: ["tabular-nums"], marginVertical: 6 }]}>
                {netFlow >= 0 ? "+" : "−"}{maskMoney(Math.abs(netFlow), E.currency)}
              </Text>
              <Text style={ctx.s.meta}>Income {maskMoney(periodIncome, E.currency)} · {periodIncome > 0 ? `${savingsPct}% savings rate` : "No income in period"}</Text>
            </Glass>
          </View>
          {spendingTreeCard}
        </>
      ) : (
        <>
          {balanceHero}
          {spentCard}
          {spendingTreeCard}
        </>
      )}

      {/* 2. Actionable Alerts & Upcoming Obligations */}
      {E.smartAlerts.length > 0 && (
        <>
          <Section ctx={ctx} title="Needs attention" right={`All alerts (${E.smartAlerts.length})`} onPress={() => E.setSubpage("Notifications")} />
          <Glass ctx={ctx} tone={E.smartAlerts[0].tone === "error" ? "errorContainer" : "low"} style={{ marginBottom: 14 }}>
            {E.smartAlerts.slice(0, 2).map((alert, idx) => (
              <View key={alert.id} style={{ paddingVertical: idx === 0 ? 0 : 8, marginTop: idx === 0 ? 0 : 8, borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: ctx.T.divider }}>
                <View style={ctx.s.herotop}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                    <Bell size={15} color={alert.tone === "error" ? ctx.T.onErrorContainer : ctx.T.warning} />
                    <Text style={[ctx.s.title, alert.tone === "error" && { color: ctx.T.onErrorContainer }]} numberOfLines={1}>{alert.title}</Text>
                  </View>
                  <Badge ctx={ctx} label={alert.tone === "error" ? "Urgent" : "Review"} tone={alert.tone} />
                </View>
                <Text style={[ctx.s.meta, { marginTop: 4 }, alert.tone === "error" && { color: ctx.T.onErrorContainer }]}>{alert.body}</Text>
                <Pressable
                  accessibilityRole="button"
                  style={{ alignSelf: "flex-start", marginTop: 6 }}
                  onPress={() => {
                    E.markAlertRead(alert.id);
                    if (alert.targetTab) E.setTab(alert.targetTab);
                    if (alert.targetSubpage) E.setSubpage(alert.targetSubpage);
                  }}
                >
                  <Text style={ctx.s.link}>{alert.actionLabel} →</Text>
                </Pressable>
              </View>
            ))}
          </Glass>
        </>
      )}

      {/* 3. Budgets Progress & Upcoming Bills / Dues / Goals */}
      <View style={ctx.s.bentoRow}>
        <View style={ctx.s.bentoCol}>
          <Section ctx={ctx} title="Monthly budgets" right={E.budgetProgress.length ? "Manage" : "Set limit"} onPress={() => { E.setTab("Planning"); E.setPlanningView("budgets"); }} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {E.budgetProgress.length ? E.budgetProgress.slice(0, 3).map((b) => (
              <View key={b.id} style={ctx.s.cat}>
                <View style={ctx.s.herotop}>
                  <Text style={ctx.s.title}>{b.category}</Text>
                  <Badge ctx={ctx} tone={b.remaining < 0 ? "error" : b.percent >= 80 ? "warning" : "primary"} label={b.remaining < 0 ? "Over limit" : b.percent >= 80 ? `${Math.round(b.percent)}% · Alert` : "On track"} />
                </View>
                <Bar ctx={ctx} value={b.percent} color={b.remaining < 0 ? ctx.T.error : ctx.T.primary} />
                <Text style={[ctx.s.meta, { marginTop: 5 }]}>
                  Used {maskMoney(b.spent, b.currency)} · {b.remaining >= 0 ? `Remaining ${maskMoney(b.remaining, b.currency)}` : `Over by ${maskMoney(Math.abs(b.remaining), b.currency)}`} · Limit {maskMoney(b.available, b.currency)}
                </Text>
              </View>
            )) : (
              <View style={{ paddingVertical: 14 }}>
                <EmptyState ctx={ctx} text="No monthly budgets configured yet. Set category limits to spot overspending early." />
                <PrimaryButton ctx={ctx} label="Set first budget" onPress={() => { E.setTab("Planning"); E.setPlanningView("budgets"); }} />
              </View>
            )}
          </Glass>
        </View>

        <View style={ctx.s.bentoCol}>
          <Section ctx={ctx} title="Bills, Lending & Goals" right="Planning" onPress={() => E.setTab("Planning")} />
          <Glass ctx={ctx} style={ctx.s.card}>
            <Row
              ctx={ctx}
              icon={CreditCard}
              title="Upcoming Bills"
              sub={unpaidUpcomingBills.length ? `Due within 7 days: ${maskMoney(E.dueThisWeek)} · ${E.overdueBills.length} overdue` : "No recurring bills scheduled yet"}
              amount={unpaidUpcomingBills.length ? `${unpaidUpcomingBills.length} active` : "Add bill"}
              onPress={() => { E.setTab("Planning"); E.setPlanningView("bills"); }}
            />
            <Row
              ctx={ctx}
              icon={Wallet}
              title="Personal Lending"
              sub={E.dues.length ? `Owed to you ${maskMoney(E.owed)} · You owe ${maskMoney(E.owe)}` : "No lending records yet"}
              amount={`${E.dues.filter((d) => d.amount > d.paid).length} open`}
              onPress={() => { E.setTab("Activity"); E.setActivityView("lending"); }}
            />
            <Row
              ctx={ctx}
              icon={Sparkles}
              title="Savings & Goals"
              sub={E.goals.length ? `${activeGoalsList.length} active goal(s) · ${goalPct}% funded overall` : "No goals created yet"}
              amount={E.goals.length ? `${maskMoney(E.availableSavings)}/mo` : "Add goal"}
              onPress={() => { E.setTab("Planning"); E.setPlanningView("goals"); }}
            />
            <Row
              ctx={ctx}
              icon={ShieldCheck}
              title="Financial Health"
              sub={health.available ? `Rated ${health.grade} (${health.configuredFactorCount}/5 factors scored)` : "Insufficient records — add accounts or income to score"}
              amount={health.available && health.score !== null ? `${health.score}/100` : "Not scored"}
              color={health.available && (health.score || 0) >= 75 ? ctx.T.link : ctx.T.onSurfaceVariant}
              onPress={() => { E.setTab("Wealth"); E.setWealthView("health"); }}
            />
          </Glass>
        </View>
      </View>

      {/* 4. Recent Activity & Quick Add */}
      {E.accounts.length > 0 && thoughtCard}

      <Section ctx={ctx} title="Recent activity" right="See all" onPress={() => { E.setTab("Activity"); E.setActivityView("ledger"); }} />
      <Glass ctx={ctx} style={[ctx.s.card, { marginBottom: 14 }]}>
        {E.tx.slice(0, 6).map((t) => <TxRow key={t.id} ctx={ctx} E={E} t={t} />)}
        {!E.tx.length && (
          <View style={{ paddingVertical: 14 }}>
            <EmptyState ctx={ctx} text={E.accounts.length ? "No transactions yet. Log your first income or expense to populate cash flow." : "Add an account above before recording transactions."} />
            <PrimaryButton ctx={ctx} label={E.accounts.length ? "Record first transaction" : "Add account"} onPress={() => { if (E.accounts.length) E.openQuickAdd(""); else { E.setTab("Activity"); E.setActivityView("accounts"); } }} />
          </View>
        )}
      </Glass>

      {/* 5. Secondary Analytical Charts & Breakdowns (Collapsible on smaller screens) */}
      <Accordion ctx={ctx} title="Charts, Top Categories & Portfolio Analytics" defaultOpen={ctx.layout.isDesktop}>
        <View style={{ gap: 14 }}>
          <View>
            <View style={[ctx.s.herotop, { marginBottom: 8 }]}>
              <Text style={ctx.s.title}>Cash flow trend ({timeframeLabel[timeframe]})</Text>
              <Pressable accessibilityRole="button" onPress={() => E.setSubpage("Reports")}>
                <Text style={ctx.s.link}>Full report →</Text>
              </Pressable>
            </View>
            <CashflowTrendChart
              ctx={ctx}
              data={period.trendSeries.map((s) => ({ key: s.label, label: s.label, income: s.income, expense: s.spent }))}
            />
          </View>

          <View style={{ borderTopWidth: 1, borderTopColor: ctx.T.divider, paddingTop: 12 }}>
            <View style={[ctx.s.herotop, { marginBottom: 6 }]}>
              <Text style={ctx.s.title}>Top spending categories</Text>
              <Pressable accessibilityRole="button" onPress={() => { E.setTab("Activity"); E.setActivityView("categories"); }}>
                <Text style={ctx.s.link}>Categories →</Text>
              </Pressable>
            </View>
            {(period.categoryTotals.length ? period.categoryTotals : E.catTotals).length ? (period.categoryTotals.length ? period.categoryTotals : E.catTotals).slice(0, 5).map(([n, v], i) => (
              <View key={n} style={ctx.s.cat}>
                <View style={ctx.s.herotop}>
                  <Text style={ctx.s.title}>{n}</Text>
                  <Text style={ctx.s.value}>{maskMoney(v)} · {Math.round(periodSpent ? (v / periodSpent) * 100 : 0)}%</Text>
                </View>
                <Bar ctx={ctx} value={periodSpent ? (v / periodSpent) * 100 : 0} color={i % 2 === 0 ? ctx.T.primary : ctx.T.onSurface} />
              </View>
            )) : <EmptyState ctx={ctx} text="No categorized expenses in this period yet." />}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => { E.setTab("Wealth"); E.setWealthView("portfolio"); }}
            style={{ borderTopWidth: 1, borderTopColor: ctx.T.divider, paddingTop: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
          >
            <View style={{ flex: 1 }}>
              <Text style={ctx.s.title}>Investments & Portfolio</Text>
              <Text style={ctx.s.meta}>{E.assets.length ? `${E.assets.length} holding(s) · Manual value ${maskMoney(nw.investmentAssets)}` : "No investment holdings tracked yet"}</Text>
            </View>
            <Text style={ctx.s.link}>Open Wealth →</Text>
          </Pressable>
        </View>
      </Accordion>
    </>
  );
}

export function TxRow({ ctx, E, t }: { ctx: ScreenProps["ctx"]; E: ScreenProps["E"]; t: Tx }) {
  const account = E.accounts.find((item) => item.id === t.accountId);
  const accountLabel = account ? `${account.name}${account.accountMask ? ` · ••${account.accountMask}` : ""}` : t.accountName || "Account";
  const sourceLabel = t.source === "sms" ? "Reviewed SMS" : t.source === "csv" ? "CSV" : t.source === "bill_payment" ? "Bill" : "Manual";
  const statusPrefix = t.status === "pending" ? "Pending · " : "";
  const hasSeparateMerchant = Boolean(t.merchant && t.merchant.trim() && t.merchant.trim().toLowerCase() !== t.title.trim().toLowerCase());
  const amountText = E.privacyHideBalances ? "••••" : ((t.kind === "income" ? "+" : t.kind === "transfer" ? "↔ " : "−") + ctx.money(t.amount, t.currency));
  return (
    <Row
      ctx={ctx}
      title={hasSeparateMerchant ? t.merchant! : t.title}
      sub={`${hasSeparateMerchant ? `${t.title} · ` : ""}${statusPrefix}${t.category} · ${accountLabel} · ${sourceLabel} · ${ctx.fmtDate(t.date)}${t.tags?.length ? ` · #${t.tags.join(" #")}` : ""}`}
      amount={amountText}
      color={t.status === "pending" ? ctx.T.warning : t.kind === "income" ? ctx.T.link : ctx.T.onSurface}
      icon={t.kind === "income" ? ArrowDownLeft : t.kind === "transfer" ? ArrowLeftRight : ArrowUpRight}
      onPress={() => { E.setSelected(t); E.setSubpage("Transaction detail"); }}
    />
  );
}

// ---------------- All Transactions (grouped, search + filters) ----------------
export function TransactionsScreen({ E, ctx }: ScreenProps) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [sourceFilter, setSourceFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [tagFilter, setTagFilter] = useState("");
  const [accountFilter, setAccountFilter] = useState("All");
  const [datePreset, setDatePreset] = useState("All time");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<"Newest" | "Oldest" | "Highest" | "Lowest">("Newest");
  const [serverRows, setServerRows] = useState<Tx[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState("");
  const requestVersion = useRef(0);

  const now = new Date();
  const thisMonthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthStart = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}-01`;
  const lastMonthEnd = `${now.getFullYear()}-${String(now.getMonth()).padStart(2, "0")}-${String(new Date(now.getFullYear(), now.getMonth(), 0).getDate()).padStart(2, "0")}`;

  const rawStart = datePreset === "This month" ? thisMonthStart : datePreset === "Last month" ? lastMonthStart : datePreset === "Custom" ? customStart : "";
  const rawEnd = datePreset === "Last month" ? lastMonthEnd : datePreset === "Custom" ? customEnd : "";
  const startDate = !rawStart || isValidIsoDate(rawStart) ? rawStart : "";
  const endDate = !rawEnd || isValidIsoDate(rawEnd) ? rawEnd : "";
  const invalidCustomRange = datePreset === "Custom" && Boolean((rawStart && !isValidIsoDate(rawStart)) || (rawEnd && !isValidIsoDate(rawEnd)) || (startDate && endDate && startDate > endDate));

  const sourceValue: Record<string, string> = { Manual: "manual", CSV: "csv", "Reviewed SMS": "sms", "Bill payment": "bill_payment" };
  const categoryOptions = [...new Set([...E.categories.map((c) => c.name), ...E.tx.map((item) => item.category)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filters = {
    search: q.trim(),
    type: filter === "All" ? "" : filter.toLowerCase(),
    category: categoryFilter === "All" ? "" : categoryFilter,
    source: sourceFilter === "All" ? "" : sourceValue[sourceFilter] || "",
    status: statusFilter === "All" ? "" : statusFilter.toLowerCase(),
    tag: tagFilter.trim().replace(/^#/, "").toLowerCase(),
    accountId: accountFilter === "All" ? "" : accountFilter,
    startDate,
    endDate,
  };
  const filterKey = JSON.stringify(filters);

  const fromRow = (raw: any): Tx => {
    const account = E.accounts.find((item) => item.id === raw.account_id);
    return {
      id: raw.id, title: raw.description || raw.category || "Transaction", category: raw.category || "Other",
      amount: Number(raw.amount), currency: raw.currency || account?.currency || E.currency,
      toAmount: raw.to_amount == null ? undefined : Number(raw.to_amount), toCurrency: raw.to_currency,
      exchangeRate: raw.exchange_rate == null ? undefined : Number(raw.exchange_rate), kind: raw.type,
      date: String(raw.date || "").slice(0, 10), note: raw.note || "", accountId: raw.account_id,
      accountName: account?.name, accountMask: account?.accountMask || null,
      toAccountId: raw.to_account_id, toAccountName: E.accounts.find((item) => item.id === raw.to_account_id)?.name,
      source: raw.source || "manual",
      merchant: raw.merchant || "",
      tags: Array.isArray(raw.tags) ? raw.tags : [],
      status: raw.status === "pending" ? "pending" : "completed",
      isRecurring: Boolean(raw.is_recurring),
      attachmentNote: raw.attachment_note || "",
    };
  };

  const loadPage = async (nextPage: number) => {
    if (!E.cloud || E.offline || invalidCustomRange) return;
    const version = requestVersion.current;
    setLoading(true); setServerError("");
    try {
      const result = await rest.apiTransactionPage({ ...filters, page: nextPage, limit: 40 });
      if (version !== requestVersion.current) return;
      const mapped = result.data.map(fromRow);
      setServerRows((previous) => nextPage === 1 ? mapped : [...previous, ...mapped]);
      setTotal(result.total); setPage(nextPage); setHasMore(result.hasMore);
    } catch (error: any) {
      if (version === requestVersion.current) setServerError(error?.message || "Could not load transaction history.");
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  };

  useEffect(() => {
    requestVersion.current += 1;
    const version = requestVersion.current;
    if (invalidCustomRange) {
      setServerError("Enter valid YYYY-MM-DD dates (start <= end).");
      return;
    }
    if (!E.cloud || E.offline) {
      const local = E.tx.filter((item) => (!filters.type || item.kind === filters.type)
        && (!filters.category || item.category === filters.category)
        && (!filters.source || item.source === filters.source)
        && (!filters.status || (item.status || "completed") === filters.status)
        && (!filters.tag || (item.tags || []).includes(filters.tag))
        && (!filters.accountId || item.accountId === filters.accountId)
        && (!filters.startDate || item.date >= filters.startDate)
        && (!filters.endDate || item.date <= filters.endDate)
        && (item.title + " " + (item.merchant || "") + " " + item.category + " " + (item.note || "")).toLowerCase().includes(filters.search.toLowerCase()))
        .sort((a, b) => b.date.localeCompare(a.date));
      setServerRows(local.slice(0, 40)); setTotal(local.length); setHasMore(false); setLoading(false); setServerError("");
      return;
    }
    setServerRows([]); setTotal(0); setHasMore(false); setPage(1);
    const timer = setTimeout(() => { if (requestVersion.current === version) void loadPage(1); }, 280);
    return () => clearTimeout(timer);
  }, [filterKey, invalidCustomRange, E.cloud, E.offline, E.tx]);

  const list = useMemo(() => {
    const sorted = [...serverRows];
    if (sortBy === "Oldest") sorted.sort((a, b) => a.date.localeCompare(b.date));
    else if (sortBy === "Highest") sorted.sort((a, b) => b.amount - a.amount);
    else if (sortBy === "Lowest") sorted.sort((a, b) => a.amount - b.amount);
    else sorted.sort((a, b) => b.date.localeCompare(a.date));
    return sorted;
  }, [serverRows, sortBy]);
  const groups = useMemo(() => {
    if (sortBy === "Highest" || sortBy === "Lowest") {
      return list.length ? [[sortBy === "Highest" ? "Sorted by highest amount" : "Sorted by lowest amount", list] as [string, Tx[]]] : [];
    }
    const m: Record<string, Tx[]> = {};
    list.forEach((t) => { const k = ctx.fmtDate(t.date); (m[k] = m[k] || []).push(t); });
    return Object.entries(m);
  }, [list, sortBy, ctx]);

  const accountLabel = (id: string) => {
    const account = E.accounts.find((item) => item.id === id);
    return account ? formatAccountLabel(account, E.accounts) : "All accounts";
  };
  const activeFilterCount =
    (categoryFilter !== "All" ? 1 : 0) +
    (accountFilter !== "All" ? 1 : 0) +
    (datePreset !== "All time" ? 1 : 0) +
    (sourceFilter !== "All" ? 1 : 0) +
    (statusFilter !== "All" ? 1 : 0) +
    (tagFilter.trim() ? 1 : 0);
  const resetFilters = () => {
    setFilter("All");
    setCategoryFilter("All");
    setAccountFilter("All");
    setDatePreset("All time");
    setCustomStart("");
    setCustomEnd("");
    setSourceFilter("All");
    setStatusFilter("All");
    setTagFilter("");
  };

  return (
    <>
      <Header ctx={ctx} title="Transactions" sub={`${total} total`} />
      <View style={[ctx.s.amountBox, { height: 48, borderRadius: RADII.full }]}>
        <Search size={16} color={ctx.T.onSurfaceVariant} />
        <TextInput
          accessibilityLabel="Search transactions"
          value={q}
          onChangeText={setQ}
          placeholder="Search merchant, category, or note…"
          placeholderTextColor={ctx.T.outline}
          style={{ flex: 1, color: ctx.T.onSurface, ...TYPOGRAPHY.bodyMd }}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Chips ctx={ctx} options={["All", "Expense", "Income", "Transfer"]} value={filter} onChange={setFilter} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: filtersOpen }}
            onPress={() => setFiltersOpen((v) => !v)}
            style={[ctx.s.kindTile, (filtersOpen || activeFilterCount > 0) && ctx.s.kindActive, { flexDirection: "row", gap: 6 }]}
          >
            <SlidersHorizontal size={14} color={filtersOpen || activeFilterCount > 0 ? ctx.T.onPrimary : ctx.T.onSurface} />
            <Text style={{ ...TYPOGRAPHY.labelSm, color: filtersOpen || activeFilterCount > 0 ? ctx.T.onPrimary : ctx.T.onSurface }}>
              {activeFilterCount > 0 ? `Filters (${activeFilterCount})` : "Filters"}
            </Text>
          </Pressable>
          {(activeFilterCount > 0 || filter !== "All") && (
            <Pressable accessibilityRole="button" onPress={resetFilters} hitSlop={8}>
              <Text style={ctx.s.link}>Reset</Text>
            </Pressable>
          )}
        </View>
      </View>
      {filtersOpen && (
        <Glass ctx={ctx} tone="low" style={{ marginTop: 6, marginBottom: 8 }}>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Category</Text>
          <Chips ctx={ctx} options={["All categories", ...categoryOptions]} value={categoryFilter === "All" ? "All categories" : categoryFilter} onChange={(value) => setCategoryFilter(value === "All categories" ? "All" : value)} />
          <Text style={[ctx.s.meta, { marginTop: 6, marginBottom: 4, fontWeight: "600" }]}>Account</Text>
          <Chips ctx={ctx} options={["All accounts", ...E.accounts.map((account) => accountLabel(account.id))]} value={accountFilter === "All" ? "All accounts" : accountLabel(accountFilter)} onChange={(value) => setAccountFilter(value === "All accounts" ? "All" : E.accounts.find((account) => accountLabel(account.id) === value)?.id || "All")} />
          <Text style={[ctx.s.meta, { marginTop: 6, marginBottom: 4, fontWeight: "600" }]}>Date range</Text>
          <Chips ctx={ctx} options={["All time", "This month", "Last month", "Custom"]} value={datePreset} onChange={setDatePreset} />
          {datePreset === "Custom" && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <View style={{ flex: 1, minWidth: 140 }}><DateField ctx={ctx} label="From" value={customStart} onChangeText={setCustomStart} /></View>
              <View style={{ flex: 1, minWidth: 140 }}><DateField ctx={ctx} label="To" value={customEnd} onChangeText={setCustomEnd} /></View>
            </View>
          )}
          <Text style={[ctx.s.meta, { marginTop: 6, marginBottom: 4, fontWeight: "600" }]}>Source</Text>
          <Chips ctx={ctx} options={["All", "Manual", "CSV", "Reviewed SMS", "Bill payment"]} value={sourceFilter} onChange={setSourceFilter} />
          <Text style={[ctx.s.meta, { marginTop: 6, marginBottom: 4, fontWeight: "600" }]}>Status</Text>
          <Chips ctx={ctx} options={["All", "Completed", "Pending"]} value={statusFilter} onChange={setStatusFilter} />
          <Text style={[ctx.s.meta, { marginTop: 6, marginBottom: 4, fontWeight: "600" }]}>Sort order</Text>
          <Chips ctx={ctx} options={["Newest", "Oldest", "Highest", "Lowest"]} value={sortBy} onChange={(v) => setSortBy(v as any)} />
          <Field ctx={ctx} label="Tag filter" value={tagFilter} onChangeText={setTagFilter} placeholder="e.g. food, travel" />
        </Glass>
      )}
      {E.offline && <Text style={ctx.s.help}>Showing locally cached history. Reconnect to load older filtered pages.</Text>}
      {!!serverError && <Text accessibilityRole="alert" style={[ctx.s.help, { color: ctx.T.error }]}>{serverError}</Text>}
      {groups.map(([day, items]) => (
        <View key={day}>
          <Text style={[ctx.s.eyebrow, { marginTop: 14 }]}>{day}</Text>
          <Glass ctx={ctx} style={ctx.s.card}>
            {items.map((t) => <TxRow key={t.id} ctx={ctx} E={E} t={t} />)}
          </Glass>
        </View>
      ))}
      {hasMore && (
        <Pressable accessibilityRole="button" style={ctx.s.ghostBtn} disabled={loading} onPress={() => { void loadPage(page + 1); }}>
          <Text style={{ ...TYPOGRAPHY.labelLg, color: ctx.T.onSurface }}>{loading ? "Loading…" : `Load more (${Math.max(0, total - list.length)} remaining)`}</Text>
        </Pressable>
      )}
      {loading && !list.length && <Text style={ctx.s.help}>Loading transactions…</Text>}
      {!groups.length && !loading && (
        <Glass ctx={ctx} style={{ marginTop: 12 }}>
          <EmptyState
            ctx={ctx}
            text={E.tx.length === 0 ? "No transactions yet. Record income, expenses, or transfers to start tracking cash flow." : "Nothing matches the current search or filters."}
          />
          {E.tx.length === 0 ? (
            <PrimaryButton ctx={ctx} label="Record first transaction" onPress={() => E.setSubpage("Add transaction")} />
          ) : (
            <GhostButton ctx={ctx} label="Reset search & filters" onPress={() => { setQ(""); resetFilters(); }} />
          )}
        </Glass>
      )}
    </>
  );
}

// ---------------- Transaction Detail + Full Edit + Delete ----------------
export function TransactionDetailScreen({ E, ctx }: ScreenProps) {
  const t: Tx = E.selected;
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<Tx["kind"]>(t?.kind || "expense");
  const [accountId, setAccountId] = useState(t?.accountId || E.accounts[0]?.id || "");
  const [toAccountId, setToAccountId] = useState(t?.toAccountId || E.accounts.find((a) => a.id !== t?.accountId)?.id || "");
  const [title, setTitle] = useState(t?.title || "");
  const [amount, setAmount] = useState(String(t?.amount || ""));
  const [receivedAmount, setReceivedAmount] = useState(String(t?.toAmount || t?.amount || ""));
  const [category, setCategory] = useState(t?.category || "Other");
  const [date, setDate] = useState(t?.date || ctx.iso());
  const [note, setNote] = useState(t?.note || "");
  const [merchant, setMerchant] = useState(t?.merchant || "");
  const [tagsRaw, setTagsRaw] = useState((t?.tags || []).join(", "));
  const [status, setStatus] = useState<"completed" | "pending">(t?.status === "pending" ? "pending" : "completed");
  const [isRecurring, setIsRecurring] = useState(Boolean(t?.isRecurring));
  const [attachmentNote, setAttachmentNote] = useState(t?.attachmentNote || "");

  useEffect(() => {
    if (!t) return;
    setEditing(false);
    setKind(t.kind);
    setAccountId(t.accountId || E.accounts[0]?.id || "");
    setToAccountId(t.toAccountId || E.accounts.find((a) => a.id !== t.accountId)?.id || "");
    setTitle(t.title);
    setAmount(String(t.amount));
    setReceivedAmount(String(t.toAmount || t.amount));
    setCategory(t.category);
    setDate(t.date);
    setNote(t.note || "");
    setMerchant(t.merchant || "");
    setTagsRaw((t.tags || []).join(", "));
    setStatus(t.status === "pending" ? "pending" : "completed");
    setIsRecurring(Boolean(t.isRecurring));
    setAttachmentNote(t.attachmentNote || "");
  }, [t?.id]);

  if (!t) return null;
  const acc = E.accounts.find((a) => a.id === t.accountId);
  const destination = E.accounts.find((a) => a.id === t.toAccountId);
  const editSource = E.accounts.find((a) => a.id === accountId);
  const editDest = E.accounts.find((a) => a.id === toAccountId);
  const accountLabel = (a: (typeof E.accounts)[number]) => formatAccountLabel(a, E.accounts);
  const catOptions = kind === "income"
    ? [...new Set([...E.categories.filter((c) => c.type === "income").map((c) => c.name), ...DEFAULT_INCOME_CATS])]
    : [...new Set([...E.categories.filter((c) => c.type === "expense").map((c) => c.name), ...DEFAULT_EXPENSE_CATS])];

  if (editing) {
    const isCrossCurrencyTransfer = kind === "transfer" && editSource && editDest && editDest.currency !== editSource.currency;
    const valid = Boolean(title.trim()) && Number(amount) > 0 && isValidIsoDate(date) && Boolean(editSource)
      && (kind !== "transfer" || (Boolean(editDest) && editDest!.id !== editSource!.id && (!isCrossCurrencyTransfer || Number(receivedAmount) > 0)));
    return (
      <>
        <Header ctx={ctx} title="Edit transaction" sub="Update type, account, amount, category, or date." />
        <Glass ctx={ctx}>
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Type</Text>
          <Chips ctx={ctx} options={["expense", "income", "transfer"]} value={kind} onChange={(v) => setKind(v as Tx["kind"])} />
          <Field ctx={ctx} label="Title" value={title} onChangeText={setTitle} />
          <AmountField ctx={ctx} symbol={editSource?.currency || t.currency} value={amount} onChangeText={setAmount} />
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>{kind === "transfer" ? "From account" : "Account"}</Text>
          <Chips ctx={ctx} options={E.accounts.map(accountLabel)} value={editSource ? accountLabel(editSource) : ""} onChange={(lbl) => {
            const picked = E.accounts.find((a) => accountLabel(a) === lbl);
            if (picked) {
              setAccountId(picked.id);
              if (toAccountId === picked.id) setToAccountId(E.accounts.find((a) => a.id !== picked.id)?.id || "");
            }
          }} />
          {kind === "transfer" && (
            <>
              <Text style={[ctx.s.meta, { marginBottom: 4 }]}>To account</Text>
              <Chips ctx={ctx} options={E.accounts.filter((a) => a.id !== accountId).map(accountLabel)} value={editDest ? accountLabel(editDest) : ""} onChange={(lbl) => setToAccountId(E.accounts.find((a) => a.id !== accountId && accountLabel(a) === lbl)?.id || "")} />
              {isCrossCurrencyTransfer && (
                <>
                  <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Amount received ({editDest!.currency})</Text>
                  <AmountField ctx={ctx} symbol={editDest!.currency} value={receivedAmount} onChangeText={setReceivedAmount} />
                  {Number(amount) > 0 && Number(receivedAmount) > 0 && (
                    <Text style={ctx.s.meta}>Rate: 1 {editSource!.currency} = {(Number(receivedAmount) / Number(amount)).toFixed(6)} {editDest!.currency}</Text>
                  )}
                </>
              )}
            </>
          )}
          {kind !== "transfer" && (
            <>
              <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Category</Text>
              <Chips ctx={ctx} options={catOptions.slice(0, 10)} value={category} onChange={setCategory} />
            </>
          )}
          <DateField ctx={ctx} label="Date" value={date} onChangeText={setDate} />
          <Field ctx={ctx} label="Merchant" value={merchant} onChangeText={setMerchant} placeholder="Optional merchant name" />
          <Field ctx={ctx} label="Tags (comma-separated)" value={tagsRaw} onChangeText={setTagsRaw} placeholder="food, work" />
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Status</Text>
          <Chips ctx={ctx} options={["completed", "pending"]} value={status} onChange={(v) => setStatus(v as "completed" | "pending")} />
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Recurring</Text>
          <Chips ctx={ctx} options={["One-time", "Recurring"]} value={isRecurring ? "Recurring" : "One-time"} onChange={(v) => setIsRecurring(v === "Recurring")} />
          <Field ctx={ctx} label="Receipt / attachment reference" value={attachmentNote} onChangeText={setAttachmentNote} placeholder="Invoice ID or URL note" />
          <Field ctx={ctx} label="Note" value={note} onChangeText={setNote} multiline placeholder="Optional note" />
          <PrimaryButton
            ctx={ctx}
            label="Save changes"
            disabled={!valid}
            onPress={() => E.editTx(t.id, {
              title: title.trim(),
              kind,
              accountId,
              toAccountId: kind === "transfer" ? toAccountId : null,
              currency: editSource?.currency || t.currency,
              amount: Number(amount),
              category: kind === "transfer" ? "Transfer" : category,
              date,
              note,
              merchant: merchant.trim(),
              tags: tagsRaw.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
              status,
              isRecurring,
              attachmentNote: attachmentNote.trim(),
              toAmount: kind === "transfer" ? (isCrossCurrencyTransfer ? Number(receivedAmount) : Number(amount)) : undefined,
              exchangeRate: isCrossCurrencyTransfer ? Number(receivedAmount) / Number(amount) : undefined,
            })}
          />
          <GhostButton ctx={ctx} label="Cancel" onPress={() => setEditing(false)} />
        </Glass>
      </>
    );
  }

  return (
    <>
      <Header ctx={ctx} title="Transaction detail" sub={t.kind === "expense" ? "Money going out" : t.kind === "income" ? "Money coming in" : "Moving between accounts"} />
      <Glass ctx={ctx}>
        <Text style={[ctx.s.statBig, { color: t.kind === "income" ? ctx.T.link : ctx.T.onSurface }]}>
          {(t.kind === "income" ? "+" : t.kind === "transfer" ? "↔ " : "−") + ctx.money(t.amount, t.currency)}
        </Text>
        <Text style={[ctx.s.title, { marginTop: 4 }]}>{t.title}</Text>
        <Row ctx={ctx} title="Type" sub="Record kind" amount={cap(t.kind)} />
        <Row ctx={ctx} title="Category" sub="Spending bucket" amount={t.category} />
        <Row ctx={ctx} title="Date" sub="When it happened" amount={ctx.fmtDate(t.date)} />
        <Row ctx={ctx} title="Account" sub={`${acc?.institutionName || cap(acc?.type || "account")}${acc?.accountMask ? ` · ••${acc.accountMask}` : ""}`} amount={acc ? acc.name : t.accountName || "Account"} icon={CreditCard} />
        {t.kind === "transfer" && (
          <>
            <Row ctx={ctx} title="To account" sub="Transfer destination" amount={destination?.name || t.toAccountName || "Account"} icon={CreditCard} />
            <Row ctx={ctx} title="Amount received" sub={t.exchangeRate ? `Rate 1 ${t.currency} = ${t.exchangeRate.toFixed(6)} ${t.toCurrency || destination?.currency || ""}` : "Same currency"} amount={ctx.money(t.toAmount ?? t.amount, t.toCurrency || destination?.currency || t.currency)} />
          </>
        )}
        <Row ctx={ctx} title="Recorded via" sub="Transaction source" amount={t.source === "sms" ? "Reviewed SMS" : t.source === "csv" ? "CSV import" : t.source === "bill_payment" ? "Bill payment" : "Manual entry"} />
        <Row ctx={ctx} title="Status" sub={t.status === "pending" ? "Pending transactions do not change account balances yet" : "Cleared and reflected in balances"} amount={cap(t.status || "completed")} />
        {!!t.merchant && <Row ctx={ctx} title="Merchant" sub="Recognized payee" amount={t.merchant} />}
        {!!t.tags?.length && <Row ctx={ctx} title="Tags" sub={t.tags.map((tag) => `#${tag}`).join(" ")} amount={`${t.tags.length} tag(s)`} />}
        {t.isRecurring && <Row ctx={ctx} title="Cadence" sub="Flagged as recurring" amount="Recurring" />}
        {!!t.attachmentNote && <Row ctx={ctx} title="Attachment reference" sub={t.attachmentNote} amount="Saved" />}
        {!!t.note && <Row ctx={ctx} title="Note" sub={t.note} amount="" />}
        <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
          <Pressable style={[ctx.s.save, { flex: 1, marginTop: 0 }]} onPress={() => setEditing(true)}>
            <Pencil size={15} color={ctx.T.onPrimary} /><Text style={ctx.s.saveText}>Edit</Text>
          </Pressable>
          <Pressable
            style={[ctx.s.deleteButton, { flex: 1, marginTop: 0, flexDirection: "row", gap: 6 }]}
            onPress={() => E.openConfirm("Delete transaction?", `Permanently delete "${t.title}" and reverse its account balance change?`, [
              { label: "Delete transaction", tone: "danger", onPress: () => E.deleteTx(t.id) },
              { label: "Cancel", tone: "neutral", onPress: () => {} },
            ])}
          >
            <Trash2 size={15} color={ctx.T.onErrorContainer} /><Text style={{ ...TYPOGRAPHY.labelLg, color: ctx.T.onErrorContainer }}>Delete</Text>
          </Pressable>
        </View>
      </Glass>
    </>
  );
}

// ---------------- Add Transaction ----------------
export function AddTransactionScreen({ E, ctx }: ScreenProps) {
  const [kind, setKind] = useState("Expense");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Food & Dining");
  const [accountId, setAccountId] = useState(E.accounts[0]?.id || "");
  const [toAccountId, setToAccountId] = useState(E.accounts[1]?.id || "");
  const [toAmount, setToAmount] = useState("");
  const [date, setDate] = useState(ctx.iso());
  const [note, setNote] = useState("");
  const [merchant, setMerchant] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [status, setStatus] = useState<"completed" | "pending">("completed");
  const [isRecurring, setIsRecurring] = useState(false);
  const [attachmentNote, setAttachmentNote] = useState("");

  const catOptions = useMemo(() => {
    const dbCats = E.categories.filter((c) => c.type === kind.toLowerCase()).map((c) => c.name);
    const defaults = kind === "Income" ? DEFAULT_INCOME_CATS : DEFAULT_EXPENSE_CATS;
    return [...new Set([...dbCats, ...defaults])].slice(0, 12);
  }, [E.categories, kind]);

  const sourceAccount = E.accounts.find((a) => a.id === accountId);
  const targetAccount = E.accounts.find((a) => a.id === toAccountId);
  useEffect(() => {
    if (!E.accounts.some((account) => account.id === accountId)) setAccountId(E.accounts[0]?.id || "");
    if (toAccountId === accountId || !E.accounts.some((account) => account.id === toAccountId)) setToAccountId(E.accounts.find((account) => account.id !== accountId)?.id || "");
  }, [E.accounts, accountId, toAccountId]);

  const accountLabel = (account: (typeof E.accounts)[number]) => formatAccountLabel(account, E.accounts);
  const submit = async () => {
    const amt = Number(amount) || 0;
    const payload = {
      kind: kind as any,
      name,
      amount: amt,
      extra: kind === "Transfer" ? "Transfer" : category,
      date,
      accountId,
      toAccountId,
      toAmount: Number(toAmount) || undefined,
      exchangeRate: targetAccount && sourceAccount && targetAccount.currency !== sourceAccount.currency ? Number(toAmount) / Number(amount) : undefined,
      note,
      merchant: merchant.trim(),
      tags: tagsRaw.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
      status,
      isRecurring,
      attachmentNote: attachmentNote.trim(),
    };
    const saveNow = () => { void E.quickAdd(payload); };
    if (E.cloud && !E.offline && amt > 0) {
      try {
        const res = await rest.apiCheckDuplicateTransaction({
          amount: amt,
          type: kind.toLowerCase(),
          date,
          account_id: accountId || undefined,
          description: name,
        });
        if (res.potentialDuplicates?.length) {
          E.openConfirm(
            "Possible duplicate transaction",
            `Found ${res.potentialDuplicates.length} existing transaction(s) for ${amt} on ${date}. Save anyway?`,
            [
              { label: "Save anyway", tone: "primary", onPress: saveNow },
              { label: "Cancel", tone: "neutral", onPress: () => {} },
            ],
          );
          return;
        }
      } catch {
        // Proceed cleanly if duplicate check endpoint is unreachable
      }
    }
    saveNow();
  };

  return (
    <>
      <Header ctx={ctx} title="Add transaction" sub="Record an expense, income or transfer." />
      <Glass ctx={ctx}>
        <Chips ctx={ctx} options={["Expense", "Income", "Transfer"]} value={kind} onChange={(k) => { setKind(k); setCategory(k === "Income" ? "Salary" : "Food & Dining"); }} />
        <Field ctx={ctx} label="Description" value={name} onChangeText={setName} placeholder={kind === "Income" ? "e.g. Freelance payment" : "e.g. Groceries"} />
        <AmountField ctx={ctx} symbol={sourceAccount?.currency || E.currency} value={amount} onChangeText={setAmount} />
        {kind !== "Transfer" && (
          <>
            <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Category</Text>
            <Chips ctx={ctx} options={catOptions} value={category} onChange={setCategory} />
          </>
        )}
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>From account</Text>
        {E.accounts.length ? (
          <Chips ctx={ctx} options={E.accounts.map(accountLabel)} value={sourceAccount ? accountLabel(sourceAccount) : ""} onChange={(label) => setAccountId(E.accounts.find((account) => accountLabel(account) === label)?.id || "")} />
        ) : (
          <View style={{ marginBottom: 12 }}>
            <Text style={ctx.s.meta}>No accounts yet. Add a bank, card, or cash account first.</Text>
            <Pressable accessibilityRole="button" onPress={() => E.setSubpage("Accounts")} style={{ paddingVertical: 10 }}><Text style={ctx.s.link}>Create an account</Text></Pressable>
          </View>
        )}
        {kind === "Transfer" && (
          <>
            <Text style={[ctx.s.meta, { marginBottom: 4 }]}>To account</Text>
            <Chips ctx={ctx} options={E.accounts.filter((a) => a.id !== accountId).map(accountLabel)} value={targetAccount ? accountLabel(targetAccount) : ""} onChange={(label) => setToAccountId(E.accounts.find((account) => account.id !== accountId && accountLabel(account) === label)?.id || "")} />
            {!!targetAccount && !!sourceAccount && targetAccount.currency !== sourceAccount.currency && (
              <>
                <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Amount received ({targetAccount.currency})</Text>
                <AmountField ctx={ctx} symbol={targetAccount.currency} value={toAmount} onChangeText={setToAmount} />
                {!!Number(amount) && !!Number(toAmount) && <Text style={ctx.s.meta}>Exchange rate: 1 {sourceAccount.currency} = {(Number(toAmount) / Number(amount)).toFixed(6)} {targetAccount.currency}</Text>}
              </>
            )}
          </>
        )}
        <DateField ctx={ctx} label="Date" value={date} onChangeText={setDate} />
        <Field ctx={ctx} label="Merchant (optional)" value={merchant} onChangeText={setMerchant} placeholder="e.g. Swiggy" />
        <Field ctx={ctx} label="Tags (comma-separated)" value={tagsRaw} onChangeText={setTagsRaw} placeholder="food, work" />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Status</Text>
        <Chips ctx={ctx} options={["completed", "pending"]} value={status} onChange={(v) => setStatus(v as "completed" | "pending")} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Recurring</Text>
        <Chips ctx={ctx} options={["One-time", "Recurring"]} value={isRecurring ? "Recurring" : "One-time"} onChange={(v) => setIsRecurring(v === "Recurring")} />
        <Field ctx={ctx} label="Receipt / attachment note" value={attachmentNote} onChangeText={setAttachmentNote} placeholder="Optional receipt ref" />
        <Field ctx={ctx} label="Note" value={note} onChangeText={setNote} multiline placeholder="Optional" />
        <PrimaryButton ctx={ctx} label="Save transaction" onPress={() => void submit()} disabled={!name.trim() || !Number(amount) || !isValidIsoDate(date) || !E.accounts.length || (kind === "Transfer" && E.accounts.length < 2)} />
      </Glass>
    </>
  );
}

// ---------------- Accounts ----------------
export function AccountsScreen({ E, ctx }: ScreenProps) {
  const [sourceKind, setSourceKind] = useState<"brokers" | "cards">("brokers");
  const [catalogue, setCatalogue] = useState<rest.SourceCatalogue>(FALLBACK_CATALOGUE);
  const [formOpen, setFormOpen] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [reconcilingAccountId, setReconcilingAccountId] = useState<string | null>(null);
  const [showAllAudit, setShowAllAudit] = useState(false);
  const [actualBalance, setActualBalance] = useState("");
  const [reconciliationNote, setReconciliationNote] = useState("");
  const [accountName, setAccountName] = useState("");
  const [institutionName, setInstitutionName] = useState("");
  const [accountMask, setAccountMask] = useState("");
  const [accountType, setAccountType] = useState("bank");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [accountCurrency, setAccountCurrency] = useState(E.currency || "INR");

  useEffect(() => {
    if (!E.cloud) return;
    let active = true;
    void rest.apiSourceCatalogue().then((res) => {
      if (active && res?.brokers && res?.cards) setCatalogue(res);
    }).catch(() => {});
    return () => { active = false; };
  }, [E.cloud]);

  const editingAccountHasLinks = useMemo(() => {
    if (!editingAccountId) return false;
    return E.tx.some((item) => item.accountId === editingAccountId || item.toAccountId === editingAccountId)
      || E.bills.some((item) => item.accountId === editingAccountId);
  }, [editingAccountId, E.tx, E.bills]);

  const clearAccountForm = () => {
    setFormOpen(false);
    setEditingAccountId(null); setAccountName(""); setInstitutionName(""); setAccountMask("");
    setAccountType("bank"); setOpeningBalance("0"); setAccountCurrency(E.currency || "INR");
  };
  const startAddingAccount = () => {
    setEditingAccountId(null); setAccountName(""); setInstitutionName(""); setAccountMask("");
    setAccountType("bank"); setOpeningBalance("0"); setAccountCurrency(E.currency || "INR");
    setFormOpen(true);
  };
  const startEditingAccount = (account: (typeof E.accounts)[number]) => {
    setEditingAccountId(account.id); setAccountName(account.name); setInstitutionName(account.institutionName || "");
    setAccountMask(account.accountMask || ""); setAccountType(account.type); setOpeningBalance(String(account.balance)); setAccountCurrency(account.currency);
    setFormOpen(true);
  };
  const saveAccount = async () => {
    const balance = Number(openingBalance);
    if (!accountName.trim() || !Number.isFinite(balance) || !/^[A-Z]{3}$/.test(accountCurrency) || (accountMask && accountMask.length !== 4)) return;
    setAccountBusy(true);
    try {
      const values = { name: accountName.trim(), type: accountType, balance, currency: accountCurrency, institution_name: institutionName.trim(), account_mask: accountMask || null };
      const saved = editingAccountId ? await E.updateAccount(editingAccountId, values) : await E.addAccount(values);
      if (saved) clearAccountForm();
    } finally { setAccountBusy(false); }
  };
  const confirmDeleteAccount = (account: (typeof E.accounts)[number]) => {
    const linkedTransactions = E.tx.filter((transaction) => transaction.accountId === account.id).length;
    const linkedBills = E.bills.filter((bill) => bill.accountId === account.id).length;
    const linkedReconciliations = E.reconciliations.filter((item) => item.account_id === account.id).length;
    E.openConfirm(
      `Delete ${account.name}?`,
      `This permanently deletes ${linkedTransactions} transaction${linkedTransactions === 1 ? "" : "s"} recorded from this account and ${linkedReconciliations} reconciliation record${linkedReconciliations === 1 ? "" : "s"}. ${linkedBills} bill${linkedBills === 1 ? "" : "s"} will lose their account link.`,
      [
        {
          label: "Delete account",
          tone: "danger",
          onPress: async () => {
            setAccountBusy(true);
            try {
              const deleted = await E.removeAccount(account.id);
              if (deleted && editingAccountId === account.id) clearAccountForm();
            } finally { setAccountBusy(false); }
          },
        },
        { label: "Cancel", tone: "neutral", onPress: () => {} },
      ],
    );
  };

  const hasActiveProviders = useMemo(() => {
    return E.connectedSources.length > 0
      || (catalogue.brokers || []).some((b) => b.active)
      || (catalogue.cards || []).some((c) => c.active);
  }, [E.connectedSources, catalogue]);

  return (
    <>
      <View style={[ctx.s.herotop, { marginBottom: 14 }]}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={ctx.s.h1}>Accounts</Text>
          <Text style={ctx.s.sub}>
            Bank, cash & credit balances · {E.lastSyncedAt ? `Synced ${ctx.fmtDate(E.lastSyncedAt.slice(0, 10))}` : "Manual & imported ledger"}
          </Text>
        </View>
        <Pressable accessibilityRole="button" onPress={startAddingAccount} style={[ctx.s.pay, { paddingHorizontal: 14 }]}>
          <Plus size={14} color={ctx.T.onPrimary} />
          <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onPrimary }}>Add account</Text>
        </Pressable>
      </View>

      <Glass ctx={ctx} style={ctx.s.card}>
        {E.accounts.map((account) => {
          const freshIso = (account.updatedAt || E.lastSyncedAt || "").slice(0, 10);
          const typeLabel = account.type === "credit" ? "Credit card" : account.type === "cash" ? "Cash wallet" : "Bank account";
          const balanceNote = account.type === "credit" && account.balance < 0
            ? `Outstanding ${ctx.money(Math.abs(account.balance), account.currency)}`
            : ctx.money(account.balance, account.currency);
          const subLine = `${typeLabel}${account.institutionName ? ` · ${account.institutionName}` : ""} · ${account.currency}${account.accountMask ? ` · ••${account.accountMask}` : ""}${freshIso ? ` · Updated ${ctx.fmtDate(freshIso)}` : ""}`;
          const actions = (
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: ctx.layout.isWide ? "flex-end" : "flex-start", gap: 6 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Reconcile ${account.name} balance`}
                style={[ctx.s.pay, { backgroundColor: ctx.T.primaryContainer }]}
                disabled={accountBusy}
                onPress={() => { setReconcilingAccountId((id) => id === account.id ? null : account.id); setActualBalance(String(account.balance)); setReconciliationNote(""); setShowAllAudit(false); }}
              >
                <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onPrimaryContainer }}>Reconcile</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${account.name}`} style={[ctx.s.pay, { backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant }]} disabled={accountBusy} onPress={() => startEditingAccount(account)}>
                <Pencil size={14} color={ctx.T.onSurface} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${account.name}`} style={[ctx.s.pay, { backgroundColor: ctx.T.errorContainer }]} disabled={accountBusy} onPress={() => confirmDeleteAccount(account)}>
                <Trash2 size={14} color={ctx.T.onErrorContainer} />
              </Pressable>
            </View>
          );
          if (ctx.layout.isWide) {
            return (
              <Row
                key={account.id} ctx={ctx} title={account.name}
                sub={subLine}
                amount={E.privacyHideBalances ? "••••••" : balanceNote}
                color={account.balance < 0 ? ctx.T.error : ctx.T.onSurface}
                icon={account.type === "credit" ? CreditCard : account.type === "cash" ? Wallet : Landmark}
                right={actions}
              />
            );
          }
          return (
            <View key={account.id} style={{ borderBottomWidth: 1, borderBottomColor: ctx.T.divider, paddingBottom: 10 }}>
              <Row
                ctx={ctx} title={account.name}
                sub={subLine}
                amount={E.privacyHideBalances ? "••••••" : balanceNote}
                color={account.balance < 0 ? ctx.T.error : ctx.T.onSurface}
                icon={account.type === "credit" ? CreditCard : account.type === "cash" ? Wallet : Landmark}
              />
              <View style={{ paddingLeft: 52, marginTop: 4 }}>{actions}</View>
            </View>
          );
        })}

        {!!reconcilingAccountId && (() => {
          const account = E.accounts.find((item) => item.id === reconcilingAccountId);
          if (!account) return null;
          const allHistory = E.reconciliations.filter((item) => item.account_id === account.id).sort((a, b) => b.reconciled_at.localeCompare(a.reconciled_at));
          const history = showAllAudit ? allHistory : allHistory.slice(0, 3);
          return (
            <View style={{ marginTop: 10, marginBottom: 10, padding: 14, borderRadius: RADII.md, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant }}>
              <Text style={ctx.s.title}>Reconcile {account.name}</Text>
              <Text style={[ctx.s.meta, { marginTop: 4, marginBottom: 8 }]}>Adjust to match your bank statement without logging a fake expense.</Text>
              <AmountField ctx={ctx} symbol={account.currency} value={actualBalance} onChangeText={setActualBalance} />
              <Field ctx={ctx} label="Note (optional)" value={reconciliationNote} onChangeText={setReconciliationNote} placeholder="Statement date or interest" />
              <PrimaryButton
                ctx={ctx}
                label="Apply reconciliation"
                onPress={() => {
                  void (async () => {
                    setAccountBusy(true);
                    try { if (await E.reconcileAccount(account.id, Number(actualBalance), reconciliationNote)) setReconcilingAccountId(null); }
                    finally { setAccountBusy(false); }
                  })();
                }}
                disabled={accountBusy || actualBalance.trim() === "" || !Number.isFinite(Number(actualBalance))}
              />
              {!!allHistory.length && (
                <View style={{ marginTop: 12 }}>
                  <View style={ctx.s.herotop}>
                    <Text style={[TYPOGRAPHY.labelSm, { color: ctx.T.onSurfaceVariant }]}>Audit history ({allHistory.length})</Text>
                    {allHistory.length > 3 && (
                      <Pressable accessibilityRole="button" onPress={() => setShowAllAudit((v) => !v)}>
                        <Text style={ctx.s.link}>{showAllAudit ? "Show less" : "Show all"}</Text>
                      </Pressable>
                    )}
                  </View>
                  {history.map((item) => (
                    <Text key={item.id} style={[ctx.s.meta, { marginTop: 5, fontFamily: FONT_FAMILY.mono }]}>
                      {item.reconciled_at.slice(0, 10)} · {ctx.money(item.system_balance, account.currency)} → {ctx.money(item.actual_balance, account.currency)} ({item.adjustment >= 0 ? "+" : ""}{ctx.money(item.adjustment, account.currency)}){item.note ? ` · ${item.note}` : ""}
                    </Text>
                  ))}
                </View>
              )}
            </View>
          );
        })()}

        {!E.accounts.length && (
          <View style={{ paddingVertical: 16, gap: 8 }}>
            <EmptyState ctx={ctx} text="Add a Bank account (savings/checking), Cash wallet, or Credit card (negative balance = due) to track live balances and net worth accurately." />
            <PrimaryButton ctx={ctx} label="Add your first account" onPress={startAddingAccount} />
          </View>
        )}
      </Glass>

      <AdaptiveDialog
        visible={formOpen}
        onClose={clearAccountForm}
        title={editingAccountId ? "Edit account" : "Add account"}
        subtitle={editingAccountId ? "Update account details or balance" : "Track a bank, card, or cash wallet"}
        ctx={ctx}
      >
        <Field ctx={ctx} label="Account name" value={accountName} onChangeText={setAccountName} placeholder="e.g. HDFC Savings" />
        <Field ctx={ctx} label="Institution (optional)" value={institutionName} onChangeText={setInstitutionName} placeholder="e.g. HDFC Bank" />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Type {editingAccountHasLinks ? "(locked while linked)" : ""}</Text>
        {editingAccountHasLinks ? (
          <View style={{ alignSelf: "flex-start", marginBottom: 10 }}>
            <Badge ctx={ctx} label={cap(accountType)} tone="neutral" />
          </View>
        ) : (
          <Chips ctx={ctx} options={["bank", "cash", "credit"]} value={accountType} onChange={setAccountType} />
        )}
        <Field ctx={ctx} label="Last four digits (optional)" value={accountMask} onChangeText={(value) => setAccountMask(value.replace(/\D/g, "").slice(-4))} keyboardType="number-pad" placeholder="4821" />
        <Field ctx={ctx} label={editingAccountId ? "Current balance" : "Opening balance"} value={openingBalance} onChangeText={setOpeningBalance} keyboardType="decimal-pad" />
        {!editingAccountHasLinks ? (
          <Field ctx={ctx} label="Currency (3-letter ISO)" value={accountCurrency} onChangeText={(value) => setAccountCurrency(value.toUpperCase().slice(0, 3))} placeholder="INR" />
        ) : (
          <Text style={[ctx.s.meta, { marginBottom: 8 }]}>Currency: {accountCurrency} (locked while transactions or bills exist)</Text>
        )}
        <PrimaryButton ctx={ctx} label={accountBusy ? "Saving…" : editingAccountId ? "Save changes" : "Create account"} onPress={() => { void saveAccount(); }} disabled={accountBusy || !accountName.trim() || !Number.isFinite(Number(openingBalance)) || !/^[A-Z]{3}$/.test(accountCurrency) || (!!accountMask && accountMask.length !== 4)} />
        <GhostButton ctx={ctx} label="Cancel" onPress={clearAccountForm} />
      </AdaptiveDialog>

      <View style={{ marginTop: 18 }}>
        <Accordion ctx={ctx} title="External connections (Brokers & Cards)" defaultOpen={hasActiveProviders}>
          <Chips ctx={ctx} options={["Brokers", "Cards"]} value={sourceKind === "brokers" ? "Brokers" : "Cards"} onChange={(label) => setSourceKind(label === "Brokers" ? "brokers" : "cards")} />
          {(catalogue[sourceKind] || []).map((item) => {
            const connected = E.connectedSources.find((s) => s.provider === item.provider);
            return (
              <ProviderOption
                key={item.provider}
                ctx={ctx}
                item={{ ...item, kind: sourceKind === "brokers" ? "broker" : "card", connected }}
                onPress={() => { E.setSelected({ ...item, kind: sourceKind === "brokers" ? "broker" : "card" }); E.setSubpage("Provider setup"); }}
              />
            );
          })}
        </Accordion>
      </View>
    </>
  );
}

function ProviderOption({ ctx, item, onPress }: { ctx: ScreenProps["ctx"]; item: any; onPress: () => void }) {
  const logo = PROVIDER_LOGOS[item.provider];
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={ctx.s.row}>
      <View style={{ width: 46, height: 38, borderRadius: 10, overflow: "hidden", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: ctx.T.outlineVariant, alignItems: "center", justifyContent: "center" }}>
        {logo ? <Image source={logo} resizeMode="contain" style={{ width: 42, height: 34 }} /> : <Landmark size={18} color={ctx.T.primary} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={ctx.s.title}>{item.label}</Text>
        <Text style={[ctx.s.meta, { marginTop: 2 }]} numberOfLines={1}>{item.desc}</Text>
      </View>
      {item.connected ? <Badge ctx={ctx} label="Connected" tone="primary" /> : <Badge ctx={ctx} label={item.active ? "Ready" : "Planned"} tone="neutral" />}
      <ChevronRight size={17} color={ctx.T.outline} />
    </Pressable>
  );
}

export function ProviderSetupScreen({ E, ctx }: ScreenProps) {
  const provider = E.selected as { provider: string; label: string; desc: string; active?: boolean; kind?: "broker" | "card" } | null;
  const logo = provider ? PROVIDER_LOGOS[provider.provider] : null;
  const existing = provider ? E.connectedSources.find((s) => s.provider === provider.provider) : undefined;
  const [busy, setBusy] = useState(false);

  const handleConnect = async () => {
    if (!provider?.kind) return;
    setBusy(true);
    try { await E.connectSource(provider.kind, provider.provider, provider.label); }
    finally { setBusy(false); }
  };

  const handleDisconnect = async () => {
    if (!existing) return;
    setBusy(true);
    try { await E.disconnectSource(existing.id); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Header ctx={ctx} title={provider?.label || "Provider connection"} sub={provider?.desc || "Account connection setup"} />
      <Glass ctx={ctx} style={ctx.s.card} contentStyle={{ alignItems: "center", paddingVertical: 28, gap: 12 }}>
        {logo && (
          <View style={{ width: 64, height: 52, borderRadius: 12, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: ctx.T.outlineVariant, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
            <Image source={logo} resizeMode="contain" style={{ width: 58, height: 46 }} />
          </View>
        )}
        {existing ? (
          <>
            <CheckCircle2 size={36} color={ctx.T.link} />
            <Text style={ctx.s.title}>Connected</Text>
            <Text style={[ctx.s.meta, { textAlign: "center" }]}>This source is registered in your workspace.</Text>
            <PrimaryButton ctx={ctx} label={busy ? "Disconnecting…" : "Disconnect source"} danger onPress={() => { void handleDisconnect(); }} disabled={busy} />
          </>
        ) : provider?.active ? (
          <>
            <Sparkles size={34} color={ctx.T.link} />
            <Text style={ctx.s.title}>Ready to connect</Text>
            <Text style={[ctx.s.meta, { textAlign: "center" }]}>Connect {provider.label} to track it alongside your manual accounts.</Text>
            <PrimaryButton ctx={ctx} label={busy ? "Connecting…" : `Connect ${provider.label}`} onPress={() => { void handleConnect(); }} disabled={busy} />
          </>
        ) : (
          <>
            <AlertTriangle size={34} color={ctx.T.warning} />
            <Text style={ctx.s.title}>Temporarily unavailable</Text>
            <Text style={[ctx.s.meta, { textAlign: "center", lineHeight: 19 }]}>
              {provider?.label || "This provider"} integration is pending live credentials. Manual accounts and CSV/SMS imports remain fully supported.
            </Text>
          </>
        )}
      </Glass>
    </>
  );
}

// ---------------- Categories (Full CRUD via /api/categories) ----------------
export function CategoriesScreen({ E, ctx }: ScreenProps) {
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [catSearch, setCatSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [newLimit, setNewLimit] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editLimit, setEditLimit] = useState("");

  const nowMonth = new Date().toISOString().slice(0, 7);
  const filteredCats = E.categories.filter(
    (c) => c.type === kind && c.name.toLowerCase().includes(catSearch.trim().toLowerCase()),
  );
  const expenseCount = E.categories.filter((c) => c.type === "expense").length;
  const incomeCount = E.categories.filter((c) => c.type === "income").length;
  const fallbackTarget = E.categories.find((c) => c.type === kind && c.name.toLowerCase() === "other")?.name
    || (kind === "income" ? "Other Income" : "Other");

  const statsForCategory = (catName: string) => {
    const matching = E.tx.filter((t) => t.kind === kind && t.category === catName && t.date.slice(0, 7) === nowMonth);
    return {
      count: matching.length,
      total: matching.filter((t) => t.currency === E.currency).reduce((s, t) => s + t.amount, 0),
    };
  };

  const handleAdd = async () => {
    if (!newName.trim()) return;
    const saved = await E.addCategory({
      name: newName.trim(),
      type: kind,
      budget_limit: Number(newLimit) > 0 ? Number(newLimit) : 0,
    });
    if (saved) { setNewName(""); setNewLimit(""); }
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editName.trim()) return;
    const saved = await E.editCategory(editingId, {
      name: editName.trim(),
      budget_limit: Number(editLimit) >= 0 ? Number(editLimit) : 0,
    });
    if (saved) setEditingId(null);
  };

  return (
    <>
      <Header ctx={ctx} title="Categories" sub="Organize spending and income tags used across your ledger." />

      {/* Expense / Income Pill Switcher */}
      <View style={{ flexDirection: "row", gap: 6, padding: 4, borderRadius: RADII.full, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant, marginBottom: 14 }}>
        {([["expense", `Expense (${expenseCount})`], ["income", `Income (${incomeCount})`]] as const).map(([key, label]) => {
          const active = kind === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              onPress={() => { setKind(key); setEditingId(null); }}
              style={{ flex: 1, paddingVertical: 8, borderRadius: RADII.full, backgroundColor: active ? ctx.T.primary : "transparent", alignItems: "center" }}
            >
              <Text style={{ ...TYPOGRAPHY.labelSm, color: active ? ctx.T.onPrimary : ctx.T.onSurfaceVariant }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Category Search */}
      <View style={[ctx.s.amountBox, { height: 46, borderRadius: RADII.full }]}>
        <Search size={16} color={ctx.T.onSurfaceVariant} />
        <TextInput
          accessibilityLabel="Search categories"
          value={catSearch}
          onChangeText={setCatSearch}
          placeholder={`Search ${kind} categories…`}
          placeholderTextColor={ctx.T.outline}
          style={{ flex: 1, color: ctx.T.onSurface, ...TYPOGRAPHY.bodyMd }}
        />
      </View>

      {/* Add Category Card */}
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        <Text style={[ctx.s.title, { marginBottom: 8 }]}>Add {kind} category</Text>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <View style={{ flex: 2 }}>
            <Field ctx={ctx} value={newName} onChangeText={setNewName} placeholder="Category name…" />
          </View>
          {kind === "expense" && (
            <View style={{ flex: 1 }}>
              <Field ctx={ctx} value={newLimit} onChangeText={setNewLimit} placeholder="Limit" keyboardType="decimal-pad" />
            </View>
          )}
        </View>
        <PrimaryButton ctx={ctx} label={`Add ${kind} category`} onPress={() => { void handleAdd(); }} disabled={!newName.trim()} />
      </Glass>

      {/* Category Cards */}
      <Glass ctx={ctx} style={ctx.s.card}>
        {filteredCats.length ? filteredCats.map((cat) => {
          const st = statsForCategory(cat.name);
          const isEditing = editingId === cat.id;
          return (
            <View key={cat.id} style={ctx.s.cat}>
              {isEditing ? (
                <View style={{ gap: 8 }}>
                  <Field ctx={ctx} label="Category name" value={editName} onChangeText={setEditName} />
                  {kind === "expense" && <Field ctx={ctx} label="Default budget limit" value={editLimit} onChangeText={setEditLimit} keyboardType="decimal-pad" />}
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable style={[ctx.s.save, { flex: 1, marginTop: 0 }]} onPress={() => { void handleSaveEdit(); }}>
                      <Text style={ctx.s.saveText}>Save</Text>
                    </Pressable>
                    <Pressable style={[ctx.s.ghostBtn, { flex: 1, marginTop: 0 }]} onPress={() => setEditingId(null)}>
                      <Text style={{ ...TYPOGRAPHY.labelLg, color: ctx.T.onSurface }}>Cancel</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View style={ctx.s.rowIcon}><Tags size={16} color={ctx.T.onPrimaryContainer} /></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={ctx.s.title}>{cat.name}</Text>
                    <Text style={ctx.s.meta}>
                      {st.count} transaction{st.count === 1 ? "" : "s"} this month
                      {cat.budgetLimit > 0 ? ` · limit ${ctx.money(cat.budgetLimit)}` : ""}
                    </Text>
                  </View>
                  <Text style={[ctx.s.value, { color: kind === "income" ? ctx.T.link : ctx.T.onSurface }]}>
                    {kind === "income" && st.total > 0 ? "+" : ""}{ctx.money(st.total)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${cat.name}`}
                    onPress={() => { setEditingId(cat.id); setEditName(cat.name); setEditLimit(String(cat.budgetLimit || "")); }}
                    style={{ padding: 6 }}
                  >
                    <Pencil size={15} color={ctx.T.onSurfaceVariant} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${cat.name}`}
                    onPress={() => {
                      const affectedCount = E.tx.filter((t) => t.kind === kind && t.category === cat.name).length;
                      if (affectedCount > 0) {
                        const targetLabel = cat.name === fallbackTarget ? (kind === "income" ? "Uncategorized Income" : "Uncategorized") : fallbackTarget;
                        E.openConfirm(
                          `Remove "${cat.name}"?`,
                          `${affectedCount} existing transaction(s) use "${cat.name}". Reassign them to "${targetLabel}" or keep their original labels?`,
                          [
                            { label: `Reassign to ${targetLabel} & delete`, tone: "primary", onPress: () => E.deleteCategoryWithReassign(cat.id, cat.name, kind, targetLabel) },
                            { label: "Keep labels & delete", tone: "danger", onPress: () => E.deleteCategory(cat.id) },
                            { label: "Cancel", tone: "neutral", onPress: () => {} },
                          ],
                        );
                      } else {
                        E.openConfirm("Delete category?", `Remove "${cat.name}" from your category list?`, [
                          { label: "Delete", tone: "danger", onPress: () => E.deleteCategory(cat.id) },
                          { label: "Cancel", tone: "neutral", onPress: () => {} },
                        ]);
                      }
                    }}
                    style={{ padding: 6 }}
                  >
                    <Trash2 size={15} color={ctx.T.error} />
                  </Pressable>
                </View>
              )}
            </View>
          );
        }) : <EmptyState ctx={ctx} text={`No ${kind} categories yet. Add one above.`} />}
      </Glass>
      <Text style={ctx.s.help}>Create monthly category targets with optional rollover in Spending pace.</Text>
    </>
  );
}
