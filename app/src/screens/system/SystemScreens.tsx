// ============================================================
// SYSTEM SCREENS — Notifications · Global Search · Profile/Settings ·
// Export & CSV Import · Exchange Rates · Reports · Budgets · Subscription · Help
// ============================================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Share, Switch, Text, TextInput, View } from "react-native";
import * as Crypto from "expo-crypto";
import {
  Activity, Check, ChevronLeft, ChevronRight, CreditCard, FileText,
  Globe, KeyRound, Moon, Pencil, Search, Settings, ShieldCheck, Sun, Trash2, Upload,
} from "lucide-react-native";
import { ScreenProps } from "../types";
import {
  Accordion, AmountField, Badge, Bar, Chips, DateField, EmptyState, Field, GhostButton, Glass, Header, PrimaryButton, Row, Section,
} from "../../components/glass/primitives";
import { AllocationBarChart, CashflowTrendChart } from "../../components/charts/FinanceCharts";
import { AdaptiveDialog } from "../../components/web/WebDialog";
import { computePeriodMetrics, detectRecurringExpenses, detectSpendingAnomalies, TimeframeKey } from "../../lib/financeEngine";
import { getNotificationPermissionStatus, requestNotificationPermission } from "../../lib/notifications";
import * as rest from "../../lib/restClient";
import type { SubscriptionPlan, SubscriptionRecord } from "../../lib/restClient";
import { IosShortcutBridgeCard, SmsReviewList, useSmsImportFlow } from "../../components/sms/SmsImportPanel";
import { formatAccountLabel, formatCurrency, localIsoDate } from "../../lib/format";
import { yieldToMain } from "../../lib/webScheduling";
import { EMERALD, FONT_FAMILY, RADII, TYPOGRAPHY } from "../../theme/glass";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];
const isValidIsoDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((part) => part.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); if (row.some((part) => part.trim())) rows.push(row); }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  return rows;
}

interface ParsedCsvRow {
  row: number;
  date: string;
  type: string;
  amount: number;
  amountText: string;
  currency: string;
  category: string;
  description: string;
  note: string;
  account_id: string;
  to_account_id: string;
  to_amount?: number;
  toAmountText: string;
  to_currency: string;
  exchange_rate?: number;
}

const isRowValid = (item: ParsedCsvRow) =>
  isValidIsoDate(item.date)
  && ["income", "expense", "transfer"].includes(item.type)
  && Number.isFinite(item.amount) && item.amount > 0
  && /^[A-Z]{3}$/.test(item.currency);

function parseTransactionCsv(text: string) {
  const data = parseCsv(text);
  if (data.length < 2) throw new Error("Provide a header row and at least one transaction row.");
  const headers = data[0].map((value) => value.trim().toLowerCase());
  const at = (row: string[], key: string) => row[headers.indexOf(key)]?.trim() || "";
  const rows: ParsedCsvRow[] = data.slice(1).map((row, index) => ({
    row: index + 2,
    date: at(row, "date"),
    type: at(row, "type").toLowerCase(),
    amount: Number(at(row, "amount")),
    amountText: at(row, "amount"),
    currency: at(row, "currency").toUpperCase(),
    category: at(row, "category") || "Other",
    description: at(row, "description") || at(row, "title") || "CSV transaction",
    note: at(row, "note"),
    account_id: at(row, "account_id"),
    to_account_id: at(row, "to_account_id"),
    to_amount: Number(at(row, "to_amount")) || undefined,
    toAmountText: at(row, "to_amount"),
    to_currency: at(row, "to_currency").toUpperCase(),
    exchange_rate: Number(at(row, "exchange_rate")) || undefined,
  }));
  return { rows, total: rows.length };
}

// ---------------- Notifications center ----------------
export function NotificationsScreen({ E, ctx }: ScreenProps) {
  const [filter, setFilter] = useState<"all" | "unread" | "due">("all");
  const alerts = E.smartAlerts;
  const visibleAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (filter === "unread") return !E.readAlertIds[a.id];
      if (filter === "due") return a.kind === "due";
      return true;
    });
  }, [alerts, filter, E.readAlertIds]);

  return (
    <>
      <View style={[ctx.s.herotop, { marginBottom: 14 }]}>
        <Text accessibilityRole="header" style={ctx.s.h1}>Notifications</Text>
        {alerts.length > 0 && (
          <Pressable accessibilityRole="button" onPress={E.markAllAlertsRead} style={[ctx.s.kindTile, { marginVertical: 0 }]}>
            <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.link }}>
              {E.unreadAlertCount === 0 ? "All caught up" : "Mark all read"}
            </Text>
          </Pressable>
        )}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        {([["all", `All (${alerts.length})`], ["unread", `Unread (${E.unreadAlertCount})`], ["due", "Dues & Bills"]] as const).map(([key, label]) => {
          const active = filter === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              onPress={() => setFilter(key)}
              style={[ctx.s.kindTile, active && ctx.s.kindActive]}
            >
              <Text style={{ ...TYPOGRAPHY.labelSm, color: active ? ctx.T.onPrimary : ctx.T.onSurface }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Glass ctx={ctx} style={ctx.s.card}>
        {visibleAlerts.length ? visibleAlerts.map((a) => {
          const unread = !E.readAlertIds[a.id];
          return (
            <View
              key={a.id}
              style={[
                ctx.s.cat,
                unread && { borderLeftWidth: 3, borderLeftColor: ctx.T.primary, paddingLeft: 10 },
              ]}
            >
              <View style={ctx.s.herotop}>
                <Text style={[ctx.s.title, { flex: 1 }]}>{a.title}</Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {unread && <Badge ctx={ctx} label="New" tone="primary" />}
                  <Badge ctx={ctx} label={a.tone === "error" ? "Urgent" : a.tone === "warning" ? "Soon" : "Info"} tone={a.tone} />
                </View>
              </View>
              <Text style={[ctx.s.meta, { marginTop: 5, lineHeight: 18 }]}>{a.body}</Text>
              <Pressable
                accessibilityRole="button"
                style={{ marginTop: 8, alignSelf: "flex-start" }}
                onPress={() => {
                  E.markAlertRead(a.id);
                  if (a.targetTab) E.setTab(a.targetTab);
                  if (a.targetSubpage) E.setSubpage(a.targetSubpage);
                }}
              >
                <Text style={ctx.s.link}>{a.actionLabel} →</Text>
              </Pressable>
            </View>
          );
        }) : <EmptyState ctx={ctx} text="All clear — nothing matches this filter." />}
      </Glass>
    </>
  );
}

// ---------------- Global search ----------------
export function SearchScreen({ E, ctx }: ScreenProps) {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<"all" | "tx" | "account" | "bill_goal" | "due" | "invest">("all");
  const needle = q.trim().toLowerCase();

  const tx = needle && (scope === "all" || scope === "tx")
    ? E.tx.filter((t) => (t.title + " " + t.category + " " + (t.note || "")).toLowerCase().includes(needle)).slice(0, 8)
    : [];
  const accounts = needle && (scope === "all" || scope === "account")
    ? E.accounts.filter((a) => (a.name + " " + (a.institutionName || "") + " " + a.currency).toLowerCase().includes(needle)).slice(0, 6)
    : [];
  const dues = needle && (scope === "all" || scope === "due")
    ? E.dues.filter((d) => (d.person + " " + (d.note || "")).toLowerCase().includes(needle)).slice(0, 6)
    : [];
  const assets = needle && (scope === "all" || scope === "invest")
    ? E.assets.filter((a) => (a.name + " " + a.type).toLowerCase().includes(needle)).slice(0, 6)
    : [];
  const goals = needle && (scope === "all" || scope === "bill_goal")
    ? E.goals.filter((g) => g.name.toLowerCase().includes(needle)).slice(0, 6)
    : [];
  const bills = needle && (scope === "all" || scope === "bill_goal")
    ? E.bills.filter((b) => (b.name + " " + b.category).toLowerCase().includes(needle)).slice(0, 6)
    : [];

  const totalMatches = tx.length + accounts.length + dues.length + assets.length + goals.length + bills.length;
  const go = (sub: string, sel?: any) => { if (sel !== undefined) E.setSelected(sel); E.setSubpage(sub); };

  return (
    <>
      <View style={[ctx.s.herotop, { marginBottom: 12 }]}>
        <Text accessibilityRole="header" style={ctx.s.h1}>Search</Text>
        {Platform.OS === "web" && <Badge ctx={ctx} label="⌘K" tone="neutral" />}
      </View>

      <View style={[ctx.s.amountBox, { height: 48, borderRadius: RADII.lg }]}>
        <Search size={17} color={ctx.T.onSurfaceVariant} />
        <TextInput
          accessibilityLabel="Global workspace search"
          value={q}
          onChangeText={setQ}
          autoFocus={Platform.OS === "web"}
          placeholder="Search transactions, bills, goals, accounts…"
          placeholderTextColor={ctx.T.outline}
          style={{ flex: 1, color: ctx.T.onSurface, ...TYPOGRAPHY.bodyMd }}
        />
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
        {([
          ["all", "All"],
          ["tx", "Transactions"],
          ["account", "Accounts"],
          ["bill_goal", "Bills & Goals"],
          ["due", "Dues"],
          ["invest", "Investments"],
        ] as const).map(([key, label]) => {
          const active = scope === key;
          return (
            <Pressable key={key} accessibilityRole="button" onPress={() => setScope(key)} style={[ctx.s.kindTile, active && ctx.s.kindActive]}>
              <Text style={{ ...TYPOGRAPHY.labelSm, color: active ? ctx.T.onPrimary : ctx.T.onSurface }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {!needle && (
        <Glass ctx={ctx} style={ctx.s.card}>
          {[
            ["Accounts", "Balances, reconcile & connections"],
            ["Transactions", "Full paginated history"],
            ["Categories", "Manage expense & income tags"],
            ["Spending pace", "Monthly budgets & rollover"],
            ["Goal conflict analysis", "Shortfall & waterfall planner"],
            ["Portfolio breakdown", "Allocation & net worth"],
            ["Export data", "JSON backup & CSV import/export"],
          ].map(([t, d]) => (
            <Row key={t} ctx={ctx} title={t} sub={d} amount="" icon={ChevronRight} onPress={() => go(t)} />
          ))}
        </Glass>
      )}

      {!!needle && <Text style={[ctx.s.meta, { marginBottom: 8 }]}>{totalMatches} match{totalMatches === 1 ? "" : "es"} across workspace</Text>}

      {!!accounts.length && <><Section ctx={ctx} title="Accounts" /><Glass ctx={ctx} style={ctx.s.card}>{accounts.map((a) => <Row key={a.id} ctx={ctx} title={a.name} sub={`${a.type}${a.accountMask ? ` · ••${a.accountMask}` : ""}`} amount={ctx.money(a.balance, a.currency)} onPress={() => go("Accounts")} />)}</Glass></>}
      {!!tx.length && <><Section ctx={ctx} title="Transactions" /><Glass ctx={ctx} style={ctx.s.card}>{tx.map((t) => <Row key={t.id} ctx={ctx} title={t.title} sub={`${t.category} · ${ctx.fmtDate(t.date)}`} amount={ctx.money(t.amount, t.currency)} onPress={() => go("Transaction detail", t)} />)}</Glass></>}
      {!!dues.length && <><Section ctx={ctx} title="Dues" /><Glass ctx={ctx} style={ctx.s.card}>{dues.map((d) => <Row key={d.id} ctx={ctx} title={d.person} sub={ctx.fmtDate(d.date)} amount={ctx.money(d.amount - d.paid, d.currency)} onPress={() => go("Due detail", d)} />)}</Glass></>}
      {!!assets.length && <><Section ctx={ctx} title="Investments" /><Glass ctx={ctx} style={ctx.s.card}>{assets.map((a) => <Row key={a.id} ctx={ctx} title={a.name} sub={a.type} amount={ctx.money(a.value, a.currency)} onPress={() => go("Investment detail", a)} />)}</Glass></>}
      {!!goals.length && <><Section ctx={ctx} title="Goals" /><Glass ctx={ctx} style={ctx.s.card}>{goals.map((g) => <Row key={g.id} ctx={ctx} title={g.name} sub={g.priority} amount={ctx.money(g.saved, g.currency)} onPress={() => go("Goal detail", g)} />)}</Glass></>}
      {!!bills.length && <><Section ctx={ctx} title="Bills" /><Glass ctx={ctx} style={ctx.s.card}>{bills.map((b) => <Row key={b.id} ctx={ctx} title={b.name} sub={`${b.frequency} · ${ctx.fmtDate(b.date)}`} amount={ctx.money(b.amount, b.currency)} onPress={() => go("Bill detail", b)} />)}</Glass></>}
      {!!needle && totalMatches === 0 && <EmptyState ctx={ctx} text={`Nothing found for “${q}”.`} />}
    </>
  );
}

// ---------------- Profile & settings ----------------
export function SettingsScreen({ E, ctx }: ScreenProps) {
  const darkMode = E.themeName === "dark";
  const [editingProfile, setEditingProfile] = useState(false);
  const [fullName, setFullName] = useState(E.profile?.fullName || "");
  const [monthlyIncomeValue, setMonthlyIncomeValue] = useState(String(E.monthlyIncome || ""));
  const [incomeCurrency, setIncomeCurrency] = useState(E.monthlyIncomeCurrency || E.currency);
  const [pasteSmsOpen, setPasteSmsOpen] = useState(false);
  const [pastedSms, setPastedSms] = useState("");
  const [pastedSender, setPastedSender] = useState("MANUAL-SMS");
  const [pastedDate, setPastedDate] = useState(ctx.iso());
  const [notifStatus, setNotifStatus] = useState<string>("checking");
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; event_type: string; metadata: any; created_at: string }>>([]);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const incomeCurrencyOptions = [...new Set([...CURRENCIES, E.currency, ...E.accounts.map((account) => account.currency)])];
  const sms = useSmsImportFlow(E);

  useEffect(() => {
    void getNotificationPermissionStatus().then(setNotifStatus).catch(() => setNotifStatus("unknown"));
  }, []);

  const loadAuditLogs = async () => {
    if (auditOpen) {
      setAuditOpen(false);
      return;
    }
    setAuditLoading(true);
    try {
      const logs = await rest.apiAuditLogs();
      setAuditLogs(Array.isArray(logs) ? logs : []);
      setAuditOpen(true);
    } catch (err: any) {
      E.notify("Audit log unavailable", err?.message || "Could not load security audit events.");
    } finally {
      setAuditLoading(false);
    }
  };

  const confirmSmsImport = () => {
    E.openConfirm(
      "Import payment SMS?",
      "Finsight will scan up to 100 recent SMS messages. Regex filters likely transaction alerts before parsing; you review any candidates before saving.",
      [
        { label: "Continue", tone: "primary" as const, onPress: () => sms.syncSms() },
        { label: "Cancel", tone: "neutral" as const, onPress: () => {} },
      ],
    );
  };

  return (
    <>
      <Header ctx={ctx} title="Settings" sub="Your profile, preferences, SMS import & privacy." />
      <Glass ctx={ctx} style={ctx.s.card}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, paddingVertical: 12 }}>
          <View style={ctx.s.profileAvatar}><Text style={{ color: ctx.T.onPrimary, fontWeight: "700", fontSize: 15 }}>{E.profile?.fullName.slice(0, 1).toUpperCase()}</Text></View>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Text style={ctx.s.title}>{E.profile?.fullName}</Text>
            <Text style={ctx.s.meta} numberOfLines={2}>{E.profile?.email}{E.profile?.phone ? ` · ${E.profile.phone}` : ""}</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <Badge ctx={ctx} label={E.cloud ? "SERVER" : "API OFF"} tone={E.cloud ? "primary" : "neutral"} />
            <Pressable style={[ctx.s.pay, { backgroundColor: ctx.T.primaryContainer }]} onPress={() => setEditingProfile((v) => !v)}>
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onPrimaryContainer }}>{editingProfile ? "Close" : "Edit"}</Text>
            </Pressable>
          </View>
        </View>
        {editingProfile && (
          <View style={{ paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: ctx.T.divider }}>
            <Field ctx={ctx} label="Full name" value={fullName} onChangeText={setFullName} />
            <PrimaryButton ctx={ctx} label="Save profile" onPress={() => { E.updateProfile({ fullName }); setEditingProfile(false); }} disabled={!fullName.trim()} />
          </View>
        )}
      </Glass>

      <Section ctx={ctx} title="Preferences" />
      <Glass ctx={ctx} style={ctx.s.card}>
        <View style={ctx.s.row}>
          <View style={ctx.s.rowIcon}>{darkMode ? <Moon size={16} color={ctx.T.onPrimaryContainer} /> : <Sun size={16} color={ctx.T.onPrimaryContainer} />}</View>
          <View style={{ flex: 1, minWidth: 0 }}><Text style={ctx.s.title}>Appearance</Text><Text style={ctx.s.meta}>Finsight Glass {E.themeName} mode</Text></View>
          <Pressable style={[ctx.s.pay, { flexShrink: 0 }]} onPress={E.toggleTheme}>
            <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onPrimary }}>{darkMode ? "Switch to light" : "Switch to dark"}</Text>
          </Pressable>
        </View>
        <View style={ctx.s.cat}>
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Reporting currency</Text>
          <Chips ctx={ctx} options={[...new Set([...CURRENCIES, E.currency, ...E.accounts.map((account) => account.currency)])]} value={E.currency} onChange={E.changeCurrency} />
        </View>
        <Row ctx={ctx} title="Exchange rates" sub={`Manage conversion rates to ${E.currency}`} amount={`${E.exchangeRates.length}`} icon={Globe} onPress={() => E.setSubpage("Exchange rates")} />
        <Row ctx={ctx} title="Change password" sub={`Send a secure reset link to ${E.profile?.email}`} amount="" icon={KeyRound} onPress={() => { if (E.profile?.email) void E.resetPassword(E.profile.email); }} />
      </Glass>

      <Section ctx={ctx} title="Income reference" />
      <Glass ctx={ctx} style={ctx.s.card}>
        <Text style={[ctx.s.meta, { marginTop: 8, marginBottom: 8, lineHeight: 18 }]}>Optional monthly take-home income used by goal conflict & pace calculators.</Text>
        <AmountField ctx={ctx} symbol={incomeCurrency} value={monthlyIncomeValue} onChangeText={setMonthlyIncomeValue} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Income currency</Text>
        <Chips ctx={ctx} options={[...incomeCurrencyOptions, "Other"]} value={incomeCurrencyOptions.includes(incomeCurrency) ? incomeCurrency : "Other"} onChange={(value) => setIncomeCurrency(value === "Other" ? "" : value)} />
        {!incomeCurrencyOptions.includes(incomeCurrency) && <Field ctx={ctx} label="Other currency (ISO code)" value={incomeCurrency} onChangeText={(value) => setIncomeCurrency(value.toUpperCase().slice(0, 3))} placeholder="CAD" />}
        <View style={{ paddingBottom: 10 }}>
          <PrimaryButton ctx={ctx} label="Save income reference" onPress={() => E.updateMonthlyIncome(Number(monthlyIncomeValue || 0), incomeCurrency)} disabled={!/^[A-Z]{3}$/.test(incomeCurrency) || !Number.isFinite(Number(monthlyIncomeValue || 0)) || Number(monthlyIncomeValue || 0) < 0} />
        </View>
      </Glass>

      <Section ctx={ctx} title="Subscription" right="Explore plans" onPress={() => E.setSubpage("Subscription")} />
      <Glass ctx={ctx} style={ctx.s.card}>
        <Row ctx={ctx} title="Plans & billing" sub={`Current plan: ${E.subscription.plan.toUpperCase()}`} amount="" icon={CreditCard} onPress={() => E.setSubpage("Subscription")} />
      </Glass>

      <Section ctx={ctx} title="SMS import & privacy" />
      <Glass ctx={ctx} style={ctx.s.card}>
        <View style={ctx.s.cat}>
          <Text style={ctx.s.title}>Import payment SMS</Text>
          <Text style={[ctx.s.meta, { marginTop: 4, lineHeight: 18 }]}>
            {Platform.OS === "android"
              ? "Scan up to 100 recent inbox alerts and review every match before saving."
              : "Paste payment SMS alerts to parse and review them before saving."}
          </Text>
          <View style={{ marginTop: 12 }}>
            {Platform.OS === "android" ? (
              <PrimaryButton ctx={ctx} label={sms.smsBusy ? "Reading messages…" : "Review recent SMS"} onPress={confirmSmsImport} disabled={sms.smsBusy || !E.cloud} />
            ) : (
              <>
                <GhostButton ctx={ctx} label={pasteSmsOpen ? "Hide SMS paste" : "Paste payment SMS"} onPress={() => setPasteSmsOpen((v) => !v)} />
                {pasteSmsOpen && (
                  <View style={{ marginTop: 10 }}>
                    <Field
                      ctx={ctx}
                      label="Paste payment SMS alerts (blank line between multiple)"
                      value={pastedSms}
                      onChangeText={setPastedSms}
                      multiline
                      placeholder="e.g. Spent INR 450.00 on HDFC Bank Card XX5352 at Starbucks on 29-11-26."
                    />
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Field ctx={ctx} label="Sender (optional)" value={pastedSender} onChangeText={setPastedSender} placeholder="HDFCBK" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <DateField ctx={ctx} label="Message date" value={pastedDate} onChangeText={setPastedDate} />
                      </View>
                    </View>
                    <PrimaryButton
                      ctx={ctx}
                      label={sms.smsBusy ? "Parsing SMS…" : "Preview parsed transactions"}
                      loading={sms.smsBusy}
                      disabled={sms.smsBusy || !E.cloud || !pastedSms.trim()}
                      onPress={() => { void sms.parsePastedSms(pastedSms, pastedSender, pastedDate); }}
                    />
                  </View>
                )}
              </>
            )}
          </View>
          <SmsReviewList
            E={E}
            ctx={ctx}
            smsBusy={sms.smsBusy}
            smsMessage={sms.smsMessage}
            smsCandidates={sms.smsCandidates}
            setSmsCandidates={sms.setSmsCandidates}
            smsScanSummary={sms.smsScanSummary}
            hasRetryableSms={sms.hasRetryableSms}
            retryFailedJob={sms.retryFailedJob}
            hasMoreOlderSms={sms.hasMoreOlderSms}
            scanOlderSms={sms.scanOlderSms}
            dismissCandidates={sms.dismissCandidates}
            commitSms={sms.commitSms}
          />
          <IosShortcutBridgeCard ctx={ctx} />
        </View>
        <View style={ctx.s.securityNote}>
          <ShieldCheck size={16} color={ctx.T.link} />
          <Text style={[ctx.s.meta, { flex: 1, lineHeight: 18 }]}>
            {E.cloud ? "Raw SMS bodies are never stored. Requests are scoped to your account." : "Connect to the backend API to save your workspace."}
          </Text>
        </View>
      </Glass>

      <Section ctx={ctx} title="Security, Privacy & Controls" />
      <Glass ctx={ctx} style={ctx.s.card}>
        <View style={ctx.s.row}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={ctx.s.title}>Hide monetary balances</Text>
            <Text style={ctx.s.meta}>Mask dashboard and net worth numbers across shared screens</Text>
          </View>
          <Switch
            value={E.privacyHideBalances}
            onValueChange={(val) => void E.updateProfile({ privacyHideBalances: val })}
            trackColor={{ true: EMERALD }}
          />
        </View>
        {Platform.OS !== "web" && (
          <View style={ctx.s.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={ctx.s.title}>Biometric App Lock</Text>
              <Text style={ctx.s.meta}>Require fingerprint, face unlock, or passcode on resume</Text>
            </View>
            <Switch
              value={E.biometricLockEnabled}
              onValueChange={(val) => void E.updateProfile({ biometricLockEnabled: val })}
              trackColor={{ true: EMERALD }}
            />
          </View>
        )}
        {Platform.OS !== "web" && (
          <Row
            ctx={ctx}
            title="Bill reminder notifications"
            sub={`Current OS permission: ${notifStatus}`}
            amount={notifStatus === "granted" ? "Active" : "Enable"}
            onPress={() => {
              void requestNotificationPermission().then((granted) => {
                setNotifStatus(granted ? "granted" : "denied");
                E.notify("Notifications", granted ? "Bill reminders enabled." : "Permission was not granted; manual view remains available.");
              });
            }}
          />
        )}
        <Row
          ctx={ctx}
          title="First-time walkthrough"
          sub="Review core FinSight modules and permission controls"
          amount="Replay"
          onPress={() => E.setOnboardingCompleted(false)}
        />
        <Row
          ctx={ctx}
          title="Security audit log"
          sub="Inspect recent sign-ins, token revocations, and backup events"
          amount={auditLoading ? "Loading…" : auditOpen ? "Hide" : "View"}
          onPress={() => void loadAuditLogs()}
        />
        {auditOpen && (
          <View style={{ paddingHorizontal: 6, paddingBottom: 10 }}>
            {auditLogs.length ? auditLogs.slice(0, 12).map((log) => (
              <View key={log.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: ctx.T.divider }}>
                <Text style={ctx.s.title}>{log.event_type.replace(/_/g, " ")}</Text>
                <Text style={ctx.s.meta}>{String(log.created_at || "").slice(0, 19).replace("T", " ")}</Text>
              </View>
            )) : <EmptyState ctx={ctx} text="No security audit events recorded yet." />}
          </View>
        )}
        <View style={{ paddingTop: 8 }}>
          <GhostButton
            ctx={ctx}
            label="Log out from all devices"
            onPress={() => E.openConfirm(
              "Sign out everywhere?",
              "This immediately invalidates active sessions on every device.",
              [
                { label: "Log out everywhere", tone: "danger", onPress: () => E.logoutAllDevices() },
                { label: "Cancel", tone: "neutral", onPress: () => {} },
              ],
            )}
          />
        </View>
      </Glass>

      <PrimaryButton ctx={ctx} label="Sign out" onPress={() => { void E.logout(); }} danger />
      <Pressable
        accessibilityRole="button"
        style={{ paddingVertical: 14, alignItems: "center" }}
        onPress={() => E.openConfirm(
          "Delete account?",
          "Your account will be locked immediately. Sign in within 7 days to cancel; after that, account data is permanently deleted.",
          [
            { label: "Schedule deletion", tone: "danger", onPress: () => E.deleteAccount() },
            { label: "Cancel", tone: "neutral", onPress: () => {} },
          ],
        )}
      >
        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.error }}>Delete account · 7-day recovery</Text>
      </Pressable>
    </>
  );
}

// ---------------- Subscription ----------------
export function SubscriptionScreen({ E, ctx }: ScreenProps) {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionRecord>(E.subscription);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!E.cloud) return;
    let active = true;
    setLoading(true);
    Promise.all([rest.apiSubscriptionPlans(), rest.apiGetSubscription()]).then(([catalogue, current]) => {
      if (!active) return;
      setPlans(Array.isArray(catalogue) ? catalogue : []);
      if (current && typeof current.plan === "string") {
        setSubscription(current);
        E.setSubscription(current);
      }
    }).catch((error: any) => {
      if (active) setMessage(error.message || "Couldn't load subscription details.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [E.cloud]);

  const choosePlan = async (plan: SubscriptionPlan) => {
    if (plan.id !== "free") {
      setMessage("Paid checkout is not configured yet. You will not be charged and your current plan has not changed.");
      return;
    }
    if (busy || subscription.plan === plan.id || !E.cloud) return;
    setBusy(true);
    setMessage("");
    try {
      const current = await rest.apiSetSubscription(plan.id);
      setSubscription(current);
      E.setSubscription(current);
      setMessage("Free plan is active for your account.");
    } catch (error: any) {
      setMessage(error.message || "Couldn't update your plan.");
    } finally { setBusy(false); }
  };

  return (
    <>
      <Header ctx={ctx} title="Finsight plans" sub="Individual plans that scale with your workspace." />
      <Glass ctx={ctx} style={ctx.s.card}>
        <View style={[ctx.s.herotop, { paddingVertical: 8 }]}>
          <View style={ctx.s.rowIcon}><CreditCard size={17} color={ctx.T.onPrimaryContainer} /></View>
          <View style={{ flex: 1 }}>
            <Text style={ctx.s.title}>Your current plan</Text>
            <Text style={ctx.s.meta}>{subscription.plan.toUpperCase()} · {subscription.status || "active"}{subscription.current_period_end ? ` · renews ${ctx.fmtDate(String(subscription.current_period_end).slice(0, 10))}` : ""}</Text>
          </View>
          <Badge ctx={ctx} label={E.cloud ? "ACTIVE" : "API OFF"} tone={E.cloud ? "primary" : "neutral"} />
        </View>
        {loading && <Text style={ctx.s.help}>Loading plans…</Text>}
      </Glass>

      <Section ctx={ctx} title="Choose a plan" />
      <View style={[ctx.s.bentoRow, { gap: 12 }]}>
        {plans.map((plan) => {
          const current = subscription.plan === plan.id;
          return (
            <Glass key={plan.id} ctx={ctx} style={[ctx.s.card, ctx.s.bentoCol, { marginBottom: ctx.layout.isWide ? 0 : 10, padding: 16 }]}>
              <View style={ctx.s.herotop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[ctx.s.title, { fontSize: 17 }]}>{plan.name}</Text>
                  <Text style={[ctx.s.meta, { marginTop: 3 }]}>{plan.description}</Text>
                </View>
                {current && <Badge ctx={ctx} label="CURRENT" tone="primary" solid />}
              </View>
              <Text style={[ctx.s.statBig, { marginTop: 14 }]}>
                {plan.price === 0 ? "Free" : formatCurrency(plan.price, plan.currency || "INR")}
                <Text style={ctx.s.meta}>{plan.price === 0 ? " forever" : ` / ${plan.interval || "month"}`}</Text>
              </Text>
              {!!plan.limits && <Text style={[ctx.s.meta, { marginTop: 8 }]}>{plan.limits.accounts == null ? "Unlimited" : plan.limits.accounts} accounts · {plan.limits.goals == null ? "Unlimited" : plan.limits.goals} goals</Text>}
              <View style={{ marginTop: 12, gap: 8 }}>
                {plan.features.map((feature) => (
                  <View key={feature} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                    <Check size={14} color={ctx.T.link} style={{ marginTop: 2 }} />
                    <Text style={[ctx.s.meta, { flex: 1, lineHeight: 18 }]}>{feature}</Text>
                  </View>
                ))}
              </View>
              <View style={{ marginTop: 16 }}>
                {plan.id === "free" ? (
                  <PrimaryButton ctx={ctx} label={current ? "Current plan" : busy ? "Updating…" : "Choose Free"} onPress={() => choosePlan(plan)} disabled={current || busy || !E.cloud} />
                ) : (
                  <Pressable style={[ctx.s.ghostBtn, { marginTop: 0 }]} onPress={() => choosePlan(plan)}>
                    <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>Purchase {plan.name} · coming soon</Text>
                  </Pressable>
                )}
              </View>
            </Glass>
          );
        })}
      </View>
      {!!message && <Text style={ctx.s.help}>{message}</Text>}
    </>
  );
}

// ---------------- Export / CSV Import (file picker + inline row fix + chunking) ----------------
export function DataScreen({ E, ctx }: ScreenProps) {
  const [csvText, setCsvText] = useState("");
  const [csvFileName, setCsvFileName] = useState<string>("");
  const [csvRows, setCsvRows] = useState<ParsedCsvRow[] | null>(null);
  const [csvAccountId, setCsvAccountId] = useState(E.accounts[0]?.id || "");
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvStatus, setCsvStatus] = useState("");
  const [csvVisibleCount, setCsvVisibleCount] = useState(20);
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [lastBackupInfo, setLastBackupInfo] = useState("");
  const [restoreJson, setRestoreJson] = useState("");
  const [restorePassphrase, setRestorePassphrase] = useState("");
  const [restorePreview, setRestorePreview] = useState<any>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const accountLabel = (account: (typeof E.accounts)[number]) => formatAccountLabel(account, E.accounts);
  const validRows = useMemo(() => (csvRows || []).filter(isRowValid), [csvRows]);
  const invalidCount = (csvRows?.length || 0) - validRows.length;

  const updateCsvRow = (index: number, patch: Partial<ParsedCsvRow>) => {
    setCsvRows((current) => current ? current.map((row, i) => i === index ? { ...row, ...patch } : row) : current);
  };

  const previewCsv = (raw = csvText) => {
    try {
      const parsed = parseTransactionCsv(raw);
      setCsvRows(parsed.rows);
      setCsvVisibleCount(20);
      setCsvStatus("");
    } catch (error: any) {
      setCsvRows(null);
      setCsvStatus(error?.message || "Could not read this CSV.");
    }
  };

  const handleWebFilePick = (event: any) => {
    const file = event?.target?.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      setCsvText(content);
      previewCsv(content);
    };
    reader.readAsText(file);
  };

  const importCsv = async () => {
    if (!validRows.length || !E.accounts.length) { setCsvStatus("Add an account and ensure at least one valid CSV row."); return; }
    setCsvBusy(true);
    try {
      const transactions = [];
      let deadline = typeof performance !== "undefined" ? performance.now() + 50 : Date.now() + 50;
      for (const row of validRows) {
        const account = E.accounts.find((item) => item.id === row.account_id) || E.accounts.find((item) => item.id === csvAccountId);
        if (!account) throw new Error(`CSV row ${row.row}: choose a source account.`);
        if (account.currency !== row.currency) throw new Error(`CSV row ${row.row}: ${row.currency} does not match ${account.name} (${account.currency}).`);
        const destination = row.type === "transfer" ? E.accounts.find((item) => item.id === row.to_account_id) : undefined;
        if (row.type === "transfer" && !destination) throw new Error(`CSV row ${row.row}: choose a destination account for this transfer.`);
        const toAmount = destination ? (row.to_amount || (destination.currency === account.currency ? row.amount : 0)) : undefined;
        const exchangeRate = destination && destination.currency !== account.currency ? (row.exchange_rate || (toAmount ? toAmount / row.amount : 0)) : undefined;
        if (destination && destination.currency !== account.currency && !(toAmount && exchangeRate)) throw new Error(`CSV row ${row.row}: enter the received amount for this cross-currency transfer.`);
        const prepared = {
          row_number: row.row,
          account_id: account.id,
          to_account_id: destination?.id,
          date: row.date,
          type: row.type as "income" | "expense" | "transfer",
          amount: row.amount,
          currency: row.currency,
          to_amount: toAmount,
          to_currency: destination?.currency,
          exchange_rate: exchangeRate,
          category: row.category,
          description: row.description,
          note: row.note,
        };
        const identity = JSON.stringify([prepared.account_id, prepared.to_account_id, prepared.date, prepared.type, prepared.amount, prepared.currency, prepared.to_amount, prepared.to_currency, prepared.exchange_rate, prepared.category, prepared.description, prepared.note]);
        const fingerprint = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, identity);
        transactions.push({ ...prepared, fingerprint });
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (now >= deadline) {
          await yieldToMain();
          deadline = (typeof performance !== "undefined" ? performance.now() : Date.now()) + 50;
        }
      }
      const result = await rest.apiImportTransactions(transactions, csvFileName || undefined);
      await E.refreshCloud();
      setCsvStatus(`${result.imported} imported · ${result.duplicates} duplicate${result.duplicates === 1 ? "" : "s"} · ${invalidCount} invalid skipped · ${result.errors.length} failed`);
      if (result.errors.length) setCsvStatus((message) => `${message}. First issue: row ${result.errors[0].row}, ${result.errors[0].error}`);
      if (result.historyWarning) setCsvStatus((message) => `${message}. ${result.historyWarning}`);
    } catch (error: any) {
      setCsvStatus(error?.message || "CSV import failed.");
    } finally { setCsvBusy(false); }
  };

  const WebInput = "input" as any;

  const exportVerifiedBackup = async () => {
    if (!E.cloud) { E.notify("Connection required", "Sign in to export verified backups."); return; }
    setBackupBusy(true);
    try {
      const envelope = await rest.apiBackupExport(backupPassphrase);
      const serialized = JSON.stringify(envelope, null, 2);
      const stamp = String(envelope.exported_at || envelope.exportedAt || new Date().toISOString()).slice(0, 19).replace(/[:T]/g, "-");
      if (Platform.OS === "web") {
        const blob = new Blob([serialized], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `finsight-backup-${stamp}${envelope.encrypted ? "-enc" : ""}.json`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: "FinSight Verified Backup", message: serialized });
      }
      const when = String(envelope.exported_at || envelope.exportedAt || "").slice(0, 19).replace("T", " ");
      const digest = String(envelope.checksum || envelope.checksumSha256 || "").slice(0, 12);
      setLastBackupInfo(`Exported ${when} · SHA-256 ${digest}…`);
      E.notify("Backup ready", envelope.encrypted ? "AES-256-GCM encrypted backup exported." : "Integrity-verified backup exported.");
    } catch (err: any) {
      setLastBackupInfo(err?.message || "Backup export failed.");
    } finally {
      setBackupBusy(false);
    }
  };

  const handleBackupFilePick = (event: any) => {
    const file = event?.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRestoreJson(String(reader.result || ""));
      setRestorePreview(null);
      setRestoreStatus("");
    };
    reader.readAsText(file);
  };

  const previewRestoreBackup = async () => {
    setRestoreBusy(true);
    setRestoreStatus("");
    setRestorePreview(null);
    try {
      const parsed = JSON.parse(restoreJson);
      const preview = await rest.apiBackupRestore(parsed, restorePassphrase, false);
      setRestorePreview({ ...preview, raw: parsed });
    } catch (err: any) {
      setRestoreStatus(err?.message || "Invalid backup JSON or wrong passphrase.");
    } finally {
      setRestoreBusy(false);
    }
  };

  const executeRestoreBackup = async () => {
    if (!restorePreview?.raw) return;
    setRestoreBusy(true);
    try {
      const result = await rest.apiBackupRestore(restorePreview.raw, restorePassphrase, true);
      await E.refreshCloud();
      setRestorePreview(null);
      setRestoreJson("");
      const restSummary = result?.restored
        ? Object.entries(result.restored).map(([k, v]) => `${k}: ${v}`).join(", ")
        : "completed";
      setRestoreStatus(`Restore complete (${restSummary}). Duplicate records were skipped safely.`);
      E.notify("Restore complete", "Verified backup imported without overwriting existing rows.");
    } catch (err: any) {
      setRestoreStatus(err?.message || "Restore failed.");
    } finally {
      setRestoreBusy(false);
    }
  };

  return (
    <>
      <Header ctx={ctx} title="Export & import data" sub="Encrypted verified backups, JSON/CSV exports, and deduplicated CSV import." />
      <Glass ctx={ctx} style={ctx.s.note}>
        <Text style={ctx.s.title}>Encrypted Backup & Integrity Export</Text>
        <Text style={[ctx.s.meta, { marginTop: 4, marginBottom: 10, lineHeight: 18 }]}>
          Backups include a SHA-256 integrity checksum. Leave passphrase blank for signed JSON or enter a passphrase for AES-256-GCM encryption.
        </Text>
        <Field ctx={ctx} label="Encryption passphrase (optional)" value={backupPassphrase} onChangeText={setBackupPassphrase} placeholder="Optional passphrase for AES-256 encryption" secure />
        <PrimaryButton ctx={ctx} label="Export verified backup (JSON)" loading={backupBusy} onPress={() => void exportVerifiedBackup()} />
        {!!lastBackupInfo && <Text style={[ctx.s.meta, { marginTop: 8, color: ctx.T.link }]}>{lastBackupInfo}</Text>}
        <View style={{ marginTop: 8 }}><Pressable style={ctx.s.ghostBtn} onPress={E.exportTransactionsCsv}><Text style={{ ...TYPOGRAPHY.labelLg, color: ctx.T.onSurface }}>Export transactions (CSV)</Text></Pressable></View>
      </Glass>

      <Section ctx={ctx} title="Restore verified backup" />
      <Glass ctx={ctx} style={ctx.s.note}>
        <Text style={[ctx.s.meta, { marginBottom: 8, lineHeight: 18 }]}>
          Verify checksum and preview record counts before restoring. Existing records are never overwritten without confirmation and duplicates are skipped.
        </Text>
        {Platform.OS === "web" && (
          <View style={{ marginBottom: 10 }}>
            <WebInput ref={backupFileInputRef} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={handleBackupFilePick} />
            <GhostButton ctx={ctx} label="Choose backup .json file" icon={Upload} onPress={() => backupFileInputRef.current?.click()} />
          </View>
        )}
        <Field ctx={ctx} label="Paste backup JSON" value={restoreJson} onChangeText={(v) => { setRestoreJson(v); setRestorePreview(null); }} multiline placeholder='{"version":2,"checksum":"..."}' />
        <Field ctx={ctx} label="Decryption passphrase (if encrypted)" value={restorePassphrase} onChangeText={setRestorePassphrase} placeholder="Passphrase" secure />
        <PrimaryButton ctx={ctx} label="Verify & preview restore" loading={restoreBusy} disabled={!restoreJson.trim() || !E.cloud} onPress={() => void previewRestoreBackup()} />
        {!!restoreStatus && <Text style={[ctx.s.meta, { marginTop: 8, color: ctx.T.link }]}>{restoreStatus}</Text>}
        {!!restorePreview && (
          <Glass ctx={ctx} tone="low" style={{ marginTop: 12 }}>
            <Text style={ctx.s.title}>Verified Backup Ready</Text>
            <Text style={[ctx.s.meta, { marginTop: 4 }]}>
              Exported: {String(restorePreview.exportedAt || "").slice(0, 19).replace("T", " ")}
            </Text>
            <Text style={[ctx.s.meta, { marginTop: 4 }]}>
              Counts — Accounts: {restorePreview.counts?.accounts || 0}, Tx: {restorePreview.counts?.transactions || 0}, Goals: {restorePreview.counts?.goals || 0}, Bills: {restorePreview.counts?.bills || 0}, Investments: {restorePreview.counts?.investments || 0}
            </Text>
            <View style={{ marginTop: 10 }}>
              <PrimaryButton ctx={ctx} label="Confirm & Restore Missing Records" loading={restoreBusy} onPress={() => void executeRestoreBackup()} />
            </View>
          </Glass>
        )}
      </Glass>

      <Section ctx={ctx} title="CSV import" />
      <Glass ctx={ctx}>
        <Text style={[ctx.s.meta, { marginBottom: 8, lineHeight: 18 }]}>
          Select a .csv file or paste CSV rows below. Invalid rows stay editable inline before importing.
        </Text>
        {Platform.OS === "web" && (
          <View style={{ marginBottom: 10 }}>
            <WebInput ref={fileInputRef} type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={handleWebFilePick} />
            <Pressable accessibilityRole="button" style={[ctx.s.ghostBtn, { marginTop: 0 }]} onPress={() => fileInputRef.current?.click()}>
              <Upload size={15} color={ctx.T.link} />
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>{csvFileName ? `Selected: ${csvFileName}` : "Choose .csv file"}</Text>
            </Pressable>
          </View>
        )}
        <Field ctx={ctx} label="CSV file name (optional)" value={csvFileName} onChangeText={setCsvFileName} placeholder="statement-dec.csv" />
        <Field ctx={ctx} label="Paste CSV" value={csvText} onChangeText={(value) => { setCsvText(value); setCsvRows(null); }} multiline placeholder={'date,type,amount,currency,category,description,note\n2026-12-19,expense,420,INR,Food & Dining,Blue Tokai,'} />
        <PrimaryButton ctx={ctx} label="Preview CSV" onPress={() => previewCsv()} disabled={!csvText.trim()} />

        {!!csvRows && (
          <>
            <Text style={[ctx.s.meta, { marginTop: 10 }]}>
              {validRows.length} valid rows · {invalidCount} need correction
            </Text>
            <Text style={[ctx.s.meta, { marginTop: 8 }]}>Default source account for rows without an account_id</Text>
            <Chips ctx={ctx} options={E.accounts.map(accountLabel)} value={E.accounts.find((item) => item.id === csvAccountId) ? accountLabel(E.accounts.find((item) => item.id === csvAccountId)!) : ""} onChange={(label) => setCsvAccountId(E.accounts.find((item) => accountLabel(item) === label)?.id || "")} />
            {csvRows.slice(0, csvVisibleCount).map((row, index) => {
              const valid = isRowValid(row);
              const source = E.accounts.find((item) => item.id === row.account_id) || E.accounts.find((item) => item.id === csvAccountId);
              const target = E.accounts.find((item) => item.id === row.to_account_id);
              return (
                <View key={`${row.row}-${index}`} style={[ctx.s.cat, { borderTopWidth: 1, borderTopColor: ctx.T.divider, marginTop: 8, paddingTop: 10 }]}>
                  <View style={ctx.s.herotop}>
                    <Text style={ctx.s.title}>CSV row {row.row}</Text>
                    <Badge ctx={ctx} label={valid ? "Ready" : "Fix row"} tone={valid ? "primary" : "error"} />
                  </View>
                  <Chips ctx={ctx} options={["expense", "income", "transfer"]} value={row.type} onChange={(value) => updateCsvRow(index, { type: value })} />
                  <DateField ctx={ctx} label="Date" value={row.date} onChangeText={(value) => updateCsvRow(index, { date: value })} />
                  <Field ctx={ctx} label="Amount" value={row.amountText} keyboardType="decimal-pad" onChangeText={(value) => updateCsvRow(index, { amountText: value, amount: Number(value) })} />
                  <Field ctx={ctx} label="Currency" value={row.currency} onChangeText={(value) => updateCsvRow(index, { currency: value.toUpperCase().slice(0, 3) })} />
                  <Field ctx={ctx} label="Category" value={row.category} onChangeText={(value) => updateCsvRow(index, { category: value })} />
                  <Field ctx={ctx} label="Description" value={row.description} onChangeText={(value) => updateCsvRow(index, { description: value })} />
                  <Text style={[ctx.s.meta, { marginBottom: 4 }]}>From account</Text>
                  <Chips ctx={ctx} options={E.accounts.map(accountLabel)} value={source ? accountLabel(source) : ""} onChange={(label) => updateCsvRow(index, { account_id: E.accounts.find((item) => accountLabel(item) === label)?.id || "" })} />
                  {row.type === "transfer" && (
                    <>
                      <Text style={[ctx.s.meta, { marginTop: 4, marginBottom: 4 }]}>To account</Text>
                      <Chips ctx={ctx} options={E.accounts.filter((account) => account.id !== source?.id).map(accountLabel)} value={target ? accountLabel(target) : ""} onChange={(label) => {
                        const selected = E.accounts.find((item) => accountLabel(item) === label && item.id !== source?.id);
                        updateCsvRow(index, { to_account_id: selected?.id || "", to_currency: selected?.currency || "", to_amount: selected?.currency === source?.currency ? row.amount : row.to_amount, exchange_rate: selected?.currency === source?.currency ? 1 : row.exchange_rate });
                      }} />
                      {!!target && target.currency !== source?.currency && (
                        <>
                          <Field ctx={ctx} label={`Received amount (${target.currency})`} value={row.toAmountText} keyboardType="decimal-pad" onChangeText={(value) => updateCsvRow(index, { toAmountText: value, to_amount: Number(value) })} />
                          {!!row.to_amount && <Text style={ctx.s.meta}>Rate: 1 {row.currency} = {(row.to_amount / row.amount).toFixed(6)} {target.currency}</Text>}
                        </>
                      )}
                    </>
                  )}
                </View>
              );
            })}
            {csvRows.length > csvVisibleCount && (
              <Pressable accessibilityRole="button" style={[ctx.s.ghostBtn, { marginTop: 8 }]} onPress={() => setCsvVisibleCount((count) => count + 20)}>
                <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.link }}>Review 20 more rows</Text>
              </Pressable>
            )}
            <View style={{ marginTop: 10 }}>
              <PrimaryButton ctx={ctx} label={csvBusy ? "Importing…" : `Import ${validRows.length} valid rows`} onPress={() => { void importCsv(); }} disabled={csvBusy || !E.cloud || !E.accounts.length || !validRows.length} />
            </View>
          </>
        )}
        {!!csvStatus && <Text accessibilityLiveRegion="polite" style={[ctx.s.help, { marginTop: 8 }]}>{csvStatus}</Text>}
      </Glass>

      <Section ctx={ctx} title="Recent import history" right={`${E.importBatches.length}`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {E.importBatches.slice(0, 10).map((batch) => {
          const expanded = expandedBatchId === batch.id;
          return (
            <View key={batch.id} style={ctx.s.cat}>
              <Row
                ctx={ctx}
                title={batch.file_name || `${batch.source.toUpperCase()} import`}
                sub={`${ctx.fmtDate(batch.created_at.slice(0, 10))} · ${batch.rows_total} rows · ${batch.duplicate_count} dupes · ${batch.failed_count} failed`}
                amount={`${batch.imported_count} added`}
                right={batch.errors?.length ? <Badge ctx={ctx} label={expanded ? "Hide" : `${batch.errors.length} err`} tone="error" /> : <Badge ctx={ctx} label="Verified" tone="primary" />}
                onPress={batch.errors?.length ? () => setExpandedBatchId(expanded ? null : batch.id) : undefined}
              />
              {expanded && batch.errors?.map((err: any, i: number) => (
                <Text key={i} style={[ctx.s.meta, { marginTop: 4, color: ctx.T.error }]}>
                  Row {err.row ?? i + 1}: {err.error || "Import error"}
                </Text>
              ))}
            </View>
          );
        })}
        {!E.importBatches.length && <EmptyState ctx={ctx} text="Reviewed CSV and SMS imports will appear here." />}
      </Glass>
    </>
  );
}

// ---------------- Manual Exchange Rates (Full CRUD) ----------------
export function ExchangeRatesScreen({ E, ctx }: ScreenProps) {
  const currencies = [...new Set([...CURRENCIES, ...E.accounts.map((a) => a.currency), ...E.tx.map((t) => t.currency), E.currency])].sort();
  const [fromCurrency, setFromCurrency] = useState(currencies.find((c) => c !== E.currency) || "USD");
  const [toCurrency, setToCurrency] = useState(E.currency);
  const [rate, setRate] = useState("");
  const [effectiveOn, setEffectiveOn] = useState(ctx.iso());
  const [editingId, setEditingId] = useState<string | null>(null);

  const startEdit = (item: (typeof E.exchangeRates)[number]) => {
    setEditingId(item.id);
    setFromCurrency(item.from_currency);
    setToCurrency(item.to_currency);
    setRate(String(item.rate));
    setEffectiveOn(item.effective_on);
  };

  const clear = () => {
    setEditingId(null);
    setRate("");
    setEffectiveOn(ctx.iso());
  };

  const submit = async () => {
    const payload = { from_currency: fromCurrency, to_currency: toCurrency, rate: Number(rate), effective_on: effectiveOn };
    const ok = editingId ? await E.editExchangeRate(editingId, payload) : await E.saveExchangeRate(payload);
    if (ok) clear();
  };

  return (
    <>
      <Header ctx={ctx} title="Exchange rates" sub="Convert multi-currency accounts and transactions using rates you enter." />
      <Glass ctx={ctx} style={ctx.s.note}>
        <Text style={ctx.s.title}>{editingId ? "Edit exchange rate" : "Add a rate you trust"}</Text>
        <Text style={[ctx.s.meta, { marginTop: 4, lineHeight: 18 }]}>Rates apply from their effective date. FinSight never fetches unverified rates silently.</Text>
        <View style={{ marginTop: 12 }}>
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>From currency</Text>
          <Chips ctx={ctx} options={[...currencies, "Other"]} value={currencies.includes(fromCurrency) ? fromCurrency : "Other"} onChange={(v) => setFromCurrency(v === "Other" ? "" : v)} />
          {!currencies.includes(fromCurrency) && <Field ctx={ctx} label="From ISO code" value={fromCurrency} onChangeText={(v) => setFromCurrency(v.toUpperCase().slice(0, 3))} placeholder="CAD" />}
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>To currency</Text>
          <Chips ctx={ctx} options={[...currencies, "Other"]} value={currencies.includes(toCurrency) ? toCurrency : "Other"} onChange={(v) => setToCurrency(v === "Other" ? "" : v)} />
          {!currencies.includes(toCurrency) && <Field ctx={ctx} label="To ISO code" value={toCurrency} onChangeText={(v) => setToCurrency(v.toUpperCase().slice(0, 3))} placeholder="INR" />}
          <Text style={[ctx.s.meta, { marginTop: 4, marginBottom: 4 }]}>1 {fromCurrency || "FROM"} equals ({toCurrency || "TO"})</Text>
          <AmountField ctx={ctx} symbol={toCurrency || "TO"} value={rate} onChangeText={setRate} />
          <DateField ctx={ctx} label="Effective from" value={effectiveOn} onChangeText={setEffectiveOn} />
          <PrimaryButton
            ctx={ctx}
            label={editingId ? "Update exchange rate" : "Save exchange rate"}
            onPress={() => { void submit(); }}
            disabled={!/^[A-Z]{3}$/.test(fromCurrency) || !/^[A-Z]{3}$/.test(toCurrency) || fromCurrency === toCurrency || !(Number(rate) > 0) || !isValidIsoDate(effectiveOn)}
          />
          {!!editingId && <GhostButton ctx={ctx} label="Cancel editing" onPress={clear} />}
        </View>
      </Glass>

      <Section ctx={ctx} title="Saved rates" right={`${E.exchangeRates.length}`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {[...E.exchangeRates].sort((a, b) => b.effective_on.localeCompare(a.effective_on)).map((item) => (
          <View key={item.id} style={ctx.s.row}>
            <View style={ctx.s.rowIcon}><Globe size={16} color={ctx.T.onPrimaryContainer} /></View>
            <View style={{ flex: 1 }}>
              <Text style={ctx.s.title}>1 {item.from_currency} = {item.rate} {item.to_currency}</Text>
              <Text style={ctx.s.meta}>Effective {ctx.fmtDate(item.effective_on)}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Edit exchange rate" onPress={() => startEdit(item)} style={{ padding: 6 }}>
              <Pencil size={15} color={ctx.T.onSurfaceVariant} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete exchange rate"
              onPress={() => E.openConfirm("Delete rate?", `Remove 1 ${item.from_currency} = ${item.rate} ${item.to_currency}?`, [
                { label: "Delete", tone: "danger", onPress: () => E.deleteExchangeRate(item.id) },
                { label: "Cancel", tone: "neutral", onPress: () => {} },
              ])}
              style={{ padding: 6 }}
            >
              <Trash2 size={15} color={ctx.T.error} />
            </Pressable>
          </View>
        ))}
        {!E.exchangeRates.length && <EmptyState ctx={ctx} text="No rates saved. Different currency amounts stay grouped separately." />}
      </Glass>
      {E.convertedBalanceTotal !== null && <Text style={ctx.s.help}>All current account balances convert to {ctx.money(E.convertedBalanceTotal, E.currency)} using the latest rates.</Text>}
    </>
  );
}

// ---------------- Reports ----------------
function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function ReportsScreen({ E, ctx }: ScreenProps) {
  const [timeframe, setTimeframe] = useState<TimeframeKey>("month");
  const [customStart, setCustomStart] = useState(localIsoDate(-30));
  const [customEnd, setCustomEnd] = useState(localIsoDate(0));

  const period = useMemo(
    () => computePeriodMetrics(E.tx, timeframe, E.currency, E.rateFor, { customStart, customEnd, fallbackMonthlyIncome: E.income }),
    [E.tx, timeframe, E.currency, E.exchangeRates, customStart, customEnd, E.income],
  );
  const recurring = useMemo(() => detectRecurringExpenses(E.tx as any), [E.tx]);
  const anomalies = useMemo(() => detectSpendingAnomalies(E.tx as any, E.currency, E.rateFor), [E.tx, E.currency, E.exchangeRates]);

  const topCategory = period.categoryTotals[0];
  const maskMoney = (n: number, c?: string) => (E.privacyHideBalances ? "••••••" : ctx.money(n, c));

  const guidance = period.income <= 0
    ? `Add income records in ${E.currency} to evaluate savings rate cleanly across ${timeframe} windows.`
    : period.savings < 0
      ? `Spending exceeded income by ${ctx.money(Math.abs(period.savings), E.currency)}. ${topCategory ? `${topCategory[0]} was the highest category at ${ctx.money(topCategory[1], E.currency)}.` : ""}`
      : topCategory
        ? `${topCategory[0]} is the highest category (${ctx.money(topCategory[1], E.currency)}) with ${period.savingsRate}% savings rate.`
        : `Income exceeded spending by ${ctx.money(period.savings, E.currency)} in this range.`;

  const exportPrintReport = async () => {
    const title = `FinSight Financial Report (${period.range.start} to ${period.range.end})`;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const catRows = period.categoryTotals
        .map(([cat, amt]) => `<tr><td>${escapeHtml(cat)}</td><td style="text-align:right">${escapeHtml(ctx.money(amt, E.currency))}</td></tr>`)
        .join("");
      const merchRows = period.merchantTotals
        .slice(0, 8)
        .map(([m, amt]) => `<tr><td>${escapeHtml(m)}</td><td style="text-align:right">${escapeHtml(ctx.money(amt, E.currency))}</td></tr>`)
        .join("");
      const html = `<!doctype html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;padding:32px;color:#030104}h1{color:#148251}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{padding:8px;border-bottom:1px solid #ddd;text-align:left}</style></head><body><h1>${escapeHtml(title)}</h1><p>Income: <strong>${escapeHtml(ctx.money(period.income, E.currency))}</strong> | Expenses: <strong>${escapeHtml(ctx.money(period.spent, E.currency))}</strong> | Net Savings: <strong>${escapeHtml(ctx.money(period.savings, E.currency))}</strong> (${period.savingsRate}%)</p><h2>Categories</h2><table><thead><tr><th>Category</th><th style="text-align:right">Amount</th></tr></thead><tbody>${catRows || "<tr><td colspan='2'>No expenses</td></tr>"}</tbody></table><h2>Top Merchants</h2><table><thead><tr><th>Merchant</th><th style="text-align:right">Amount</th></tr></thead><tbody>${merchRows || "<tr><td colspan='2'>No merchants</td></tr>"}</tbody></table></body></html>`;
      const win = window.open("", "_blank");
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        win.print();
      }
      return;
    }
    const summaryText = [
      title,
      `Income: ${ctx.money(period.income, E.currency)}`,
      `Expenses: ${ctx.money(period.spent, E.currency)}`,
      `Net Savings: ${ctx.money(period.savings, E.currency)} (${period.savingsRate}%)`,
      `Top Categories: ${period.categoryTotals.slice(0, 5).map(([c, v]) => `${c}: ${ctx.money(v, E.currency)}`).join(", ") || "None"}`,
    ].join("\n");
    await Share.share({ title, message: summaryText });
  };

  return (
    <>
      <Header ctx={ctx} title="Reports & Analytics" sub={`${period.range.start} to ${period.range.end}`} />
      <Chips
        ctx={ctx}
        options={["Week", "Month", "Quarter", "Year", "Custom"]}
        value={timeframe.charAt(0).toUpperCase() + timeframe.slice(1)}
        onChange={(v) => setTimeframe(v.toLowerCase() as TimeframeKey)}
      />
      {timeframe === "custom" && (
        <Glass ctx={ctx} tone="low" style={{ marginBottom: 12 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <View style={{ flex: 1, minWidth: 140 }}><DateField ctx={ctx} label="From" value={customStart} onChangeText={setCustomStart} /></View>
            <View style={{ flex: 1, minWidth: 140 }}><DateField ctx={ctx} label="To" value={customEnd} onChangeText={setCustomEnd} /></View>
          </View>
        </Glass>
      )}

      <View style={ctx.s.stats}>
        <Glass ctx={ctx} style={ctx.s.stat}><Text style={ctx.s.meta}>Income</Text><Text style={[ctx.s.statValue, { color: ctx.T.link }]}>{maskMoney(period.income)}</Text></Glass>
        <Glass ctx={ctx} style={ctx.s.stat}><Text style={ctx.s.meta}>Expenses</Text><Text style={[ctx.s.statValue, { color: ctx.T.onSurface }]}>{maskMoney(period.spent)}</Text></Glass>
        <Glass ctx={ctx} style={[ctx.s.stat, { backgroundColor: ctx.T.primary, borderColor: ctx.T.primary }]} contentStyle={{ backgroundColor: "transparent" }}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Net savings</Text>
          <Text style={[ctx.s.statValue, { color: ctx.T.heroText }]}>{maskMoney(period.savings)}</Text>
        </Glass>
      </View>

      <Glass ctx={ctx} style={ctx.s.note}>
        <View style={ctx.s.herotop}>
          <Text style={ctx.s.title}>Savings rate & forecast</Text>
          <Text style={{ ...TYPOGRAPHY.monoMd, color: ctx.T.link }}>{period.savingsRate}%</Text>
        </View>
        <Bar ctx={ctx} value={Math.max(0, period.savingsRate)} color={ctx.T.primary} />
        <Text style={[ctx.s.help, { marginTop: 8 }]}>Projected 3-month savings pace: {maskMoney(period.savings * 3)} · Recurring bills {maskMoney(Math.round(E.monthlyBills))}/mo.</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <PrimaryButton ctx={ctx} label={Platform.OS === "web" ? "Print / Save PDF Report" : "Share Report"} onPress={() => void exportPrintReport()} />
          </View>
          <GhostButton ctx={ctx} label="Export CSV" onPress={E.exportTransactionsCsv} />
        </View>
      </Glass>

      <Section ctx={ctx} title="Cash flow trend" />
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        <CashflowTrendChart
          ctx={ctx}
          data={period.trendSeries.map((s) => ({ key: s.label, label: s.label, income: s.income, expense: s.spent }))}
        />
      </Glass>

      <Section ctx={ctx} title="Guidance from your records" />
      <Glass ctx={ctx} tone="primaryContainer" style={{ marginBottom: 14 }}>
        <Text style={[ctx.s.meta, { lineHeight: 19, color: ctx.T.onPrimaryContainer }]}>{guidance}</Text>
      </Glass>

      <Section ctx={ctx} title="Category breakdown" />
      <Glass ctx={ctx} style={ctx.s.card}>
        {period.categoryTotals.length ? (
          <AllocationBarChart
            ctx={ctx}
            items={period.categoryTotals.slice(0, 8).map(([c, v]) => ({
              key: c,
              label: c,
              amount: v,
              sharePct: period.spent > 0 ? (v / period.spent) * 100 : 0,
            }))}
          />
        ) : <EmptyState ctx={ctx} text="No expenses recorded in this period." />}
      </Glass>

      <Section ctx={ctx} title="Top merchants" />
      <Glass ctx={ctx} style={ctx.s.card}>
        {period.merchantTotals.length ? period.merchantTotals.slice(0, 6).map(([merchant, total], idx) => (
          <Row
            key={merchant}
            ctx={ctx}
            title={merchant}
            sub={`Rank #${idx + 1} in selected period`}
            amount={maskMoney(total)}
          />
        )) : <EmptyState ctx={ctx} text="No merchant expenses found in this period." />}
      </Glass>

      <Section ctx={ctx} title="Recurring expenses & anomalies" />
      <Glass ctx={ctx} style={ctx.s.card}>
        {anomalies.map((a) => (
          <Row
            key={a.category}
            ctx={ctx}
            title={`Unusual spend · ${a.category}`}
            sub={`3-month avg ${maskMoney(a.averageAmount)} · +${a.increasePct}% spike this month`}
            amount={maskMoney(a.currentAmount)}
            color={ctx.T.error}
          />
        ))}
        {recurring.slice(0, 5).map((r) => (
          <Row
            key={`${r.title}-${r.cadence}`}
            ctx={ctx}
            title={`Recurring · ${r.title}`}
            sub={`${r.cadence} cadence · ${r.occurrences} occurrences`}
            amount={maskMoney(r.amount, r.currency)}
          />
        ))}
        {!anomalies.length && !recurring.length && <EmptyState ctx={ctx} text="No unusual spikes or repeated expenses detected yet." />}
      </Glass>
    </>
  );
}

// ---------------- Budgets / Spending Pace (Month switcher, Edit/Delete, Drill-down) ----------------
export function BudgetsScreen({ E, ctx }: ScreenProps) {
  const [category, setCategory] = useState("Food & Dining");
  const [amount, setAmount] = useState("");
  const [budgetCurrency, setBudgetCurrency] = useState(E.currency);
  const [period, setPeriod] = useState(`${localIsoDate().slice(0, 7)}-01`);
  const [rollover, setRollover] = useState("No rollover");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [drillBudgetId, setDrillBudgetId] = useState<string | null>(null);

  const shiftMonth = (delta: number) => {
    const d = new Date(`${period}T12:00:00`);
    d.setMonth(d.getMonth() + delta);
    setPeriod(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`);
  };

  const start = new Date(`${period}T12:00:00`);
  const nextMonth = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  const end = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-01`;
  const categories = [...new Set([
    ...E.categories.filter((c) => c.type === "expense").map((c) => c.name),
    ...E.tx.map((t) => t.category),
    "Food & Dining", "Transport", "Bills & Utilities", "Groceries", "Other",
  ])];

  const rows = E.budgets.filter((b) => b.period_start === period).map((budget) => {
    const matchingTx = E.tx.filter((t) => t.kind === "expense" && t.category === budget.category && t.currency === budget.currency && t.date >= period && t.date < end);
    const transactionSpend = matchingTx.reduce((sum, t) => sum + t.amount, 0);
    const matchingBillPayments: Array<{ id: string; billName: string; amount: number; date: string }> = [];
    Object.entries(E.billPayments).forEach(([billId, payments]) => {
      const bill = E.bills.find((item) => item.id === billId);
      if (!bill || bill.category !== budget.category || bill.currency !== budget.currency) return;
      payments.filter((payment) => !payment.transactionId && payment.date >= period && payment.date < end).forEach((p) => {
        matchingBillPayments.push({ id: p.id, billName: bill.name, amount: p.amount, date: p.date });
      });
    });
    const unpaidExpenseSpend = matchingBillPayments.reduce((s, p) => s + p.amount, 0);
    return { ...budget, spent: transactionSpend + unpaidExpenseSpend, matchingTx, matchingBillPayments };
  });

  const drillBudget = rows.find((r) => r.id === drillBudgetId) || null;
  const currencyTotals = E.monthCurrencyTotals || [];
  const spentPct = E.income ? (E.spent / E.income) * 100 : 0;
  const net = E.income - E.spent;

  const saveOrUpdate = async () => {
    if (editingId) {
      const ok = await E.editBudget(editingId, { amount: Number(amount), rollover_enabled: rollover === "Rollover" });
      if (ok) { setEditingId(null); setAmount(""); }
    } else {
      const ok = await E.saveBudget({ category, period_start: period, amount: Number(amount), currency: budgetCurrency, rollover_enabled: rollover === "Rollover" });
      if (ok) setAmount("");
    }
  };

  return (
    <>
      <Header ctx={ctx} title="Spending pace" sub="Monthly category budgets with optional rollover." />
      <Glass ctx={ctx} style={{ backgroundColor: ctx.T.primary, borderColor: ctx.T.primary }} contentStyle={{ backgroundColor: "transparent" }}>
        <View style={ctx.s.herotop}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Spent vs income · {E.currency}</Text>
          {E.income > 0 && <Badge ctx={ctx} label={`${Math.round(spentPct)}%`} tone="primary" />}
        </View>
        <Text style={[ctx.s.big, { color: ctx.T.heroText }]}>{ctx.money(E.spent, E.currency)} <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>/ {ctx.money(E.income, E.currency)}</Text></Text>
        <View style={[ctx.s.bar, { backgroundColor: "rgba(255,255,255,0.24)" }]}>
          <View style={{ width: `${Math.min(100, spentPct)}%` as any, height: "100%", backgroundColor: "#FFFFFF", borderRadius: 999 }} />
        </View>
        <Text style={[ctx.s.meta, { marginTop: 8, color: ctx.T.heroMuted }]}>
          {E.income > 0 ? `${ctx.money(net, E.currency)} net cash flow this month.` : "Add monthly income in Settings to track income percentage."}
        </Text>
        {currencyTotals.filter((x) => x.currency !== E.currency).map((x) => (
          <Text key={x.currency} style={[ctx.s.meta, { marginTop: 4, color: ctx.T.heroText }]}>{x.currency}: {ctx.money(x.spent, x.currency)} spent · {ctx.money(x.income, x.currency)} income</Text>
        ))}
      </Glass>

      {/* Month Switcher */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, padding: 8, borderRadius: RADII.full, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shiftMonth(-1)} style={{ padding: 8 }}>
          <ChevronLeft size={18} color={ctx.T.onSurface} />
        </Pressable>
        <Text style={[TYPOGRAPHY.monoMd, { color: ctx.T.onSurface }]}>{period.slice(0, 7)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shiftMonth(1)} style={{ padding: 8 }}>
          <ChevronRight size={18} color={ctx.T.onSurface} />
        </Pressable>
      </View>

      <Section ctx={ctx} title={editingId ? "Edit monthly budget" : "Set monthly budget"} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {!editingId && (
          <>
            <Text style={[ctx.s.meta, { marginTop: 6, marginBottom: 4 }]}>Category</Text>
            <Chips ctx={ctx} options={categories.slice(0, 12)} value={category} onChange={setCategory} />
          </>
        )}
        <AmountField ctx={ctx} symbol={budgetCurrency} value={amount} onChangeText={setAmount} />
        {!editingId && <Field ctx={ctx} label="Budget currency (ISO code)" value={budgetCurrency} onChangeText={(value) => setBudgetCurrency(value.toUpperCase().slice(0, 3))} />}
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Unused / overspent amount</Text>
        <Chips ctx={ctx} options={["No rollover", "Rollover"]} value={rollover} onChange={setRollover} />
        <View style={{ paddingBottom: 8 }}>
          <PrimaryButton ctx={ctx} label={editingId ? "Update budget" : "Save monthly budget"} onPress={() => { void saveOrUpdate(); }} disabled={!category || !/^\d{4}-\d{2}-01$/.test(period) || !(Number(amount) > 0) || !/^[A-Z]{3}$/.test(budgetCurrency)} />
          {editingId && <GhostButton ctx={ctx} label="Cancel editing" onPress={() => { setEditingId(null); setAmount(""); }} />}
        </View>
      </Glass>

      <Section ctx={ctx} title={`Active budgets · ${period.slice(0, 7)}`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {rows.map((budget) => {
          const available = budget.amount + budget.carry_in;
          const remaining = available - budget.spent;
          const percent = available > 0 ? (budget.spent / available) * 100 : 0;
          const todayDate = new Date();
          const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
          const isCurrentPeriod = period.slice(0, 7) === `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, "0")}`;
          const elapsedDays = isCurrentPeriod ? Math.max(1, todayDate.getDate()) : daysInMonth;
          const dailyRate = budget.spent / elapsedDays;
          const projectedMonthSpend = dailyRate * daysInMonth;
          const overspendRisk = isCurrentPeriod && remaining >= 0 && projectedMonthSpend > available * 1.05;
          const statusLabel = remaining < 0
            ? "Over limit"
            : overspendRisk
              ? `${Math.round(percent)}% · Pace alert`
              : percent >= 80
                ? `${Math.round(percent)}% · Near limit`
                : `${Math.round(percent)}% · On pace`;
          return (
            <View key={budget.id} style={ctx.s.cat}>
              <Pressable accessibilityRole="button" onPress={() => setDrillBudgetId(budget.id)}>
                <View style={ctx.s.herotop}>
                  <Text style={ctx.s.title}>{budget.category}</Text>
                  <Badge ctx={ctx} label={statusLabel} tone={remaining < 0 ? "error" : (percent >= 80 || overspendRisk) ? "warning" : "primary"} />
                </View>
                <Bar ctx={ctx} value={percent} color={remaining >= 0 ? ctx.T.primary : ctx.T.error} />
                <Text style={[ctx.s.meta, { marginTop: 6, fontFamily: FONT_FAMILY.mono }]}>
                  Used {ctx.money(budget.spent, budget.currency)} · {remaining >= 0 ? `Left ${ctx.money(remaining, budget.currency)}` : `Over by ${ctx.money(Math.abs(remaining), budget.currency)}`} · Limit {ctx.money(available, budget.currency)}
                </Text>
                <View style={[ctx.s.herotop, { marginTop: 4 }]}>
                  <Text style={ctx.s.meta}>
                    Rate {ctx.money(Math.round(dailyRate), budget.currency)}/day{overspendRisk ? ` · At this pace ~${ctx.money(Math.round(projectedMonthSpend), budget.currency)}/mo` : ` · ${budget.rollover_enabled ? "Rollover on" : "No rollover"}`}
                  </Text>
                  <Text style={ctx.s.link}>Drill down</Text>
                </View>
              </Pressable>
              <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => { setEditingId(budget.id); setCategory(budget.category); setAmount(String(budget.amount)); setBudgetCurrency(budget.currency); setRollover(budget.rollover_enabled ? "Rollover" : "No rollover"); }}
                >
                  <Text style={ctx.s.link}>Edit</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => E.openConfirm("Delete budget?", `Remove ${budget.category} budget for ${period.slice(0, 7)}?`, [
                    { label: "Delete", tone: "danger", onPress: () => E.deleteBudget(budget.id) },
                    { label: "Cancel", tone: "neutral", onPress: () => {} },
                  ])}
                >
                  <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.error }}>Delete</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
        {!rows.length && <EmptyState ctx={ctx} text="No budgets for this month yet. Add one above." />}
      </Glass>

      {/* Budget Drill-Down Modal */}
      {!!drillBudget && (
        <AdaptiveDialog
          visible={Boolean(drillBudget)}
          onClose={() => setDrillBudgetId(null)}
          title={`${drillBudget.category} · ${period.slice(0, 7)}`}
          subtitle={`${ctx.money(drillBudget.spent, drillBudget.currency)} spent of ${ctx.money(drillBudget.amount + drillBudget.carry_in, drillBudget.currency)}`}
          ctx={ctx}
        >
          {drillBudget.matchingTx.map((t) => (
            <Row key={t.id} ctx={ctx} title={t.title} sub={ctx.fmtDate(t.date)} amount={ctx.money(t.amount, t.currency)} onPress={() => { setDrillBudgetId(null); E.setSelected(t); E.setSubpage("Transaction detail"); }} />
          ))}
          {drillBudget.matchingBillPayments.map((bp) => (
            <Row key={bp.id} ctx={ctx} title={`${bp.billName} (unlinked bill)`} sub={ctx.fmtDate(bp.date)} amount={ctx.money(bp.amount, drillBudget.currency)} />
          ))}
          {!drillBudget.matchingTx.length && !drillBudget.matchingBillPayments.length && (
            <EmptyState ctx={ctx} text="No recorded expenses or unlinked bill payments for this category and month." />
          )}
        </AdaptiveDialog>
      )}
    </>
  );
}

// ---------------- Help & Live Diagnostics ----------------
export function HelpScreen({ E, ctx }: ScreenProps) {
  const [diagBusy, setDiagBusy] = useState(false);
  const [apiDiag, setApiDiag] = useState<{ ok: boolean; text: string } | null>(null);
  const [smsDiag, setSmsDiag] = useState<{ ok: boolean; text: string } | null>(null);

  const runDiagnostics = async () => {
    setDiagBusy(true);
    try {
      const h = await rest.apiHealth();
      setApiDiag({ ok: h.ok, text: `Backend OK (${h.storage}) · ${String(h.time).slice(0, 19)}` });
    } catch (e: any) {
      setApiDiag({ ok: false, text: e?.message || "Backend unreachable" });
    }
    try {
      const s = await rest.apiHealthSms();
      setSmsDiag({ ok: s.ok, text: `SMS parser OK (${s.service})` });
    } catch (e: any) {
      setSmsDiag({ ok: false, text: e?.message || "SMS parser unavailable" });
    }
    setDiagBusy(false);
  };

  return (
    <>
      <Header ctx={ctx} title="Help & support" sub="How Finsight thinks + live system diagnostics." />

      <View style={ctx.s.stats}>
        <Pressable style={{ flex: 1, minWidth: 140 }} onPress={() => E.setSubpage("Settings")}>
          <Glass ctx={ctx} style={{ padding: 14, gap: 6 }}>
            <Settings size={18} color={ctx.T.link} />
            <Text style={ctx.s.title}>SMS Bridge</Text>
            <Text style={ctx.s.meta}>Setup & review</Text>
          </Glass>
        </Pressable>
        <Pressable style={{ flex: 1, minWidth: 140 }} onPress={() => E.setSubpage("Export data")}>
          <Glass ctx={ctx} style={{ padding: 14, gap: 6 }}>
            <FileText size={18} color={ctx.T.link} />
            <Text style={ctx.s.title}>CSV Import</Text>
            <Text style={ctx.s.meta}>Column guide</Text>
          </Glass>
        </Pressable>
      </View>

      <Section ctx={ctx} title="Common questions" />
      <Accordion ctx={ctx} title="Lending vs Recurring Bills — how are they separated?" defaultOpen>
        <Text style={[ctx.s.meta, { lineHeight: 19 }]}>Personal Lending (Activity → Lending) tracks one-off IOUs in both directions with settlement history. Bills (Planning → Bills) tracks recurring rent, utilities, and subscriptions with cycle reminders.</Text>
      </Accordion>
      <Accordion ctx={ctx} title="How does Thought Catcher parse entries?">
        <Text style={[ctx.s.meta, { lineHeight: 19 }]}>It extracts amount, currency, merchant, and entry kind locally on-device and saves your draft automatically until you tap Save.</Text>
      </Accordion>
      <Accordion ctx={ctx} title="How does Goal conflict detection work?">
        <Text style={[ctx.s.meta, { lineHeight: 19 }]}>The waterfall funds Essential goals first, then Important, then Flexible, showing exact monthly shortfalls and projected delays.</Text>
      </Accordion>
      <Accordion ctx={ctx} title="Is raw SMS text stored in the database?">
        <Text style={[ctx.s.meta, { lineHeight: 19 }]}>No. Raw SMS text is cleared immediately after extraction and never written to your ledger.</Text>
      </Accordion>

      <Section ctx={ctx} title="System diagnostics" />
      <Glass ctx={ctx}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <View style={ctx.s.rowIcon}><Activity size={17} color={ctx.T.onPrimaryContainer} /></View>
          <View style={{ flex: 1 }}>
            <Text style={ctx.s.title}>Backend & SMS Service Health</Text>
            <Text style={ctx.s.meta}>Verify live connectivity without exposing account numbers or balances.</Text>
          </View>
        </View>
        <PrimaryButton ctx={ctx} label={diagBusy ? "Checking…" : "Run diagnostics"} onPress={() => { void runDiagnostics(); }} disabled={diagBusy || !E.cloud} />
        {apiDiag && (
          <Text style={[ctx.s.meta, { marginTop: 10, color: apiDiag.ok ? ctx.T.link : ctx.T.error }]}>
            • API: {apiDiag.text}
          </Text>
        )}
        {smsDiag && (
          <Text style={[ctx.s.meta, { marginTop: 4, color: smsDiag.ok ? ctx.T.link : ctx.T.error }]}>
            • SMS: {smsDiag.text}
          </Text>
        )}
      </Glass>

      <Glass ctx={ctx} style={ctx.s.note}>
        <Text style={ctx.s.meta}>Finsight Glass · Expo SDK 51 · Version 1.0.0 ({Platform.OS})</Text>
      </Glass>
    </>
  );
}
