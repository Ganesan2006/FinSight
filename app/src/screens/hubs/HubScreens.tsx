// ============================================================
// PRIMARY NAVIGATION HUBS — Activity · Planning · Wealth · More
// Organizes every existing FinSight module by user intent without
// duplicating features or dropping working functionality.
// ============================================================
import React from "react";
import { Pressable, Text, View } from "react-native";
import {
  BarChart3, Bell, ChevronRight, CircleHelp, CreditCard, FileText,
  Globe, Landmark, Plus, Settings, ShieldCheck, Tags, Wallet,
} from "lucide-react-native";
import type { ScreenProps } from "../types";
import type { ActivityView, PlanningView, WealthView } from "../../lib/engine";
import { Badge, Glass, Header, Section } from "../../components/glass/primitives";
import { AccountsScreen, CategoriesScreen, TransactionsScreen } from "../spend/SpendScreens";
import { DueTab } from "../due/DueScreens";
import { BillTab } from "../bill/BillScreens";
import { BudgetsScreen } from "../system/SystemScreens";
import { GoalTab } from "../goal/GoalScreens";
import { InvestTab } from "../invest/InvestScreens";
import { NetWorthScreen } from "../analytics/NetWorthScreen";
import { HealthScoreScreen } from "../analytics/HealthScoreScreen";
import { RADII, TYPOGRAPHY } from "../../theme/glass";

function SegmentedBar<T extends string>({
  ctx,
  items,
  active,
  onSelect,
}: {
  ctx: ScreenProps["ctx"];
  items: Array<{ key: T; label: string; count?: number }>;
  active: T;
  onSelect: (key: T) => void;
}) {
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
        padding: 4,
        borderRadius: RADII.lg,
        backgroundColor: ctx.T.surfaceContainerLow,
        borderWidth: 1,
        borderColor: ctx.T.outlineVariant,
        marginBottom: 14,
      }}
    >
      {items.map((item) => {
        const selected = active === item.key;
        const text = item.count !== undefined ? `${item.label} (${item.count})` : item.label;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={text}
            onPress={() => onSelect(item.key)}
            style={{
              flexGrow: 1,
              flexBasis: items.length > 3 ? 110 : 96,
              minHeight: 40,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: RADII.default,
              backgroundColor: selected ? ctx.T.primary : "transparent",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                ...TYPOGRAPHY.labelSm,
                color: selected ? ctx.T.onPrimary : ctx.T.onSurfaceVariant,
              }}
            >
              {text}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ============================================================
// ACTIVITY — Income, Expenses, Transfers, Accounts, Categories, Lending
// ============================================================
export function ActivityTab({ E, ctx }: ScreenProps) {
  const openDues = E.dues.filter((d) => d.amount > d.paid).length;
  const items: Array<{ key: ActivityView; label: string; count?: number }> = [
    { key: "ledger", label: "Ledger", count: E.tx.length },
    { key: "accounts", label: "Accounts", count: E.accounts.length },
    { key: "categories", label: "Categories", count: E.categories.length },
    { key: "lending", label: "Lending", count: openDues },
  ];

  return (
    <View>
      <SegmentedBar ctx={ctx} items={items} active={E.activityView} onSelect={E.setActivityView} />

      {E.activityView === "ledger" && (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => E.setSubpage("Add transaction")}
              style={[ctx.s.save, { flex: 1, minWidth: 160, marginTop: 0 }]}
            >
              <Plus size={16} color={ctx.T.onPrimary} />
              <Text style={ctx.s.saveText}>Add transaction</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => E.openQuickAdd("")}
              style={[ctx.s.ghostBtn, { marginTop: 0 }]}
            >
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>Thought Catcher</Text>
            </Pressable>
          </View>
          <TransactionsScreen E={E} ctx={ctx} />
        </>
      )}
      {E.activityView === "accounts" && <AccountsScreen E={E} ctx={ctx} />}
      {E.activityView === "categories" && <CategoriesScreen E={E} ctx={ctx} />}
      {E.activityView === "lending" && <DueTab E={E} ctx={ctx} />}
    </View>
  );
}

// ============================================================
// PLANNING — Bills & Reminders, Budgets (Spending Pace), Goals & Conflict Planner
// ============================================================
export function PlanningTab({ E, ctx }: ScreenProps) {
  const unpaidBills = E.bills.filter((b) => b.status.toLowerCase() !== "paid").length;
  const activeGoals = E.goals.filter((g) => !g.isCompleted && g.saved < g.target).length;
  const items: Array<{ key: PlanningView; label: string; count?: number }> = [
    { key: "bills", label: "Bills", count: unpaidBills },
    { key: "budgets", label: "Budgets", count: E.budgetProgress.length },
    { key: "goals", label: "Goals", count: activeGoals },
  ];

  return (
    <View>
      <SegmentedBar ctx={ctx} items={items} active={E.planningView} onSelect={E.setPlanningView} />
      {E.planningView === "bills" && <BillTab E={E} ctx={ctx} />}
      {E.planningView === "budgets" && <BudgetsScreen E={E} ctx={ctx} />}
      {E.planningView === "goals" && <GoalTab E={E} ctx={ctx} />}
    </View>
  );
}

// ============================================================
// WEALTH — Investments, Net Worth & Liabilities, Financial Health Score
// ============================================================
export function WealthTab({ E, ctx }: ScreenProps) {
  const items: Array<{ key: WealthView; label: string; count?: number }> = [
    { key: "portfolio", label: "Portfolio", count: E.assets.length },
    { key: "networth", label: "Net Worth" },
    { key: "health", label: "Health Score" },
  ];

  return (
    <View>
      <SegmentedBar ctx={ctx} items={items} active={E.wealthView} onSelect={E.setWealthView} />
      {E.wealthView === "portfolio" && <InvestTab E={E} ctx={ctx} />}
      {E.wealthView === "networth" && <NetWorthScreen E={E} ctx={ctx} />}
      {E.wealthView === "health" && <HealthScoreScreen E={E} ctx={ctx} />}
    </View>
  );
}

// ============================================================
// MORE — Reports, Exchange Rates, Import/Export, Alerts, Settings, Help
// ============================================================
export function MoreTab({ E, ctx }: ScreenProps) {
  const sections: Array<{
    title: string;
    rows: Array<{
      key: string;
      title: string;
      desc: string;
      icon: any;
      badge?: string;
      onPress: () => void;
    }>;
  }> = [
    {
      title: "Analytics & Multi-Currency",
      rows: [
        {
          key: "Reports",
          title: "Reports & Spending Trends",
          desc: "Cash flow, categories, top merchants, anomalies & PDF/CSV export",
          icon: BarChart3,
          onPress: () => E.setSubpage("Reports"),
        },
        {
          key: "Notifications",
          title: "Alerts & Reminders",
          desc: "Due bills, budget warnings, overdue items & goal gaps",
          icon: Bell,
          badge: E.unreadAlertCount > 0 ? `${E.unreadAlertCount} new` : undefined,
          onPress: () => E.setSubpage("Notifications"),
        },
        {
          key: "Exchange rates",
          title: "Exchange Rates",
          desc: `Conversion rates to ${E.currency}`,
          icon: Globe,
          badge: `${E.exchangeRates.length}`,
          onPress: () => E.setSubpage("Exchange rates"),
        },
      ],
    },
    {
      title: "Data, Backups & SMS",
      rows: [
        {
          key: "Export data",
          title: "Import, Export & Encrypted Backup",
          desc: "AES-256 encrypted JSON backup, restore verification & CSV import",
          icon: FileText,
          onPress: () => E.setSubpage("Export data"),
        },
        {
          key: "AccountsShortcut",
          title: "Accounts & External Connections",
          desc: "Bank, cash, credit cards & statement reconciliations",
          icon: Landmark,
          onPress: () => {
            E.setTab("Activity");
            E.setActivityView("accounts");
          },
        },
        {
          key: "CategoriesShortcut",
          title: "Manage Categories",
          desc: "Add, rename, set limits, or safely reassign removed categories",
          icon: Tags,
          onPress: () => {
            E.setTab("Activity");
            E.setActivityView("categories");
          },
        },
      ],
    },
    {
      title: "Workspace, Privacy & Support",
      rows: [
        {
          key: "Settings",
          title: "Settings & Security Controls",
          desc: "Profile, theme, SMS review, biometric lock, balance privacy & audit log",
          icon: Settings,
          onPress: () => E.setSubpage("Settings"),
        },
        {
          key: "Subscription",
          title: "Subscription & Plan",
          desc: `Current plan: ${E.subscription.plan.toUpperCase()}`,
          icon: CreditCard,
          onPress: () => E.setSubpage("Subscription"),
        },
        {
          key: "Help & support",
          title: "Help, Guides & Diagnostics",
          desc: "Plain-English guide, FAQs, privacy summary & server health checks",
          icon: CircleHelp,
          onPress: () => E.setSubpage("Help & support"),
        },
      ],
    },
  ];

  return (
    <View>
      <Header ctx={ctx} title="More & Tools" sub="Reports, backups, currency tools, and security preferences" />

      <Glass ctx={ctx} tone="low" style={{ marginBottom: 14 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Profile & Security Settings"
          onPress={() => E.setSubpage("Settings")}
          style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
        >
          <View style={ctx.s.profileAvatar}>
            <Text style={{ color: ctx.T.onPrimary, fontWeight: "700", fontSize: 15 }}>
              {E.profile?.fullName.slice(0, 1).toUpperCase() || "F"}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={ctx.s.title}>{E.profile?.fullName}</Text>
            <Text style={ctx.s.meta} numberOfLines={1}>
              {E.profile?.email} · {E.currency}
            </Text>
          </View>
          <Badge ctx={ctx} label={E.cloud ? "Connected" : "Local"} tone={E.cloud ? "primary" : "neutral"} />
          <ChevronRight size={17} color={ctx.T.outline} />
        </Pressable>
      </Glass>

      {sections.map((section) => (
        <View key={section.title}>
          <Section ctx={ctx} title={section.title} />
          <Glass ctx={ctx} style={ctx.s.card}>
            {section.rows.map((item) => (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                onPress={item.onPress}
                style={ctx.s.row}
              >
                <View style={ctx.s.rowIcon}>
                  <item.icon size={16} color={ctx.T.onPrimaryContainer} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={ctx.s.title}>{item.title}</Text>
                  <Text style={ctx.s.meta} numberOfLines={2}>{item.desc}</Text>
                </View>
                {!!item.badge && <Badge ctx={ctx} label={item.badge} tone="primary" />}
                <ChevronRight size={17} color={ctx.T.outline} />
              </Pressable>
            ))}
          </Glass>
        </View>
      ))}

      <Glass ctx={ctx} tone="low" style={{ marginTop: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <ShieldCheck size={17} color={ctx.T.link} />
          <Text style={[ctx.s.meta, { flex: 1, lineHeight: 18 }]}>
            {E.lastSyncedAt
              ? `Workspace synced at ${ctx.fmtDate(E.lastSyncedAt.slice(0, 10))} (${E.lastSyncedAt.slice(11, 16)} UTC). Balances reflect manually recorded and imported ledger entries.`
              : "FinSight displays only your saved accounts, balances, and imported transactions."}
          </Text>
        </View>
      </Glass>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Replay first-time onboarding guide"
        onPress={() => E.setOnboardingCompleted(false)}
        style={ctx.s.ghostBtn}
      >
        <Wallet size={15} color={ctx.T.link} />
        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>Replay FinSight Setup Guide</Text>
      </Pressable>
    </View>
  );
}
