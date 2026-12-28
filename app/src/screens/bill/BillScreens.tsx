// ============================================================
// BILL TAB — recurring obligations (strictly separate from Due)
// Support: Add/Edit Bill (with category, currency, reminder_days) ·
// Bill Detail · Mark Paid (with paid_on date & cross-platform prompt) ·
// Skip Occurrence · Bill Occurrences & Payment History
// ============================================================
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { CalendarClock, Check, CreditCard, Pencil, Repeat, Trash2 } from "lucide-react-native";
import { ScreenProps } from "../types";
import {
  AmountField, Badge, Chips, DateField, EmptyState, Field, GhostButton, Glass, Header, PrimaryButton, Row, Section,
} from "../../components/glass/primitives";
import { Bill } from "../../lib/engine";
import { formatAccountLabel } from "../../lib/format";
import { TYPOGRAPHY } from "../../theme/glass";

const FREQUENCIES = ["Weekly", "Monthly", "Quarterly", "Yearly"];
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

function promptBillPayment(E: ScreenProps["E"], bill: Bill, amount: number, paidOn: string, idempotencyKey: string) {
  E.openConfirm(
    "Record bill payment",
    `Record ${bill.currency} ${amount} for ${bill.name} on ${paidOn}. Add this payment to spending and budgets as an expense?`,
    [
      ...(bill.accountId ? [{
        label: "Also add expense",
        tone: "primary" as const,
        onPress: () => E.markBillPaid(bill, amount, true, paidOn, idempotencyKey),
      }] : []),
      {
        label: "Payment only",
        tone: bill.accountId ? ("neutral" as const) : ("primary" as const),
        onPress: () => E.markBillPaid(bill, amount, false, paidOn, idempotencyKey),
      },
      { label: "Cancel", tone: "neutral" as const, onPress: () => {} },
    ],
  );
}

export function billStatus(b: Bill, isoToday: string): { label: string; tone: "primary" | "error" | "warning" | "neutral" } {
  if (b.status.toLowerCase() === "paid") return { label: "Paid", tone: "primary" };
  const d = new Date(b.date).getTime(), t = new Date(isoToday).getTime();
  if (d < t) return { label: "Overdue", tone: "error" };
  if (d === t) return { label: "Due today", tone: "warning" };
  if (d <= t + 3 * 86400000) return { label: "Due soon", tone: "warning" };
  return { label: "Upcoming", tone: "neutral" };
}

export function BillTab({ E, ctx }: ScreenProps) {
  const sorted = [...E.bills].sort((a, b) => a.date.localeCompare(b.date));
  const isoToday = ctx.iso();
  const nextWeekIso = ctx.iso(7);
  const dueSoonBills = sorted.filter((b) => b.status.toLowerCase() !== "paid" && b.date <= nextWeekIso);
  const priceChangedBills = sorted.filter((b) => b.previousAmount !== undefined && Math.abs(b.amount - b.previousAmount) > 0.01);
  return (
    <>
      <Header ctx={ctx} title="Bills, handled" sub="Scheduled recurring bills, rent, utilities & subscriptions" />
      <View style={ctx.s.bentoRow}>
        <View style={ctx.s.bentoCol}>
          <LinearGradient colors={ctx.T.billGrad} style={ctx.s.billHero}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>{`Due this week · ${E.currency}`}</Text>
              <Text adjustsFontSizeToFit numberOfLines={1} style={ctx.s.big}>{E.privacyHideBalances ? "••••••" : ctx.money(E.dueThisWeek)}</Text>
              <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>
                {E.overdueBills.length ? `${E.overdueBills.length} overdue · ` : ""}{sorted.filter((b) => b.status.toLowerCase() !== "paid").length} scheduled obligations
              </Text>
              {E.dueThisWeekByCurrency.filter((item) => item.currency !== E.currency).map((item) => (
                <Text key={item.currency} style={[ctx.s.meta, { color: ctx.T.heroMuted, marginTop: 3 }]}>{item.currency}: {ctx.money(item.amount, item.currency)} · {item.count} due</Text>
              ))}
            </View>
            <CreditCard size={28} color={ctx.T.heroText} />
          </LinearGradient>

          <Section ctx={ctx} title="Payment calendar (7 days)" right={`${dueSoonBills.length} upcoming`} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {dueSoonBills.length ? dueSoonBills.map((b) => {
              const st = billStatus(b, isoToday);
              return (
                <Row
                  key={`cal-${b.id}`}
                  ctx={ctx}
                  icon={CalendarClock}
                  title={`${ctx.fmtDate(b.date)} · ${b.name}`}
                  sub={`${st.label} · ${b.category}`}
                  amount={ctx.money(b.amount, b.currency)}
                  color={st.tone === "error" ? ctx.T.error : ctx.T.onSurface}
                  onPress={() => { E.setSelected(b); E.setSubpage("Bill detail"); }}
                />
              );
            }) : <EmptyState ctx={ctx} text="No bills due within the next 7 days." />}
            {priceChangedBills.length > 0 && (
              <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: ctx.T.divider }}>
                <Text style={[ctx.s.meta, { color: ctx.T.warning }]}>
                  Price change detected on {priceChangedBills.map((b) => b.name).join(", ")}
                </Text>
              </View>
            )}
          </Glass>
        </View>
        <View style={ctx.s.bentoCol}>
          <Section ctx={ctx} title="Upcoming payments" right="Add bill" onPress={() => E.setSubpage("Add bill")} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {sorted.length ? sorted.map((b) => {
              const st = billStatus(b, ctx.iso());
              const remaining = E.remainingBillAmount(b);
              const priceDelta = b.previousAmount !== undefined ? b.amount - b.previousAmount : 0;
              return (
                <View key={b.id} style={ctx.s.row}>
                  <View style={ctx.s.rowIcon}><CreditCard size={16} color={ctx.T.onPrimaryContainer} /></View>
                  <Pressable style={{ flex: 1, minWidth: 0 }} onPress={() => { E.setSelected(b); E.setSubpage("Bill detail"); }}>
                    <Text style={ctx.s.title}>{b.name}</Text>
                    <Text style={ctx.s.meta}>
                      {b.category} · {cap(b.frequency)} · {ctx.fmtDate(b.date)}
                      {Math.abs(priceDelta) > 0.01 ? ` · ${priceDelta > 0 ? "↑ +" : "↓ −"}${ctx.money(Math.abs(priceDelta), b.currency)}` : ""}
                    </Text>
                  </Pressable>
                  <View style={{ alignItems: "flex-end", gap: 6, flexShrink: 0 }}>
                    <Text style={ctx.s.value}>{ctx.money(remaining > 0 ? remaining : b.amount, b.currency)}</Text>
                    {st.label === "Paid" || remaining <= 0 ? (
                      <Badge ctx={ctx} label="Paid" tone="primary" />
                    ) : (
                      <Pressable
                        style={ctx.s.pay}
                        onPress={() => promptBillPayment(E, b, remaining, ctx.iso(), `${b.id}:${b.date}:${remaining}`)}
                      >
                        <Check size={12} color={ctx.T.onPrimary} />
                        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onPrimary }}>Mark paid</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            }) : (
              <View style={{ paddingVertical: 14 }}>
                <EmptyState ctx={ctx} text="Track rent, electricity, subscriptions, and EMIs with payment reminders and cycle history." />
                <PrimaryButton ctx={ctx} label="Add recurring bill" onPress={() => E.setSubpage("Add bill")} />
              </View>
            )}
          </Glass>
        </View>
      </View>
    </>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------- Add / Edit Bill ----------------
export function AddBillScreen({ E, ctx }: ScreenProps) {
  const editing: Bill | null = E.subpage === "Edit bill" ? E.selected : null;
  const [name, setName] = useState(editing?.name || "");
  const [amount, setAmount] = useState(editing ? String(editing.amount) : "");
  const [frequency, setFrequency] = useState(editing?.frequency ? cap(editing.frequency) : "Monthly");
  const [date, setDate] = useState(editing?.date || ctx.iso(7));
  const [accountId, setAccountId] = useState(editing?.accountId || E.accounts[0]?.id || "");
  const [category, setCategory] = useState(editing?.category || "Bills & Utilities");
  const [currency, setCurrency] = useState(editing?.currency || E.accounts.find((a) => a.id === (editing?.accountId || E.accounts[0]?.id))?.currency || E.currency);
  const [reminderDays, setReminderDays] = useState(String(editing?.reminderDays ?? 3));

  const linkedAccount = E.accounts.find((a) => a.id === accountId);
  useEffect(() => {
    if (linkedAccount) setCurrency(linkedAccount.currency);
  }, [linkedAccount?.id, linkedAccount?.currency]);

  const billCategories = useMemo(() => {
    const dbCats = E.categories.filter((c) => c.type === "expense").map((c) => c.name);
    return [...new Set([...dbCats, "Bills & Utilities", "Rent", "Insurance", "Entertainment", "Other"])].slice(0, 10);
  }, [E.categories]);

  const currencyOptions = [...new Set([...CURRENCIES, E.currency])];
  const accountLabel = (a: (typeof E.accounts)[number]) => formatAccountLabel(a, E.accounts);

  const save = () => {
    const payload = {
      name: name.trim(),
      amount: Number(amount),
      frequency,
      date,
      accountId: accountId || undefined,
      category,
      currency: linkedAccount ? linkedAccount.currency : currency,
      reminderDays: Math.max(0, Number(reminderDays) || 0),
    };
    if (editing) E.editBill(editing.id, payload);
    else E.quickAdd({ kind: "Bill", name: payload.name, amount: payload.amount, extra: frequency, date, accountId: payload.accountId, category, currency: payload.currency, reminderDays: payload.reminderDays });
  };

  return (
    <>
      <Header ctx={ctx} title={editing ? "Edit bill" : "Add bill"} sub="A recurring payment with schedule and reminder." />
      <Glass ctx={ctx}>
        <Field ctx={ctx} label="Bill name" value={name} onChangeText={setName} placeholder="e.g. Apartment Rent, Fiber Internet" />
        <AmountField ctx={ctx} symbol={linkedAccount ? linkedAccount.currency : currency} value={amount} onChangeText={setAmount} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Category</Text>
        <Chips ctx={ctx} options={billCategories} value={category} onChange={setCategory} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Frequency</Text>
        <Chips ctx={ctx} options={FREQUENCIES} value={frequency} onChange={setFrequency} />
        <DateField ctx={ctx} label="Next due date" value={date} onChangeText={setDate} />
        <Field ctx={ctx} label="Reminder days before due" value={reminderDays} onChangeText={setReminderDays} keyboardType="number-pad" placeholder="3" />
        {!!E.accounts.length && (
          <>
            <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Payment account (optional)</Text>
            <Chips
              ctx={ctx}
              options={["No linked account", ...E.accounts.map(accountLabel)]}
              value={linkedAccount ? accountLabel(linkedAccount) : "No linked account"}
              onChange={(lbl) => setAccountId(lbl === "No linked account" ? "" : E.accounts.find((a) => accountLabel(a) === lbl)?.id || "")}
            />
          </>
        )}
        {!linkedAccount && (
          <>
            <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Currency</Text>
            <Chips ctx={ctx} options={currencyOptions} value={currency} onChange={setCurrency} />
          </>
        )}
        <PrimaryButton ctx={ctx} label={editing ? "Save changes" : "Create bill"} disabled={!name.trim() || !(Number(amount) > 0)} onPress={save} />
        {editing && <GhostButton ctx={ctx} label="Cancel" onPress={() => E.setSubpage("Bill detail")} />}
      </Glass>
    </>
  );
}

// ---------------- Bill Detail + Mark Paid + Occurrences + History ----------------
export function BillDetailScreen({ E, ctx }: ScreenProps) {
  const b = E.bills.find((item) => item.id === E.selected?.id) || (E.selected as Bill | null);
  const remaining = b ? E.remainingBillAmount(b) : 0;
  const [paymentAmount, setPaymentAmount] = useState(b ? String(remaining || b.amount) : "");
  const [paidOn, setPaidOn] = useState(ctx.iso());
  const [attemptKey] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  useEffect(() => {
    if (!b) return;
    setPaymentAmount(String(E.remainingBillAmount(b) || b.amount));
  }, [b?.id, b?.date]);

  if (!b) return null;
  const st = billStatus(b, ctx.iso());
  const history = E.billPayments[b.id] || [];
  const occurrences = E.billOccurrences.filter((o) => o.bill_id === b.id).sort((a, b2) => b2.due_date.localeCompare(a.due_date));
  const acc = E.accounts.find((a) => a.id === b.accountId);

  return (
    <>
      <Header ctx={ctx} title={b.name} sub={`${cap(b.frequency)} · ${b.category}`} />
      <Glass ctx={ctx} style={{ backgroundColor: ctx.T.primary, borderColor: ctx.T.primary }} contentStyle={{ backgroundColor: "transparent" }}>
        <View style={ctx.s.herotop}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>{cap(b.frequency)} · {b.category}</Text>
          <Badge ctx={ctx} label={st.label} tone={st.tone} />
        </View>
        <Text style={[ctx.s.big, { color: ctx.T.heroText }]}>{ctx.money(remaining > 0 ? remaining : b.amount, b.currency)}</Text>
        <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>
          {remaining < b.amount && remaining > 0 ? `Partial paid · full cycle ${ctx.money(b.amount, b.currency)}` : `Due ${ctx.fmtDate(b.date)}`}
        </Text>
      </Glass>

      <Glass ctx={ctx} style={{ marginTop: 14 }}>
        <Row ctx={ctx} title="Next payment" sub="Scheduled date" amount={ctx.fmtDate(b.date)} icon={CalendarClock} />
        <Row ctx={ctx} title="Frequency" sub="Repeat pattern" amount={cap(b.frequency)} icon={Repeat} />
        <Row ctx={ctx} title="Pays from" sub={`Reminder ${b.reminderDays ?? 3}d before due`} amount={acc ? acc.name : "Unlinked"} icon={CreditCard} />

        {st.label !== "Paid" && remaining > 0 && (
          <View style={{ marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: ctx.T.divider }}>
            <Text style={[ctx.s.title, { marginBottom: 8 }]}>Record payment (full or partial)</Text>
            <AmountField ctx={ctx} symbol={b.currency} value={paymentAmount} onChangeText={setPaymentAmount} />
            <DateField ctx={ctx} label="Payment date" value={paidOn} onChangeText={setPaidOn} />
            <PrimaryButton
              ctx={ctx}
              label="Record payment"
              disabled={!(Number(paymentAmount) > 0) || Number(paymentAmount) > remaining}
              onPress={() => promptBillPayment(E, b, Number(paymentAmount), paidOn, `${b.id}:${b.date}:${attemptKey}`)}
            />
          </View>
        )}

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          <Pressable style={[ctx.s.ghostBtn, { flex: 1, marginTop: 0 }]} onPress={() => E.setSubpage("Edit bill")}>
            <Pencil size={14} color={ctx.T.onSurface} /><Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>Edit bill</Text>
          </Pressable>
          {st.label !== "Paid" && remaining === b.amount && (
            <Pressable
              accessibilityRole="button"
              style={[ctx.s.ghostBtn, { flex: 1, marginTop: 0 }]}
              onPress={() => E.openConfirm(
                "Skip this bill occurrence?",
                `Mark ${ctx.fmtDate(b.date)} as skipped and advance to the next cycle? No balance or spending changes.`,
                [
                  { label: "Skip occurrence", tone: "primary", onPress: () => E.skipBillOccurrence(b) },
                  { label: "Cancel", tone: "neutral", onPress: () => {} },
                ],
              )}
            >
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.link }}>Skip cycle</Text>
            </Pressable>
          )}
        </View>

        <Pressable
          style={[ctx.s.deleteButton, { flexDirection: "row", gap: 6 }]}
          onPress={() => E.openConfirm("Delete bill?", `Delete recurring bill "${b.name}"?`, [
            { label: "Delete bill", tone: "danger", onPress: () => E.deleteBill(b.id) },
            { label: "Cancel", tone: "neutral", onPress: () => {} },
          ])}
        >
          <Trash2 size={14} color={ctx.T.onErrorContainer} /><Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onErrorContainer }}>Delete bill</Text>
        </Pressable>
      </Glass>

      {!!occurrences.length && (
        <>
          <Section ctx={ctx} title="Billing cycles" right={`${occurrences.length}`} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {occurrences.slice(0, 6).map((occ) => (
              <Row
                key={occ.id}
                ctx={ctx}
                title={ctx.fmtDate(occ.due_date)}
                sub={cap(occ.status)}
                amount={ctx.money(occ.amount, occ.currency || b.currency)}
                right={<Badge ctx={ctx} label={cap(occ.status)} tone={occ.status === "paid" ? "primary" : occ.status === "skipped" ? "neutral" : "warning"} />}
              />
            ))}
          </Glass>
        </>
      )}

      <Section ctx={ctx} title="Payment history" right={`${history.length} payments`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {history.length ? history.map((p) => (
          <Row key={p.id} ctx={ctx} title={b.name} sub={`Paid on ${ctx.fmtDate(p.date)}${p.transactionId ? " · expense logged" : " · payment only"}`} amount={"−" + ctx.money(p.amount, b.currency)} color={ctx.T.link} icon={Check} />
        )) : <EmptyState ctx={ctx} text="No payments recorded for this bill yet." />}
      </Glass>
    </>
  );
}
