// ============================================================
// INVEST TAB — Assets & portfolio
// Support: Add Investment · Edit Investment · Investment Detail ·
// Investment Transactions (SIP/Buy/Sell/Dividend with date & note) ·
// Multi-currency Portfolio Breakdown
// ============================================================
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Coins, Landmark, Pencil, PlusCircle, Trash2, TrendingUp } from "lucide-react-native";
import { ScreenProps } from "../types";
import {
  AmountField, Badge, Bar, Chips, DateField, EmptyState, Field, GhostButton, Glass, Header, PrimaryButton, Row, Section,
} from "../../components/glass/primitives";
import { Asset } from "../../lib/engine";
import { computeInvestmentPerformance } from "../../lib/financeEngine";
import { AllocationBarChart } from "../../components/charts/FinanceCharts";
import { TYPOGRAPHY } from "../../theme/glass";

const ASSET_TYPES = ["Mutual fund", "Stocks", "ETF", "Gold", "FD", "Crypto", "Real estate", "PPF"];
const DB_TYPE_OPTIONS: Array<{ db: string; label: string }> = [
  { db: "mutual_funds", label: "Mutual fund" },
  { db: "stocks", label: "Stocks" },
  { db: "etf", label: "ETF" },
  { db: "gold", label: "Gold" },
  { db: "fd", label: "FD" },
  { db: "crypto", label: "Crypto" },
  { db: "real_estate", label: "Real estate" },
  { db: "other", label: "Other" },
];
const formatAssetType = (raw: string) =>
  DB_TYPE_OPTIONS.find((item) => item.db === raw)?.label || raw.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

export function InvestTab({ E, ctx }: ScreenProps) {
  const perf = useMemo(
    () => computeInvestmentPerformance(E.assets, E.invTx, E.currency, E.rateFor),
    [E.assets, E.invTx, E.currency, E.exchangeRates],
  );
  const gain = E.portfolioValue - E.investedTotal;
  const gainPct = E.investedTotal ? (gain / E.investedTotal) * 100 : 0;
  const hasBrokerFeed = E.connectedSources.some((s) => s.kind === "broker" && s.status === "active");
  const valueByCurrency = Object.values(E.assets.reduce((totals: Record<string, { currency: string; invested: number; value: number }>, asset) => {
    const item = totals[asset.currency] || (totals[asset.currency] = { currency: asset.currency, invested: 0, value: 0 });
    item.invested += asset.invested; item.value += asset.value;
    return totals;
  }, {})).sort((a, b) => a.currency.localeCompare(b.currency));
  const convertedPortfolio = valueByCurrency.every((item) => E.rateFor(item.currency) !== null)
    ? valueByCurrency.reduce((sum, item) => sum + item.value * (E.rateFor(item.currency) || 0), 0) : null;
  const byType = useMemo(() => {
    const m: Record<string, { invested: number; value: number; count: number }> = {};
    E.assets.filter((a) => a.currency === E.currency).forEach((a) => {
      const t = (m[a.type] = m[a.type] || { invested: 0, value: 0, count: 0 });
      t.invested += a.invested; t.value += a.value; t.count += 1;
    });
    return Object.entries(m).sort((x, y) => y[1].value - x[1].value);
  }, [E.assets, E.currency]);

  return (
    <>
      <Header ctx={ctx} title="Your portfolio" sub="Small steps, long horizons." />
      <View style={ctx.s.bentoRow}>
        <View style={ctx.s.bentoCol}>
          <LinearGradient colors={ctx.T.investGrad} style={ctx.s.hero}>
            <View style={ctx.s.herotop}>
              <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>{`Portfolio value · ${E.currency}`}</Text>
              <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.18)" }}>
                <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.heroText }}>
                  {gain >= 0 ? "+" : "−"}{gainPct.toFixed(1)}%
                </Text>
              </View>
            </View>
            <Text adjustsFontSizeToFit numberOfLines={1} style={ctx.s.big}>{E.privacyHideBalances ? "••••••" : ctx.money(E.portfolioValue)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 6 }}>
              <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>
                Unrealized: {E.privacyHideBalances ? "••••" : `${perf.unrealizedPnL >= 0 ? "+" : "−"}${ctx.money(Math.abs(perf.unrealizedPnL))}`}
              </Text>
              <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>
                Realized / Div: {E.privacyHideBalances ? "••••" : `${perf.realizedPnL >= 0 ? "+" : "−"}${ctx.money(Math.abs(perf.realizedPnL))}`}
              </Text>
            </View>
            <View style={[ctx.s.herotop, { paddingTop: 10, marginTop: 8, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.22)" }]}>
              <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Invested {E.privacyHideBalances ? "••••" : ctx.money(E.investedTotal)}</Text>
              <Pressable accessibilityRole="button" onPress={() => E.setSubpage("Portfolio breakdown")}>
                <Text style={[TYPOGRAPHY.labelLg, { color: ctx.T.heroText }]}>Breakdown</Text>
              </Pressable>
            </View>
            <Text style={[ctx.s.meta, { color: ctx.T.heroMuted, marginTop: 6 }]}>
              Valuation source: {hasBrokerFeed ? "Authorized broker snapshot + manual entries" : "Manual valuations · live broker prices not connected"}
            </Text>
            {valueByCurrency.filter((item) => item.currency !== E.currency).map((item) => (
              <Text key={item.currency} style={[ctx.s.meta, { color: ctx.T.heroMuted, marginTop: 4 }]}>{item.currency}: {ctx.money(item.value, item.currency)} value · {ctx.money(item.invested, item.currency)} invested</Text>
            ))}
            {valueByCurrency.length > 1 && convertedPortfolio !== null && (
              <Text style={[ctx.s.meta, { color: ctx.T.heroMuted, marginTop: 4 }]}>All holdings estimate: {ctx.money(convertedPortfolio, E.currency)} at saved rates</Text>
            )}
          </LinearGradient>

          <Section ctx={ctx} title="Asset breakdown" right="Net worth" onPress={() => E.setSubpage("Portfolio breakdown")} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {byType.length > 0 && (
              <View style={{ marginBottom: 12 }}>
                <AllocationBarChart
                  ctx={ctx}
                  items={byType.map(([type, v]) => ({
                    key: type,
                    label: formatAssetType(type),
                    amount: v.value,
                    sharePct: E.portfolioValue > 0 ? (v.value / E.portfolioValue) * 100 : 0,
                  }))}
                />
              </View>
            )}
            {byType.length ? byType.map(([type, v]) => (
              <Pressable key={type} style={ctx.s.row} onPress={() => E.setSubpage("Portfolio breakdown")}>
                <View style={ctx.s.rowIcon}><Coins size={15} color={ctx.T.onPrimaryContainer} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={ctx.s.title}>{formatAssetType(type)}</Text>
                  <Text style={ctx.s.meta}>{v.count} holding{v.count === 1 ? "" : "s"} · cost {ctx.money(v.invested)}</Text>
                </View>
                <View style={{ alignItems: "flex-end", flexShrink: 0 }}>
                  <Text style={ctx.s.value}>{ctx.money(v.value)}</Text>
                  <Text style={{ ...TYPOGRAPHY.labelSm, color: v.value >= v.invested ? ctx.T.link : ctx.T.error }}>
                    {v.invested ? (((v.value - v.invested) / v.invested) * 100).toFixed(1) : "0"}%
                  </Text>
                </View>
              </Pressable>
            )) : <EmptyState ctx={ctx} text={E.assets.length ? `No assets denominated in ${E.currency}.` : "Add your first investment with Quick Add."} />}
          </Glass>
        </View>

        <View style={ctx.s.bentoCol}>
          <Section ctx={ctx} title="Holdings" right="Add" onPress={() => E.setSubpage("Add investment")} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {E.assets.map((a) => {
              const g = a.value - a.invested;
              return (
                <Row
                  key={a.id} ctx={ctx} title={a.name} sub={`${formatAssetType(a.type)} · Manual price · cost ${ctx.money(a.invested, a.currency)}`}
                  amount={E.privacyHideBalances ? "••••" : ctx.money(a.value, a.currency)}
                  color={g >= 0 ? ctx.T.link : ctx.T.error} icon={TrendingUp}
                  right={<Badge ctx={ctx} label={`${g >= 0 ? "+" : ""}${a.invested ? ((g / a.invested) * 100).toFixed(1) : "0"}%`} tone={g >= 0 ? "primary" : "error"} />}
                  onPress={() => { E.setSelected(a); E.setSubpage("Investment detail"); }}
                />
              );
            })}
            {!E.assets.length && (
              <View style={{ paddingVertical: 14 }}>
                <EmptyState ctx={ctx} text="Add mutual funds, stocks, ETFs, gold, FDs, or other holdings to track invested cost vs manual valuation." />
                <PrimaryButton ctx={ctx} label="Add first investment" onPress={() => E.setSubpage("Add investment")} />
              </View>
            )}
          </Glass>
        </View>
      </View>
    </>
  );
}

// ---------------- Add Investment ----------------
export function AddInvestmentScreen({ E, ctx }: ScreenProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState("Mutual fund");
  const [invested, setInvested] = useState("");
  const [value, setValue] = useState("");
  const [date, setDate] = useState(ctx.iso());
  const [currency, setCurrency] = useState(E.currency);
  const currencyOptions = [...new Set([...CURRENCIES, E.currency, ...E.accounts.map((account) => account.currency), ...E.assets.map((asset) => asset.currency)])];
  return (
    <>
      <Header ctx={ctx} title="Add investment" sub="Record an asset you own." />
      <Glass ctx={ctx}>
        <Field ctx={ctx} label="Asset name" value={name} onChangeText={setName} placeholder="e.g. Nifty 50 Index Fund" />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Type</Text>
        <Chips ctx={ctx} options={ASSET_TYPES} value={type} onChange={setType} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Currency</Text>
        <Chips ctx={ctx} options={[...currencyOptions, "Other"]} value={currencyOptions.includes(currency) ? currency : "Other"} onChange={(value) => setCurrency(value === "Other" ? "" : value)} />
        {!currencyOptions.includes(currency) && <Field ctx={ctx} label="Other currency (ISO code)" value={currency} onChangeText={(value) => setCurrency(value.toUpperCase().slice(0, 3))} placeholder="CAD" />}
        <AmountField ctx={ctx} symbol={currency || "ISO"} value={invested} onChangeText={setInvested} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Current value</Text>
        <AmountField ctx={ctx} symbol={currency || "ISO"} value={value} onChangeText={setValue} />
        <DateField ctx={ctx} label="Purchase date" value={date} onChangeText={setDate} />
        <PrimaryButton
          ctx={ctx}
          label="Save investment"
          disabled={!name.trim() || !(Number(invested) > 0) || !/^[A-Z]{3}$/.test(currency)}
          onPress={() => E.quickAdd({ kind: "Investment", name, amount: Number(invested), currentValue: Number(value) || Number(invested), extra: type, date, currency })}
        />
      </Glass>
    </>
  );
}

// ---------------- Investment Detail + Edit + Lot log ----------------
export function InvestmentDetailScreen({ E, ctx }: ScreenProps) {
  const a = E.assets.find((item) => item.id === E.selected?.id) || (E.selected as Asset | null);
  const [logging, setLogging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [logType, setLogType] = useState("SIP");
  const [logAmount, setLogAmount] = useState("");
  const [logDate, setLogDate] = useState(ctx.iso());
  const [logNote, setLogNote] = useState("");
  const [newVal, setNewVal] = useState("");

  const [editName, setEditName] = useState(a?.name || "");
  const [editType, setEditType] = useState(a?.type || "mutual_funds");
  const [editInvested, setEditInvested] = useState(String(a?.invested || ""));
  const [editValue, setEditValue] = useState(String(a?.value || ""));
  const [editCurrency, setEditCurrency] = useState(a?.currency || E.currency);
  const [editDate, setEditDate] = useState(a?.purchaseDate || ctx.iso());

  useEffect(() => {
    if (!a) return;
    setEditName(a.name); setEditType(a.type); setEditInvested(String(a.invested));
    setEditValue(String(a.value)); setEditCurrency(a.currency); setEditDate(a.purchaseDate || ctx.iso());
  }, [a?.id]);

  if (!a) return null;
  const gain = a.value - a.invested;
  const txs = E.invTx[a.id] || [];

  const saveEdit = async () => {
    if (!editName.trim() || !/^[A-Z]{3}$/.test(editCurrency)) return;
    const ok = await E.editAsset(a.id, {
      asset_name: editName.trim(),
      type: editType,
      currency: editCurrency,
      invested_amount: Number(editInvested) || 0,
      current_value: Number(editValue) || 0,
      purchase_date: editDate,
    });
    if (ok) setEditing(false);
  };

  return (
    <>
      <Header ctx={ctx} title={a.name} sub={`${formatAssetType(a.type)} · manual valuation`} />
      <Glass ctx={ctx} style={{ backgroundColor: ctx.T.primary, borderColor: ctx.T.primary }} contentStyle={{ backgroundColor: "transparent" }}>
        <View style={ctx.s.herotop}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Current value</Text>
          <Badge ctx={ctx} label={`${gain >= 0 ? "+" : ""}${a.invested ? ((gain / a.invested) * 100).toFixed(1) : "0"}%`} tone={gain >= 0 ? "primary" : "error"} />
        </View>
        <Text style={[ctx.s.big, { color: ctx.T.heroText }]}>{ctx.money(a.value, a.currency)}</Text>
        <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>
          {gain >= 0 ? "Unrealized gain +" : "Unrealized loss −"}{ctx.money(Math.abs(gain), a.currency)} · Invested {ctx.money(a.invested, a.currency)}
        </Text>
      </Glass>

      {editing ? (
        <Glass ctx={ctx} style={{ marginTop: 14 }}>
          <Text style={[ctx.s.title, { marginBottom: 8 }]}>Edit holding</Text>
          <Field ctx={ctx} label="Asset name" value={editName} onChangeText={setEditName} />
          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Type</Text>
          <Chips ctx={ctx} options={DB_TYPE_OPTIONS.map((item) => item.label)} value={formatAssetType(editType)} onChange={(lbl) => setEditType(DB_TYPE_OPTIONS.find((item) => item.label === lbl)?.db || "other")} />
          {!txs.length && <Field ctx={ctx} label="Currency (ISO)" value={editCurrency} onChangeText={(v) => setEditCurrency(v.toUpperCase().slice(0, 3))} />}
          <Field ctx={ctx} label="Invested amount" value={editInvested} onChangeText={setEditInvested} keyboardType="decimal-pad" />
          <Field ctx={ctx} label="Current value" value={editValue} onChangeText={setEditValue} keyboardType="decimal-pad" />
          <DateField ctx={ctx} label="Purchase date" value={editDate} onChangeText={setEditDate} />
          <PrimaryButton ctx={ctx} label="Save holding changes" onPress={() => { void saveEdit(); }} disabled={!editName.trim()} />
          <GhostButton ctx={ctx} label="Cancel" onPress={() => setEditing(false)} />
        </Glass>
      ) : (
        <Glass ctx={ctx} style={{ marginTop: 14 }}>
          <Row ctx={ctx} title="Invested" sub="Total principal" amount={ctx.money(a.invested, a.currency)} icon={Landmark} />
          <Row ctx={ctx} title="Gain / loss" sub="Value minus invested" amount={(gain >= 0 ? "+" : "−") + ctx.money(Math.abs(gain), a.currency)} color={gain >= 0 ? ctx.T.link : ctx.T.error} />
          <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
            <Pressable style={[ctx.s.save, { flex: 1, marginTop: 0 }]} onPress={() => setLogging((v) => !v)}>
              <PlusCircle size={15} color={ctx.T.onPrimary} /><Text style={ctx.s.saveText}>Log lot</Text>
            </Pressable>
            <Pressable style={[ctx.s.ghostBtn, { marginTop: 0, paddingHorizontal: 14 }]} onPress={() => setEditing(true)}>
              <Pencil size={15} color={ctx.T.onSurface} />
            </Pressable>
            <Pressable
              style={[ctx.s.deleteButton, { marginTop: 0, paddingHorizontal: 14 }]}
              onPress={() => E.openConfirm("Delete investment?", `Remove "${a.name}" and its transaction log?`, [
                { label: "Delete", tone: "danger", onPress: () => E.deleteAsset(a.id) },
                { label: "Cancel", tone: "neutral", onPress: () => {} },
              ])}
            >
              <Trash2 size={15} color={ctx.T.onErrorContainer} />
            </Pressable>
          </View>
          {logging && (
            <View style={{ marginTop: 14 }}>
              <Chips ctx={ctx} options={["SIP", "Buy", "Sell", "Dividend"]} value={logType} onChange={setLogType} />
              <AmountField ctx={ctx} symbol={a.currency} value={logAmount} onChangeText={setLogAmount} />
              <DateField ctx={ctx} label="Transaction date" value={logDate} onChangeText={setLogDate} />
              <Field ctx={ctx} label="Note (optional)" value={logNote} onChangeText={setLogNote} placeholder="e.g. Monthly SIP" />
              <PrimaryButton
                ctx={ctx}
                label={`Record ${logType.toLowerCase()}`}
                disabled={!Number(logAmount)}
                onPress={() => { E.logInvestmentTx(a.id, logType.toLowerCase(), Number(logAmount), logDate, logNote); setLogging(false); setLogAmount(""); setLogNote(""); }}
              />
            </View>
          )}
        </Glass>
      )}

      <Section ctx={ctx} title="Update current value" />
      <Glass ctx={ctx}>
        <AmountField ctx={ctx} symbol={a.currency} value={newVal} onChangeText={setNewVal} />
        <PrimaryButton ctx={ctx} label="Refresh valuation" disabled={!Number(newVal)} onPress={() => { E.updateAsset(a.id, Number(newVal)); setNewVal(""); }} />
      </Glass>

      <Section ctx={ctx} title="Recent lots" right={`${txs.length} entries`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {txs.length ? txs.map((t) => (
          <Row key={t.id} ctx={ctx} title={t.type.toUpperCase()} sub={`${ctx.fmtDate(t.date)}${t.note ? ` · ${t.note}` : ""}`} amount={(t.type === "sell" ? "−" : "+") + ctx.money(t.amount, t.currency || a.currency)} color={t.type === "sell" ? ctx.T.error : ctx.T.link} icon={TrendingUp} />
        )) : <EmptyState ctx={ctx} text="No SIPs or buys logged for this asset yet." />}
      </Glass>
    </>
  );
}

// ---------------- Portfolio Breakdown (multi-currency accurate) ----------------
export function PortfolioBreakdownScreen({ E, ctx }: ScreenProps) {
  const convertedAssets = E.assets.map((a) => ({ asset: a, baseVal: E.convertToBase(a.value, a.currency), baseInv: E.convertToBase(a.invested, a.currency) }));
  const allAssetsConverted = convertedAssets.every((x) => x.baseVal !== null);
  const totalPortfolioBase = allAssetsConverted
    ? convertedAssets.reduce((s, x) => s + (x.baseVal || 0), 0)
    : E.portfolioValue;
  const totalInvestedBase = allAssetsConverted
    ? convertedAssets.reduce((s, x) => s + (x.baseInv || 0), 0)
    : E.investedTotal;
  const gain = totalPortfolioBase - totalInvestedBase;

  const totalLiquidBase = E.convertedBalanceTotal ?? E.balance;
  const comparableDues = E.dues.every((d) => E.rateFor(d.currency) !== null);
  const receivableBase = comparableDues
    ? E.dues.filter((d) => d.direction === "owed_to_me").reduce((s, d) => s + (E.convertToBase(Math.max(0, d.amount - d.paid), d.currency) || 0), 0)
    : E.owed;
  const payableBase = comparableDues
    ? E.dues.filter((d) => d.direction === "i_owe").reduce((s, d) => s + (E.convertToBase(Math.max(0, d.amount - d.paid), d.currency) || 0), 0)
    : E.owe;
  const netWorth = totalLiquidBase + totalPortfolioBase + receivableBase - payableBase;

  return (
    <>
      <Header ctx={ctx} title="Portfolio breakdown" sub="Allocation and net worth across your workspace." />
      <Glass ctx={ctx} style={ctx.s.note}>
        <View style={ctx.s.herotop}>
          <Text style={ctx.s.meta}>Net worth ({allAssetsConverted && E.convertedBalanceTotal !== null ? `all converted to ${E.currency}` : `${E.currency} only`})</Text>
          <Text style={{ ...TYPOGRAPHY.titleMd, color: ctx.T.link }}>{ctx.money(netWorth)}</Text>
        </View>
        <Text style={[ctx.s.meta, { marginTop: 8 }]}>
          Liquid {ctx.money(totalLiquidBase)} + Invested {ctx.money(totalPortfolioBase)} + Receivable {ctx.money(receivableBase)} − Payable {ctx.money(payableBase)}
        </Text>
      </Glass>
      <Section ctx={ctx} title="Allocation" />
      <Glass ctx={ctx} style={ctx.s.card}>
        {convertedAssets.map(({ asset: a, baseVal }, i) => {
          const shareVal = allAssetsConverted ? (baseVal || 0) : (a.currency === E.currency ? a.value : 0);
          const pct = totalPortfolioBase > 0 ? Math.round((shareVal / totalPortfolioBase) * 100) : 0;
          return (
            <View key={a.id} style={ctx.s.cat}>
              <View style={ctx.s.herotop}>
                <Text style={ctx.s.title}>{a.name}</Text>
                <Text style={ctx.s.value}>{a.currency === E.currency || allAssetsConverted ? `${pct}%` : a.currency}</Text>
              </View>
              <Bar ctx={ctx} value={pct} color={i % 2 === 0 ? ctx.T.primary : ctx.T.onSurface} />
              <Text style={[ctx.s.meta, { marginTop: 5 }]}>
                {formatAssetType(a.type)} · {ctx.money(a.value, a.currency)} · {a.value >= a.invested ? "+" : "−"}{ctx.money(Math.abs(a.value - a.invested), a.currency)}
              </Text>
            </View>
          );
        })}
        {!E.assets.length && <EmptyState ctx={ctx} text="Add investments to see allocation." />}
      </Glass>
      <Text style={ctx.s.help}>Overall return: {gain >= 0 ? "+" : "−"}{ctx.money(Math.abs(gain))} across {E.assets.length} assets.</Text>
    </>
  );
}
