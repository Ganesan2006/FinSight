// Pure, deterministic financial analytics, Net Worth, Investment P&L,
// Recurring/Anomaly detection, and Financial Health Score (0-100) engine.

export type TimeframeKey = "day" | "week" | "month" | "quarter" | "year" | "custom";

export interface EngineAccount {
  id: string;
  name: string;
  type: string;
  balance: number;
  currency: string;
}

export interface EngineTx {
  id: string;
  title: string;
  category: string;
  amount: number;
  currency: string;
  kind: "income" | "expense" | "transfer";
  date: string;
  accountId?: string;
  toAccountId?: string;
  merchant?: string;
  tags?: string[];
  status?: "completed" | "pending";
  isRecurring?: boolean;
}

export interface EngineDue {
  id: string;
  person: string;
  amount: number;
  paid: number;
  currency: string;
  direction: "i_owe" | "owed_to_me";
  date: string;
}

export interface EngineAsset {
  id: string;
  name: string;
  type: string;
  invested: number;
  value: number;
  currency: string;
}

export interface EngineInvTx {
  id: string;
  type: string;
  amount: number;
  currency: string;
  date: string;
}

export interface EngineGoal {
  id: string;
  name: string;
  target: number;
  saved: number;
  currency: string;
  date: string;
  priority: string;
}

export interface EngineBill {
  id: string;
  name: string;
  amount: number;
  currency: string;
  frequency: string;
  date: string;
  status: string;
}

export interface EngineBudgetProgress {
  id: string;
  category: string;
  spent: number;
  available: number;
  remaining: number;
  percent: number;
}

export interface NetWorthSnapshotRecord {
  id?: string;
  snapshot_date: string;
  currency: string;
  total_assets: number;
  total_liabilities: number;
  net_worth: number;
}

export type RateFn = (fromCurrency: string, toCurrency?: string) => number | null;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatIso(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function getTimeframeRange(
  timeframe: TimeframeKey,
  customStart = "",
  customEnd = "",
  referenceDate = new Date(),
): { start: string; end: string; label: string } {
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const end = formatIso(today);

  if (timeframe === "custom" && /^\d{4}-\d{2}-\d{2}$/.test(customStart) && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) && customStart <= customEnd) {
    return { start: customStart, end: customEnd, label: `${customStart} to ${customEnd}` };
  }
  if (timeframe === "day") {
    return { start: end, end, label: "Today" };
  }
  if (timeframe === "week") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { start: formatIso(start), end, label: "Last 7 days" };
  }
  if (timeframe === "quarter") {
    const qMonth = Math.floor(today.getMonth() / 3) * 3;
    const start = new Date(today.getFullYear(), qMonth, 1);
    return { start: formatIso(start), end, label: `Q${Math.floor(qMonth / 3) + 1} ${today.getFullYear()}` };
  }
  if (timeframe === "year") {
    const start = new Date(today.getFullYear(), 0, 1);
    return { start: formatIso(start), end, label: `${today.getFullYear()}` };
  }
  // Default: current month
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  return {
    start: formatIso(start),
    end,
    label: today.toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
  };
}

export function toBaseAmount(amount: number, currency: string, baseCurrency: string, rateFor: RateFn): number {
  const rate = rateFor(currency || baseCurrency, baseCurrency);
  if (rate !== null && Number.isFinite(rate)) return amount * rate;
  return currency === baseCurrency ? amount : 0;
}

export interface PeriodMetrics {
  range: { start: string; end: string; label: string };
  income: number;
  spent: number;
  savings: number;
  savingsRate: number;
  pendingExpenseTotal: number;
  pendingCount: number;
  transferCount: number;
  categoryTotals: Array<[string, number]>;
  merchantTotals: Array<[string, number]>;
  tagTotals: Array<[string, number]>;
  trendSeries: Array<{ label: string; income: number; spent: number }>;
}

export function computePeriodMetrics(
  transactions: EngineTx[],
  timeframe: TimeframeKey,
  baseCurrency: string,
  rateFor: RateFn,
  options: { customStart?: string; customEnd?: string; referenceDate?: Date; fallbackMonthlyIncome?: number } = {},
): PeriodMetrics {
  const ref = options.referenceDate || new Date();
  const range = getTimeframeRange(timeframe, options.customStart, options.customEnd, ref);

  const inRange = transactions.filter((t) => {
    const d = String(t.date || "").slice(0, 10);
    return d >= range.start && d <= range.end;
  });

  let income = 0;
  let spent = 0;
  let pendingExpenseTotal = 0;
  let pendingCount = 0;
  let transferCount = 0;
  const catMap: Record<string, number> = {};
  const merchMap: Record<string, number> = {};
  const tagMap: Record<string, number> = {};

  for (const t of inRange) {
    const val = toBaseAmount(t.amount, t.currency, baseCurrency, rateFor);
    if (t.status === "pending") {
      pendingCount += 1;
      if (t.kind === "expense") pendingExpenseTotal += val;
      continue;
    }
    if (t.kind === "transfer") {
      // Transfers & credit card bill repayments never double-count as spending or income
      transferCount += 1;
      continue;
    }
    if (t.kind === "income") {
      income += val;
    } else if (t.kind === "expense") {
      spent += val;
      const cat = t.category || "Other";
      catMap[cat] = (catMap[cat] || 0) + val;
      const merch = (t.merchant || t.title || cat).trim();
      if (merch) merchMap[merch] = (merchMap[merch] || 0) + val;
      for (const tag of t.tags || []) {
        if (tag) tagMap[tag] = (tagMap[tag] || 0) + val;
      }
    }
  }

  if (timeframe === "month" && income <= 0 && (options.fallbackMonthlyIncome || 0) > 0) {
    income = options.fallbackMonthlyIncome || 0;
  }

  const savings = income - spent;
  const savingsRate = income > 0 ? Math.round((savings / income) * 100) : 0;

  // Build 6-bucket trend series for visualization
  const trendMap: Record<string, { label: string; income: number; spent: number }> = {};
  const buckets: string[] = [];
  if (timeframe === "year" || timeframe === "quarter") {
    const count = timeframe === "year" ? 12 : 3;
    const startMonth = timeframe === "year" ? 0 : Math.floor(ref.getMonth() / 3) * 3;
    for (let i = 0; i < count; i += 1) {
      const d = new Date(ref.getFullYear(), startMonth + i, 1);
      const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      buckets.push(key);
      trendMap[key] = { label: d.toLocaleDateString("en-IN", { month: "short" }), income: 0, spent: 0 };
    }
    for (const t of inRange) {
      if (t.status === "pending" || t.kind === "transfer") continue;
      const key = String(t.date).slice(0, 7);
      const val = toBaseAmount(t.amount, t.currency, baseCurrency, rateFor);
      if (trendMap[key]) {
        if (t.kind === "income") trendMap[key].income += val;
        else trendMap[key].spent += val;
      }
    }
  } else {
    // 6-month trailing monthly comparison for day/week/month/custom
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      buckets.push(key);
      trendMap[key] = { label: d.toLocaleDateString("en-IN", { month: "short" }), income: 0, spent: 0 };
    }
    for (const t of transactions) {
      if (t.status === "pending" || t.kind === "transfer") continue;
      const key = String(t.date).slice(0, 7);
      const val = toBaseAmount(t.amount, t.currency, baseCurrency, rateFor);
      if (trendMap[key]) {
        if (t.kind === "income") trendMap[key].income += val;
        else trendMap[key].spent += val;
      }
    }
  }

  return {
    range,
    income,
    spent,
    savings,
    savingsRate,
    pendingExpenseTotal,
    pendingCount,
    transferCount,
    categoryTotals: Object.entries(catMap).sort((a, b) => b[1] - a[1]),
    merchantTotals: Object.entries(merchMap).sort((a, b) => b[1] - a[1]),
    tagTotals: Object.entries(tagMap).sort((a, b) => b[1] - a[1]),
    trendSeries: buckets.map((k) => trendMap[k]),
  };
}

export interface NetWorthBreakdown {
  currency: string;
  availableCashAndBank: number;
  bankAssets: number;
  cashAssets: number;
  investmentAssets: number;
  receivables: number;
  totalAssets: number;
  creditCardOutstanding: number;
  accountOverdrafts: number;
  borrowedPayables: number;
  totalLiabilities: number;
  netWorth: number;
  dataCoverage: {
    accountsCount: number;
    bankCount: number;
    cashCount: number;
    creditCount: number;
    investmentsCount: number;
    openDuesCount: number;
    hasSnapshots: boolean;
    asOfDate: string;
  };
  assetBreakdown: Array<{ label: string; amount: number; sharePct: number }>;
  liabilityBreakdown: Array<{ label: string; amount: number; sharePct: number }>;
  history: Array<{ date: string; label: string; netWorth: number; assets: number; liabilities: number }>;
}

export function computeNetWorth(
  accounts: EngineAccount[],
  assets: EngineAsset[],
  dues: EngineDue[],
  tx: EngineTx[],
  baseCurrency: string,
  rateFor: RateFn,
  snapshots: NetWorthSnapshotRecord[] = [],
  referenceDate = new Date(),
): NetWorthBreakdown {
  let bankAssets = 0;
  let cashAssets = 0;
  let creditOverpayment = 0;
  let creditCardOutstanding = 0;
  let accountOverdrafts = 0;
  let bankCount = 0;
  let cashCount = 0;
  let creditCount = 0;

  for (const acc of accounts) {
    const val = toBaseAmount(acc.balance, acc.currency, baseCurrency, rateFor);
    if (acc.type === "credit") {
      creditCount += 1;
      if (val < 0) creditCardOutstanding += Math.abs(val);
      else creditOverpayment += val;
    } else if (acc.type === "cash") {
      cashCount += 1;
      if (val >= 0) cashAssets += val;
      else accountOverdrafts += Math.abs(val);
    } else {
      bankCount += 1;
      if (val >= 0) bankAssets += val;
      else accountOverdrafts += Math.abs(val);
    }
  }

  let investmentAssets = 0;
  const invByType: Record<string, number> = {};
  for (const a of assets) {
    const val = toBaseAmount(a.value, a.currency, baseCurrency, rateFor);
    investmentAssets += val;
    invByType[a.type] = (invByType[a.type] || 0) + val;
  }

  let receivables = 0;
  let borrowedPayables = 0;
  let openDuesCount = 0;
  for (const d of dues) {
    const rem = Math.max(0, d.amount - d.paid);
    if (rem > 0) openDuesCount += 1;
    const val = toBaseAmount(rem, d.currency, baseCurrency, rateFor);
    if (d.direction === "owed_to_me") receivables += val;
    else borrowedPayables += val;
  }

  const availableCashAndBank = bankAssets + cashAssets + creditOverpayment;
  const totalAssets = availableCashAndBank + investmentAssets + receivables;
  const totalLiabilities = creditCardOutstanding + accountOverdrafts + borrowedPayables;
  const netWorth = totalAssets - totalLiabilities;

  const rawAssets = [
    { label: "Bank accounts", amount: bankAssets + creditOverpayment },
    { label: "Cash", amount: cashAssets },
    { label: "Investments", amount: investmentAssets },
    { label: "Receivables (Dues)", amount: receivables },
  ].filter((x) => x.amount > 0);
  const assetBreakdown = rawAssets.map((x) => ({
    ...x,
    sharePct: totalAssets > 0 ? Math.round((x.amount / totalAssets) * 100) : 0,
  }));

  const rawLiabilities = [
    { label: "Credit card outstanding", amount: creditCardOutstanding },
    { label: "Account overdrafts / negative balances", amount: accountOverdrafts },
    { label: "Personal lending payable", amount: borrowedPayables },
  ].filter((x) => x.amount > 0);
  const liabilityBreakdown = rawLiabilities.map((x) => ({
    ...x,
    sharePct: totalLiabilities > 0 ? Math.round((x.amount / totalLiabilities) * 100) : 0,
  }));

  // Build 6-month historical series from snapshots or backward cashflow reconstruction
  let history: NetWorthBreakdown["history"] = [];
  if (snapshots.length >= 2) {
    history = snapshots.slice(-6).map((s) => ({
      date: s.snapshot_date,
      label: new Date(`${s.snapshot_date}T12:00:00`).toLocaleDateString("en-IN", { month: "short", day: "numeric" }),
      netWorth: Number(s.net_worth),
      assets: Number(s.total_assets),
      liabilities: Number(s.total_liabilities),
    }));
  } else {
    // Reconstruct trailing 6 month-end estimates by walking backward from current net worth
    const monthNetFlow: Record<string, number> = {};
    for (const t of tx) {
      if (t.status === "pending" || t.kind === "transfer") continue;
      const key = String(t.date).slice(0, 7);
      const val = toBaseAmount(t.amount, t.currency, baseCurrency, rateFor);
      monthNetFlow[key] = (monthNetFlow[key] || 0) + (t.kind === "income" ? val : -val);
    }
    const points: NetWorthBreakdown["history"] = [];
    let runningNW = netWorth;
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      points.unshift({
        date: `${key}-01`,
        label: d.toLocaleDateString("en-IN", { month: "short" }),
        netWorth: Math.round(runningNW),
        assets: Math.round(runningNW + totalLiabilities),
        liabilities: Math.round(totalLiabilities),
      });
      runningNW -= monthNetFlow[key] || 0;
    }
    history = points;
  }

  return {
    currency: baseCurrency,
    availableCashAndBank,
    bankAssets: bankAssets + creditOverpayment,
    cashAssets,
    investmentAssets,
    receivables,
    totalAssets,
    creditCardOutstanding,
    accountOverdrafts,
    borrowedPayables,
    totalLiabilities,
    netWorth,
    dataCoverage: {
      accountsCount: accounts.length,
      bankCount,
      cashCount,
      creditCount,
      investmentsCount: assets.length,
      openDuesCount,
      hasSnapshots: snapshots.length >= 2,
      asOfDate: formatIso(referenceDate),
    },
    assetBreakdown,
    liabilityBreakdown,
    history,
  };
}

export interface HealthFactor {
  id: string;
  label: string;
  available: boolean;
  score: number | null;
  maxScore: number;
  detail: string;
  status: "strong" | "fair" | "needs_attention" | "unavailable";
}

export interface FinancialHealthReport {
  available: boolean;
  score: number | null;
  configuredFactorCount: number;
  grade: "Excellent" | "Good" | "Fair" | "Needs Focus" | "Not enough data";
  factors: HealthFactor[];
  recommendations: string[];
  disclaimer: string;
}

export function computeFinancialHealthScore(input: {
  monthlyIncome: number;
  monthlySpent: number;
  monthlyBills: number;
  availableCash: number;
  totalAssets: number;
  totalLiabilities: number;
  budgets: EngineBudgetProgress[];
  goals: EngineGoal[];
  baseCurrency: string;
}): FinancialHealthReport {
  const factors: HealthFactor[] = [];
  const recommendations: string[] = [];

  const hasIncome = input.monthlyIncome > 0;
  const hasSpendOrBudgets = input.monthlySpent > 0 || input.budgets.length > 0;
  const hasAssetsOrDebt = input.totalAssets > 0 || input.totalLiabilities > 0 || input.availableCash !== 0;
  const hasBurnAndCash = input.availableCash > 0 || input.monthlySpent > 0 || input.monthlyBills > 0;
  const hasGoals = input.goals.length > 0;

  // 1. Savings Rate (25 pts)
  let savingsScore: number | null = null;
  let savingsDetail = "Add income and spending records to measure your monthly savings rate.";
  let savingsStatus: HealthFactor["status"] = "unavailable";
  if (hasIncome) {
    const rate = ((input.monthlyIncome - input.monthlySpent) / input.monthlyIncome) * 100;
    savingsScore = rate <= 0 ? 0 : Math.min(25, Math.round((rate / 25) * 25));
    savingsDetail = `${Math.round(rate)}% of monthly income retained (${input.monthlySpent > 0 ? "based on recorded spend" : "no monthly spend recorded yet"})`;
    savingsStatus = savingsScore >= 18 ? "strong" : savingsScore >= 10 ? "fair" : "needs_attention";
    if (rate < 15) recommendations.push("Aim to save at least 15–20% of monthly income by trimming non-essential categories.");
  } else {
    recommendations.push("Record monthly income transactions or set a monthly reference in Settings to calculate your savings rate.");
  }
  factors.push({
    id: "savings_rate",
    label: "Savings Rate",
    available: savingsScore !== null,
    score: savingsScore,
    maxScore: 25,
    detail: savingsDetail,
    status: savingsStatus,
  });

  // 2. Spending Discipline / Budget Adherence (20 pts)
  let disciplineScore: number | null = null;
  let disciplineDetail = "Create category budgets or track monthly spending vs income to score budget discipline.";
  let disciplineStatus: HealthFactor["status"] = "unavailable";
  if (input.budgets.length > 0) {
    const overCount = input.budgets.filter((b) => b.percent > 100).length;
    const avgRatio = input.budgets.reduce((s, b) => s + Math.min(1.5, b.percent / 100), 0) / input.budgets.length;
    disciplineScore = Math.max(0, Math.round(20 - overCount * 6 - Math.max(0, avgRatio - 0.85) * 10));
    disciplineDetail = overCount === 0 ? `All ${input.budgets.length} budget(s) within target limit` : `${overCount} of ${input.budgets.length} budget(s) exceeded`;
    disciplineStatus = disciplineScore >= 15 ? "strong" : disciplineScore >= 10 ? "fair" : "needs_attention";
    if (overCount > 0) recommendations.push(`Review the ${overCount} exceeded budget category(ies) in Planning → Budgets.`);
  } else if (hasIncome && hasSpendOrBudgets) {
    const ratio = input.monthlySpent / input.monthlyIncome;
    disciplineScore = ratio <= 0.7 ? 18 : ratio <= 0.9 ? 13 : 5;
    disciplineDetail = `${Math.round(ratio * 100)}% of income spent (estimated without category budgets)`;
    disciplineStatus = disciplineScore >= 15 ? "strong" : disciplineScore >= 10 ? "fair" : "needs_attention";
    recommendations.push("Create monthly category budgets in Planning for sharper tracking.");
  }
  factors.push({
    id: "spending_discipline",
    label: "Spending Discipline",
    available: disciplineScore !== null,
    score: disciplineScore,
    maxScore: 20,
    detail: disciplineDetail,
    status: disciplineStatus,
  });

  // 3. Debt Management (20 pts)
  let debtScore: number | null = null;
  let debtDetail = "Add accounts or personal lending entries to evaluate debt-to-asset ratio.";
  let debtStatus: HealthFactor["status"] = "unavailable";
  if (hasAssetsOrDebt) {
    if (input.totalLiabilities <= 0) {
      debtScore = 20;
      debtDetail = "No credit card debt, overdrafts, or borrowed payables recorded";
      debtStatus = "strong";
    } else {
      const debtToAssets = input.totalAssets > 0 ? input.totalLiabilities / input.totalAssets : 1;
      debtScore = debtToAssets >= 0.8 ? 4 : debtToAssets >= 0.5 ? 9 : debtToAssets >= 0.25 ? 14 : 18;
      debtDetail = input.totalAssets > 0
        ? `Liabilities equal ${Math.round(debtToAssets * 100)}% of recorded total assets`
        : "Liabilities recorded while total assets are zero";
      debtStatus = debtScore >= 16 ? "strong" : debtScore >= 10 ? "fair" : "needs_attention";
      if (debtScore < 15) recommendations.push("Prioritize paying down credit card balances, overdrafts, and borrowed dues.");
    }
  }
  factors.push({
    id: "debt_management",
    label: "Debt Management",
    available: debtScore !== null,
    score: debtScore,
    maxScore: 20,
    detail: debtDetail,
    status: debtStatus,
  });

  // 4. Emergency Fund Readiness (20 pts)
  let emergencyScore: number | null = null;
  let emergencyDetail = "Add liquid accounts and monthly expenses or bills to measure emergency runway.";
  let emergencyStatus: HealthFactor["status"] = "unavailable";
  if (hasBurnAndCash && (input.monthlySpent + input.monthlyBills > 0)) {
    const monthlyBurn = input.monthlySpent + input.monthlyBills;
    const monthsCovered = input.availableCash > 0 ? input.availableCash / monthlyBurn : 0;
    emergencyScore = input.availableCash <= 0 ? 0 : Math.min(20, Math.round((monthsCovered / 6) * 20));
    emergencyDetail = `${monthsCovered.toFixed(1)} months of monthly spend & bills covered by liquid cash (6 mo target)`;
    emergencyStatus = emergencyScore >= 14 ? "strong" : emergencyScore >= 8 ? "fair" : "needs_attention";
    if (monthsCovered < 3) {
      recommendations.push("Build an emergency buffer covering 3–6 months of core expenses and recurring bills.");
    }
  } else if (input.availableCash > 0) {
    emergencyDetail = "Liquid cash is recorded, waiting for monthly spending or bill figures to compute runway.";
  }
  factors.push({
    id: "emergency_fund",
    label: "Emergency Readiness",
    available: emergencyScore !== null,
    score: emergencyScore,
    maxScore: 20,
    detail: emergencyDetail,
    status: emergencyStatus,
  });

  // 5. Goal Progress (15 pts)
  let goalScore: number | null = null;
  let goalDetail = "Add a savings goal (such as an emergency fund) to measure target momentum.";
  let goalStatus: HealthFactor["status"] = "unavailable";
  if (hasGoals) {
    const avgPct = input.goals.reduce((s, g) => s + (g.target > 0 ? Math.min(1, g.saved / g.target) : 0), 0) / input.goals.length;
    goalScore = Math.max(4, Math.min(15, Math.round(4 + avgPct * 11)));
    goalDetail = `${Math.round(avgPct * 100)}% average funded progress across ${input.goals.length} goal(s)`;
    goalStatus = goalScore >= 12 ? "strong" : goalScore >= 8 ? "fair" : "needs_attention";
    if (avgPct < 0.25) recommendations.push("Schedule regular monthly contributions toward your highest-priority goal.");
  } else {
    recommendations.push("Create an Emergency Fund or planned savings goal under Planning → Goals.");
  }
  factors.push({
    id: "goal_progress",
    label: "Goal Progress",
    available: goalScore !== null,
    score: goalScore,
    maxScore: 15,
    detail: goalDetail,
    status: goalStatus,
  });

  const activeFactors = factors.filter((f) => f.available && f.score !== null);
  const configuredFactorCount = activeFactors.length;
  const available = configuredFactorCount >= 2;
  const totalEarned = activeFactors.reduce((s, f) => s + (f.score || 0), 0);
  const totalPossible = activeFactors.reduce((s, f) => s + f.maxScore, 0);
  const score = available && totalPossible > 0 ? Math.max(0, Math.min(100, Math.round((totalEarned / totalPossible) * 100))) : null;

  const grade: FinancialHealthReport["grade"] = !available || score === null
    ? "Not enough data"
    : score >= 80
      ? "Excellent"
      : score >= 60
        ? "Good"
        : score >= 40
          ? "Fair"
          : "Needs Focus";

  if (!available) {
    recommendations.unshift("Add at least two financial areas (accounts, income/expenses, budgets, or goals) so FinSight can compute an accurate score.");
  } else if (!recommendations.length) {
    recommendations.push("Well-balanced fundamentals across savings, debt discipline, and goal momentum.");
  }

  return {
    available,
    score,
    configuredFactorCount,
    grade,
    factors,
    recommendations,
    disclaimer: "Educational wellness indicator calculated strictly from your recorded FinSight data — not an official credit bureau score or guarantee.",
  };
}

export interface InvestmentPerformance {
  investedTotal: number;
  currentValue: number;
  unrealizedPnL: number;
  realizedPnL: number;
  totalReturn: number;
  returnPct: number;
  byType: Array<{ type: string; invested: number; value: number; sharePct: number; count: number }>;
}

export function computeInvestmentPerformance(
  assets: EngineAsset[],
  invTxMap: Record<string, EngineInvTx[]>,
  baseCurrency: string,
  rateFor: RateFn,
): InvestmentPerformance {
  let investedTotal = 0;
  let currentValue = 0;
  let realizedPnL = 0;
  const typeMap: Record<string, { invested: number; value: number; count: number }> = {};

  for (const a of assets) {
    const inv = toBaseAmount(a.invested, a.currency, baseCurrency, rateFor);
    const val = toBaseAmount(a.value, a.currency, baseCurrency, rateFor);
    investedTotal += inv;
    currentValue += val;
    const bucket = (typeMap[a.type] = typeMap[a.type] || { invested: 0, value: 0, count: 0 });
    bucket.invested += inv;
    bucket.value += val;
    bucket.count += 1;

    const lots = invTxMap[a.id] || [];
    for (const lot of lots) {
      if (lot.type === "dividend" || lot.type === "sell") {
        realizedPnL += toBaseAmount(lot.amount, lot.currency, baseCurrency, rateFor);
      }
    }
  }

  const unrealizedPnL = currentValue - investedTotal;
  const totalReturn = unrealizedPnL + realizedPnL;
  const returnPct = investedTotal > 0 ? (totalReturn / investedTotal) * 100 : 0;
  const byType = Object.entries(typeMap)
    .map(([type, data]) => ({
      type,
      invested: data.invested,
      value: data.value,
      sharePct: currentValue > 0 ? Math.round((data.value / currentValue) * 100) : 0,
      count: data.count,
    }))
    .sort((a, b) => b.value - a.value);

  return { investedTotal, currentValue, unrealizedPnL, realizedPnL, totalReturn, returnPct, byType };
}

export function detectRecurringExpenses(transactions: EngineTx[]): Array<{ title: string; amount: number; currency: string; cadence: string; occurrences: number }> {
  const byTitle: Record<string, EngineTx[]> = {};
  for (const t of transactions) {
    if (t.kind !== "expense" || t.status === "pending") continue;
    const key = `${(t.merchant || t.title).trim().toLowerCase()}|${t.currency}`;
    (byTitle[key] = byTitle[key] || []).push(t);
  }
  const results: Array<{ title: string; amount: number; currency: string; cadence: string; occurrences: number }> = [];
  for (const items of Object.values(byTitle)) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
    const diffs: number[] = [];
    for (let i = 1; i < sorted.length; i += 1) {
      const days = Math.round((new Date(`${sorted[i].date}T12:00:00`).getTime() - new Date(`${sorted[i - 1].date}T12:00:00`).getTime()) / 86400000);
      if (days >= 5) diffs.push(days);
    }
    if (!diffs.length) continue;
    const avg = diffs.reduce((s, d) => s + d, 0) / diffs.length;
    const cadence = avg >= 26 && avg <= 34 ? "Monthly" : avg >= 6 && avg <= 8 ? "Weekly" : avg >= 85 && avg <= 96 ? "Quarterly" : null;
    if (cadence) {
      const latest = sorted[sorted.length - 1];
      results.push({ title: latest.merchant || latest.title, amount: latest.amount, currency: latest.currency, cadence, occurrences: sorted.length });
    }
  }
  return results.sort((a, b) => b.amount - a.amount).slice(0, 6);
}

export function detectSpendingAnomalies(
  transactions: EngineTx[],
  baseCurrency: string,
  rateFor: RateFn,
  referenceDate = new Date(),
): Array<{ category: string; currentAmount: number; averageAmount: number; increasePct: number }> {
  const curMonth = `${referenceDate.getFullYear()}-${pad2(referenceDate.getMonth() + 1)}`;
  const prevMonths = [1, 2, 3].map((delta) => {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - delta, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  });

  const curByCat: Record<string, number> = {};
  const histByCat: Record<string, Record<string, number>> = {};

  for (const t of transactions) {
    if (t.kind !== "expense" || t.status === "pending") continue;
    const m = String(t.date).slice(0, 7);
    const val = toBaseAmount(t.amount, t.currency, baseCurrency, rateFor);
    const cat = t.category || "Other";
    if (m === curMonth) {
      curByCat[cat] = (curByCat[cat] || 0) + val;
    } else if (prevMonths.includes(m)) {
      (histByCat[cat] = histByCat[cat] || {})[m] = (histByCat[cat]?.[m] || 0) + val;
    }
  }

  const anomalies: Array<{ category: string; currentAmount: number; averageAmount: number; increasePct: number }> = [];
  for (const [cat, currentAmount] of Object.entries(curByCat)) {
    const prevVals = Object.values(histByCat[cat] || {});
    if (!prevVals.length) continue;
    const averageAmount = prevVals.reduce((s, v) => s + v, 0) / prevVals.length;
    if (averageAmount > 0 && currentAmount > averageAmount * 1.4 && currentAmount - averageAmount > 200) {
      anomalies.push({
        category: cat,
        currentAmount,
        averageAmount,
        increasePct: Math.round(((currentAmount - averageAmount) / averageAmount) * 100),
      });
    }
  }
  return anomalies.sort((a, b) => b.increasePct - a.increasePct).slice(0, 4);
}
