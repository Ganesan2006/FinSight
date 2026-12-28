// ============================================================
// DUE TAB — Money owed (strictly separate from recurring Bills)
// Support: Open/Settled Filter · Add Due (with note) · Edit Due ·
// Record Payment (with date/note) · Edit/Delete Payment History
// ============================================================
import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ArrowLeftRight, CalendarClock, CheckCircle2, HandCoins, Pencil, Trash2, Users } from "lucide-react-native";
import { ScreenProps } from "../types";
import {
  AmountField, Badge, Bar, Chips, DateField, EmptyState, Field, GhostButton, Glass, Header, PrimaryButton, Row, Section,
} from "../../components/glass/primitives";
import { Due, DuePayment } from "../../lib/engine";
import { RADII, TYPOGRAPHY } from "../../theme/glass";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

export function DueTab({ E, ctx }: ScreenProps) {
  const [viewMode, setViewMode] = useState<"open" | "settled">("open");
  const openOwe = E.dues.filter((d) => d.direction === "i_owe" && d.amount > d.paid);
  const openOwed = E.dues.filter((d) => d.direction === "owed_to_me" && d.amount > d.paid);
  const settledDues = E.dues.filter((d) => d.amount <= d.paid);

  const groupByCurrency = (items: Due[]) => Object.values(items.reduce((totals: Record<string, { currency: string; amount: number }>, due) => {
    const current = totals[due.currency] || (totals[due.currency] = { currency: due.currency, amount: 0 });
    current.amount += Math.max(0, due.amount - due.paid);
    return totals;
  }, {})).sort((a, b) => a.currency.localeCompare(b.currency));
  const oweByCurrency = groupByCurrency(openOwe);
  const owedByCurrency = groupByCurrency(openOwed);

  return (
    <>
      <Header ctx={ctx} title="Personal lending" sub="Money lent or borrowed between people" />
      <View style={ctx.s.stats}>
        <Glass ctx={ctx} style={[ctx.s.dues, { backgroundColor: ctx.T.primary, borderColor: ctx.T.primary }]} contentStyle={{ backgroundColor: "transparent" }}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Others owe you</Text>
          <Text style={[ctx.s.statBig, { color: ctx.T.heroText }]}>{ctx.money(E.owed, E.currency)}</Text>
          <Text style={[ctx.s.meta, { marginTop: 6, color: ctx.T.heroMuted }]}>{openOwed.length} open record{openOwed.length === 1 ? "" : "s"}</Text>
          {owedByCurrency.filter((item) => item.currency !== E.currency).map((item) => (
            <Text key={item.currency} style={[ctx.s.meta, { marginTop: 3, color: ctx.T.heroText }]}>{item.currency}: {ctx.money(item.amount, item.currency)}</Text>
          ))}
        </Glass>
        <Glass ctx={ctx} style={ctx.s.dues}>
          <Text style={ctx.s.meta}>You owe</Text>
          <Text style={[ctx.s.statBig, { color: ctx.T.onSurface }]}>{ctx.money(E.owe, E.currency)}</Text>
          <Text style={[ctx.s.meta, { marginTop: 6 }]}>{openOwe.length} open record{openOwe.length === 1 ? "" : "s"}</Text>
          {oweByCurrency.filter((item) => item.currency !== E.currency).map((item) => (
            <Text key={item.currency} style={[ctx.s.meta, { marginTop: 3 }]}>{item.currency}: {ctx.money(item.amount, item.currency)}</Text>
          ))}
        </Glass>
      </View>

      {/* Open / Settled Pill Toggle */}
      <View style={{ flexDirection: "row", gap: 6, padding: 4, borderRadius: RADII.full, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant, marginTop: 14 }}>
        {([["open", `Open (${openOwe.length + openOwed.length})`], ["settled", `Settled (${settledDues.length})`]] as const).map(([key, label]) => {
          const active = viewMode === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              onPress={() => setViewMode(key)}
              style={{ flex: 1, paddingVertical: 8, borderRadius: RADII.full, backgroundColor: active ? ctx.T.primary : "transparent", alignItems: "center" }}
            >
              <Text style={{ ...TYPOGRAPHY.labelSm, color: active ? ctx.T.onPrimary : ctx.T.onSurfaceVariant }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {viewMode === "open" ? (
        <View style={ctx.s.bentoRow}>
          <View style={ctx.s.bentoCol}>
            <Section ctx={ctx} title="Owed to me" right="Add due" onPress={() => E.setSubpage("Add due")} />
            <Glass ctx={ctx} style={ctx.s.card}>
              {openOwed.length ? openOwed.map((d) => <DueRow key={d.id} ctx={ctx} E={E} d={d} />) : (
                <View style={{ paddingVertical: 10 }}>
                  <EmptyState ctx={ctx} text="No one currently owes you money. Track informal loans so repayments aren't forgotten." />
                  <PrimaryButton ctx={ctx} label="Add lending entry" onPress={() => E.setSubpage("Add due")} />
                </View>
              )}
            </Glass>
          </View>
          <View style={ctx.s.bentoCol}>
            <Section ctx={ctx} title="I owe" right="Add due" onPress={() => E.setSubpage("Add due")} />
            <Glass ctx={ctx} style={ctx.s.card}>
              {openOwe.length ? openOwe.map((d) => <DueRow key={d.id} ctx={ctx} E={E} d={d} />) : (
                <View style={{ paddingVertical: 10 }}>
                  <EmptyState ctx={ctx} text="No open borrowed obligations recorded." />
                </View>
              )}
            </Glass>
          </View>
        </View>
      ) : (
        <>
          <Section ctx={ctx} title="Settled history" right={`${settledDues.length}`} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {settledDues.length ? settledDues.map((d) => (
              <DueRow key={d.id} ctx={ctx} E={E} d={d} />
            )) : <EmptyState ctx={ctx} text="Settled dues will appear here." />}
          </Glass>
        </>
      )}

    </>
  );
}

function DueRow({ ctx, E, d }: { ctx: ScreenProps["ctx"]; E: ScreenProps["E"]; d: Due }) {
  const remaining = Math.max(0, d.amount - d.paid);
  const overdue = remaining > 0 && Boolean(d.date) && d.date < ctx.iso();
  return (
    <Row
      ctx={ctx}
      title={d.person}
      sub={`Original ${ctx.money(d.amount, d.currency)} · Repaid ${ctx.money(d.paid, d.currency)}${d.date ? ` · Due ${ctx.fmtDate(d.date)}` : ""}`}
      amount={remaining > 0 ? `${ctx.money(remaining, d.currency)} left` : "Settled"}
      color={remaining === 0 ? ctx.T.link : d.direction === "i_owe" ? ctx.T.onSurface : ctx.T.link}
      icon={HandCoins}
      right={overdue ? <Badge ctx={ctx} label="Overdue" tone="error" /> : undefined}
      onPress={() => { E.setSelected(d); E.setSubpage("Due detail"); }}
    />
  );
}

// ---------------- Add Due ----------------
export function AddDueScreen({ E, ctx }: ScreenProps) {
  const [direction, setDirection] = useState("I owe");
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(ctx.iso(30));
  const [note, setNote] = useState("");
  const [currency, setCurrency] = useState(E.currency);
  const currencyOptions = [...new Set([...CURRENCIES, E.currency, ...E.accounts.map((account) => account.currency), ...E.dues.map((due) => due.currency)])];
  return (
    <>
      <Header ctx={ctx} title="Add due" sub="Track a promise between two people." />
      <Glass ctx={ctx}>
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Direction</Text>
        <Chips ctx={ctx} options={["I owe", "Owed to me"]} value={direction} onChange={setDirection} />
        <Field ctx={ctx} label="Person / entity" value={person} onChangeText={setPerson} placeholder="e.g. Rohan, Client invoice" />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Currency</Text>
        <Chips ctx={ctx} options={[...currencyOptions, "Other"]} value={currencyOptions.includes(currency) ? currency : "Other"} onChange={(value) => setCurrency(value === "Other" ? "" : value)} />
        {!currencyOptions.includes(currency) && <Field ctx={ctx} label="Other currency (ISO code)" value={currency} onChangeText={(value) => setCurrency(value.toUpperCase().slice(0, 3))} placeholder="CAD" />}
        <AmountField ctx={ctx} symbol={currency || "ISO"} value={amount} onChangeText={setAmount} />
        <DateField ctx={ctx} label="Due date" value={date} onChangeText={setDate} />
        <Field ctx={ctx} label="Note" value={note} onChangeText={setNote} multiline placeholder="Optional context" />
        <PrimaryButton
          ctx={ctx}
          label="Save due"
          disabled={!person.trim() || !(Number(amount) > 0) || !/^[A-Z]{3}$/.test(currency)}
          onPress={() => E.quickAdd({ kind: "Due", name: person, amount: Number(amount), extra: direction, date, currency, note })}
        />
      </Glass>
      <Text style={ctx.s.help}>Dues never repeat automatically. If it happens every month, add it as a Bill instead.</Text>
    </>
  );
}

// ---------------- Due Detail + Edit Due + Record/Edit/Delete Payment ----------------
export function DueDetailScreen({ E, ctx }: ScreenProps) {
  const liveDue = E.dues.find((item) => item.id === E.selected?.id) || (E.selected as Due | null);
  const [paying, setPaying] = useState(false);
  const [editingDue, setEditingDue] = useState(false);
  const [amount, setAmount] = useState("");
  const [payDate, setPayDate] = useState(ctx.iso());
  const [note, setNote] = useState("");

  const [editPerson, setEditPerson] = useState(liveDue?.person || "");
  const [editAmount, setEditAmount] = useState(String(liveDue?.amount || ""));
  const [editCurrency, setEditCurrency] = useState(liveDue?.currency || E.currency);
  const [editDirection, setEditDirection] = useState<"i_owe" | "owed_to_me">(liveDue?.direction || "i_owe");
  const [editDate, setEditDate] = useState(liveDue?.date || ctx.iso(30));
  const [editNote, setEditNote] = useState(liveDue?.note || "");

  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editPayAmount, setEditPayAmount] = useState("");
  const [editPayDate, setEditPayDate] = useState(ctx.iso());
  const [editPayNote, setEditPayNote] = useState("");

  useEffect(() => {
    if (!liveDue) return;
    setEditPerson(liveDue.person);
    setEditAmount(String(liveDue.amount));
    setEditCurrency(liveDue.currency);
    setEditDirection(liveDue.direction);
    setEditDate(liveDue.date);
    setEditNote(liveDue.note || "");
  }, [liveDue?.id]);

  if (!liveDue) return null;
  const remaining = Math.max(0, liveDue.amount - liveDue.paid);
  const history = E.duePayments[liveDue.id] || [];
  const isOverdue = Boolean(liveDue.date) && liveDue.date < ctx.iso() && remaining > 0;

  const settle = () => {
    const val = Number(amount);
    if (!val || val <= 0) return;
    E.payDue(liveDue.id, Math.min(val, remaining), note || (val >= remaining ? "Full settlement" : "Partial payment"), payDate);
    setPaying(false); setAmount(""); setNote(""); setPayDate(ctx.iso());
  };

  const saveEditDue = async () => {
    if (!editPerson.trim() || !(Number(editAmount) > 0) || !/^[A-Z]{3}$/.test(editCurrency)) return;
    const ok = await E.editDue(liveDue.id, {
      person_name: editPerson.trim(),
      amount: Number(editAmount),
      currency: editCurrency,
      direction: editDirection,
      due_date: editDate,
      note: editNote,
    });
    if (ok) setEditingDue(false);
  };

  const startEditPayment = (p: DuePayment) => {
    setEditingPaymentId(p.id);
    setEditPayAmount(String(p.amount));
    setEditPayDate(p.date || ctx.iso());
    setEditPayNote(p.note || "");
  };

  const saveEditPayment = async () => {
    if (!editingPaymentId || !(Number(editPayAmount) > 0)) return;
    const ok = await E.editDuePayment(editingPaymentId, {
      amount: Number(editPayAmount),
      date: editPayDate,
      note: editPayNote,
    });
    if (ok) setEditingPaymentId(null);
  };

  return (
    <>
      <Header ctx={ctx} title={liveDue.person} sub={liveDue.direction === "i_owe" ? "Money you owe" : "Money owed to you"} />
      <Glass ctx={ctx} style={{ backgroundColor: ctx.T.primary, borderColor: ctx.T.primary }} contentStyle={{ backgroundColor: "transparent" }}>
        <View style={ctx.s.herotop}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>{liveDue.direction === "i_owe" ? "Remaining you owe" : "Remaining to collect"}</Text>
          {isOverdue && <Badge ctx={ctx} label="Overdue" tone="error" />}
        </View>
        <Text style={[ctx.s.big, { color: ctx.T.heroText }]}>{ctx.money(remaining, liveDue.currency)}</Text>
        <View style={[ctx.s.bar, { backgroundColor: "rgba(255,255,255,0.24)" }]}>
          <View style={{ width: `${Math.min(100, liveDue.amount ? (liveDue.paid / liveDue.amount) * 100 : 0)}%` as any, height: "100%", backgroundColor: "#FFFFFF", borderRadius: 999 }} />
        </View>
        <Text style={[ctx.s.meta, { marginTop: 8, color: ctx.T.heroMuted }]}>
          {Math.round(liveDue.amount ? (liveDue.paid / liveDue.amount) * 100 : 0)}% settled · {ctx.money(liveDue.paid, liveDue.currency)} of {ctx.money(liveDue.amount, liveDue.currency)}
        </Text>
      </Glass>

      {editingDue ? (
        <Glass ctx={ctx} style={{ marginTop: 14 }}>
          <Text style={[ctx.s.title, { marginBottom: 8 }]}>Edit due details</Text>
          <Chips ctx={ctx} options={["I owe", "Owed to me"]} value={editDirection === "i_owe" ? "I owe" : "Owed to me"} onChange={(v) => setEditDirection(v === "Owed to me" ? "owed_to_me" : "i_owe")} />
          <Field ctx={ctx} label="Person / entity" value={editPerson} onChangeText={setEditPerson} />
          <AmountField ctx={ctx} symbol={editCurrency} value={editAmount} onChangeText={setEditAmount} />
          {!history.length && (
            <Field ctx={ctx} label="Currency (ISO)" value={editCurrency} onChangeText={(v) => setEditCurrency(v.toUpperCase().slice(0, 3))} />
          )}
          <DateField ctx={ctx} label="Due date" value={editDate} onChangeText={setEditDate} />
          <Field ctx={ctx} label="Note" value={editNote} onChangeText={setEditNote} multiline />
          <PrimaryButton ctx={ctx} label="Save changes" onPress={() => { void saveEditDue(); }} disabled={!editPerson.trim() || !(Number(editAmount) > 0)} />
          <GhostButton ctx={ctx} label="Cancel" onPress={() => setEditingDue(false)} />
        </Glass>
      ) : (
        <Glass ctx={ctx} style={{ marginTop: 14 }}>
          <Row ctx={ctx} title="Total amount" sub="Original agreement" amount={ctx.money(liveDue.amount, liveDue.currency)} icon={ArrowLeftRight} />
          <Row ctx={ctx} title="Paid so far" sub="All recorded payments" amount={ctx.money(liveDue.paid, liveDue.currency)} icon={CheckCircle2} />
          <Row ctx={ctx} title="Due date" sub={isOverdue ? "Past deadline" : "Scheduled"} amount={liveDue.date ? ctx.fmtDate(liveDue.date) : "—"} icon={CalendarClock} />
          {!!liveDue.note && <Row ctx={ctx} title="Note" sub={liveDue.note} amount="" icon={Users} />}
          {!paying ? (
            <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
              {remaining > 0 && (
                <Pressable style={[ctx.s.save, { flex: 1, marginTop: 0 }]} onPress={() => setPaying(true)}>
                  <HandCoins size={15} color={ctx.T.onPrimary} /><Text style={ctx.s.saveText}>Record payment</Text>
                </Pressable>
              )}
              <Pressable style={[ctx.s.ghostBtn, { marginTop: 0, paddingHorizontal: 14 }]} onPress={() => setEditingDue(true)}>
                <Pencil size={15} color={ctx.T.onSurface} />
              </Pressable>
              <Pressable
                style={[ctx.s.deleteButton, { marginTop: 0, paddingHorizontal: 14 }]}
                onPress={() => E.openConfirm("Delete due?", `Remove "${liveDue.person}" and its payment history?`, [
                  { label: "Delete due", tone: "danger", onPress: () => E.deleteDue(liveDue.id) },
                  { label: "Cancel", tone: "neutral", onPress: () => {} },
                ])}
              >
                <Trash2 size={15} color={ctx.T.onErrorContainer} />
              </Pressable>
            </View>
          ) : (
            <View style={{ marginTop: 14 }}>
              <AmountField ctx={ctx} symbol={liveDue.currency} value={amount} onChangeText={setAmount} />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                <Pressable accessibilityRole="button" style={ctx.s.kindTile} onPress={() => setAmount(String(Math.round((remaining / 2) * 100) / 100))}>
                  <Text style={ctx.s.meta}>50% ({ctx.money(remaining / 2, liveDue.currency)})</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={ctx.s.kindTile} onPress={() => setAmount(String(remaining))}>
                  <Text style={ctx.s.meta}>Full ({ctx.money(remaining, liveDue.currency)})</Text>
                </Pressable>
              </View>
              <DateField ctx={ctx} label="Payment date" value={payDate} onChangeText={setPayDate} />
              <Field ctx={ctx} label="Payment note" value={note} onChangeText={setNote} placeholder={`Max ${ctx.money(remaining, liveDue.currency)}`} />
              <PrimaryButton ctx={ctx} label={`Log ${ctx.money(Math.min(Number(amount) || 0, remaining), liveDue.currency)} payment`} onPress={settle} disabled={!Number(amount)} />
              <GhostButton ctx={ctx} label="Cancel" onPress={() => setPaying(false)} />
            </View>
          )}
        </Glass>
      )}

      <Section ctx={ctx} title="Payment history" right={`${history.length} entries`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {history.length ? history.map((p) => (
          <View key={p.id} style={ctx.s.cat}>
            {editingPaymentId === p.id ? (
              <View style={{ gap: 8 }}>
                <AmountField ctx={ctx} symbol={p.currency || liveDue.currency} value={editPayAmount} onChangeText={setEditPayAmount} />
                <DateField ctx={ctx} label="Payment date" value={editPayDate} onChangeText={setEditPayDate} />
                <Field ctx={ctx} label="Note" value={editPayNote} onChangeText={setEditPayNote} />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable style={[ctx.s.save, { flex: 1, marginTop: 0 }]} onPress={() => { void saveEditPayment(); }}><Text style={ctx.s.saveText}>Save</Text></Pressable>
                  <Pressable style={[ctx.s.ghostBtn, { flex: 1, marginTop: 0 }]} onPress={() => setEditingPaymentId(null)}><Text style={{ ...TYPOGRAPHY.labelLg, color: ctx.T.onSurface }}>Cancel</Text></Pressable>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={ctx.s.rowIcon}><CheckCircle2 size={16} color={ctx.T.onPrimaryContainer} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={ctx.s.title}>{p.note || "Payment"}</Text>
                  <Text style={ctx.s.meta}>{ctx.fmtDate(p.date)}</Text>
                </View>
                <Text style={[ctx.s.value, { color: ctx.T.link }]}>{(liveDue.direction === "i_owe" ? "−" : "+") + ctx.money(p.amount, p.currency || liveDue.currency)}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Edit payment" onPress={() => startEditPayment(p)} style={{ padding: 6 }}>
                  <Pencil size={14} color={ctx.T.onSurfaceVariant} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete payment"
                  onPress={() => E.openConfirm("Delete payment?", "Remove this payment and update the remaining due balance?", [
                    { label: "Delete", tone: "danger", onPress: () => E.deleteDuePayment(p.id) },
                    { label: "Cancel", tone: "neutral", onPress: () => {} },
                  ])}
                  style={{ padding: 6 }}
                >
                  <Trash2 size={14} color={ctx.T.error} />
                </Pressable>
              </View>
            )}
          </View>
        )) : <EmptyState ctx={ctx} text="No payments logged against this due yet." />}
      </Glass>
    </>
  );
}
