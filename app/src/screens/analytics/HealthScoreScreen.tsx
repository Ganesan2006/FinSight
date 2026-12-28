import React, { useMemo } from "react";
import { Text, View } from "react-native";
import { CheckCircle2, Info, ShieldCheck, TrendingUp } from "lucide-react-native";
import { Badge, Bar, Glass, Header, PrimaryButton, Row, Section } from "../../components/glass/primitives";
import type { ScreenProps } from "../types";
import { computeFinancialHealthScore, computeNetWorth, computePeriodMetrics } from "../../lib/financeEngine";
import { TYPOGRAPHY } from "../../theme/glass";

export function HealthScoreScreen({ ctx, E }: ScreenProps) {
  const nw = useMemo(
    () => computeNetWorth(E.accounts, E.assets, E.dues, E.tx, E.currency, E.rateFor, E.netWorthSnapshots),
    [E.accounts, E.assets, E.dues, E.tx, E.currency, E.exchangeRates, E.netWorthSnapshots],
  );

  const monthMetrics = useMemo(
    () => computePeriodMetrics(E.tx, "month", E.currency, E.rateFor, { fallbackMonthlyIncome: E.income }),
    [E.tx, E.currency, E.exchangeRates, E.income],
  );

  const report = useMemo(
    () =>
      computeFinancialHealthScore({
        monthlyIncome: monthMetrics.income,
        monthlySpent: monthMetrics.spent,
        monthlyBills: E.monthlyBills,
        availableCash: nw.availableCashAndBank,
        totalAssets: nw.totalAssets,
        totalLiabilities: nw.totalLiabilities,
        budgets: E.budgetProgress,
        goals: E.goals,
        baseCurrency: E.currency,
      }),
    [monthMetrics, E.monthlyBills, nw, E.budgetProgress, E.goals, E.currency],
  );

  const badgeTone = !report.available || report.score === null
    ? "neutral"
    : report.score >= 80
      ? "success"
      : report.score >= 60
        ? "primary"
        : report.score >= 40
          ? "warning"
          : "error";

  return (
    <View>
      <Header ctx={ctx} title="Financial health score" sub="Transparent 0–100 wellness score calculated only from recorded data" />

      <Glass ctx={ctx} tone={report.available ? "primaryContainer" : "low"} style={{ marginBottom: 14 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <View>
            <Text style={{ ...TYPOGRAPHY.labelSm, color: report.available ? ctx.T.onPrimaryContainer : ctx.T.onSurfaceVariant }}>
              OVERALL SCORE · {report.configuredFactorCount}/5 FACTORS AVAILABLE
            </Text>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 4 }}>
              <Text style={{ ...TYPOGRAPHY.displayLgMobile, color: report.available ? ctx.T.onPrimaryContainer : ctx.T.onSurface }}>
                {report.available && report.score !== null ? report.score : "—"}
              </Text>
              <Text style={{ ...TYPOGRAPHY.titleMd, color: report.available ? ctx.T.onPrimaryContainer : ctx.T.onSurfaceVariant }}>
                {report.available ? "/ 100" : "Unavailable"}
              </Text>
            </View>
          </View>
          <Badge ctx={ctx} tone={badgeTone} label={report.grade} />
        </View>
        {report.available && report.score !== null && (
          <View style={{ marginTop: 12 }}>
            <Bar ctx={ctx} value={report.score} />
          </View>
        )}
        <Text style={[ctx.s.meta, { color: report.available ? ctx.T.onPrimaryContainer : ctx.T.muted, marginTop: 10 }]}>
          {report.available
            ? "Scored across Savings Rate (25 pts), Spending Discipline (20 pts), Debt Management (20 pts), Emergency Fund Readiness (20 pts), and Goal Progress (15 pts), scaled proportionally for available factors."
            : "FinSight will not fabricate a poor or passing health score before you record accounts, income/expenses, budgets, or goals."}
        </Text>
      </Glass>

      <Glass ctx={ctx} tone="low" style={{ marginBottom: 14 }}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
          <Info size={16} color={ctx.T.link} style={{ marginTop: 2 }} />
          <Text style={[ctx.s.meta, { flex: 1 }]}>{report.disclaimer}</Text>
        </View>
      </Glass>

      <Section ctx={ctx} title="Scoring breakdown" right={`${report.configuredFactorCount} of 5 scored`} />
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        {report.factors.map((f, idx) => {
          const pct = f.available && f.score !== null ? Math.round((f.score / f.maxScore) * 100) : 0;
          const statusTone = !f.available
            ? "neutral"
            : f.status === "strong"
              ? "success"
              : f.status === "fair"
                ? "warning"
                : "error";
          return (
            <View key={f.id} style={{ paddingVertical: 10, borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: ctx.T.divider }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <Text style={ctx.s.title}>{f.label}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Badge ctx={ctx} tone={statusTone} label={f.available && f.score !== null ? `${f.score}/${f.maxScore}` : "Not configured"} />
                </View>
              </View>
              <Text style={[ctx.s.meta, { marginTop: 4, marginBottom: f.available ? 8 : 0 }]}>{f.detail}</Text>
              {f.available && <Bar ctx={ctx} value={pct} color={f.status === "needs_attention" ? ctx.T.error : undefined} />}
            </View>
          );
        })}
      </Glass>

      <Section ctx={ctx} title="Actionable next steps" />
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        {report.recommendations.map((rec, i) => (
          <Row
            key={i}
            ctx={ctx}
            icon={fIcon(i)}
            title={`Recommendation ${i + 1}`}
            sub={rec}
          />
        ))}
        <View style={{ marginTop: 10, gap: 8 }}>
          <PrimaryButton ctx={ctx} label="Review Net Worth & Debt" onPress={() => E.setSubpage("Net worth")} />
        </View>
      </Glass>
    </View>
  );
}

function fIcon(idx: number) {
  if (idx === 0) return TrendingUp;
  if (idx === 1) return ShieldCheck;
  return CheckCircle2;
}
