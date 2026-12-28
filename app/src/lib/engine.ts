// ============================================================
// App state engine.
//   FRONTEND ⇄ BACKEND split: all persistence goes through the
//   REST API (src/lib/restClient.ts → backend/server.js).
//   All mutations require a live server response; read-only cached
//   snapshot is retained for offline resilience.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, Share } from "react-native";
import * as rest from "./restClient";
import { localIsoDate } from "./format";
import type { Priority } from "./goalEngine";
import type { NetWorthSnapshotRecord } from "./financeEngine";
import { syncLocalBillReminders } from "./notifications";
import { preloadAppAssets, scheduleTask } from "./webScheduling";
import type { ConfirmOption } from "../components/web/WebDialog";

export type Tab = "Overview" | "Activity" | "Planning" | "Wealth" | "More";
export type LegacyTab = Tab | "Spend" | "Due" | "Invest" | "Goal" | "Bill";
export type ActivityView = "ledger" | "accounts" | "categories" | "lending";
export type PlanningView = "budgets" | "bills" | "goals";
export type WealthView = "portfolio" | "networth" | "health";
export type Kind = "Expense" | "Income" | "Transfer" | "Lending" | "Due" | "Bill" | "Goal" | "Goal contribution" | "Investment";

export interface UserProfile { fullName: string; email: string; phone: string; currency?: string }
export interface Account { id: string; name: string; type: string; balance: number; currency: string; institutionName?: string | null; accountMask?: string | null; updatedAt?: string | null }
export interface Tx {
  id: string; title: string; category: string; amount: number; currency: string;
  toAmount?: number; toCurrency?: string; exchangeRate?: number;
  kind: "income" | "expense" | "transfer"; date: string; note?: string;
  accountId?: string; accountName?: string; accountMask?: string | null;
  toAccountId?: string; toAccountName?: string; source?: string;
  merchant?: string; tags?: string[]; status?: "completed" | "pending";
  isRecurring?: boolean; attachmentNote?: string;
}
export interface Due { id: string; person: string; amount: number; paid: number; currency: string; direction: "i_owe" | "owed_to_me"; date: string; note?: string }
export interface DuePayment { id: string; due_id?: string; amount: number; currency: string; note: string; date: string }
export interface Asset { id: string; name: string; type: string; invested: number; value: number; currency: string; purchaseDate?: string }
export interface InvTx { id: string; type: string; amount: number; currency: string; date: string; note?: string }
export interface Goal { id: string; name: string; target: number; saved: number; currency: string; date: string; priority: Priority; isCompleted?: boolean }
export interface GoalContribution { id: string; goal_id: string; amount: number; currency: string; date: string; note: string }
export interface Bill { id: string; name: string; amount: number; previousAmount?: number; currency: string; category: string; frequency: string; date: string; status: string; accountId?: string; reminderDays?: number }
export interface BillOccurrence { id: string; bill_id: string; due_date: string; amount: number; currency: string; status: string }
export interface CategoryOption { id: string; name: string; type: "income" | "expense" | "transfer" | string; budgetLimit: number }
export interface Budget { id: string; category: string; period_start: string; amount: number; currency: string; rollover_enabled: boolean; carry_in: number }
export interface AccountReconciliation { id: string; account_id: string; system_balance: number; actual_balance: number; adjustment: number; note: string; reconciled_at: string }
export interface ExchangeRate { id: string; from_currency: string; to_currency: string; rate: number; effective_on: string }
export interface ImportBatch { id: string; source: "csv" | "sms"; file_name?: string | null; rows_total: number; imported_count: number; duplicate_count: number; failed_count: number; errors: any[]; created_at: string }
export interface ConnectedSource { id: string; kind: "broker" | "card"; provider: string; label?: string; status: string; meta?: any }

const iso = localIsoDate;
const nextBillDate = (value: string, frequency: string) => {
  const d = new Date(`${value}T12:00:00`);
  if (frequency.toLowerCase() === "weekly") d.setDate(d.getDate() + 7);
  else {
    const day = d.getDate();
    const monthDelta = frequency.toLowerCase() === "quarterly" ? 3 : frequency.toLowerCase() === "yearly" ? 12 : 1;
    d.setDate(1);
    d.setMonth(d.getMonth() + monthDelta);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, lastDay));
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const dateDay = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${dateDay}`;
};
const assetDbType: Record<string, string> = { "Mutual fund": "mutual_funds", Stocks: "stocks", ETF: "etf", Gold: "gold", FD: "fd", Crypto: "crypto", "Real estate": "real_estate", PPF: "other" };

export interface QuickInput {
  kind: Kind;
  name: string;
  amount: number;
  extra: string;
  priority?: Priority;
  date?: string;
  accountId?: string;
  toAccountId?: string;
  toAmount?: number;
  exchangeRate?: number;
  currency?: string;
  currentValue?: number;
  savedAmount?: number;
  reminderDays?: number;
  category?: string;
  note?: string;
  merchant?: string;
  tags?: string[];
  status?: "completed" | "pending";
  isRecurring?: boolean;
  attachmentNote?: string;
  goalId?: string;
}

export interface UndoEntry {
  label: string;
  entity: "transactions" | "bills" | "dues" | "goals" | "investments";
  id: string;
}

export interface ConfirmModalState {
  title: string;
  message: string;
  actions: ConfirmOption[];
}

export function useAppEngine() {
  const cloud = rest.isApiConfigured;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [authMode, setAuthMode] = useState<"welcome" | "login" | "signup" | "reset">("login");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authErrorCode, setAuthErrorCode] = useState<string | undefined>(undefined);
  const [authRetryAfter, setAuthRetryAfter] = useState<number | undefined>(undefined);
  const [authInfo, setAuthInfo] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [deletionPending, setDeletionPending] = useState(false);

  const [tab, setTab] = useState<Tab>("Overview");
  const [activityView, setActivityView] = useState<ActivityView>("ledger");
  const [planningView, setPlanningView] = useState<PlanningView>("bills");
  const [wealthView, setWealthView] = useState<WealthView>("portfolio");
  const [subpage, setSubpageState] = useState<string>("");
  const subpageRef = useRef("");
  const subpageHistory = useRef<string[]>([]);
  const setSubpage = useCallback((next: string) => {
    const current = subpageRef.current;
    const history = subpageHistory.current;
    let resolved = next;
    if (!next) resolved = history.pop() || "";
    else if (next !== current) {
      if (history[history.length - 1] === next) history.pop();
      else if (current) history.push(current);
    }
    subpageRef.current = resolved;
    setSubpageState(resolved);
  }, []);
  const goBack = useCallback(() => setSubpage(""), [setSubpage]);
  const selectTab = useCallback((next: LegacyTab) => {
    if (next === "Spend") { setTab("Overview"); }
    else if (next === "Due") { setTab("Activity"); setActivityView("lending"); }
    else if (next === "Bill") { setTab("Planning"); setPlanningView("bills"); }
    else if (next === "Goal") { setTab("Planning"); setPlanningView("goals"); }
    else if (next === "Invest") { setTab("Wealth"); setWealthView("portfolio"); }
    else { setTab(next); }
    subpageHistory.current = [];
    subpageRef.current = "";
    setSubpageState("");
  }, []);

  const [selected, setSelected] = useState<any>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickThoughtSeed, setQuickThoughtSeed] = useState("");
  const openQuickAdd = useCallback((thought = "") => {
    setQuickThoughtSeed(thought);
    setQuickOpen(true);
  }, []);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toast, setToast] = useState<string>("");
  const [lastUndo, setLastUndo] = useState<UndoEntry | null>(null);
  const [readAlertIds, setReadAlertIds] = useState<Record<string, boolean>>({});
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);
  const [offline, setOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [currency, setCurrency] = useState("INR");
  const [themeName, setThemeName] = useState<"dark" | "light">("dark");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [tx, setTx] = useState<Tx[]>([]);
  const [dues, setDues] = useState<Due[]>([]);
  const [duePayments, setDuePayments] = useState<Record<string, DuePayment[]>>({});
  const [assets, setAssets] = useState<Asset[]>([]);
  const [invTx, setInvTx] = useState<Record<string, InvTx[]>>({});
  const [goals, setGoals] = useState<Goal[]>([]);
  const [goalContributions, setGoalContributions] = useState<Record<string, GoalContribution[]>>({});
  const [bills, setBills] = useState<Bill[]>([]);
  const [billPayments, setBillPayments] = useState<Record<string, { id: string; amount: number; date: string; occurrenceId?: string; transactionId?: string | null }[]>>({});
  const [billOccurrences, setBillOccurrences] = useState<BillOccurrence[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [monthlyIncome, setMonthlyIncome] = useState(0);
  const [monthlyIncomeCurrency, setMonthlyIncomeCurrency] = useState("INR");
  const [reconciliations, setReconciliations] = useState<AccountReconciliation[]>([]);
  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>([]);
  const [importBatches, setImportBatches] = useState<ImportBatch[]>([]);
  const [connectedSources, setConnectedSources] = useState<ConnectedSource[]>([]);
  const [netWorthSnapshots, setNetWorthSnapshots] = useState<NetWorthSnapshotRecord[]>([]);
  const [onboardingCompleted, setOnboardingCompleted] = useState(true);
  const [aiAssistantEnabled, setAiAssistantEnabled] = useState(false);
  const [biometricLockEnabled, setBiometricLockEnabled] = useState(false);
  const [privacyHideBalances, setPrivacyHideBalances] = useState(false);
  const [subscription, setSubscription] = useState<rest.SubscriptionRecord>({ plan: "free", status: "active", billing_cycle: "monthly", current_period_end: null });
  const billPaymentLocks = useRef(new Set<string>());

  const notify = useCallback((title: string, body: string) => {
    setToast(`${title} · ${body}`);
    setTimeout(() => setToast(""), 3400);
  }, []);

  const showAlert = useCallback((title: string, message: string) => {
    if (Platform.OS === "web") {
      setConfirmModal({ title, message, actions: [{ label: "OK", tone: "primary", onPress: () => {} }] });
    } else {
      Alert.alert(title, message);
    }
  }, []);

  const openConfirm = useCallback((title: string, message: string, actions: ConfirmOption[]) => {
    if (Platform.OS === "web") {
      setConfirmModal({ title, message, actions });
    } else {
      Alert.alert(
        title,
        message,
        actions.map((a) => ({
          text: a.label,
          style: a.tone === "danger" ? "destructive" : a.label.toLowerCase() === "cancel" ? "cancel" : "default",
          onPress: () => { void a.onPress(); },
        })),
      );
    }
  }, []);

  // ---------- derived metrics ----------
  const today = new Date();
  const currentMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const todayIso = iso(0);
  const rateFor = (fromCurrency: string, toCurrency = currency): number | null => {
    if (fromCurrency === toCurrency) return 1;
    const latest = (from: string, to: string) => exchangeRates
      .filter((rate) => rate.from_currency === from && rate.to_currency === to && rate.effective_on <= todayIso)
      .sort((a, b) => b.effective_on.localeCompare(a.effective_on))[0]?.rate;
    const direct = latest(fromCurrency, toCurrency);
    if (direct && direct > 0) return direct;
    const inverse = latest(toCurrency, fromCurrency);
    return inverse && inverse > 0 ? 1 / inverse : null;
  };
  const convertToBase = (amount: number, fromCurrency: string) => {
    const rate = rateFor(fromCurrency);
    return rate === null ? null : amount * rate;
  };
  const balanceByCurrency = accounts.reduce((totals: Record<string, number>, a) => {
    const code = a.currency || currency;
    totals[code] = (totals[code] || 0) + a.balance;
    return totals;
  }, {});
  const balanceConversion = Object.entries(balanceByCurrency).map(([code, amount]) => ({ code, amount, rate: rateFor(code) }));
  const convertedBalanceTotal = balanceConversion.every((item) => item.rate !== null)
    ? balanceConversion.reduce((total, item) => total + item.amount * (item.rate || 0), 0) : null;
  const missingBalanceCurrencies = balanceConversion.filter((item) => item.rate === null).map((item) => item.code);
  const balance = balanceByCurrency[currency] || 0;
  const completedTx = tx.filter((t) => (t.status || "completed") === "completed");
  const monthTx = completedTx.filter((t) => String(t.date).slice(0, 7) === currentMonthKey);
  const spendByAccount = accounts.map((account) => {
    const records = monthTx.filter((item) => item.kind === "expense" && item.accountId === account.id && item.currency === account.currency);
    return { accountId: account.id, name: account.name, type: account.type, currency: account.currency, accountMask: account.accountMask, institutionName: account.institutionName, spent: records.reduce((sum, item) => sum + item.amount, 0), count: records.length };
  });
  const monthCurrencyTotals = Object.values(monthTx.reduce((totals: Record<string, { currency: string; income: number; spent: number }>, t) => {
    const code = t.currency || currency;
    const current = totals[code] || (totals[code] = { currency: code, income: 0, spent: 0 });
    if (t.kind === "income") current.income += t.amount;
    if (t.kind === "expense") current.spent += t.amount;
    return totals;
  }, {})).sort((a, b) => a.currency.localeCompare(b.currency));
  const convertedMonthLines = monthCurrencyTotals.map((item) => ({ ...item, rate: rateFor(item.currency) }));
  const convertedMonthSummary = convertedMonthLines.length > 0 && convertedMonthLines.every((item) => item.rate !== null) ? convertedMonthLines.reduce((summary, item) => ({
    income: summary.income + item.income * (item.rate || 0), spent: summary.spent + item.spent * (item.rate || 0),
  }), { income: 0, spent: 0 }) : null;
  const currentPeriodStart = `${currentMonthKey}-01`;
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const currentPeriodEnd = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-01`;
  const budgetProgress = budgets.filter((item) => item.period_start === currentPeriodStart).map((budget) => {
    const transactionSpend = completedTx.filter((item) => item.kind === "expense" && item.category === budget.category && item.currency === budget.currency && item.date >= currentPeriodStart && item.date < currentPeriodEnd).reduce((sum, item) => sum + item.amount, 0);
    const unpaidBillSpend = Object.entries(billPayments).reduce((sum, [billId, payments]) => {
      const bill = bills.find((item) => item.id === billId);
      if (!bill || bill.category !== budget.category || bill.currency !== budget.currency) return sum;
      return sum + payments.filter((payment) => !payment.transactionId && payment.date >= currentPeriodStart && payment.date < currentPeriodEnd).reduce((subtotal, payment) => subtotal + payment.amount, 0);
    }, 0);
    const available = budget.amount + budget.carry_in;
    const spentAmount = transactionSpend + unpaidBillSpend;
    return { ...budget, spent: spentAmount, available, remaining: available - spentAmount, percent: available > 0 ? spentAmount / available * 100 : 0 };
  });
  const budgetAlerts = budgetProgress.filter((item) => item.percent >= 80).map((item) => ({
    id: `budget-${item.id}`, category: item.category, currency: item.currency,
    percent: item.percent, over: item.remaining < 0, amount: item.remaining,
  }));
  const selectedMonthTotals = monthCurrencyTotals.find((x) => x.currency === currency);
  const spent = convertedMonthSummary?.spent ?? selectedMonthTotals?.spent ?? 0;
  const monthlyIncomeRate = rateFor(monthlyIncomeCurrency);
  const convertedMonthlyIncome = monthlyIncomeRate === null ? 0 : monthlyIncome * monthlyIncomeRate;
  const income = monthlyIncome > 0 && convertedMonthlyIncome > 0
    ? convertedMonthlyIncome
    : convertedMonthSummary?.income ?? selectedMonthTotals?.income ?? 0;
  const catTotals: [string, number][] = (() => { const o: Record<string, number> = {}; monthTx.filter((t) => t.kind === "expense" && (t.currency || currency) === currency).forEach((t) => (o[t.category] = (o[t.category] || 0) + t.amount)); return Object.entries(o).sort((a, b) => b[1] - a[1]); })();
  const categoryCurrencySpent = selectedMonthTotals?.spent || 0;
  const owe = dues.filter((d) => d.direction === "i_owe" && d.currency === currency).reduce((n, d) => n + Math.max(0, d.amount - d.paid), 0);
  const owed = dues.filter((d) => d.direction === "owed_to_me" && d.currency === currency).reduce((n, d) => n + Math.max(0, d.amount - d.paid), 0);
  const investedTotal = assets.filter((a) => a.currency === currency).reduce((n, a) => n + a.invested, 0);
  const portfolioValue = assets.filter((a) => a.currency === currency).reduce((n, a) => n + a.value, 0);
  const monthlyBillTotalsByCurrency = bills.filter((b) => b.status.toLowerCase() !== "paid").reduce((totals: Record<string, number>, b) => {
    const frequency = b.frequency.toLowerCase();
    const monthlyAmount = b.amount * (frequency === "weekly" ? 4.33 : frequency === "yearly" ? 1 / 12 : frequency === "quarterly" ? 1 / 3 : 1);
    const code = b.currency || currency;
    totals[code] = (totals[code] || 0) + monthlyAmount;
    return totals;
  }, {});
  const billRates = Object.entries(monthlyBillTotalsByCurrency).map(([code, amount]) => ({ amount, rate: rateFor(code) }));
  const monthlyBills = billRates.length && billRates.every((item) => item.rate !== null)
    ? billRates.reduce((total, item) => total + item.amount * (item.rate || 0), 0)
    : monthlyBillTotalsByCurrency[currency] || 0;
  const availableSavings = Math.max(0, income - spent - monthlyBills);
  const remainingBillAmount = (bill: Bill) => {
    const occurrence = billOccurrences.find((item) => item.bill_id === bill.id && item.due_date === bill.date);
    if (occurrence?.status === "paid" || occurrence?.status === "skipped") return 0;
    const paid = (billPayments[bill.id] || []).filter((payment) => occurrence ? payment.occurrenceId === occurrence.id : payment.date === bill.date).reduce((sum, payment) => sum + payment.amount, 0);
    return Math.max(0, (occurrence?.amount || bill.amount) - paid);
  };
  const dueThisWeekByCurrency = Object.values(bills.filter((bill) => bill.status.toLowerCase() !== "paid" && bill.date >= todayIso && bill.date <= iso(7))
    .reduce((totals: Record<string, { currency: string; amount: number; count: number }>, bill) => {
      const code = bill.currency || currency;
      const current = totals[code] || (totals[code] = { currency: code, amount: 0, count: 0 });
      const remaining = remainingBillAmount(bill);
      current.amount += remaining;
      if (remaining > 0) current.count += 1;
      return totals;
    }, {})).sort((a, b) => a.currency.localeCompare(b.currency));
  const dueThisWeek = dueThisWeekByCurrency.find((item) => item.currency === currency)?.amount || 0;
  const overdueBills = bills.filter((bill) => bill.status.toLowerCase() !== "paid" && bill.date < todayIso && remainingBillAmount(bill) > 0);

  // Derived smart alerts + unread tracking
  const smartAlerts = useMemo(() => {
    const list: { id: string; title: string; body: string; tone: "error" | "warning" | "primary"; kind: "due" | "budget" | "goal"; actionLabel: string; targetSubpage: string; targetTab?: LegacyTab }[] = [];
    overdueBills.forEach((b) => list.push({
      id: "ob-" + b.id, title: `Overdue bill: ${b.name}`,
      body: `${b.currency} ${remainingBillAmount(b).toLocaleString()} was due on ${b.date}. Mark it paid to clear this alert.`,
      tone: "error", kind: "due", actionLabel: "Review bill", targetSubpage: "", targetTab: "Bill",
    }));
    bills.filter((b) => b.status.toLowerCase() !== "paid" && b.date >= todayIso && b.date <= iso(3)).forEach((b) => list.push({
      id: "ds-" + b.id, title: `${b.name} due soon`,
      body: `${b.currency} ${remainingBillAmount(b).toLocaleString()} scheduled for ${b.date}.`,
      tone: "warning", kind: "due", actionLabel: "Review bill", targetSubpage: "", targetTab: "Bill",
    }));
    budgetAlerts.forEach((budget) => list.push({
      id: budget.id,
      title: budget.over ? `${budget.category} budget exceeded` : `${budget.category} budget at ${Math.round(budget.percent)}%`,
      body: budget.over
        ? `${budget.currency} ${Math.abs(budget.amount).toLocaleString()} over the recorded limit.`
        : `${Math.round(budget.percent)}% used · ${budget.currency} ${budget.amount.toLocaleString()} remains this month.`,
      tone: budget.over ? "error" : "warning", kind: "budget", actionLabel: "Adjust budget", targetSubpage: "Spending pace",
    }));
    dues.filter((d) => d.direction === "owed_to_me" && d.date && d.date < todayIso && d.amount - d.paid > 0).forEach((d) => list.push({
      id: "od-" + d.id, title: `Collect from ${d.person}`,
      body: `${d.currency} ${(d.amount - d.paid).toLocaleString()} is past its ${d.date} due date.`,
      tone: "primary", kind: "due", actionLabel: "Open Lending", targetSubpage: "", targetTab: "Due",
    }));
    const currencyGoals = goals.filter((g) => g.currency === currency);
    if (currencyGoals.length) {
      const need = currencyGoals.reduce((n, g) => { const m = Math.max(1, Math.ceil((new Date(g.date).getTime() - Date.now()) / (30 * 86400000))); return n + Math.max(0, g.target - g.saved) / m; }, 0);
      if (need > availableSavings) list.push({
        id: "gc-" + currency, title: "Goal conflict detected",
        body: `Your ${currency} goals need ${Math.round(need).toLocaleString()}/mo but only ${Math.round(availableSavings).toLocaleString()} is available.`,
        tone: "error", kind: "goal", actionLabel: "Open Goal planning", targetSubpage: "Goal conflict analysis", targetTab: "Goal",
      });
    }
    return list;
  }, [overdueBills, bills, budgetAlerts, dues, goals, currency, availableSavings, todayIso]);

  const unreadAlertCount = smartAlerts.filter((a) => !readAlertIds[a.id]).length;
  const markAlertRead = (id: string) => setReadAlertIds((prev) => ({ ...prev, [id]: true }));
  const markAllAlertsRead = () => {
    const next: Record<string, boolean> = {};
    smartAlerts.forEach((a) => { next[a.id] = true; });
    setReadAlertIds(next);
  };

  // ---------- REST sync helpers ----------
  const hydrateFromSync = (p: rest.SyncPayload) => {
    const accMap: Record<string, string> = {};
    setAccounts((p.accounts || []).map((a: any) => {
      accMap[a.id] = a.name || "Account";
      return {
        id: a.id,
        name: a.name || "Account",
        type: a.type || "bank",
        balance: Number(a.balance || 0),
        currency: a.currency || p.profile?.currency || "INR",
        institutionName: a.institution_name || null,
        accountMask: a.account_mask || null,
        updatedAt: a.updated_at || a.created_at || null,
      };
    }));
    setTx((p.transactions || []).map((t: any) => ({
      id: t.id, title: t.title || t.description || t.category || "Transaction", category: t.category || "Other", amount: Number(t.amount || 0),
      currency: t.currency || "INR", toAmount: t.to_amount == null ? undefined : Number(t.to_amount), toCurrency: t.to_currency, exchangeRate: t.exchange_rate == null ? undefined : Number(t.exchange_rate),
      kind: (t.type || "expense") as Tx["kind"], date: String(t.date || "").slice(0, 10), note: t.note || "", accountId: t.account_id, accountName: accMap[t.account_id], accountMask: (p.accounts || []).find((a: any) => a.id === t.account_id)?.account_mask || null, source: t.source || "manual",
      toAccountId: t.to_account_id, toAccountName: accMap[t.to_account_id],
      merchant: t.merchant || "",
      tags: Array.isArray(t.tags) ? t.tags : [],
      status: t.status === "pending" ? "pending" : "completed",
      isRecurring: Boolean(t.is_recurring),
      attachmentNote: t.attachment_note || "",
    })));
    setDues((p.dues || []).map((d: any) => ({
      id: d.id, person: d.person_name || "Contact", amount: Number(d.amount || 0), paid: Number(d.paid_amount || 0), currency: d.currency || "INR",
      direction: (d.direction || "i_owe") as Due["direction"], date: String(d.due_date || "").slice(0, 10), note: d.note || "",
    })));
    setAssets((p.investments || []).map((a: any) => ({
      id: a.id, name: a.asset_name || "Investment", type: a.type || "other", invested: Number(a.invested_amount || 0), value: Number(a.current_value || 0), currency: a.currency || "INR", purchaseDate: a.purchase_date ? String(a.purchase_date).slice(0, 10) : undefined,
    })));
    setGoals((p.goals || []).map((g: any) => ({
      id: g.id, name: g.name || "Goal", target: Number(g.target_amount || 0), saved: Number(g.current_amount || 0), currency: g.currency || "INR",
      date: String(g.target_date || "").slice(0, 10),
      priority: ((String(g.priority || "important").charAt(0).toUpperCase() + String(g.priority || "important").slice(1).toLowerCase()) as Priority),
      isCompleted: Boolean(g.is_completed),
    })));
    const gc: Record<string, GoalContribution[]> = {};
    (p.goalContributions || []).forEach((x: any) => {
      const k = x.goal_id;
      (gc[k] = gc[k] || []).push({ id: x.id, goal_id: k, amount: Number(x.amount || 0), currency: x.currency || "INR", date: String(x.date || x.created_at || "").slice(0, 10), note: x.note || "" });
    });
    setGoalContributions(gc);
    const hydratedBills: Bill[] = (p.bills || []).map((b: any) => ({
      id: b.id, name: b.name || "Bill", amount: Number(b.amount || 0),
      previousAmount: b.previous_amount == null ? undefined : Number(b.previous_amount),
      frequency: b.frequency || "monthly",
      currency: b.currency || "INR", category: b.category || "Bills", date: String(b.next_due_date || "").slice(0, 10), status: b.status || "upcoming", accountId: b.account_id, reminderDays: b.reminder_days ?? 3,
    }));
    setBills(hydratedBills);
    void syncLocalBillReminders(hydratedBills.map((b) => ({
      id: b.id, name: b.name, amount: b.amount, currency: b.currency, date: b.date, reminderDays: b.reminderDays, status: b.status,
    }))).catch(() => {});
    setBillOccurrences((p.billOccurrences || []).map((x: any) => ({ ...x, amount: Number(x.amount || 0), due_date: String(x.due_date || "").slice(0, 10), status: x.status || "upcoming" })));
    setCategories((p.categories || []).map((c: any) => ({ id: c.id, name: c.name || "Other", type: c.type || "expense", budgetLimit: Number(c.budget_limit || 0) })));
    setBudgets((p.budgets || []).map((b: any) => ({ ...b, category: b.category || "Other", period_start: String(b.period_start || ""), amount: Number(b.amount || 0), carry_in: Number(b.carry_in || 0) })));
    const dp: Record<string, DuePayment[]> = {};
    (p.duePayments || []).forEach((x: any) => { const k = x.due_id; (dp[k] = dp[k] || []).push({ id: x.id, due_id: k, amount: Number(x.amount), currency: x.currency || "INR", note: x.note || "", date: String(x.date || x.payment_date || x.created_at || "").slice(0, 10) }); });
    setDuePayments(dp);
    const bp: Record<string, { id: string; amount: number; date: string; occurrenceId?: string; transactionId?: string | null }[]> = {};
    (p.billPayments || []).forEach((x: any) => { const k = x.bill_id; (bp[k] = bp[k] || []).push({ id: x.id, amount: Number(x.amount), date: String(x.date || x.paid_on || "").slice(0, 10), occurrenceId: x.occurrence_id, transactionId: x.transaction_id }); });
    setBillPayments(bp);
    const it: Record<string, InvTx[]> = {};
    (p.invTx || []).forEach((x: any) => { const k = x.investment_id; (it[k] = it[k] || []).push({ id: x.id, type: x.type, amount: Number(x.amount), currency: x.currency || "INR", date: String(x.date || "").slice(0, 10), note: x.note || "" }); });
    setInvTx(it);
    if (p.profile) {
      setProfile({ fullName: p.profile.full_name || "", email: p.profile.email || "", phone: p.profile.phone_number || "" });
      setCurrency(p.profile.currency || "INR");
      if (p.profile.theme === "dark" || p.profile.theme === "light") setThemeName(p.profile.theme);
      setOnboardingCompleted(Boolean(p.profile.onboarding_completed));
      setAiAssistantEnabled(Boolean(p.profile.ai_assistant_enabled));
      setBiometricLockEnabled(Boolean(p.profile.biometric_lock_enabled));
      setPrivacyHideBalances(Boolean(p.profile.privacy_hide_balances));
    }
    setMonthlyIncome(Number(p.profile?.monthly_income || 0));
    setMonthlyIncomeCurrency(p.profile?.monthly_income_currency || p.profile?.currency || "INR");
    setReconciliations((p.reconciliations || []).map((x: any) => ({
      id: x.id, account_id: x.account_id, system_balance: Number(x.system_balance),
      actual_balance: Number(x.actual_balance), adjustment: Number(x.adjustment), note: x.note || "",
      reconciled_at: x.reconciled_at,
    })));
    setExchangeRates((p.exchangeRates || []).map((x: any) => ({ ...x, rate: Number(x.rate) })));
    setImportBatches((p.importBatches || []).map((x: any) => ({
      ...x, rows_total: Number(x.rows_total), imported_count: Number(x.imported_count),
      duplicate_count: Number(x.duplicate_count), failed_count: Number(x.failed_count),
    })));
    setConnectedSources((p.connectedSources || []).map((x: any) => ({
      id: x.id, kind: x.kind, provider: x.provider, label: x.label, status: x.status, meta: x.meta,
    })));
    setNetWorthSnapshots((p.netWorthSnapshots || []).map((x: any) => ({
      id: x.id, snapshot_date: String(x.snapshot_date || "").slice(0, 10), currency: x.currency || "INR",
      total_assets: Number(x.total_assets || 0), total_liabilities: Number(x.total_liabilities || 0),
      net_worth: Number(x.net_worth || 0), breakdown: x.breakdown,
    })));
  };

  const refreshCloud = async (silent = false) => {
    if (!cloud) return;
    setSyncing(true);
    try {
      const [payload, sub] = await Promise.all([
        rest.apiSync(),
        rest.apiGetSubscription().catch(() => null),
      ]);
      hydrateFromSync(payload);
      if (sub) setSubscription(sub);
      setOffline(Boolean(payload.offline));
      if (!payload.offline) setLastSyncedAt(new Date().toISOString());
    } catch (e: any) {
      if (Number(e?.status) === 423) {
        setDeletionPending(true);
        setProfile(null);
        setAuthMode("login");
        setAuthError(e?.message || "Account deletion is scheduled.");
        return;
      }
      setOffline(true);
      if (!silent) showAlert("Workspace sync failed", e?.message || "Could not sync with the REST API.");
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    let active = true;
    const bgController = typeof AbortController !== "undefined" ? new AbortController() : undefined;

    (async () => {
      if (!cloud) { if (active) setProfileLoaded(true); return; }
      const [token, cached] = await Promise.all([
        rest.getAuthToken(),
        rest.apiCachedWorkspace(),
      ]);
      if (!active) return;

      if (!token) {
        setProfile(null);
        setAuthMode("login");
        setProfileLoaded(true);
        return;
      }

      if (cached?.profile) {
        hydrateFromSync(cached);
        setProfile({ fullName: cached.profile.full_name || "", email: cached.profile.email || "", phone: cached.profile.phone_number || "" });
        setProfileLoaded(true);
      }

      const meResult = await rest.apiMe()
        .then((user) => ({ user, status: 200, rejected: false, isLocked: false, message: "" }))
        .catch(async (error: any) => {
          const status = Number(error?.status);
          const isLocked = status === 423;
          const rejected = [401, 403].includes(status);
          if (rejected) await rest.apiLogout();
          return { user: null as rest.AuthUser | null, status, rejected, isLocked, message: error?.message || "Please sign in again." };
        });

      if (!active) return;

      if (meResult.isLocked) {
        setDeletionPending(true);
        setProfile(null);
        setAuthMode("login");
        setAuthError(meResult.message);
        setProfileLoaded(true);
        return;
      }

      if (meResult.user) {
        setDeletionPending(false);
        setProfile({ fullName: meResult.user.fullName, email: meResult.user.email, phone: meResult.user.phone || "" });
        setProfileLoaded(true);
        void refreshCloud(true);
        void scheduleTask(() => {
          void rest.apiPrefetchTransactionPage().catch(() => undefined);
          void rest.apiPrefetchSubscriptionPlans().catch(() => undefined);
        }, { priority: "background", signal: bgController?.signal });
        preloadAppAssets([
          require("../../assets/groww.jpeg"),
          require("../../assets/kite.png"),
          require("../../assets/angelone.png"),
          require("../../assets/american-express.png"),
          require("../../assets/visa.png"),
          require("../../assets/mastercard.png"),
        ]);
      } else if (meResult.rejected) {
        setProfile(null);
        setAuthMode("login");
        setAuthError(meResult.message);
        setProfileLoaded(true);
      } else if (cached?.profile) {
        setOffline(true);
        setProfileLoaded(true);
      } else {
        setProfile(null);
        setAuthMode("login");
        setProfileLoaded(true);
      }
    })();

    return () => {
      active = false;
      bgController?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const guard = async (fn: () => Promise<void>) => {
    if (!cloud) {
      showAlert("Connection required", "Set EXPO_PUBLIC_API_URL and connect to the backend API before saving financial data.");
      return false;
    }
    if (offline) {
      showAlert("Offline snapshot", "Your cached finances are read-only while offline. Reconnect and tap Sync before making changes.");
      return false;
    }
    try { await fn(); return true; }
    catch (e: any) {
      if (e?.code === "PLAN_LIMIT_REACHED") {
        openConfirm("Plan limit reached", e?.message || "Your current plan limit has been reached.", [
          { label: "View plans", tone: "primary", onPress: () => { setSubpage("Subscription"); } },
          { label: "Close", tone: "neutral", onPress: () => {} },
        ]);
      } else {
        showAlert("Something went wrong", e?.message || "Please try again.");
      }
      return false;
    }
  };

  // ---------- custom SQL auth via REST API ----------
  const signUp = async (value: UserProfile, password: string) => {
    if (!cloud) { setAuthError("The API is not configured. Set EXPO_PUBLIC_API_URL to sign up."); return; }
    if (authBusy) return;
    setAuthError(""); setAuthErrorCode(undefined); setAuthRetryAfter(undefined); setAuthInfo("");
    setAuthBusy(true);
    try {
      const result = await rest.apiRegister(value.fullName, value.phone, value.email, password, value.currency || "INR");
      if (result.verificationRequired) {
        setAuthEmail(value.email);
        setAuthInfo("Account created. Check your email and verify the address before signing in.");
        setAuthMode("login");
      } else if (result.user) {
        setProfile({ fullName: result.user.fullName, email: result.user.email, phone: result.user.phone });
        setCurrency(value.currency || "INR");
        await refreshCloud();
        notify("Account created", `Welcome, ${value.fullName.split(" ")[0]}!`);
      }
    } catch (error: any) {
      setAuthError(error?.message || "We couldn't create your account. Please try again.");
      setAuthErrorCode(error?.code);
      setAuthRetryAfter(error?.retryAfterSeconds);
    } finally { setAuthBusy(false); }
  };

  const signIn = async (email: string, password: string) => {
    if (!cloud) { setAuthError("The API is not configured. Set EXPO_PUBLIC_API_URL to sign in."); return; }
    if (authBusy) return;
    setAuthError(""); setAuthErrorCode(undefined); setAuthRetryAfter(undefined); setAuthInfo("");
    setAuthBusy(true);
    try {
      const user = await rest.apiLogin(email, password);
      setDeletionPending(false);
      setProfile({ fullName: user.fullName, email: user.email, phone: user.phone });
      await refreshCloud();
    } catch (error: any) {
      setAuthError(error?.message || "We couldn't sign you in. Please try again.");
      setAuthErrorCode(error?.code);
      setAuthRetryAfter(error?.retryAfterSeconds);
    } finally { setAuthBusy(false); }
  };

  const cancelAccountDeletion = async () => {
    if (!cloud || authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      await rest.apiCancelAccountDeletion();
      setDeletionPending(false);
      const me = await rest.apiMe();
      if (me) {
        setProfile({ fullName: me.fullName, email: me.email, phone: me.phone || "" });
        await refreshCloud();
        notify("Account restored", "Scheduled deletion was cancelled.");
      }
    } catch (error: any) {
      setAuthError(error?.message || "Could not cancel scheduled deletion.");
    } finally {
      setAuthBusy(false);
    }
  };

  const resetPassword = (_email: string) => guard(async () => {
    const email = _email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
    await rest.apiRequestPasswordReset(email);
    setAuthEmail(email);
    setAuthInfo("If an account exists for that email, a password reset link has been sent.");
    if (!profile) setAuthMode("login");
    else notify("Reset link sent", `Check ${email} to choose a new password.`);
  });

  const resendVerification = async (email: string) => {
    try {
      await rest.apiResendVerification(email.trim().toLowerCase());
      setAuthInfo("If your account needs verification, a new link has been sent.");
      setAuthError(""); setAuthErrorCode(undefined);
    } catch (error: any) {
      setAuthError(error?.message || "Could not send a verification link.");
      setAuthRetryAfter(error?.retryAfterSeconds);
    }
  };

  const logout = async () => {
    subpageHistory.current = []; subpageRef.current = ""; setSubpageState(""); setMoreOpen(false);
    setAuthError(""); setAuthErrorCode(undefined); setAuthRetryAfter(undefined); setAuthInfo("");
    setDeletionPending(false);
    setOffline(false);
    if (cloud) { await rest.apiLogout(); setProfile(null); setAuthMode("login"); }
    else { setProfile(null); setAuthMode("login"); }
  };

  const logoutAllDevices = () => guard(async () => {
    if (cloud) await rest.apiLogoutAllDevices();
    await logout();
    setAuthInfo("Signed out from all devices. Sign in again to continue.");
  });

  const deleteAccount = async () => {
    if (!cloud) { showAlert("Connection required", "Sign in to the server before deleting your account."); return; }
    if (offline) { showAlert("Connection required", "Reconnect to the server before scheduling account deletion."); return; }
    try {
      const result = await rest.apiDeleteAccount();
      await rest.apiLogout();
      setProfile(null);
      setAuthMode("login");
      const when = result.deletionScheduledAt ? String(result.deletionScheduledAt).slice(0, 10) : "7 days";
      setAuthInfo(`Account locked and scheduled for permanent deletion on ${when}. Sign in within ${result.recoveryDays || 7} days to cancel.`);
    } catch (error: any) {
      showAlert("Could not schedule deletion", error?.message || "Please try again.");
    }
  };

  const updateProfile = (patch: { fullName?: string; onboardingCompleted?: boolean; aiAssistantEnabled?: boolean; biometricLockEnabled?: boolean; privacyHideBalances?: boolean }) => guard(async () => {
    if (cloud) await rest.apiUpdateProfile(patch);
    if (patch.fullName !== undefined) setProfile((current) => current ? { ...current, fullName: patch.fullName || "" } : current);
    if (patch.onboardingCompleted !== undefined) setOnboardingCompleted(patch.onboardingCompleted);
    if (patch.aiAssistantEnabled !== undefined) setAiAssistantEnabled(patch.aiAssistantEnabled);
    if (patch.biometricLockEnabled !== undefined) setBiometricLockEnabled(patch.biometricLockEnabled);
    if (patch.privacyHideBalances !== undefined) setPrivacyHideBalances(patch.privacyHideBalances);
    if (patch.fullName !== undefined) notify("Profile updated", "Your profile changes were saved.");
  });
  const saveNetWorthSnapshot = (input: { snapshot_date: string; currency: string; total_assets: number; total_liabilities: number; net_worth: number; breakdown?: any }) => guard(async () => {
    await rest.apiSaveNetWorthSnapshot(input);
    await refreshCloud();
    notify("Snapshot saved", "Net worth history updated.");
  });
  const updateMonthlyIncome = (amount: number, incomeCurrency: string) => guard(async () => {
    if (!Number.isFinite(amount) || amount < 0 || !/^[A-Z]{3}$/.test(incomeCurrency)) throw new Error("Enter a valid monthly amount and three-letter currency code.");
    if (cloud) await rest.apiUpdateProfile({ monthlyIncome: amount, monthlyIncomeCurrency: incomeCurrency });
    setMonthlyIncome(amount);
    setMonthlyIncomeCurrency(incomeCurrency);
    notify("Income updated", `${amount.toLocaleString()} ${incomeCurrency} per month`);
  });

  // ---------- quick add ----------
  const clearUndo = useCallback(() => setLastUndo(null), []);
  const undoLastAction = () => guard(async () => {
    if (!lastUndo) return;
    const item = lastUndo;
    setLastUndo(null);
    await rest.apiDelete(item.entity, item.id);
    await refreshCloud();
    notify("Action undone", `${item.label} was removed and balances updated.`);
  });

  const quickAdd = (input: QuickInput) => guard(async () => {
    const val = input.amount;
    if ((input.kind !== "Goal contribution" && !input.name.trim()) || !val || val <= 0) {
      showAlert("Check your entry", "Enter a name and an amount greater than zero.");
      return;
    }
    const date = input.date || iso(0);
    let createdUndo: UndoEntry | null = null;
    if (input.kind === "Expense" || input.kind === "Income" || input.kind === "Transfer") {
      if (!accounts.length) throw new Error("Add an account before recording transactions.");
      const sourceId = input.accountId || accounts[0].id;
      const dest = input.kind === "Transfer" ? accounts.find((a) => a.id === input.toAccountId) : undefined;
      if (input.kind === "Transfer" && !dest) throw new Error("A transfer needs two accounts. Add another account first.");
      const source = accounts.find((a) => a.id === sourceId);
      const created: any = await rest.apiCreate("transactions", {
        account_id: sourceId, to_account_id: dest?.id || null, type: input.kind.toLowerCase(), amount: val,
        currency: source?.currency || currency,
        ...(dest ? { to_amount: dest.currency === source?.currency ? val : Number(input.toAmount || 0), exchange_rate: input.exchangeRate } : {}),
        category: input.extra || (input.kind === "Transfer" ? "Transfer" : "Other"), title: input.name.trim(), description: input.name.trim(), note: input.note || "", date,
        merchant: (input.merchant || "").trim(),
        tags: Array.isArray(input.tags) ? input.tags : [],
        status: input.status || "completed",
        is_recurring: Boolean(input.isRecurring),
        attachment_note: (input.attachmentNote || "").trim(),
      });
      if (created?.id) createdUndo = { label: input.name.trim(), entity: "transactions", id: created.id };
    } else if (input.kind === "Due" || input.kind === "Lending") {
      const created: any = await rest.apiCreate("dues", {
        person_name: input.name.trim(), amount: val, currency: input.currency || currency,
        paid_amount: 0, direction: input.extra === "Owed to me" ? "owed_to_me" : "i_owe",
        due_date: input.date || iso(30), note: input.note || "",
      });
      if (created?.id) createdUndo = { label: input.name.trim(), entity: "dues", id: created.id };
    } else if (input.kind === "Bill") {
      const created: any = await rest.apiCreate("bills", {
        name: input.name.trim(), amount: val,
        currency: input.currency || accounts.find((a) => a.id === input.accountId)?.currency || currency,
        category: input.category || "Bills",
        frequency: (input.extra || "Monthly").toLowerCase(),
        next_due_date: input.date || iso(7),
        account_id: input.accountId || null,
        reminder_days: input.reminderDays ?? 3,
        status: "upcoming",
      });
      if (created?.id) createdUndo = { label: input.name.trim(), entity: "bills", id: created.id };
    } else if (input.kind === "Goal contribution") {
      const targetGoal = goals.find((g) => g.id === input.goalId) || goals.find((g) => g.name.toLowerCase() === input.name.trim().toLowerCase());
      if (!targetGoal) throw new Error("Choose an existing goal to contribute to.");
      await rest.apiContributeGoal(targetGoal.id, val, input.note || "", date);
    } else if (input.kind === "Goal") {
      const created: any = await rest.apiCreate("goals", {
        name: input.name.trim(), target_amount: val, current_amount: input.savedAmount || 0,
        currency: input.currency || currency, target_date: input.date || iso(365),
        priority: (input.priority || "Important").toLowerCase(),
      });
      if (created?.id) createdUndo = { label: input.name.trim(), entity: "goals", id: created.id };
    } else {
      const created: any = await rest.apiCreate("investments", {
        asset_name: input.name.trim(), type: assetDbType[input.extra] || input.extra || "other",
        invested_amount: val, current_value: input.currentValue ?? val,
        currency: input.currency || currency, purchase_date: input.date || iso(0),
      });
      if (created?.id) createdUndo = { label: input.name.trim(), entity: "investments", id: created.id };
    }
    await refreshCloud();
    setQuickOpen(false);
    setLastUndo(createdUndo);
    notify(`${input.kind === "Due" ? "Lending" : input.kind} added`, `${(input.name || "").trim()} · ${val.toLocaleString("en-IN")}`);
  });

  // ---------- spend ----------
  const deleteTx = (id: string) => guard(async () => {
    await rest.apiDelete("transactions", id);
    await refreshCloud();
    setSubpage("");
    notify("Transaction deleted", "It has been removed from your history.");
  });
  const editTx = (id: string, patch: { title: string; kind?: Tx["kind"]; accountId?: string; toAccountId?: string | null; amount: number; currency?: string; category: string; date: string; note: string; toAmount?: number; exchangeRate?: number; merchant?: string; tags?: string[]; status?: "completed" | "pending"; isRecurring?: boolean; attachmentNote?: string }) => guard(async () => {
    await rest.apiUpdate("transactions", id, {
      title: patch.title,
      description: patch.title,
      note: patch.note,
      amount: patch.amount,
      category: patch.category,
      date: patch.date,
      ...(patch.kind ? { type: patch.kind } : {}),
      ...(patch.accountId ? { account_id: patch.accountId } : {}),
      ...(patch.toAccountId !== undefined ? { to_account_id: patch.toAccountId } : {}),
      ...(patch.currency ? { currency: patch.currency } : {}),
      ...(patch.toAmount !== undefined ? { to_amount: patch.toAmount } : {}),
      ...(patch.exchangeRate !== undefined ? { exchange_rate: patch.exchangeRate } : {}),
      ...(patch.merchant !== undefined ? { merchant: patch.merchant } : {}),
      ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.isRecurring !== undefined ? { is_recurring: patch.isRecurring } : {}),
      ...(patch.attachmentNote !== undefined ? { attachment_note: patch.attachmentNote } : {}),
    });
    await refreshCloud();
    setSubpage("");
    notify("Transaction updated", patch.title);
  });
  const addAccount = (input: { name: string; type: string; balance: number; currency: string; institution_name?: string; account_mask?: string | null }) => guard(async () => {
    await rest.apiCreate("accounts", input);
    await refreshCloud();
    notify("Account added", `${input.name} · ${input.balance.toLocaleString("en-IN")}`);
  });
  const updateAccount = (id: string, input: { name: string; type: string; balance: number; currency: string; institution_name?: string; account_mask?: string | null }) => guard(async () => {
    await rest.apiUpdate("accounts", id, input);
    await refreshCloud();
    notify("Account updated", input.name);
  });
  const reconcileAccount = (id: string, actualBalance: number, note: string) => guard(async () => {
    if (!Number.isFinite(actualBalance)) throw new Error("Enter a valid actual balance.");
    await rest.apiReconcileAccount(id, actualBalance, note.trim());
    await refreshCloud();
    notify("Balance reconciled", accounts.find((account) => account.id === id)?.name || "Account balance updated");
  });
  const removeAccount = (id: string) => guard(async () => {
    const account = accounts.find((item) => item.id === id);
    await rest.apiDelete("accounts", id);
    await refreshCloud();
    notify("Account deleted", account?.name || "The account and its linked transactions were removed.");
  });

  // ---------- categories ----------
  const addCategory = (input: { name: string; type: "expense" | "income"; budget_limit?: number }) => guard(async () => {
    await rest.apiCreate("categories", input);
    await refreshCloud();
    notify("Category added", input.name);
  });
  const editCategory = (id: string, patch: { name?: string; type?: string; budget_limit?: number }) => guard(async () => {
    await rest.apiUpdate("categories", id, patch);
    await refreshCloud();
    notify("Category updated", patch.name || "Saved");
  });
  const deleteCategory = (id: string) => guard(async () => {
    await rest.apiDelete("categories", id);
    await refreshCloud();
    notify("Category deleted", "Removed from your list.");
  });
  const deleteCategoryWithReassign = (id: string, oldName: string, txKind: "expense" | "income", targetCategory?: string) => guard(async () => {
    const cleanTarget = String(targetCategory || "").trim();
    if (cleanTarget && cleanTarget !== oldName) {
      const matching = tx.filter((item) => item.kind === txKind && item.category === oldName);
      for (const item of matching) {
        await rest.apiUpdate("transactions", item.id, { category: cleanTarget });
      }
    }
    await rest.apiDelete("categories", id);
    await refreshCloud();
    notify("Category removed", cleanTarget ? `Reassigned transactions to ${cleanTarget}.` : "Removed from your list.");
  });

  // ---------- connected sources ----------
  const connectSource = (kind: "broker" | "card", provider: string, label?: string) => guard(async () => {
    await rest.apiConnectSource(kind, provider, label);
    await refreshCloud();
    notify("Source connected", label || provider);
  });
  const disconnectSource = (id: string) => guard(async () => {
    await rest.apiDisconnectSource(id);
    await refreshCloud();
    notify("Source disconnected", "Connection removed.");
  });

  // ---------- due ----------
  const editDue = (id: string, patch: { person_name: string; amount: number; currency: string; direction: "i_owe" | "owed_to_me"; due_date: string; note: string }) => guard(async () => {
    await rest.apiUpdate("dues", id, patch);
    await refreshCloud();
    setSelected((prev: any) => prev && prev.id === id ? { ...prev, person: patch.person_name, amount: patch.amount, currency: patch.currency, direction: patch.direction, date: patch.due_date, note: patch.note } : prev);
    notify("Due updated", patch.person_name);
  });
  const payDue = (dueId: string, amount: number, note: string, date = iso(0)) => guard(async () => {
    await rest.apiCreate("due_payments", { due_id: dueId, amount, currency: dues.find((d) => d.id === dueId)?.currency || currency, note, date });
    await refreshCloud();
    notify("Payment recorded", `${amount.toLocaleString("en-IN")} logged against this due.`);
  });
  const editDuePayment = (id: string, patch: { amount: number; note: string; date: string }) => guard(async () => {
    await rest.apiUpdate("due_payments", id, patch);
    await refreshCloud();
    notify("Payment updated", "Due balance recalculated.");
  });
  const deleteDuePayment = (id: string) => guard(async () => {
    await rest.apiDelete("due_payments", id);
    await refreshCloud();
    notify("Payment removed", "Due balance recalculated.");
  });
  const deleteDue = (id: string) => guard(async () => {
    await rest.apiDelete("dues", id);
    await refreshCloud();
    setSubpage("");
    notify("Due removed", "The record was deleted.");
  });

  // ---------- invest ----------
  const updateAsset = (id: string, value: number) => guard(async () => {
    await rest.apiUpdate("investments", id, { current_value: value });
    await refreshCloud();
    notify("Portfolio refreshed", "Current value updated.");
  });
  const editAsset = (id: string, patch: { asset_name: string; type: string; currency: string; invested_amount: number; current_value: number; purchase_date?: string }) => guard(async () => {
    await rest.apiUpdate("investments", id, patch);
    await refreshCloud();
    setSelected((prev: any) => prev && prev.id === id ? { ...prev, name: patch.asset_name, type: patch.type, currency: patch.currency, invested: patch.invested_amount, value: patch.current_value, purchaseDate: patch.purchase_date } : prev);
    notify("Holding updated", patch.asset_name);
  });
  const deleteAsset = (id: string) => guard(async () => {
    await rest.apiDelete("investments", id);
    await refreshCloud();
    setSubpage("");
    notify("Investment removed", "The asset was deleted.");
  });
  const logInvestmentTx = (assetId: string, type: string, amount: number, date: string, note = "") => guard(async () => {
    const asset = assets.find((x) => x.id === assetId);
    await rest.apiRecordInvestmentTransaction(assetId, { type, amount, currency: asset?.currency || currency, date, note });
    await refreshCloud();
    notify("Investment activity logged", `${type.toUpperCase()} · ${amount.toLocaleString("en-IN")}`);
  });

  // ---------- goal ----------
  const contributeGoal = (goalId: string, amount: number, note = "", date = iso(0)) => guard(async () => {
    await rest.apiContributeGoal(goalId, amount, note, date);
    await refreshCloud();
    notify("Contribution added", `${amount.toLocaleString("en-IN")} moved into your goal.`);
  });
  const editGoal = (id: string, patch: { name: string; target_amount: number; current_amount: number; currency: string; target_date: string; priority: string; is_completed?: boolean }) => guard(async () => {
    await rest.apiUpdate("goals", id, { ...patch, priority: patch.priority.toLowerCase() });
    await refreshCloud();
    setSelected((prev: any) => prev && prev.id === id ? { ...prev, name: patch.name, target: patch.target_amount, saved: patch.current_amount, currency: patch.currency, date: patch.target_date, priority: (patch.priority.charAt(0).toUpperCase() + patch.priority.slice(1).toLowerCase()) as Priority, ...(patch.is_completed !== undefined ? { isCompleted: patch.is_completed } : {}) } : prev);
    notify("Goal updated", patch.name);
  });
  const cyclePriority = (goalId: string) => guard(async () => {
    const order: Priority[] = ["Essential", "Important", "Flexible"];
    const current = goals.find((g) => g.id === goalId);
    const next = order[(order.indexOf((current?.priority || "Important") as Priority) + 1) % 3];
    await rest.apiUpdate("goals", goalId, { priority: next.toLowerCase() });
    await refreshCloud();
  });
  const setPriority = (goalId: string, p: Priority) => guard(async () => {
    await rest.apiUpdate("goals", goalId, { priority: p.toLowerCase() });
    await refreshCloud();
    notify("Priority updated", `Plan recalculated — ${p.toLowerCase()} goals are funded first.`);
  });
  const deleteGoal = (id: string) => guard(async () => {
    await rest.apiDelete("goals", id);
    await refreshCloud();
    setSubpage("");
    notify("Goal deleted", "Planning analysis recalculated.");
  });

  // ---------- bill ----------
  const markBillPaid = (bill: Bill, amount: number, createExpense: boolean, paidOn = iso(0), idempotencyKey?: string) => guard(async () => {
    if (billPaymentLocks.current.has(bill.id)) return;
    billPaymentLocks.current.add(bill.id);
    try {
      await rest.apiPayBill(bill.id, {
        due_date: bill.date,
        amount,
        paid_on: paidOn,
        create_expense: createExpense,
        idempotency_key: idempotencyKey || `${bill.id}:${bill.date}:${paidOn}:${amount}`,
      });
      await refreshCloud();
      setSubpage("");
      notify(amount >= remainingBillAmount(bill) ? "Bill paid" : "Partial payment recorded", `${bill.name} · ${amount.toLocaleString("en-IN")} ${bill.currency} recorded.`);
    } finally {
      billPaymentLocks.current.delete(bill.id);
    }
  });
  const skipBillOccurrence = (bill: Bill) => guard(async () => {
    await rest.apiSkipBill(bill.id, bill.date);
    await refreshCloud();
    setSubpage("");
    notify("Bill skipped", `${bill.name} · next occurrence scheduled`);
  });
  const editBill = (id: string, patch: Partial<Bill>) => guard(async () => {
    await rest.apiUpdate("bills", id, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.amount !== undefined ? { amount: patch.amount } : {}),
      ...(patch.frequency !== undefined ? { frequency: patch.frequency.toLowerCase() } : {}),
      ...(patch.date !== undefined ? { next_due_date: patch.date } : {}),
      ...(patch.accountId !== undefined ? { account_id: patch.accountId || null } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
      ...(patch.reminderDays !== undefined ? { reminder_days: patch.reminderDays } : {}),
    });
    await refreshCloud();
    setSubpage("");
    notify("Bill updated", patch.name || "Recurring payment changed.");
  });
  const deleteBill = (id: string) => guard(async () => {
    await rest.apiDelete("bills", id);
    await refreshCloud();
    setSubpage("");
    notify("Bill removed", "The recurring payment was deleted.");
  });

  // ---------- system ----------
  const toggleTheme = () => guard(async () => {
    const next = themeName === "dark" ? "light" : "dark";
    await rest.apiUpdateProfile({ theme: next });
    setThemeName(next);
  });
  const toggleLocalTheme = () => {
    setThemeName((t) => (t === "dark" ? "light" : "dark"));
  };
  const changeCurrency = (c: string) => guard(async () => {
    await rest.apiUpdateProfile({ currency: c });
    setCurrency(c);
  });
  const saveBudget = (input: Omit<Budget, "id" | "carry_in">) => guard(async () => {
    await rest.apiCreate("budgets", input);
    await refreshCloud();
    notify("Budget saved", `${input.category} · ${input.currency} ${input.amount}`);
  });
  const editBudget = (id: string, patch: { amount?: number; rollover_enabled?: boolean }) => guard(async () => {
    await rest.apiUpdate("budgets", id, patch);
    await refreshCloud();
    notify("Budget updated", "Monthly target updated.");
  });
  const deleteBudget = (id: string) => guard(async () => {
    await rest.apiDelete("budgets", id);
    await refreshCloud();
    notify("Budget deleted", "Monthly limit removed.");
  });
  const saveExchangeRate = (input: { from_currency: string; to_currency: string; rate: number; effective_on: string }) => guard(async () => {
    if (!/^[A-Z]{3}$/.test(input.from_currency) || !/^[A-Z]{3}$/.test(input.to_currency) || input.from_currency === input.to_currency || !(input.rate > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(input.effective_on)) {
      throw new Error("Enter two different currency codes, a positive rate, and a valid date.");
    }
    await rest.apiCreate("exchange_rates", input);
    await refreshCloud();
    notify("Exchange rate saved", `1 ${input.from_currency} = ${input.rate} ${input.to_currency}`);
  });
  const editExchangeRate = (id: string, patch: { from_currency: string; to_currency: string; rate: number; effective_on: string }) => guard(async () => {
    await rest.apiUpdate("exchange_rates", id, patch);
    await refreshCloud();
    notify("Exchange rate updated", `1 ${patch.from_currency} = ${patch.rate} ${patch.to_currency}`);
  });
  const deleteExchangeRate = (id: string) => guard(async () => {
    await rest.apiDelete("exchange_rates", id);
    await refreshCloud();
    notify("Exchange rate removed", "Conversion rate deleted.");
  });
  const exportData = async () => {
    if (!cloud) { showAlert("Connection required", "Connect to the backend API before exporting financial data."); return; }
    const payload = JSON.stringify(await rest.apiSync(), null, 2);
    if (Platform.OS === "web") {
      try {
        const blob = new Blob([payload], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = "finsight-export.json"; a.click();
        URL.revokeObjectURL(url);
      } catch { showAlert("Export", "Download blocked by the browser."); }
    } else {
      await Share.share({ title: "Finsight data backup", message: payload });
    }
    notify("Data exported", Platform.OS === "web" ? "The JSON backup was downloaded." : "The JSON backup is ready in the share sheet.");
  };
  const exportTransactionsCsv = async () => {
    if (!cloud) { showAlert("Connection required", "Sign in to export your transaction history."); return; }
    const rows = await rest.apiSync();
    const quote = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const columns = ["date", "type", "amount", "currency", "category", "description", "account_id", "to_account_id", "to_amount", "to_currency", "exchange_rate", "note"];
    const lines = [columns.join(","), ...(rows.transactions || []).map((t: any) => columns.map((key) => quote(t[key])).join(","))];
    const csv = lines.join("\n");
    if (Platform.OS === "web") {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = "finsight-transactions.csv"; a.click(); URL.revokeObjectURL(url);
    } else await Share.share({ title: "Finsight transactions CSV", message: csv });
    notify("Transactions exported", "The CSV contains each transaction's original currency.");
  };

  return {
    cloud, profile, profileLoaded, authMode, setAuthMode, authBusy, authError, setAuthError, authErrorCode, authRetryAfter, authInfo, setAuthInfo, authEmail, setAuthEmail, deletionPending,
    refreshCloud, syncing, lastSyncedAt, confirmModal, setConfirmModal, openConfirm, showAlert,
    tab, setTab: selectTab, activityView, setActivityView, planningView, setPlanningView, wealthView, setWealthView,
    subpage, backLabel: subpageHistory.current[subpageHistory.current.length - 1] || tab, setSubpage, goBack, selected, setSelected, quickOpen, setQuickOpen, quickThoughtSeed, setQuickThoughtSeed, openQuickAdd, moreOpen, setMoreOpen, toast, setToast, lastUndo, undoLastAction, clearUndo,
    smartAlerts, unreadAlertCount, readAlertIds, markAlertRead, markAllAlertsRead,
    currency, themeName, accounts, tx, dues, duePayments, assets, invTx, goals, goalContributions, bills, billPayments, billOccurrences, remainingBillAmount, budgets, categories, monthlyIncome, monthlyIncomeCurrency,
    reconciliations, exchangeRates, importBatches, connectedSources, netWorthSnapshots, onboardingCompleted, aiAssistantEnabled, biometricLockEnabled, privacyHideBalances, setOnboardingCompleted, setPrivacyHideBalances, subscription, setSubscription, offline, balance, balanceByCurrency, convertedBalanceTotal, missingBalanceCurrencies,
    monthCurrencyTotals, convertedMonthSummary, rateFor, convertToBase, budgetProgress, budgetAlerts, spendByAccount, spent, income, catTotals, categoryCurrencySpent, owe, owed, investedTotal, portfolioValue, monthlyBills, availableSavings, dueThisWeek, dueThisWeekByCurrency, overdueBills,
    signUp, signIn, cancelAccountDeletion, resetPassword, resendVerification, logout, logoutAllDevices, deleteAccount,
    quickAdd, deleteTx, editTx, addAccount, updateAccount, reconcileAccount, removeAccount,
    addCategory, editCategory, deleteCategory, deleteCategoryWithReassign, connectSource, disconnectSource,
    editDue, payDue, editDuePayment, deleteDuePayment, deleteDue,
    updateAsset, editAsset, deleteAsset, logInvestmentTx,
    contributeGoal, editGoal, cyclePriority, setPriority, deleteGoal,
    markBillPaid, skipBillOccurrence, editBill, deleteBill,
    toggleTheme, toggleLocalTheme, changeCurrency, saveBudget, editBudget, deleteBudget, saveExchangeRate, editExchangeRate, deleteExchangeRate, saveNetWorthSnapshot, exportData, exportTransactionsCsv, notify, updateProfile, updateMonthlyIncome,
  };
}

export type Engine = ReturnType<typeof useAppEngine>;
