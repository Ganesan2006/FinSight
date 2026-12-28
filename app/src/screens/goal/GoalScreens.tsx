// ============================================================
// GOAL TAB — Goal planning, conflict detector, priority waterfall & scenario simulator
// ============================================================
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { AlertCircle, CheckCircle2, Pencil, Sparkles, Target, Trash2, TrendingUp } from "lucide-react-native";
import { ScreenProps } from "../types";
import {
  AmountField, Badge, Bar, Chips, DateField, EmptyState, Field, GhostButton, Glass, Header, PrimaryButton, Row, Section,
} from "../../components/glass/primitives";
import { Goal } from "../../lib/engine";
import { analyzeGoals, Priority, ScenarioInput } from "../../lib/goalEngine";
import { TYPOGRAPHY } from "../../theme/glass";

const PRIORITIES: Priority[] = ["Essential", "Important", "Flexible"];
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];
const prioTone = (p: Priority): "primary" | "neutral" | "error" => (p === "Essential" ? "primary" : p === "Flexible" ? "error" : "neutral");

export function GoalTab({ E, ctx }: ScreenProps) {
  const activeGoals = E.goals.filter((g) => !g.isCompleted && g.saved < g.target);
  const completedGoals = E.goals.filter((g) => g.isCompleted || g.saved >= g.target);
  const currencies = [...new Set(activeGoals.map((goal) => goal.currency))].sort();
  return (
    <>
      <Header ctx={ctx} title="Goals with a plan" sub="Your future, one contribution at a time." />
      <Glass ctx={ctx} style={{ backgroundColor: ctx.T.primary, borderColor: ctx.T.primary, marginBottom: 4 }} contentStyle={[ctx.s.available, { backgroundColor: "transparent" }]}>
        <View style={[ctx.s.targetIcon, { backgroundColor: "rgba(255,255,255,0.18)" }]}><Target color={ctx.T.heroText} size={19} /></View>
        <View style={{ flex: 1, minWidth: 112 }}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Monthly savings available</Text>
          <Text style={[ctx.s.availableAmount, { color: ctx.T.heroText }]}>{E.privacyHideBalances ? "••••••" : ctx.money(E.availableSavings)}</Text>
        </View>
        <Pressable style={[ctx.s.planButton, { backgroundColor: ctx.T.onPrimaryContainer }]} onPress={() => { E.setSelected({ conflictCurrency: E.currency }); E.setSubpage("Goal conflict analysis"); }}>
          <Sparkles size={13} color={ctx.T.primaryContainer} /><Text style={[ctx.s.planLabel, { color: ctx.T.primaryContainer }]}>Analyze</Text>
        </Pressable>
      </Glass>

      {currencies.map((currency) => {
        const goals = activeGoals.filter((goal) => goal.currency === currency);
        const conversion = E.rateFor(E.currency, currency);
        const comparable = conversion !== null;
        const available = comparable ? E.availableSavings * (conversion || 0) : 0;
        const analysis = analyzeGoals(goals, available);
        return (
          <View key={currency}>
            {!analysis.onTrack && comparable && (
              <Pressable onPress={() => { E.setSelected({ conflictCurrency: currency }); E.setSubpage("Goal conflict analysis"); }}>
                <Glass ctx={ctx} tone="errorContainer" style={{ marginTop: 12 }}>
                  <View style={ctx.s.herotop}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <AlertCircle size={16} color={ctx.T.onErrorContainer} />
                      <Text style={[ctx.s.title, { color: ctx.T.onErrorContainer }]}>{currency} goal funding gap</Text>
                    </View>
                    <Badge ctx={ctx} label={`${ctx.money(analysis.shortfall, currency)}/mo short`} tone="error" />
                  </View>
                  <Text style={[ctx.s.meta, { marginTop: 6, color: ctx.T.onErrorContainer }]}>
                    {analysis.conflicts.slice(0, 2).map((item) => `${item.a} ↔ ${item.b}`).join(" · ") || "Goals need more monthly savings than currently available."} Tap to open the planner.
                  </Text>
                </Glass>
              </Pressable>
            )}
            <Section ctx={ctx} title={`Active goals · ${currency}`} right="Add goal" onPress={() => E.setSubpage("Add goal")} />
            <Glass ctx={ctx} style={ctx.s.card}>
              {goals.map((goal) => {
                const plan = analysis.plans.find((item) => item.id === goal.id);
                if (!plan) return null;
                return (
                  <View key={goal.id} style={ctx.s.goal}>
                    <View style={ctx.s.herotop}>
                      <Pressable accessibilityRole="button" style={{ flex: 1 }} onPress={() => { E.setSelected(goal); E.setSubpage("Goal detail"); }}>
                        <Text style={ctx.s.title}>{goal.name}</Text>
                        <Text style={ctx.s.meta}>{ctx.money(goal.saved, currency)} of {ctx.money(goal.target, currency)}</Text>
                      </Pressable>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Change priority for ${goal.name}`} onPress={() => { E.cyclePriority(goal.id); }}>
                        <Badge ctx={ctx} label={goal.priority} tone={prioTone(goal.priority)} />
                      </Pressable>
                    </View>
                    <Pressable accessibilityRole="button" onPress={() => { E.setSelected(goal); E.setSubpage("Goal detail"); }} style={{ gap: 6 }}>
                      <Bar ctx={ctx} value={plan.progress} color={plan.funded ? ctx.T.primary : ctx.T.warning} />
                      <View style={ctx.s.herotop}>
                        <Text style={ctx.s.meta}>{Math.round(plan.progress)}% · {plan.months} months left</Text>
                        <Text style={{ ...TYPOGRAPHY.labelSm, color: plan.funded ? ctx.T.link : ctx.T.error }}>
                          {ctx.money(Math.round(plan.allocated), currency)}/mo {plan.funded ? "· On track" : "· Shortfall"}
                        </Text>
                      </View>
                    </Pressable>
                  </View>
                );
              })}
              {!goals.length && <EmptyState ctx={ctx} text={`No ${currency} goals yet.`} />}
              {!comparable && <Text style={[ctx.s.help, { marginTop: 6 }]}>Add a conversion rate from {E.currency} to {currency} to compare these targets with monthly savings.</Text>}
            </Glass>
          </View>
        );
      })}
      {!currencies.length && (
        <Glass ctx={ctx} style={[ctx.s.card, { marginTop: 12 }]}>
          <EmptyState ctx={ctx} text="Set a target amount and deadline (like an Emergency Fund or planned trip) to plan monthly contributions cleanly." />
          <PrimaryButton ctx={ctx} label="Create first goal" onPress={() => E.setSubpage("Add goal")} />
        </Glass>
      )}
      {completedGoals.length > 0 && (
        <>
          <Section ctx={ctx} title="Completed goals history" right={`${completedGoals.length} achieved`} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {completedGoals.map((goal) => (
              <Row
                key={goal.id}
                ctx={ctx}
                icon={CheckCircle2}
                title={goal.name}
                sub={`Target ${ctx.fmtDate(goal.date)} · ${goal.priority}`}
                amount={`${ctx.money(goal.saved, goal.currency)} / ${ctx.money(goal.target, goal.currency)}`}
                color={ctx.T.link}
                onPress={() => { E.setSelected(goal); E.setSubpage("Goal detail"); }}
              />
            ))}
          </Glass>
        </>
      )}
    </>
  );
}

// ---------------- Add Goal ----------------
export function AddGoalScreen({ E, ctx }: ScreenProps) {
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [saved, setSaved] = useState("");
  const [date, setDate] = useState(ctx.iso(365));
  const [priority, setPriority] = useState<Priority>("Important");
  const [currency, setCurrency] = useState(E.currency);
  const currencyOptions = [...new Set([...CURRENCIES, E.currency, ...E.accounts.map((account) => account.currency), ...E.goals.map((goal) => goal.currency)])];
  return (
    <>
      <Header ctx={ctx} title="Add goal" sub="A target amount with a deadline." />
      <Glass ctx={ctx}>
        <Field ctx={ctx} label="Goal name" value={name} onChangeText={setName} placeholder="e.g. Emergency fund" />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Currency</Text>
        <Chips ctx={ctx} options={[...currencyOptions, "Other"]} value={currencyOptions.includes(currency) ? currency : "Other"} onChange={(value) => setCurrency(value === "Other" ? "" : value)} />
        {!currencyOptions.includes(currency) && <Field ctx={ctx} label="Other currency (ISO code)" value={currency} onChangeText={(value) => setCurrency(value.toUpperCase().slice(0, 3))} placeholder="CAD" />}
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Target amount</Text>
        <AmountField ctx={ctx} symbol={currency || "ISO"} value={target} onChangeText={setTarget} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Already saved</Text>
        <AmountField ctx={ctx} symbol={currency || "ISO"} value={saved} onChangeText={setSaved} />
        <DateField ctx={ctx} label="Target date" value={date} onChangeText={setDate} />
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Priority</Text>
        <Chips ctx={ctx} options={PRIORITIES} value={priority} onChange={(v) => setPriority(v as Priority)} />
        <PrimaryButton
          ctx={ctx}
          label="Create goal"
          disabled={!name.trim() || !(Number(target) > 0) || !/^[A-Z]{3}$/.test(currency)}
          onPress={() => E.quickAdd({ kind: "Goal", name, amount: Number(target), savedAmount: Number(saved) || 0, extra: "", priority, date, currency })}
        />
      </Glass>
    </>
  );
}

// ---------------- Goal Detail + Edit + Contributions + History ----------------
export function GoalDetailScreen({ E, ctx }: ScreenProps) {
  const g = E.goals.find((item) => item.id === E.selected?.id) || (E.selected as Goal | null);
  const [amount, setAmount] = useState("");
  const [contribDate, setContribDate] = useState(ctx.iso());
  const [contribNote, setContribNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(g?.name || "");
  const [editTarget, setEditTarget] = useState(String(g?.target || ""));
  const [editSaved, setEditSaved] = useState(String(g?.saved || ""));
  const [editDate, setEditDate] = useState(g?.date || ctx.iso(365));
  const [editPriority, setEditPriority] = useState<Priority>(g?.priority || "Important");

  useEffect(() => {
    if (!g) return;
    setEditName(g.name); setEditTarget(String(g.target)); setEditSaved(String(g.saved));
    setEditDate(g.date); setEditPriority(g.priority);
  }, [g?.id]);

  if (!g) return null;
  const conversion = E.rateFor(E.currency, g.currency);
  const plan = analyzeGoals([g], conversion === null ? 0 : E.availableSavings * conversion).plans[0];
  const contributions = (E.goalContributions[g.id] || []).slice().sort((a, b) => b.date.localeCompare(a.date));

  const saveEdit = async () => {
    if (!editName.trim() || !(Number(editTarget) > 0)) return;
    const ok = await E.editGoal(g.id, {
      name: editName.trim(),
      target_amount: Number(editTarget),
      current_amount: Math.max(0, Number(editSaved) || 0),
      currency: g.currency,
      target_date: editDate,
      priority: editPriority,
    });
    if (ok) setEditing(false);
  };

  return (
    <>
      <Header ctx={ctx} title={g.name} sub={`${g.priority} priority · target ${ctx.fmtDate(g.date)}`} />
      <Glass ctx={ctx} style={{ backgroundColor: ctx.T.primary, borderColor: ctx.T.primary }} contentStyle={{ backgroundColor: "transparent" }}>
        <View style={ctx.s.herotop}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Target {ctx.fmtDate(g.date)}</Text>
          <Badge ctx={ctx} label={g.priority} tone="primary" />
        </View>
        <Text style={[ctx.s.big, { color: ctx.T.heroText }]}>{ctx.money(g.saved, g.currency)}</Text>
        <View style={ctx.s.herotop}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>of {ctx.money(g.target, g.currency)}</Text>
          <Text style={[TYPOGRAPHY.monoMd, { color: ctx.T.heroText }]}>{Math.round(plan.progress)}%</Text>
        </View>
        <View style={[ctx.s.bar, { backgroundColor: "rgba(255,255,255,0.24)", marginTop: 10 }]}>
          <View style={{ width: `${Math.min(100, plan.progress)}%` as any, height: "100%", backgroundColor: "#FFFFFF", borderRadius: 999 }} />
        </View>
      </Glass>

      {editing ? (
        <Glass ctx={ctx} style={{ marginTop: 14 }}>
          <Text style={[ctx.s.title, { marginBottom: 8 }]}>Edit goal</Text>
          <Field ctx={ctx} label="Goal name" value={editName} onChangeText={setEditName} />
          <Field ctx={ctx} label="Target amount" value={editTarget} onChangeText={setEditTarget} keyboardType="decimal-pad" />
          <Field ctx={ctx} label="Saved so far" value={editSaved} onChangeText={setEditSaved} keyboardType="decimal-pad" />
          <DateField ctx={ctx} label="Target date" value={editDate} onChangeText={setEditDate} />
          <Chips ctx={ctx} options={PRIORITIES} value={editPriority} onChange={(v) => setEditPriority(v as Priority)} />
          <PrimaryButton ctx={ctx} label="Save changes" onPress={() => { void saveEdit(); }} disabled={!editName.trim() || !(Number(editTarget) > 0)} />
          <GhostButton ctx={ctx} label="Cancel" onPress={() => setEditing(false)} />
        </Glass>
      ) : (
        <Glass ctx={ctx} style={{ marginTop: 14 }}>
          <Row ctx={ctx} title="Remaining" sub="To reach target" amount={ctx.money(plan.remaining, g.currency)} />
          <Row ctx={ctx} title="Required saving" sub={`Over ${plan.months} months`} amount={ctx.money(Math.round(plan.required), g.currency) + "/mo"} />
          <Row ctx={ctx} title="Current allocation" sub="After prioritization" amount={ctx.money(Math.round(plan.allocated), g.currency) + "/mo"} color={plan.funded ? ctx.T.link : ctx.T.error} />
          <Row ctx={ctx} title="Monthly shortfall" sub={plan.funded ? "Fully funded" : "Gap to close"} amount={ctx.money(Math.round(plan.shortfall), g.currency)} color={plan.shortfall > 0 ? ctx.T.error : ctx.T.link} />
          <Row ctx={ctx} title="Projected finish" sub={plan.delayMonths > 0 ? `${plan.delayMonths} mo past deadline` : "On track"} amount={plan.projectedDate === "—" ? "—" : ctx.fmtDate(plan.projectedDate)} />
          <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
            <Pressable style={[ctx.s.ghostBtn, { flex: 1, marginTop: 0 }]} onPress={() => setEditing(true)}>
              <Pencil size={14} color={ctx.T.onSurface} /><Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>Edit goal</Text>
            </Pressable>
            <Pressable
              style={[ctx.s.deleteButton, { flex: 1, marginTop: 0, flexDirection: "row", gap: 5 }]}
              onPress={() => E.openConfirm("Delete goal?", `Permanently delete "${g.name}" and recalculate your goal plan?`, [
                { label: "Delete goal", tone: "danger", onPress: () => E.deleteGoal(g.id) },
                { label: "Cancel", tone: "neutral", onPress: () => {} },
              ])}
            >
              <Trash2 size={14} color={ctx.T.onErrorContainer} /><Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onErrorContainer }}>Delete</Text>
            </Pressable>
          </View>
        </Glass>
      )}
      {conversion === null && <Text style={ctx.s.help}>Goal progress is tracked in {g.currency}. Add an exchange rate from {E.currency} to compare with monthly savings.</Text>}

      <Section ctx={ctx} title="Add contribution" />
      <Glass ctx={ctx}>
        <AmountField ctx={ctx} symbol={g.currency} value={amount} onChangeText={setAmount} />
        <DateField ctx={ctx} label="Contribution date" value={contribDate} onChangeText={setContribDate} />
        <Field ctx={ctx} label="Note (optional)" value={contribNote} onChangeText={setContribNote} placeholder="e.g. Monthly top-up" />
        <PrimaryButton
          ctx={ctx}
          label="Contribute to goal"
          disabled={!Number(amount)}
          onPress={() => { E.contributeGoal(g.id, Number(amount), contribNote, contribDate); setAmount(""); setContribNote(""); }}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          {[1000, 5000, 10000].map((v) => (
            <Pressable key={v} style={ctx.s.kindTile} onPress={() => setAmount(String(v))}><Text style={ctx.s.meta}>{ctx.money(v, g.currency)}</Text></Pressable>
          ))}
        </View>
      </Glass>

      <Section ctx={ctx} title="Contribution history" right={`${contributions.length} entries`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {contributions.length ? contributions.map((c) => (
          <Row key={c.id} ctx={ctx} title={c.note || "Contribution"} sub={ctx.fmtDate(c.date)} amount={`+${ctx.money(c.amount, c.currency || g.currency)}`} color={ctx.T.link} icon={CheckCircle2} />
        )) : <EmptyState ctx={ctx} text="No contributions logged yet." />}
      </Glass>

      <Section ctx={ctx} title="Planner tools" />
      <Glass ctx={ctx} style={ctx.s.card}>
        <Row ctx={ctx} title="Change priority" sub="Open the ranking screen" amount="" icon={Sparkles} onPress={() => { E.setSelected({ conflictCurrency: g.currency }); E.setSubpage("Goal priority"); }} />
        <Row ctx={ctx} title="What-if scenario" sub="Test income boosts & timelines" amount="" icon={TrendingUp} onPress={() => { E.setSelected({ conflictCurrency: g.currency }); E.setSubpage("Goal scenario"); }} />
      </Glass>
    </>
  );
}

// ---------------- Goal Conflict Analysis ----------------
export function GoalConflictScreen({ E, ctx }: ScreenProps) {
  const goalCurrencies = [...new Set(E.goals.map((g) => g.currency))].sort();
  const initialCurrency = (E.selected?.conflictCurrency && goalCurrencies.includes(E.selected.conflictCurrency))
    ? E.selected.conflictCurrency
    : (goalCurrencies.includes(E.currency) ? E.currency : goalCurrencies[0] || E.currency);
  const [activeCurrency, setActiveCurrency] = useState(initialCurrency);
  const [scenario, setScenario] = useState<ScenarioInput>({});

  const conversion = E.rateFor(E.currency, activeCurrency) ?? 0;
  const convertedAvailable = E.availableSavings * conversion;
  const convertedSpent = E.spent * conversion;
  const savingsBase = useMemo(() => {
    const cut = Math.max(0, Math.min(100, scenario.cutPercent || 0)) / 100;
    return Math.max(0, convertedAvailable + convertedSpent * cut);
  }, [convertedAvailable, convertedSpent, scenario.cutPercent]);

  const selectedGoals = E.goals.filter((g) => g.currency === activeCurrency);
  const baselineAnalysis = useMemo(() => analyzeGoals(selectedGoals, convertedAvailable, Date.now()), [selectedGoals, convertedAvailable]);
  const analysis = useMemo(() => analyzeGoals(selectedGoals, savingsBase, Date.now(), scenario), [selectedGoals, savingsBase, scenario]);
  const savings = analysis.available;

  return (
    <>
      <Header ctx={ctx} title="Goal conflict analysis" sub="Detects funding collisions across your monthly savings capacity." />
      {goalCurrencies.length > 1 && <Chips ctx={ctx} options={goalCurrencies} value={activeCurrency} onChange={setActiveCurrency} />}

      {selectedGoals.length === 0 ? (
        <Glass ctx={ctx} style={{ marginBottom: 14 }}>
          <EmptyState ctx={ctx} text={`No ${activeCurrency} goals created yet. Add at least two goals to compare priorities and resolve funding collisions.`} />
          <PrimaryButton ctx={ctx} label="Create first goal" onPress={() => E.setSubpage("Add goal")} />
        </Glass>
      ) : (
        <Glass ctx={ctx} tone={analysis.onTrack ? "primaryContainer" : "errorContainer"} style={{ marginBottom: 12 }}>
          <View style={ctx.s.herotop}>
            <View>
              <Text style={[ctx.s.meta, { color: analysis.onTrack ? ctx.T.onPrimaryContainer : ctx.T.onErrorContainer }]}>
                {analysis.onTrack ? "Fully funded" : "Monthly shortfall detected"} ({activeCurrency})
              </Text>
              <Text style={[ctx.s.statBig, { color: analysis.onTrack ? ctx.T.onPrimaryContainer : ctx.T.onErrorContainer }]}>
                {analysis.onTrack ? `${ctx.money(savings, activeCurrency)}/mo` : `−${ctx.money(Math.round(analysis.shortfall), activeCurrency)}/mo`}
              </Text>
            </View>
            <Badge ctx={ctx} label={analysis.onTrack ? "On track" : "Conflict"} tone={analysis.onTrack ? "primary" : "error"} />
          </View>
          <Text style={[ctx.s.meta, { marginTop: 8, color: analysis.onTrack ? ctx.T.onPrimaryContainer : ctx.T.onErrorContainer }]}>
            Total required: {ctx.money(Math.round(analysis.totalRequired), activeCurrency)}/mo · Capacity: {ctx.money(Math.round(savings), activeCurrency)}/mo
          </Text>
        </Glass>
      )}

      <Section ctx={ctx} title="Conflicting goals" right={`${analysis.conflicts.length}`} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {analysis.conflicts.length ? analysis.conflicts.map((c, i) => (
          <View key={i} style={ctx.s.cat}>
            <View style={ctx.s.herotop}>
              <Text style={ctx.s.title}>{c.a} ↔ {c.b}</Text>
              <AlertCircle size={15} color={ctx.T.error} />
            </View>
            <Text style={[ctx.s.meta, { marginTop: 4, lineHeight: 18 }]}>{c.reason}</Text>
          </View>
        )) : <EmptyState ctx={ctx} text="No conflicts — every goal is fully funded at current priorities." />}
      </Glass>

      <Section ctx={ctx} title="Prioritization waterfall" right="Rank goals" onPress={() => { E.setSelected({ conflictCurrency: activeCurrency }); E.setSubpage("Goal priority"); }} />
      <Glass ctx={ctx} style={ctx.s.card}>
        {analysis.plans.map((p, i) => (
          <View key={p.id} style={ctx.s.cat}>
            <View style={ctx.s.herotop}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={[ctx.s.meta, { width: 16 }]}>{i + 1}</Text>
                <Text style={ctx.s.title}>{p.name}</Text>
              </View>
              <Badge ctx={ctx} label={p.priority} tone={prioTone(p.priority)} />
            </View>
            <Bar ctx={ctx} value={p.required ? (p.allocated / p.required) * 100 : 100} color={p.funded ? ctx.T.primary : ctx.T.error} />
            <Text style={[ctx.s.meta, { marginTop: 5 }]}>
              Needs {ctx.money(Math.round(p.required), activeCurrency)}/mo → gets {ctx.money(Math.round(p.allocated), activeCurrency)}/mo{p.delayMonths > 0 ? ` · finishes ${ctx.fmtDate(p.projectedDate)} (+${p.delayMonths} mo)` : " · on track"}
            </Text>
          </View>
        ))}
        {!analysis.plans.length && <EmptyState ctx={ctx} text="Add goals to run the analysis." />}
      </Glass>

      <Section ctx={ctx} title="Quick fixes" />
      <Glass ctx={ctx}>
        <Text style={[ctx.s.meta, { marginBottom: 6 }]}>Preview a quick adjustment or open the full simulator:</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Pressable style={ctx.s.kindTile} onPress={() => setScenario({ extraMonthly: 5000 })}><Text style={ctx.s.meta}>+5k income</Text></Pressable>
          <Pressable style={ctx.s.kindTile} onPress={() => setScenario({ cutPercent: 15 })}><Text style={ctx.s.meta}>Cut spend 15%</Text></Pressable>
          <Pressable style={ctx.s.kindTile} onPress={() => setScenario({ extendFlexible: 12 })}><Text style={ctx.s.meta}>+12mo flexible</Text></Pressable>
          <Pressable style={[ctx.s.kindTile, ctx.s.kindActive]} onPress={() => { E.setSelected({ conflictCurrency: activeCurrency }); E.setSubpage("Goal scenario"); }}><Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onPrimary }}>Full editor</Text></Pressable>
        </View>
        {!!Object.keys(scenario).length && (
          <View style={{ marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant, gap: 4 }}>
            <Text style={ctx.s.title}>Before vs Preview Comparison (not saved yet)</Text>
            <Text style={ctx.s.meta}>
              Current shortfall: {ctx.money(Math.round(baselineAnalysis.shortfall), activeCurrency)}/mo → Scenario shortfall: {ctx.money(Math.round(analysis.shortfall), activeCurrency)}/mo
            </Text>
            <Text style={ctx.s.meta}>
              Available savings capacity: {ctx.money(Math.round(baselineAnalysis.available), activeCurrency)} → {ctx.money(Math.round(analysis.available), activeCurrency)}/mo
            </Text>
          </View>
        )}
      </Glass>
    </>
  );
}

// ---------------- Goal Priority Ranking ----------------
export function GoalPriorityScreen({ E, ctx }: ScreenProps) {
  const activeCurrency = E.selected?.conflictCurrency || E.currency;
  const conversion = E.rateFor(E.currency, activeCurrency) ?? 0;
  const available = E.availableSavings * conversion;
  const analysis = useMemo(() => analyzeGoals(E.goals.filter((g) => g.currency === activeCurrency), available), [E.goals, activeCurrency, available]);
  return (
    <>
      <Header ctx={ctx} title="Goal priority" sub={`Rank ${activeCurrency} targets — savings redistribute live.`} />
      <Glass ctx={ctx} tone="low" style={{ marginBottom: 12 }}>
        <Text style={ctx.s.meta}>Essential goals are always funded first. Flexible goals absorb any shortfall.</Text>
      </Glass>
      {analysis.plans.map((p) => (
        <Glass key={p.id} ctx={ctx} style={{ marginBottom: 10 }}>
          <View style={ctx.s.herotop}>
            <Text style={ctx.s.title}>{p.name}</Text>
            <Text style={{ ...TYPOGRAPHY.monoMd, color: p.funded ? ctx.T.link : ctx.T.error }}>{ctx.money(Math.round(p.allocated), activeCurrency)}/mo</Text>
          </View>
          <Text style={[ctx.s.meta, { marginTop: 3 }]}>Needs {ctx.money(Math.round(p.required), activeCurrency)}/mo · {ctx.fmtDate(p.date)}</Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            {PRIORITIES.map((pr) => (
              <Pressable key={pr} style={[ctx.s.kindTile, { flex: 1 }, p.priority === pr && ctx.s.kindActive]} onPress={() => E.setPriority(p.id, pr)}>
                <Text style={{ ...TYPOGRAPHY.labelSm, color: p.priority === pr ? ctx.T.onPrimary : ctx.T.onSurfaceVariant }}>{pr}</Text>
              </Pressable>
            ))}
          </View>
        </Glass>
      ))}
      {!analysis.plans.length && <EmptyState ctx={ctx} text={`No ${activeCurrency} goals to rank yet.`} />}
      <PrimaryButton ctx={ctx} label="Back to conflict analysis" onPress={() => E.setSubpage("Goal conflict analysis")} />
    </>
  );
}

// ---------------- What-if Scenario Simulator ----------------
export function GoalScenarioScreen({ E, ctx }: ScreenProps) {
  const activeCurrency = E.selected?.conflictCurrency || E.currency;
  const conversion = E.rateFor(E.currency, activeCurrency) ?? 0;
  const baseAvailable = E.availableSavings * conversion;
  const baseSpent = E.spent * conversion;

  const [extra, setExtra] = useState("");
  const [cut, setCut] = useState("");
  const [extend, setExtend] = useState("");
  const [stretch, setStretch] = useState(false);

  const scenario: ScenarioInput = {
    extraMonthly: Number(extra) || 0,
    cutPercent: Number(cut) || 0,
    extendFlexible: Number(extend) || 0,
    reduceImportant: stretch,
  };
  const savingsBase = Math.max(0, baseAvailable + baseSpent * (Math.max(0, Math.min(100, Number(cut) || 0)) / 100));
  const selectedGoals = E.goals.filter((g) => g.currency === activeCurrency);
  const base = useMemo(() => analyzeGoals(selectedGoals, baseAvailable), [selectedGoals, baseAvailable]);
  const whatIf = useMemo(() => analyzeGoals(selectedGoals, savingsBase, Date.now(), scenario), [selectedGoals, savingsBase, JSON.stringify(scenario)]);
  const savings = whatIf.available;

  return (
    <>
      <Header ctx={ctx} title="What-if scenario" sub="Simulate income, spending, and timeline levers live." />
      <Glass ctx={ctx} style={{ backgroundColor: ctx.T.primary, borderColor: ctx.T.primary, marginBottom: 14 }} contentStyle={{ backgroundColor: "transparent" }}>
        <View style={ctx.s.herotop}>
          <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>Projected monthly capacity ({activeCurrency})</Text>
          <Badge ctx={ctx} label={whatIf.onTrack ? "All goals funded" : `${ctx.money(Math.round(whatIf.shortfall), activeCurrency)} short`} tone={whatIf.onTrack ? "primary" : "error"} />
        </View>
        <Text style={[ctx.s.big, { color: ctx.T.heroText }]}>{ctx.money(Math.round(savings), activeCurrency)}</Text>
        <Text style={[ctx.s.meta, { color: ctx.T.heroMuted }]}>
          Shortfall moves from {ctx.money(Math.round(base.shortfall), activeCurrency)} → {ctx.money(Math.round(whatIf.shortfall), activeCurrency)}/mo
        </Text>
      </Glass>

      <Glass ctx={ctx}>
        <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Extra monthly income ({activeCurrency})</Text>
        <AmountField ctx={ctx} symbol={activeCurrency} value={extra} onChangeText={setExtra} />
        <Field ctx={ctx} label="Cut spending by (%)" value={cut} onChangeText={setCut} keyboardType="numeric" placeholder="e.g. 15" />
        <Field ctx={ctx} label="Extend flexible deadlines (months)" value={extend} onChangeText={setExtend} keyboardType="numeric" placeholder="e.g. 12" />
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: stretch }}
          style={[ctx.s.kindTile, stretch && ctx.s.kindActive, { alignSelf: "flex-start" }]}
          onPress={() => setStretch((v) => !v)}
        >
          <Text style={{ ...TYPOGRAPHY.labelSm, color: stretch ? ctx.T.onPrimary : ctx.T.onSurfaceVariant }}>
            Stretch important goals to 1.5× timeline
          </Text>
        </Pressable>
      </Glass>

      <Section ctx={ctx} title="Simulated goal timeline" />
      <Glass ctx={ctx} style={ctx.s.card}>
        {whatIf.plans.map((p) => (
          <View key={p.id} style={ctx.s.cat}>
            <View style={ctx.s.herotop}>
              <Text style={ctx.s.title}>{p.name}</Text>
              <Text style={{ ...TYPOGRAPHY.monoMd, color: p.funded ? ctx.T.link : ctx.T.error }}>{ctx.money(Math.round(p.allocated), activeCurrency)}/mo</Text>
            </View>
            <Text style={[ctx.s.meta, { marginTop: 4 }]}>
              {p.priority} · projected {p.projectedDate === "—" ? "—" : ctx.fmtDate(p.projectedDate)}{p.delayMonths > 0 ? ` (+${p.delayMonths} mo late)` : " · on time"}
            </Text>
          </View>
        ))}
        {!whatIf.plans.length && <EmptyState ctx={ctx} text={`No ${activeCurrency} goals to simulate.`} />}
      </Glass>
      <Text style={ctx.s.help}>Scenarios are simulations only — nothing is saved until you edit a goal.</Text>
    </>
  );
}
