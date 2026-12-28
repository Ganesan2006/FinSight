import React, { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { Camera, Landmark, ShieldAlert, TrendingUp, Wallet } from "lucide-react-native";
import { Badge, Ctx, EmptyState, Glass, Header, PrimaryButton, Row, Section } from "../../components/glass/primitives";
import { AllocationBarChart, NetWorthLineChart } from "../../components/charts/FinanceCharts";
import type { ScreenProps } from "../types";
import { computeNetWorth } from "../../lib/financeEngine";
import { TYPOGRAPHY } from "../../theme/glass";

export function NetWorthScreen({ ctx, E }: ScreenProps) {
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  const maskMoney = (n: number, c?: string) => (E.privacyHideBalances ? "••••••" : ctx.money(n, c));

  const nw = useMemo(
    () => computeNetWorth(E.accounts, E.assets, E.dues, E.tx, E.currency, E.rateFor, E.netWorthSnapshots),
    [E.accounts, E.assets, E.dues, E.tx, E.currency, E.exchangeRates, E.netWorthSnapshots],
  );

  const assetItems = useMemo(
    () =>
      nw.assetBreakdown.map((item, idx) => ({
        key: `asset-${idx}-${item.label}`,
        label: item.label,
        amount: item.amount,
        sharePct: item.sharePct,
      })),
    [nw.assetBreakdown],
  );

  const saveSnapshot = async () => {
    setSavingSnapshot(true);
    try {
      await E.saveNetWorthSnapshot({
        snapshot_date: ctx.iso(0),
        currency: nw.currency,
        total_assets: nw.totalAssets,
        total_liabilities: nw.totalLiabilities,
        net_worth: nw.netWorth,
        breakdown: {
          availableCashAndBank: nw.availableCashAndBank,
          investmentAssets: nw.investmentAssets,
          receivables: nw.receivables,
          creditCardOutstanding: nw.creditCardOutstanding,
          borrowedPayables: nw.borrowedPayables,
        },
      });
    } finally {
      setSavingSnapshot(false);
    }
  };

  return (
    <View>
      <Header ctx={ctx} title="Net worth" sub="Total Assets minus Total Liabilities across all linked holdings and accounts" />

      <Glass ctx={ctx} tone="primaryContainer" style={{ marginBottom: 14 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onPrimaryContainer }}>TOTAL NET WORTH ({nw.currency})</Text>
            <Text style={{ ...TYPOGRAPHY.displayLgMobile, color: ctx.T.onPrimaryContainer, marginTop: 4 }}>
              {maskMoney(nw.netWorth, nw.currency)}
            </Text>
          </View>
          <Badge
            ctx={ctx}
            tone={nw.dataCoverage.accountsCount === 0 && nw.dataCoverage.investmentsCount === 0 && nw.dataCoverage.openDuesCount === 0 ? "neutral" : nw.netWorth >= 0 ? "success" : "error"}
            label={nw.dataCoverage.accountsCount === 0 && nw.dataCoverage.investmentsCount === 0 && nw.dataCoverage.openDuesCount === 0 ? "No records" : nw.netWorth >= 0 ? "Positive Equity" : "Net Debt"}
          />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 14 }}>
          <View style={{ minWidth: 110 }}>
            <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer }]}>Total Assets</Text>
            <Text style={{ ...TYPOGRAPHY.titleMd, color: ctx.T.onPrimaryContainer }}>{maskMoney(nw.totalAssets, nw.currency)}</Text>
          </View>
          <View style={{ minWidth: 110 }}>
            <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer }]}>Total Liabilities</Text>
            <Text style={{ ...TYPOGRAPHY.titleMd, color: ctx.T.onErrorContainer }}>{maskMoney(nw.totalLiabilities, nw.currency)}</Text>
          </View>
          <View style={{ minWidth: 110 }}>
            <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer }]}>Available Cash & Bank</Text>
            <Text style={{ ...TYPOGRAPHY.titleMd, color: ctx.T.onPrimaryContainer }}>{maskMoney(nw.availableCashAndBank, nw.currency)}</Text>
          </View>
        </View>
        <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer, marginTop: 10 }]}>
          As of {ctx.fmtDate(nw.dataCoverage.asOfDate)} · Covers {nw.dataCoverage.bankCount} bank, {nw.dataCoverage.cashCount} cash, {nw.dataCoverage.creditCount} credit card account(s), {nw.dataCoverage.investmentsCount} holding(s), and {nw.dataCoverage.openDuesCount} open lending item(s).
        </Text>
        <Text style={[ctx.s.meta, { color: ctx.T.onPrimaryContainer, marginTop: 4 }]}>
          Available cash is tracked separately from net worth (Total Assets minus Total Liabilities).
        </Text>
      </Glass>

      <Section ctx={ctx} title="Net worth trend" right={`${nw.history.length} point(s)`} />
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        <NetWorthLineChart
          ctx={ctx}
          points={nw.history.map((h) => ({
            date: h.date,
            netWorth: h.netWorth,
            assets: h.assets,
            liabilities: h.liabilities,
          }))}
        />
        <View style={{ marginTop: 12 }}>
          <PrimaryButton ctx={ctx} label="Save today's net worth snapshot" loading={savingSnapshot} onPress={() => void saveSnapshot()} />
        </View>
      </Glass>

      <Section ctx={ctx} title="Asset allocation" right={maskMoney(nw.totalAssets, nw.currency)} />
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        {assetItems.length ? (
          <AllocationBarChart ctx={ctx} items={assetItems} />
        ) : (
          <EmptyState ctx={ctx} text="Add bank accounts, cash, investments, or receivables to view asset allocation." />
        )}
      </Glass>

      <Section ctx={ctx} title="Assets breakdown" />
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        <Row
          ctx={ctx}
          icon={Landmark}
          title="Bank & Liquid Cash"
          sub="Savings, checking, wallet, and cash balances"
          amount={maskMoney(nw.availableCashAndBank, nw.currency)}
          color={ctx.T.link}
          onPress={() => E.setSubpage("Accounts")}
        />
        <Row
          ctx={ctx}
          icon={TrendingUp}
          title="Investments & Holdings"
          sub={`${E.assets.length} asset(s) tracked at latest recorded valuation`}
          amount={maskMoney(nw.investmentAssets, nw.currency)}
          color={ctx.T.link}
          onPress={() => { E.setTab("Invest"); E.setSubpage(""); }}
        />
        <Row
          ctx={ctx}
          icon={Wallet}
          title="Receivables (Owed to You)"
          sub="Open lending balances awaiting repayment"
          amount={maskMoney(nw.receivables, nw.currency)}
          color={ctx.T.link}
          onPress={() => { E.setTab("Due"); E.setSubpage(""); }}
        />
      </Glass>

      <Section ctx={ctx} title="Liabilities breakdown" right={maskMoney(nw.totalLiabilities, nw.currency)} />
      <Glass ctx={ctx} style={{ marginBottom: 14 }}>
        {nw.totalLiabilities <= 0 ? (
          <EmptyState ctx={ctx} text="No credit card dues or borrowed liabilities recorded." />
        ) : (
          <>
            <Row
              ctx={ctx}
              icon={ShieldAlert}
              title="Credit Card Outstanding"
              sub="Unpaid credit-card account balances"
              amount={maskMoney(nw.creditCardOutstanding, nw.currency)}
              color={nw.creditCardOutstanding > 0 ? ctx.T.error : ctx.T.link}
              onPress={() => { E.setTab("Activity"); E.setActivityView("accounts"); }}
            />
            {nw.accountOverdrafts > 0 && (
              <Row
                ctx={ctx}
                icon={ShieldAlert}
                title="Bank & Cash Overdrafts"
                sub="Negative non-credit account balances (distinct from credit cards)"
                amount={maskMoney(nw.accountOverdrafts, nw.currency)}
                color={ctx.T.error}
                onPress={() => { E.setTab("Activity"); E.setActivityView("accounts"); }}
              />
            )}
            <Row
              ctx={ctx}
              icon={Camera}
              title="Personal Lending Payable"
              sub="Remaining unpaid IOUs you owe"
              amount={maskMoney(nw.borrowedPayables, nw.currency)}
              color={nw.borrowedPayables > 0 ? ctx.T.error : ctx.T.link}
              onPress={() => { E.setTab("Activity"); E.setActivityView("lending"); }}
            />
          </>
        )}
      </Glass>
    </View>
  );
}
