import test from "node:test";
import assert from "node:assert/strict";
import {
  computeFinancialHealthScore,
  computeInvestmentPerformance,
  computeNetWorth,
  computePeriodMetrics,
  detectRecurringExpenses,
  detectSpendingAnomalies,
} from "../src/lib/financeEngine.ts";

const RATE_FN = (from, to = "INR") => {
  if (from === to) return 1;
  if (from === "USD" && to === "INR") return 80;
  if (from === "INR" && to === "USD") return 1 / 80;
  return null;
};

const REF_DATE = new Date("2026-12-18T12:00:00Z");

test("computePeriodMetrics excludes transfers and pending tx from finalized spend", () => {
  const tx = [
    { id: "1", title: "Salary", category: "Salary", amount: 100000, currency: "INR", kind: "income", date: "2026-12-01", status: "completed" },
    { id: "2", title: "Swiggy", merchant: "Swiggy", category: "Food & Dining", amount: 450, currency: "INR", kind: "expense", date: "2026-12-05", status: "completed", tags: ["food"] },
    { id: "3", title: "Card Repayment", category: "Transfer", amount: 15000, currency: "INR", kind: "transfer", date: "2026-12-08", status: "completed" },
    { id: "4", title: "Flight Hold", category: "Travel", amount: 12000, currency: "INR", kind: "expense", date: "2026-12-10", status: "pending" },
    { id: "5", title: "Cloud Host", merchant: "AWS", category: "Bills", amount: 10, currency: "USD", kind: "expense", date: "2026-12-12", status: "completed" },
  ];

  const m = computePeriodMetrics(tx, "month", "INR", RATE_FN, { referenceDate: REF_DATE });
  assert.equal(m.income, 100000);
  assert.equal(m.spent, 450 + 800);
  assert.equal(m.savings, 100000 - 1250);
  assert.equal(m.pendingCount, 1);
  assert.equal(m.pendingExpenseTotal, 12000);
  assert.equal(m.transferCount, 1);
  assert.equal(m.merchantTotals[0][0], "AWS");
});

test("computeNetWorth calculates Total Assets - Total Liabilities separately from available cash", () => {
  const accounts = [
    { id: "a1", name: "HDFC Bank", type: "bank", balance: 150000, currency: "INR" },
    { id: "a2", name: "Wallet", type: "cash", balance: 5000, currency: "INR" },
    { id: "a3", name: "Visa Card", type: "credit", balance: -20000, currency: "INR" },
  ];
  const assets = [
    { id: "inv1", name: "Nifty ETF", type: "etf", invested: 80000, value: 100000, currency: "INR" },
  ];
  const dues = [
    { id: "d1", person: "Alex", amount: 10000, paid: 2000, currency: "INR", direction: "owed_to_me", date: "2026-12-28" },
    { id: "d2", person: "Sam", amount: 5000, paid: 0, currency: "INR", direction: "i_owe", date: "2026-12-28" },
  ];

  const nw = computeNetWorth(accounts, assets, dues, [], "INR", RATE_FN, [], REF_DATE);
  assert.equal(nw.availableCashAndBank, 155000);
  assert.equal(nw.investmentAssets, 100000);
  assert.equal(nw.receivables, 8000);
  assert.equal(nw.totalAssets, 263000);
  assert.equal(nw.creditCardOutstanding, 20000);
  assert.equal(nw.borrowedPayables, 5000);
  assert.equal(nw.totalLiabilities, 25000);
  assert.equal(nw.netWorth, 238000);
});

test("computeFinancialHealthScore returns 0-100 diagnostic with 5 factors and disclaimer", () => {
  const report = computeFinancialHealthScore({
    monthlyIncome: 100000,
    monthlySpent: 40000,
    monthlyBills: 10000,
    availableCash: 300000,
    totalAssets: 500000,
    totalLiabilities: 20000,
    budgets: [{ category: "Food", amount: 10000, spent: 5000, remaining: 5000, percent: 50, currency: "INR" }],
    goals: [{ id: "g1", name: "Emergency", target: 100000, saved: 80000, currency: "INR", date: "2027-01-01" }],
    baseCurrency: "INR",
  });

  assert.equal(report.available, true);
  assert.ok(report.score !== null && report.score >= 80 && report.score <= 100);
  assert.equal(report.factors.length, 5);
  assert.match(report.disclaimer, /not an official credit bureau score/i);
});

test("computeInvestmentPerformance computes realized and unrealized PnL accurately", () => {
  const assets = [
    { id: "i1", name: "Alpha ETF", type: "etf", invested: 50000, value: 62000, currency: "INR" },
    { id: "i2", name: "US Tech", type: "stocks", invested: 100, value: 120, currency: "USD" },
  ];
  const invTx = {
    i1: [{ id: "t1", type: "dividend", amount: 1500, currency: "INR", date: "2026-12-01" }],
  };
  const perf = computeInvestmentPerformance(assets, invTx, "INR", RATE_FN);
  assert.equal(perf.investedTotal, 58000);
  assert.equal(perf.currentValue, 71600);
  assert.equal(perf.unrealizedPnL, 13600);
  assert.equal(perf.realizedPnL, 1500);
  assert.equal(perf.totalReturn, 15100);
});

test("detectRecurringExpenses & detectSpendingAnomalies identify subscriptions and spending spikes", () => {
  const tx = [
    { id: "r1", title: "Netflix", merchant: "Netflix", category: "Entertainment", amount: 649, currency: "INR", kind: "expense", date: "2026-10-05", status: "completed" },
    { id: "r2", title: "Netflix", merchant: "Netflix", category: "Entertainment", amount: 649, currency: "INR", kind: "expense", date: "2026-11-05", status: "completed" },
    { id: "r3", title: "Netflix", merchant: "Netflix", category: "Entertainment", amount: 649, currency: "INR", kind: "expense", date: "2026-12-05", status: "completed" },
    { id: "f1", title: "Groceries", category: "Food", amount: 2000, currency: "INR", kind: "expense", date: "2026-10-10", status: "completed" },
    { id: "f2", title: "Groceries", category: "Food", amount: 2200, currency: "INR", kind: "expense", date: "2026-11-10", status: "completed" },
    { id: "f3", title: "Party Catering", category: "Food", amount: 8000, currency: "INR", kind: "expense", date: "2026-12-10", status: "completed" },
  ];

  const rec = detectRecurringExpenses(tx);
  const netflix = rec.find((r) => r.title === "Netflix");
  assert.ok(netflix);
  assert.equal(netflix.cadence, "Monthly");
  assert.equal(netflix.occurrences, 3);

  const anomalies = detectSpendingAnomalies(tx, "INR", RATE_FN, REF_DATE);
  assert.equal(anomalies.length, 1);
  assert.equal(anomalies[0].category, "Food");
  assert.ok(anomalies[0].increasePct > 100);
});

test("computeNetWorth separates negative bank overdrafts from credit-card debt", () => {
  const accounts = [
    { id: "b1", name: "Checking Overdraft", type: "bank", balance: -3500, currency: "INR" },
    { id: "c1", name: "Mastercard", type: "credit", balance: -12000, currency: "INR" },
    { id: "w1", name: "Cash", type: "cash", balance: 0, currency: "INR" },
  ];
  const nw = computeNetWorth(accounts, [], [], [], "INR", RATE_FN, [], REF_DATE);
  assert.equal(nw.availableCashAndBank, 0);
  assert.equal(nw.creditCardOutstanding, 12000);
  assert.equal(nw.accountOverdrafts, 3500);
  assert.equal(nw.totalLiabilities, 15500);
  assert.equal(nw.netWorth, -15500);
  assert.equal(nw.dataCoverage.bankCount, 1);
  assert.equal(nw.dataCoverage.creditCount, 1);
  assert.equal(nw.dataCoverage.cashCount, 1);
});

test("computeFinancialHealthScore returns unavailable score instead of synthetic score when empty", () => {
  const emptyReport = computeFinancialHealthScore({
    monthlyIncome: 0,
    monthlySpent: 0,
    monthlyBills: 0,
    availableCash: 0,
    totalAssets: 0,
    totalLiabilities: 0,
    budgets: [],
    goals: [],
    baseCurrency: "INR",
  });
  assert.equal(emptyReport.available, false);
  assert.equal(emptyReport.score, null);
  assert.equal(emptyReport.grade, "Not enough data");
  assert.equal(emptyReport.configuredFactorCount, 0);
  assert.ok(emptyReport.factors.every((f) => f.available === false && f.score === null));
});
