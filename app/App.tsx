// ============================================================
// FINSIGHT GLASS — Personal Finance Manager (Expo SDK 51)
// Strict 60/30/10 White / Emerald (#148251) / Obsidian (#030104)
// 5 tabs: Spend · Due · Invest · Goal · Bill (+ Quick Add FAB)
// Responsive Mobile Bottom Bar + Desktop Left Glass Sidebar
// ============================================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StatusBar, Text, TextInput, useWindowDimensions, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import {
  AlertTriangle, ArrowLeftRight, BarChart3, Bell, CalendarClock, ChevronLeft, CircleHelp, CreditCard, Eye, EyeOff, FileText, Gauge,
  Globe, Home, Landmark, LayoutGrid, Lock, Mail, Moon, Plus, Search, Settings, ShieldCheck, Sparkles, Sun,
  Tags, Target, TrendingUp, Undo2, X,
} from "lucide-react-native";
import { Badge, Chips, Ctx, DateField, Field, GhostButton, Glass } from "./src/components/glass/primitives";
import { FinsightLogo } from "./src/components/ui/FinsightLogo";
import { AdaptiveDialog, ConfirmDialog } from "./src/components/web/WebDialog";
import { StartupSmsPrompt } from "./src/components/sms/StartupSmsPrompt";
import { OnboardingFlow } from "./src/components/onboarding/OnboardingFlow";
import { BiometricLockGate } from "./src/components/security/BiometricLockGate";
import { FONT_FAMILY, getLayoutInfo, makeGlassStyles, PALETTE, PURE_WHITE, RADII, themes, TYPOGRAPHY } from "./src/theme/glass";
import { formatAccountLabel, formatCurrency, localIsoDate } from "./src/lib/format";
import { useAppEngine, Engine, Tab } from "./src/lib/engine";
import { scheduleTask } from "./src/lib/webScheduling";
import { buildFrequentThoughts, loadQuickAddDraft, parseUserThought, saveQuickAddDraft } from "./src/lib/thoughtCatcher";
import { ActivityTab, MoreTab, PlanningTab, WealthTab } from "./src/screens/hubs/HubScreens";
import { AccountsScreen, AddTransactionScreen, CategoriesScreen, ProviderSetupScreen, SpendTab, TransactionDetailScreen, TransactionsScreen } from "./src/screens/spend/SpendScreens";
import { DueDetailScreen, DueTab, AddDueScreen } from "./src/screens/due/DueScreens";
import { AddInvestmentScreen, InvestTab, InvestmentDetailScreen, PortfolioBreakdownScreen } from "./src/screens/invest/InvestScreens";
import { AddGoalScreen, GoalConflictScreen, GoalDetailScreen, GoalPriorityScreen, GoalScenarioScreen, GoalTab } from "./src/screens/goal/GoalScreens";
import { AddBillScreen, BillDetailScreen, BillTab } from "./src/screens/bill/BillScreens";
import { BudgetsScreen, DataScreen, ExchangeRatesScreen, HelpScreen, NotificationsScreen, ReportsScreen, SearchScreen, SettingsScreen, SubscriptionScreen } from "./src/screens/system/SystemScreens";
import { NetWorthScreen } from "./src/screens/analytics/NetWorthScreen";
import { HealthScoreScreen } from "./src/screens/analytics/HealthScoreScreen";

const iso = localIsoDate;
const fmtDate = (d: string) => {
  if (!d) return "—";
  const parsed = new Date(`${String(d).slice(0, 10)}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? String(d)
    : parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("[Finsight UI error]", error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={{ flex: 1, backgroundColor: PALETTE.darkSurface, justifyContent: "center", alignItems: "center", padding: 24 }}>
        <View style={{ maxWidth: 420, width: "100%", borderRadius: RADII.lg, borderWidth: 1, borderColor: PALETTE.error, backgroundColor: PALETTE.errorContainer, padding: 20, gap: 10 }}>
          <Text style={{ fontSize: 18, fontWeight: "700", color: PALETTE.onErrorContainer }}>Something went wrong</Text>
          <Text style={{ fontSize: 13, lineHeight: 19, color: PALETTE.onErrorContainer }}>
            {this.state.error?.message || "Unexpected rendering error."}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => this.setState({ error: null })}
            style={{ alignSelf: "flex-start", marginTop: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: RADII.full, backgroundColor: PALETTE.emeraldPrimary }}
          >
            <Text style={{ color: PURE_WHITE, fontWeight: "600", fontSize: 14 }}>Recover screen</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

const TABS = [
  { name: "Overview", icon: Home },
  { name: "Activity", icon: ArrowLeftRight },
  { name: "Planning", icon: CalendarClock },
  { name: "Wealth", icon: TrendingUp },
  { name: "More", icon: LayoutGrid },
] as const;

const MORE_GROUPS: Array<{ heading: string; items: Array<{ key: string; title: string; desc: string; icon: any; tab: string }> }> = [
  {
    heading: "Reports & Planning",
    items: [
      { key: "Reports", title: "Reports & Trends", desc: "Cash flow, categories & PDF/CSV export", icon: BarChart3, tab: "More" },
      { key: "Spending pace", title: "Budgets & Spending pace", desc: "Monthly limits & rollover", icon: Gauge, tab: "Planning" },
      { key: "Goal conflict analysis", title: "Goal planner", desc: "Priorities & what-if scenarios", icon: Sparkles, tab: "Planning" },
    ],
  },
  {
    heading: "Wealth & Accounts",
    items: [
      { key: "Net worth", title: "Net worth & debt", desc: "Assets minus liabilities", icon: Landmark, tab: "Wealth" },
      { key: "Financial health", title: "Financial health score", desc: "0–100 financial wellness factors", icon: ShieldCheck, tab: "Wealth" },
      { key: "Exchange rates", title: "Exchange rates", desc: "Multi-currency conversion rates", icon: Globe, tab: "More" },
    ],
  },
  {
    heading: "Workspace",
    items: [
      { key: "Export data", title: "Import, export & backup", desc: "Encrypted backup & CSV import", icon: FileText, tab: "More" },
      { key: "Subscription", title: "Subscription", desc: "Plans and limits", icon: CreditCard, tab: "More" },
      { key: "Settings", title: "Settings & security", desc: "Profile, SMS review & privacy", icon: Settings, tab: "More" },
      { key: "Help & support", title: "Help & diagnostics", desc: "Guides, FAQs & server status", icon: CircleHelp, tab: "More" },
    ],
  },
];

const DESKTOP_TOOLS_LINKS = [
  { key: "Transactions", title: "Transactions", icon: ArrowLeftRight, tab: "Activity" },
  { key: "Accounts", title: "Accounts", icon: Landmark, tab: "Activity" },
  { key: "Categories", title: "Categories", icon: Tags, tab: "Activity" },
  { key: "Personal lending", title: "Personal lending", icon: Target, tab: "Activity" },
  { key: "Spending pace", title: "Budgets", icon: Gauge, tab: "Planning" },
  { key: "Reports", title: "Reports", icon: BarChart3, tab: "More" },
  { key: "Net worth", title: "Net worth", icon: Landmark, tab: "Wealth" },
  { key: "Financial health", title: "Financial health", icon: ShieldCheck, tab: "Wealth" },
];

const DESKTOP_WORKSPACE_LINKS = [
  { key: "Export data", title: "Import & export", icon: FileText, tab: "More" },
  { key: "Exchange rates", title: "Exchange rates", icon: Globe, tab: "More" },
  { key: "Settings", title: "Settings", icon: Settings, tab: "More" },
];

function AmbientOrbs({ ctx }: { ctx: Ctx }) {
  if (Platform.OS === "web") {
    const isDark = ctx.T.name === "dark";
    const orbStyle = (color: string): any => ({
      backgroundImage: `radial-gradient(circle, ${color} 0%, transparent 70%)`,
      filter: "blur(48px)",
    });
    return (
      <>
        <View style={[ctx.s.orbA, orbStyle(isDark ? "rgba(0, 57, 32, 0.50)" : "rgba(193, 255, 213, 0.65)")]} pointerEvents="none" />
        <View style={[ctx.s.orbB, orbStyle(isDark ? "rgba(20, 130, 81, 0.16)" : "rgba(232, 244, 232, 0.70)")]} pointerEvents="none" />
        <View style={[ctx.s.orbC, orbStyle(isDark ? "rgba(20, 130, 81, 0.12)" : "rgba(20, 130, 81, 0.10)")]} pointerEvents="none" />
      </>
    );
  }
  return (
    <>
      <LinearGradient colors={ctx.T.orbA as any} style={ctx.s.orbA} pointerEvents="none" />
      <LinearGradient colors={ctx.T.orbB as any} style={ctx.s.orbB} pointerEvents="none" />
      <LinearGradient colors={ctx.T.orbC as any} style={ctx.s.orbC} pointerEvents="none" />
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppErrorBoundary>
        <AppRoot />
      </AppErrorBoundary>
    </SafeAreaProvider>
  );
}

function AppRoot() {
  const E = useAppEngine();
  const { width, height } = useWindowDimensions();

  const ctx: Ctx = useMemo(() => {
    const T = themes[E.themeName];
    const layout = getLayoutInfo(width, height);
    return { s: makeGlassStyles(T, width, height), T, layout, money: (n: number, currency?: string) => formatCurrency(n, currency || E.currency), iso, fmtDate };
  }, [E.themeName, E.currency, width, height]);

  const [mountedTabs, setMountedTabs] = useState<Tab[]>(["Overview"]);

  // Keep HTML root theme, color-scheme, and document title synchronized on web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.theme = E.themeName;
    root.style.colorScheme = E.themeName;
    if (E.themeName === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", ctx.T.surface);
  }, [E.themeName, ctx.T.surface]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    if (!E.profileLoaded) {
      document.title = "Loading | Finsight";
    } else if (!E.profile?.fullName) {
      document.title = E.authMode === "signup" ? "Create account | Finsight" : E.authMode === "reset" ? "Reset password | Finsight" : "Sign in | Finsight";
    } else {
      document.title = `${E.subpage || E.tab} | Finsight`;
    }
  }, [E.profileLoaded, E.profile?.fullName, E.authMode, E.subpage, E.tab]);

  useEffect(() => {
    setMountedTabs((prev) => (prev.includes(E.tab) ? prev : [...prev, E.tab]));
  }, [E.tab]);

  useEffect(() => {
    if (Platform.OS !== "web" || !E.profileLoaded || !E.profile?.fullName) return;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
    void scheduleTask(
      () => { setMountedTabs(["Overview", "Activity", "Planning", "Wealth", "More"]); },
      { priority: "background", signal: controller?.signal },
    );
    return () => controller?.abort();
  }, [E.profileLoaded, E.profile?.fullName]);

  // Web keyboard shortcuts: Ctrl/Cmd+K for Search, Alt+N for Quick Add
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || !E.profile?.fullName) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isInput = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable));
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        E.setTab("Activity");
        E.setSubpage("Search");
        return;
      }
      if (!isInput && event.altKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        E.openQuickAdd("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [E]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (E.moreOpen) { E.setMoreOpen(false); return true; }
      if (E.quickOpen) { E.setQuickOpen(false); return true; }
      if (E.subpage) { E.goBack(); return true; }
      if (E.tab !== "Overview") { E.setTab("Overview"); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [E.moreOpen, E.quickOpen, E.subpage, E.tab, E.goBack, E.setTab, E.setMoreOpen, E.setQuickOpen]);

  if (!E.profileLoaded) {
    return <SafeAreaView style={ctx.s.safe} edges={["top", "left", "right"]} />;
  }

  if (!E.profile?.fullName) return <AuthGate E={E} ctx={ctx} />;

  const props = { E, ctx };
  const sub = E.subpage;
  const initials = E.profile.fullName.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "F";

  const renderTabByName = (tabName: Tab) => {
    switch (tabName) {
      case "Overview": return <SpendTab {...props} />;
      case "Activity": return <ActivityTab {...props} />;
      case "Planning": return <PlanningTab {...props} />;
      case "Wealth": return <WealthTab {...props} />;
      case "More": return <MoreTab {...props} />;
    }
  };

  const renderSub = () => {
    switch (sub) {
      case "Transactions": return <TransactionsScreen {...props} />;
      case "Transaction detail": return <TransactionDetailScreen {...props} />;
      case "Add transaction": return <AddTransactionScreen {...props} />;
      case "Accounts": return <AccountsScreen {...props} />;
      case "Provider setup": return <ProviderSetupScreen {...props} />;
      case "Categories": return <CategoriesScreen {...props} />;
      case "Personal lending": return <DueTab {...props} />;
      case "Add due": return <AddDueScreen {...props} />;
      case "Due detail": return <DueDetailScreen {...props} />;
      case "Investments": return <InvestTab {...props} />;
      case "Add investment": return <AddInvestmentScreen {...props} />;
      case "Investment detail": return <InvestmentDetailScreen {...props} />;
      case "Portfolio breakdown": return <PortfolioBreakdownScreen {...props} />;
      case "Goals": return <GoalTab {...props} />;
      case "Add goal": return <AddGoalScreen {...props} />;
      case "Goal detail": return <GoalDetailScreen {...props} />;
      case "Goal conflict analysis": return <GoalConflictScreen {...props} />;
      case "Goal priority": return <GoalPriorityScreen {...props} />;
      case "Goal scenario": return <GoalScenarioScreen {...props} />;
      case "Bills": return <BillTab {...props} />;
      case "Add bill": return <AddBillScreen {...props} />;
      case "Edit bill": return <AddBillScreen {...props} />;
      case "Bill detail": return <BillDetailScreen {...props} />;
      case "Notifications": return <NotificationsScreen {...props} />;
      case "Search": return <SearchScreen {...props} />;
      case "Settings": return <SettingsScreen {...props} />;
      case "Subscription": return <SubscriptionScreen {...props} />;
      case "Export data": return <DataScreen {...props} />;
      case "Exchange rates": return <ExchangeRatesScreen {...props} />;
      case "Reports": return <ReportsScreen {...props} />;
      case "Net worth": return <NetWorthScreen {...props} />;
      case "Financial health": return <HealthScoreScreen {...props} />;
      case "Spending pace": return <BudgetsScreen {...props} />;
      case "Help & support": return <HelpScreen {...props} />;
      default: return null;
    }
  };

  const openMoreItem = (item: { key?: string; title: string; tab?: string }) => {
    if (item.tab) E.setTab(item.tab as Tab);
    E.setSelected(null);
    E.setSubpage(item.key || item.title);
    E.setMoreOpen(false);
  };

  const navItems = TABS.map((t) => {
    const active = E.tab === t.name && !sub;
    const webProps = Platform.OS === "web" && active ? ({ "aria-current": "page" } as any) : {};
    return (
      <Pressable
        key={t.name}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        {...webProps}
        style={[
          ctx.s.navItem,
          active && { backgroundColor: ctx.T.primaryContainer },
        ]}
        onPress={() => { E.setTab(t.name as any); E.setSubpage(""); }}
      >
        <t.icon size={19} color={active ? ctx.T.onPrimaryContainer : ctx.T.onSurfaceVariant} />
        <Text style={[ctx.s.navLabel, active && { color: ctx.T.onPrimaryContainer, fontWeight: "700" }]}>{t.name}</Text>
      </Pressable>
    );
  });

  const webGlassNav: any = Platform.OS === "web" ? { backdropFilter: "blur(28px) saturate(160%)", WebkitBackdropFilter: "blur(28px) saturate(160%)" } : {};
  const WebNavTag = (Platform.OS === "web" ? "nav" : View) as any;
  const WebMainTag = (Platform.OS === "web" ? "main" : View) as any;
  const WebHeaderTag = (Platform.OS === "web" ? "header" : View) as any;

  const notificationBell = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Notifications${E.unreadAlertCount ? ` (${E.unreadAlertCount} unread)` : ""}`}
      style={[ctx.s.topButton, { position: "relative" }]}
      onPress={() => E.setSubpage("Notifications")}
    >
      <Bell size={18} color={ctx.T.onSurface} />
      {E.unreadAlertCount > 0 && (
        <View
          style={{
            position: "absolute",
            top: -3,
            right: -3,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 4,
            borderRadius: 9999,
            backgroundColor: ctx.T.error,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: ctx.T.onError, fontSize: 10, fontWeight: "700" }}>{E.unreadAlertCount}</Text>
        </View>
      )}
    </Pressable>
  );

  const renderSidebarLink = (item: { key: string; title: string; icon: any; tab: string }) => {
    const active = sub === item.key;
    const webProps = Platform.OS === "web" && active ? ({ "aria-current": "page" } as any) : {};
    return (
      <Pressable
        key={item.key}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        {...webProps}
        onPress={() => openMoreItem(item)}
        style={{
          paddingHorizontal: 12,
          paddingVertical: 9,
          borderRadius: RADII.default,
          backgroundColor: active ? ctx.T.primaryContainer : "transparent",
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
        }}
      >
        <item.icon size={17} color={active ? ctx.T.onPrimaryContainer : ctx.T.onSurfaceVariant} />
        <Text style={{ ...TYPOGRAPHY.labelSm, color: active ? ctx.T.onPrimaryContainer : ctx.T.onSurfaceVariant }}>
          {item.title}
        </Text>
      </Pressable>
    );
  };

  return (
    <BiometricLockGate ctx={ctx} enabled={E.biometricLockEnabled} onSignOut={() => void E.logout()}>
      <SafeAreaView style={ctx.s.safe} edges={["top", "left", "right"]}>
        <StatusBar barStyle={ctx.T.name === "dark" ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />
        <View style={ctx.s.bg}>
          <AmbientOrbs ctx={ctx} />
          {Platform.OS === "web" && ctx.layout.isDesktop && (
            <a href="#main-content" className="fs-skip-link">Skip to content</a>
          )}

          <View style={ctx.s.phoneShell}>
            {/* Desktop Left Glass Sidebar */}
            {ctx.layout.isDesktop && (
              <View style={[ctx.s.desktopSidebar, webGlassNav]}>
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 18 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6, paddingTop: 4 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <FinsightLogo size={36} theme={E.themeName} animated />
                      <Text style={ctx.s.brand}>Finsight</Text>
                    </View>
                    {E.syncing && !E.offline && <Badge ctx={ctx} label="Syncing" tone="primary" />}
                  </View>

                  <WebNavTag aria-label="Primary" style={{ gap: 4, display: "flex", flexDirection: "column" }}>
                    {TABS.map((t) => {
                      const active = E.tab === t.name && !sub;
                      const webProps = Platform.OS === "web" && active ? ({ "aria-current": "page" } as any) : {};
                      return (
                        <Pressable
                          key={t.name}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          {...webProps}
                          onPress={() => { E.setTab(t.name as Tab); E.setSubpage(""); }}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                            borderRadius: RADII.default,
                            backgroundColor: active ? ctx.T.primaryContainer : "transparent",
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 12,
                          }}
                        >
                          <t.icon size={19} color={active ? ctx.T.onPrimaryContainer : ctx.T.onSurfaceVariant} />
                          <Text style={{ ...TYPOGRAPHY.labelLg, color: active ? ctx.T.onPrimaryContainer : ctx.T.onSurfaceVariant }}>
                            {t.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </WebNavTag>

                  <WebNavTag aria-label="Ledger and tools" style={{ gap: 2, paddingTop: 10, borderTopWidth: 1, borderTopColor: ctx.T.divider, display: "flex", flexDirection: "column" }}>
                    <Text style={[ctx.s.meta, { fontSize: 11, fontWeight: "700", paddingHorizontal: 12, marginBottom: 4, letterSpacing: 0.6 }]}>TOOLS</Text>
                    {DESKTOP_TOOLS_LINKS.map(renderSidebarLink)}
                  </WebNavTag>

                  <WebNavTag aria-label="Workspace" style={{ gap: 2, paddingTop: 10, borderTopWidth: 1, borderTopColor: ctx.T.divider, display: "flex", flexDirection: "column" }}>
                    <Text style={[ctx.s.meta, { fontSize: 11, fontWeight: "700", paddingHorizontal: 12, marginBottom: 4, letterSpacing: 0.6 }]}>WORKSPACE</Text>
                    {DESKTOP_WORKSPACE_LINKS.map(renderSidebarLink)}
                  </WebNavTag>
                </ScrollView>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Quick Add"
                  onPress={() => E.openQuickAdd("")}
                  style={[ctx.s.save, { marginTop: 0 }]}
                >
                  <Plus size={17} color={PURE_WHITE} />
                  <Text style={ctx.s.saveText}>Quick Add</Text>
                </Pressable>
              </View>
            )}

            {/* Main Column (Desktop Workspace or Mobile Shell) */}
            <View style={ctx.layout.isDesktop ? ctx.s.desktopWorkspace : { flex: 1 }}>
              {/* Top Glass Chrome */}
              {ctx.layout.isDesktop ? (
                <WebHeaderTag style={[ctx.s.top, webGlassNav, { justifyContent: "space-between", display: "flex", flexDirection: "row", alignItems: "center" }]}>
                  <Text style={ctx.s.h1}>{sub || E.tab}</Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Search workspace"
                      onPress={() => { E.setTab("Activity"); E.setSubpage("Search"); }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: RADII.full,
                        backgroundColor: ctx.T.surfaceContainerLow,
                        borderWidth: 1,
                        borderColor: ctx.T.outlineVariant,
                      }}
                    >
                      <Search size={16} color={ctx.T.onSurfaceVariant} />
                      <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurfaceVariant }}>Search · ⌘K</Text>
                    </Pressable>
                    {notificationBell}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Open account menu"
                      style={ctx.s.avatar}
                      onPress={() => E.setMoreOpen(true)}
                    >
                      <Text style={{ color: PURE_WHITE, fontWeight: "700", fontSize: 13 }}>{initials}</Text>
                    </Pressable>
                  </View>
                </WebHeaderTag>
              ) : (
                <WebHeaderTag style={[ctx.s.top, webGlassNav, { display: "flex", flexDirection: "row", alignItems: "center" }]}>
                  {sub ? (
                    <Pressable accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minHeight: 40 }} onPress={E.goBack}>
                      <ChevronLeft size={20} color={ctx.T.link} />
                      <Text style={[TYPOGRAPHY.labelLg, { color: ctx.T.link }]} numberOfLines={1}>Back to {E.backLabel}</Text>
                    </Pressable>
                  ) : (
                    <>
                      <FinsightLogo size={ctx.layout.isCompact ? 32 : 36} theme={E.themeName} animated />
                      <Text style={ctx.s.brand} numberOfLines={1}>Finsight</Text>
                      {E.syncing && !E.offline && <Badge ctx={ctx} label="Syncing" tone="primary" />}
                      <View style={{ flex: 1, minWidth: 4 }} />
                    </>
                  )}
                  <Pressable accessibilityRole="button" accessibilityLabel="Search workspace" style={ctx.s.topButton} onPress={() => { E.setTab("Activity"); E.setSubpage("Search"); }}>
                    <Search size={18} color={ctx.T.onSurface} />
                  </Pressable>
                  {notificationBell}
                  <Pressable accessibilityRole="button" accessibilityLabel="Open menu" style={ctx.s.avatar} onPress={() => E.setMoreOpen(true)}>
                    <Text style={{ color: PURE_WHITE, fontWeight: "700", fontSize: 12 }}>{initials}</Text>
                  </Pressable>
                </WebHeaderTag>
              )}

              <WebMainTag id="main-content" tabIndex={-1} style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, outline: "none" }}>
                <ScrollView contentContainerStyle={[ctx.s.content, ctx.layout.isDesktop ? ctx.s.desktopContentWrap : null]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                  {E.offline && (
                    <Pressable accessibilityRole="button" accessibilityLabel="Retry workspace sync" onPress={() => { void E.refreshCloud(); }}>
                      <Glass ctx={ctx} tone="errorContainer" style={{ marginBottom: 14 }}>
                        <Text style={[ctx.s.title, { color: ctx.T.onErrorContainer }]}>Offline mode · read only</Text>
                        <Text style={[ctx.s.meta, { marginTop: 3, color: ctx.T.onErrorContainer }]}>Showing saved data. Reconnect and tap here to sync before editing.</Text>
                      </Glass>
                    </Pressable>
                  )}
                  {sub ? (
                    <>
                      {ctx.layout.isDesktop && (
                        <Pressable accessibilityRole="button" style={ctx.s.backButton} onPress={E.goBack}>
                          <ChevronLeft size={15} color={ctx.T.link} />
                          <Text style={ctx.s.link}>Back to {E.backLabel}</Text>
                        </Pressable>
                      )}
                      {renderSub()}
                    </>
                  ) : Platform.OS === "web" ? (
                    <View style={{ position: "relative" }}>
                      {mountedTabs.map((tabName) => (
                        <SpaWebView key={tabName} active={E.tab === tabName}>
                          {renderTabByName(tabName)}
                        </SpaWebView>
                      ))}
                    </View>
                  ) : (
                    renderTabByName(E.tab)
                  )}
                  <View style={{ height: ctx.layout.isDesktop ? 48 : ctx.layout.isShort ? 136 : 160 }} />
                </ScrollView>
              </WebMainTag>

              {!!E.toast && (
                <View pointerEvents="box-none" accessibilityLiveRegion="polite" style={{ position: "absolute", bottom: ctx.layout.isDesktop ? 24 : ctx.layout.isShort ? 84 : 96, left: ctx.layout.pad, right: ctx.layout.pad, alignItems: "center", zIndex: 10 }}>
                  <View style={{ backgroundColor: PALETTE.emeraldPrimary, borderColor: "rgba(255,255,255,0.28)", borderWidth: 1, borderRadius: 9999, paddingVertical: 10, paddingHorizontal: 16, maxWidth: 480, flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <Text style={{ ...TYPOGRAPHY.labelSm, color: PURE_WHITE, textAlign: "center", flexShrink: 1 }}>{E.toast}</Text>
                    {!!E.lastUndo && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Undo ${E.lastUndo.label}`}
                        onPress={() => void E.undoLastAction()}
                        style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(255,255,255,0.22)", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999 }}
                      >
                        <Undo2 size={13} color={PURE_WHITE} />
                        <Text style={{ ...TYPOGRAPHY.labelSm, color: PURE_WHITE }}>Undo</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              )}

              {/* Mobile/Tablet Floating Add Button + Bottom Tab Dock */}
              {!ctx.layout.isDesktop && (
                <>
                  <Pressable accessibilityRole="button" accessibilityLabel="Quick Add" style={ctx.s.fab} onPress={() => E.openQuickAdd("")}>
                    <LinearGradient colors={ctx.T.fabGrad as any} style={ctx.s.fabGrad}>
                      <Plus size={17} color={ctx.T.fabText} />
                      <Text style={ctx.s.fabText}>{ctx.layout.isCompact ? "Add" : "Quick Add"}</Text>
                    </LinearGradient>
                  </Pressable>

                  <WebNavTag aria-label="Primary" pointerEvents="box-none" style={ctx.s.navOuter}>
                    <View style={[ctx.s.navWrap, webGlassNav]}>
                      {Platform.OS === "android" ? (
                        <View style={ctx.s.nav}>{navItems}</View>
                      ) : (
                        <BlurView intensity={68} tint={ctx.T.name as any} style={ctx.s.nav}>{navItems}</BlurView>
                      )}
                    </View>
                  </WebNavTag>
                </>
              )}
            </View>
          </View>

          {/* Desktop Account Popover vs Mobile Menu Sheet */}
          {Platform.OS === "web" ? (
            <AdaptiveDialog
              visible={E.moreOpen}
              onClose={() => E.setMoreOpen(false)}
              title={ctx.layout.isDesktop ? "Account" : "Menu"}
              subtitle={E.profile?.email}
              ctx={ctx}
              maxWidth={ctx.layout.isDesktop ? 400 : 440}
            >
              <Pressable accessibilityRole="button" onPress={() => { E.setMoreOpen(false); E.setSubpage("Settings"); }} style={[ctx.s.profileCard, { borderRadius: RADII.md, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant }]}>
                <View style={ctx.s.profileAvatar}><Text style={{ color: PURE_WHITE, fontWeight: "700" }}>{initials}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={ctx.s.title}>{E.profile?.fullName}</Text>
                  <Text style={ctx.s.meta}>{E.profile?.email}</Text>
                </View>
                <Badge ctx={ctx} label="Settings" tone="primary" />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                style={ctx.s.moreRow}
                onPress={() => { void E.toggleTheme(); }}
              >
                <View style={ctx.s.moreIcon}>
                  {E.themeName === "dark" ? <Sun size={16} color={ctx.T.onPrimaryContainer} /> : <Moon size={16} color={ctx.T.onPrimaryContainer} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={ctx.s.title}>Appearance</Text>
                  <Text style={ctx.s.meta}>{E.themeName === "dark" ? "Dark mode · tap to switch to light" : "Light mode · tap to switch to dark"}</Text>
                </View>
              </Pressable>

              {ctx.layout.isDesktop ? (
                <>
                  <Pressable accessibilityRole="button" style={ctx.s.moreRow} onPress={() => openMoreItem({ key: "Subscription", title: "Subscription" })}>
                    <View style={ctx.s.moreIcon}><CreditCard size={16} color={ctx.T.onPrimaryContainer} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Subscription</Text>
                      <Text style={ctx.s.meta}>Current plan: {E.subscription.plan.toUpperCase()}</Text>
                    </View>
                    <ChevronLeft size={15} color={ctx.T.outline} style={{ transform: [{ rotate: "180deg" }] }} />
                  </Pressable>
                  <Pressable accessibilityRole="button" style={ctx.s.moreRow} onPress={() => openMoreItem({ key: "Help & support", title: "Help & support" })}>
                    <View style={ctx.s.moreIcon}><CircleHelp size={16} color={ctx.T.onPrimaryContainer} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>Help & support</Text>
                      <Text style={ctx.s.meta}>FAQ & system diagnostics</Text>
                    </View>
                    <ChevronLeft size={15} color={ctx.T.outline} style={{ transform: [{ rotate: "180deg" }] }} />
                  </Pressable>
                </>
              ) : (
                MORE_GROUPS.map((group) => (
                  <View key={group.heading} style={{ marginTop: 10 }}>
                    <Text style={[ctx.s.meta, { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, marginBottom: 4, paddingHorizontal: 4 }]}>{group.heading.toUpperCase()}</Text>
                    {group.items.map((item) => (
                      <Pressable key={item.key} accessibilityRole="button" style={ctx.s.moreRow} onPress={() => openMoreItem(item)}>
                        <View style={ctx.s.moreIcon}><item.icon size={16} color={ctx.T.onPrimaryContainer} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={ctx.s.title}>{item.title}</Text>
                          <Text style={ctx.s.meta}>{item.desc}</Text>
                        </View>
                        <ChevronLeft size={15} color={ctx.T.outline} style={{ transform: [{ rotate: "180deg" }] }} />
                      </Pressable>
                    ))}
                  </View>
                ))
              )}

              <Pressable accessibilityRole="button" style={[ctx.s.deleteButton, { marginTop: 14 }]} onPress={() => { E.setMoreOpen(false); void E.logout(); }}>
                <Text style={{ ...TYPOGRAPHY.labelLg, color: ctx.T.onErrorContainer }}>Sign out</Text>
              </Pressable>
            </AdaptiveDialog>
          ) : (
            <Modal visible={E.moreOpen} transparent animationType="fade" onRequestClose={() => E.setMoreOpen(false)}>
              <View style={ctx.s.moreModalRoot}>
                <Pressable style={ctx.s.moreScrim} onPress={() => E.setMoreOpen(false)} />
                <View style={ctx.s.morePanel}>
                  <View style={[ctx.s.herotop, { marginBottom: 10 }]}>
                    <Text style={ctx.s.modalTitle}>Menu</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={() => E.setMoreOpen(false)} hitSlop={10}><X size={18} color={ctx.T.onSurfaceVariant} /></Pressable>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => { E.setMoreOpen(false); E.setSubpage("Settings"); }} style={[ctx.s.profileCard, { borderRadius: RADII.md, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.outlineVariant }]}>
                    <View style={ctx.s.profileAvatar}><Text style={{ color: PURE_WHITE, fontWeight: "700" }}>{initials}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>{E.profile?.fullName}</Text>
                      <Text style={ctx.s.meta}>{E.profile?.email}</Text>
                    </View>
                    <Badge ctx={ctx} label="Edit" tone="primary" />
                  </Pressable>
                  <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
                    <Pressable accessibilityRole="button" style={ctx.s.moreRow} onPress={() => { void E.toggleTheme(); }}>
                      <View style={ctx.s.moreIcon}>
                        {E.themeName === "dark" ? <Sun size={16} color={ctx.T.onPrimaryContainer} /> : <Moon size={16} color={ctx.T.onPrimaryContainer} />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={ctx.s.title}>Appearance</Text>
                        <Text style={ctx.s.meta}>{E.themeName === "dark" ? "Dark mode" : "Light mode"}</Text>
                      </View>
                    </Pressable>
                    {MORE_GROUPS.map((group) => (
                      <View key={group.heading} style={{ marginTop: 8 }}>
                        <Text style={[ctx.s.meta, { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, marginBottom: 4, paddingHorizontal: 4 }]}>{group.heading.toUpperCase()}</Text>
                        {group.items.map((item) => (
                          <Pressable key={item.key} accessibilityRole="button" style={ctx.s.moreRow} onPress={() => openMoreItem(item)}>
                            <View style={ctx.s.moreIcon}><item.icon size={16} color={ctx.T.onPrimaryContainer} /></View>
                            <View style={{ flex: 1 }}>
                              <Text style={ctx.s.title}>{item.title}</Text>
                              <Text style={ctx.s.meta}>{item.desc}</Text>
                            </View>
                            <ChevronLeft size={15} color={ctx.T.outline} style={{ transform: [{ rotate: "180deg" }] }} />
                          </Pressable>
                        ))}
                      </View>
                    ))}
                    <Pressable accessibilityRole="button" style={[ctx.s.deleteButton, { marginTop: 12 }]} onPress={() => { E.setMoreOpen(false); void E.logout(); }}>
                      <Text style={{ ...TYPOGRAPHY.labelLg, color: ctx.T.onErrorContainer }}>Sign out</Text>
                    </Pressable>
                  </ScrollView>
                </View>
              </View>
            </Modal>
          )}

          {/* Global cross-platform confirmation dialog */}
          {!!E.confirmModal && (
            <ConfirmDialog
              visible={Boolean(E.confirmModal)}
              onClose={() => E.setConfirmModal(null)}
              title={E.confirmModal.title}
              message={E.confirmModal.message}
              ctx={ctx}
              actions={E.confirmModal.actions}
            />
          )}

          {/* Quick Add modal with live Thought Catcher */}
          <QuickAddSheet E={E} ctx={ctx} />

          {/* First-time onboarding */}
          <OnboardingFlow ctx={ctx} e={E} visible={!E.onboardingCompleted && Boolean(E.profile?.fullName)} onDone={() => E.setOnboardingCompleted(true)} />

          {/* Startup SMS parsing prompt */}
          <StartupSmsPrompt E={E} ctx={ctx} />
        </View>
      </SafeAreaView>
    </BiometricLockGate>
  );
}

function SpaWebView({ active, children }: { active: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.inert = !active;
  }, [active]);
  const DivTag = "div" as any;
  return (
    <DivTag
      ref={ref}
      className={active ? "fs-spa-view" : "fs-spa-view inactive"}
      aria-hidden={active ? "false" : "true"}
    >
      {children}
    </DivTag>
  );
}

function QuickAddSheet({ E, ctx }: { E: Engine; ctx: Ctx }) {
  const [thought, setThought] = useState("");
  const [kind, setKind] = useState<string>("Expense");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [currentValue, setCurrentValue] = useState("");
  const [extra, setExtra] = useState("");
  const [priority, setPriority] = useState("Important");
  const [sourceId, setSourceId] = useState(E.accounts[0]?.id || "");
  const [destinationId, setDestinationId] = useState(E.accounts.find((a) => a.id !== sourceId)?.id || "");
  const [goalId, setGoalId] = useState(E.goals[0]?.id || "");
  const [currency, setCurrency] = useState(E.currency);
  const [receivedAmount, setReceivedAmount] = useState("");
  const [date, setDate] = useState(ctx.iso());
  const [note, setNote] = useState("");
  const [merchant, setMerchant] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState(false);

  const frequentThoughts = useMemo(() => buildFrequentThoughts(E.tx).slice(0, 3), [E.tx]);
  const parsedThought = useMemo(() => parseUserThought(thought, E.accounts), [thought, E.accounts]);
  const activeGoals = useMemo(() => E.goals.filter((g) => !g.isCompleted), [E.goals]);
  const selectedGoal = useMemo(
    () => activeGoals.find((g) => g.id === goalId) || activeGoals[0],
    [activeGoals, goalId],
  );

  const expenseCats = useMemo(() => {
    const fromDb = E.categories.filter((c) => c.type === "expense").map((c) => c.name);
    return [...new Set([...fromDb, "Food & Dining", "Transport", "Shopping", "Bills & Utilities", "Healthcare", "Entertainment", "Other"])].slice(0, 8);
  }, [E.categories]);

  const incomeCats = useMemo(() => {
    const fromDb = E.categories.filter((c) => c.type === "income").map((c) => c.name);
    return [...new Set([...fromDb, "Salary", "Freelance", "Interest", "Gift", "Other Income"])].slice(0, 6);
  }, [E.categories]);

  useEffect(() => {
    if (!E.quickOpen) return;
    if (E.quickThoughtSeed) {
      applyThoughtText(E.quickThoughtSeed);
      E.setQuickThoughtSeed("");
      setRestoredDraft(false);
      return;
    }
    let active = true;
    void loadQuickAddDraft().then((draft) => {
      if (!active || !draft) return;
      if (draft.thought || draft.name || draft.amount) {
        setThought(draft.thought);
        setKind(draft.kind === "Due" ? "Lending" : draft.kind || "Expense");
        setName(draft.name);
        setAmount(draft.amount);
        setCurrentValue(draft.currentValue);
        setExtra(draft.extra);
        setPriority(draft.priority || "Important");
        setCurrency(draft.currency || E.currency);
        setRestoredDraft(true);
      }
    });
    return () => { active = false; };
  }, [E.quickOpen, E.quickThoughtSeed]);

  useEffect(() => {
    if (!sourceId && E.accounts[0]?.id) {
      setSourceId(E.accounts[0].id);
      setDestinationId(E.accounts.find((a) => a.id !== E.accounts[0].id)?.id || "");
    }
  }, [E.accounts, sourceId]);

  useEffect(() => {
    if (!goalId && activeGoals[0]?.id) setGoalId(activeGoals[0].id);
  }, [activeGoals, goalId]);

  useEffect(() => {
    if (!E.quickOpen) return;
    const timer = setTimeout(() => {
      void saveQuickAddDraft({ thought, kind, name, amount, currentValue, extra, priority, currency });
    }, 180);
    return () => clearTimeout(timer);
  }, [E.quickOpen, thought, kind, name, amount, currentValue, extra, priority, currency]);

  const applyThoughtText = (text: string) => {
    setThought(text);
    const parsed = parseUserThought(text, E.accounts);
    if (!parsed) return;
    setKind(parsed.kind === "Due" ? "Lending" : parsed.kind);
    if (parsed.name) setName(parsed.name);
    if (parsed.amount) setAmount(parsed.amount);
    if (parsed.extra) setExtra(parsed.extra);
    if (parsed.currency) setCurrency(parsed.currency);
    if (parsed.accountIdHint) setSourceId(parsed.accountIdHint);
    if (parsed.date) setDate(parsed.date);
    if (parsed.kind === "Goal contribution" && parsed.goalNameHint) {
      const hitGoal = activeGoals.find((g) => g.name.toLowerCase().includes(parsed.goalNameHint!.toLowerCase()));
      if (hitGoal) setGoalId(hitGoal.id);
    }
    setMerchant(parsed.merchant || "");
    setTags(parsed.tags || []);
  };

  const clearFields = () => {
    setThought("");
    setName("");
    setAmount("");
    setCurrentValue("");
    setExtra("");
    setReceivedAmount("");
    setNote("");
    setMerchant("");
    setTags([]);
    setDate(ctx.iso());
    setMoreOpen(false);
    setRestoredDraft(false);
    void saveQuickAddDraft(null);
  };

  const sourceAccount = E.accounts.find((account) => account.id === sourceId);
  const destinationAccount = E.accounts.find((account) => account.id === destinationId);
  const accountBasedKind = ["Expense", "Income"].includes(kind);
  const amountCurrency = kind === "Goal contribution" && selectedGoal
    ? selectedGoal.currency
    : ["Expense", "Income", "Transfer"].includes(kind) || (kind === "Bill" && sourceAccount)
      ? sourceAccount?.currency || E.currency
      : currency;
  const accountLabel = (account: (typeof E.accounts)[number]) => formatAccountLabel(account, E.accounts);
  const KINDS = ["Expense", "Income", "Transfer", "Lending", "Bill", "Goal contribution", "Goal", "Investment"];
  const close = () => { E.setQuickOpen(false); };
  const save = () => {
    const effectiveName = kind === "Goal contribution" ? (selectedGoal?.name || name) : name;
    E.quickAdd({
      kind: kind as any,
      name: effectiveName,
      amount: Number(amount) || 0,
      currentValue: Number(currentValue) || undefined,
      extra,
      priority: priority as any,
      date,
      note,
      accountId: sourceId,
      toAccountId: destinationId,
      goalId: selectedGoal?.id,
      toAmount: Number(receivedAmount) || undefined,
      exchangeRate: sourceAccount && destinationAccount && destinationAccount.currency !== sourceAccount.currency && Number(receivedAmount) > 0 ? Number(receivedAmount) / Number(amount) : undefined,
      currency: amountCurrency,
      merchant,
      tags,
      category: kind === "Bill" ? "Bills & Utilities" : undefined,
    });
    clearFields();
  };
  const validAmount = Number.isFinite(Number(amount)) && Number(amount) > 0;
  const transferNeedsReceivedAmount = sourceAccount && destinationAccount && sourceAccount.currency !== destinationAccount.currency;
  const canSave = validAmount
    && (kind === "Goal contribution" ? Boolean(selectedGoal) : kind === "Transfer" ? true : Boolean(name.trim()))
    && !(accountBasedKind && !sourceAccount)
    && (kind !== "Transfer" || Boolean(sourceAccount && destinationAccount && sourceAccount.id !== destinationAccount.id
      && (!transferNeedsReceivedAmount || (Number.isFinite(Number(receivedAmount)) && Number(receivedAmount) > 0))));

  const body = (
    <>
      <View style={{ marginBottom: 12, padding: 12, borderRadius: RADII.md, borderWidth: 1, borderColor: ctx.T.edgeStrong, backgroundColor: ctx.T.glassEmerald }}>
        <View style={[ctx.s.herotop, { marginBottom: 6 }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Plus size={15} color={ctx.T.link} />
            <Text style={[ctx.s.meta, { color: ctx.T.link, fontWeight: "700" }]}>Thought Catcher · Smart Entry</Text>
          </View>
          {(restoredDraft || thought || name || amount) ? (
            <Pressable accessibilityRole="button" onPress={clearFields}>
              <Text style={ctx.s.link}>{restoredDraft ? "Draft restored · Clear" : "Clear"}</Text>
            </Pressable>
          ) : null}
        </View>
        <TextInput
          accessibilityLabel="Quick entry text"
          value={thought}
          onChangeText={applyThoughtText}
          autoFocus={Platform.OS === "web"}
          returnKeyType="done"
          onSubmitEditing={() => { if (canSave) save(); }}
          placeholder="e.g. “Coffee 180”, “Maya owes me 1500”, “Rent 18000 monthly”"
          placeholderTextColor={ctx.T.outline}
          style={[ctx.s.input, { marginBottom: parsedThought ? 6 : 0 }]}
        />
        {!!parsedThought && (
          <View style={{ gap: 4 }}>
            <Text style={ctx.s.meta}>
              Interpreted: {parsedThought.kind === "Due" ? "Lending" : parsedThought.kind}{parsedThought.extra ? ` · ${parsedThought.extra}` : ""}{parsedThought.amount ? ` · ${parsedThought.currency || amountCurrency} ${parsedThought.amount}` : ""}
            </Text>
            {parsedThought.confidence === "partial" && parsedThought.uncertaintyReasons?.length > 0 && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, padding: 8, borderRadius: RADII.sm, backgroundColor: ctx.T.surfaceContainerLow, borderWidth: 1, borderColor: ctx.T.warning }}>
                <AlertTriangle size={14} color={ctx.T.warning} />
                <Text style={[ctx.s.meta, { flex: 1, color: ctx.T.onSurface }]}>
                  Review needed: {parsedThought.uncertaintyReasons.join(" ")}
                </Text>
              </View>
            )}
          </View>
        )}
        {!!frequentThoughts.length && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {frequentThoughts.map((chip) => (
              <Pressable
                key={chip.label}
                accessibilityRole="button"
                onPress={() => applyThoughtText(`${chip.name} ${chip.amount}`)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: RADII.full,
                  borderWidth: 1,
                  borderColor: ctx.T.outlineVariant,
                  backgroundColor: ctx.T.surface,
                }}
              >
                <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>{chip.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <Chips ctx={ctx} options={KINDS} value={kind} onChange={(k) => { setKind(k); setExtra(""); setCurrency(E.currency); setReceivedAmount(""); }} />

      <Text style={[ctx.s.meta, { marginBottom: 4, color: ctx.T.onSurface, fontWeight: "600" }]}>Amount</Text>
      <View style={ctx.s.amountBox}>
        <Text style={{ ...TYPOGRAPHY.monoMd, color: ctx.T.link, fontWeight: "700" }}>{amountCurrency}</Text>
        <TextInput accessibilityLabel="Amount" value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" placeholderTextColor={ctx.T.outline} style={ctx.s.amountInput} />
      </View>

      {kind === "Goal contribution" ? (
        <View style={{ marginBottom: 10 }}>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Target Goal</Text>
          {activeGoals.length ? (
            <>
              <Chips
                ctx={ctx}
                options={activeGoals.map((g) => g.name)}
                value={selectedGoal?.name || ""}
                onChange={(label) => setGoalId(activeGoals.find((g) => g.name === label)?.id || "")}
              />
              {!!selectedGoal && (
                <Text style={ctx.s.meta}>
                  Saved {ctx.money(selectedGoal.saved, selectedGoal.currency)} of {ctx.money(selectedGoal.target, selectedGoal.currency)} ({ctx.money(Math.max(0, selectedGoal.target - selectedGoal.saved), selectedGoal.currency)} remaining)
                </Text>
              )}
            </>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setKind("Goal")} style={{ paddingVertical: 6 }}>
              <Text style={ctx.s.link}>No active goals yet. Create your first goal →</Text>
            </Pressable>
          )}
        </View>
      ) : kind !== "Transfer" ? (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 4, color: ctx.T.onSurface, fontWeight: "600" }]}>
            {kind === "Lending" ? "Person or entity" : kind === "Bill" ? "Bill name" : kind === "Goal" ? "Goal name" : kind === "Investment" ? "Investment / asset name" : "Description / payee"}
          </Text>
          <TextInput
            accessibilityLabel={kind === "Lending" ? "Person or entity" : "Item name or description"}
            value={name}
            onChangeText={setName}
            placeholder={kind === "Lending" ? "e.g. Maya" : kind === "Bill" ? "e.g. Apartment Rent" : kind === "Goal" ? "e.g. Emergency Fund" : kind === "Investment" ? "e.g. Nifty 50 Index ETF" : "e.g. Groceries at Market"}
            placeholderTextColor={ctx.T.outline}
            style={ctx.s.input}
          />
        </>
      ) : (
        <Field ctx={ctx} label="Transfer description (optional)" value={name} onChangeText={setName} placeholder="e.g. Card payment or savings transfer" />
      )}

      {(accountBasedKind || kind === "Bill") && (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>{kind === "Bill" ? "Payment account (optional)" : "Account"}</Text>
          {E.accounts.length ? (
            <Chips
              ctx={ctx}
              options={E.accounts.map(accountLabel)}
              value={sourceAccount ? accountLabel(sourceAccount) : ""}
              onChange={(label) => {
                const account = E.accounts.find((item) => accountLabel(item) === label);
                setSourceId(account?.id || "");
                if (account?.id === destinationId) setDestinationId(E.accounts.find((item) => item.id !== account.id)?.id || "");
              }}
            />
          ) : (
            <View style={{ marginBottom: 10 }}>
              <Text style={ctx.s.meta}>No account yet.</Text>
              <Pressable accessibilityRole="button" onPress={() => { close(); E.setTab("Activity"); E.setActivityView("accounts"); }} style={{ paddingVertical: 6 }}>
                <Text style={ctx.s.link}>Create an account first →</Text>
              </Pressable>
            </View>
          )}
        </>
      )}

      {kind === "Investment" && (
        <>
          <Field ctx={ctx} label="Current manual value (optional — defaults to invested amount)" value={currentValue} onChangeText={setCurrentValue} placeholder="Current market valuation" keyboardType="decimal-pad" />
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Asset class</Text>
          <Chips ctx={ctx} options={["Mutual fund", "Stocks", "ETF", "Gold", "FD"]} value={extra || "Mutual fund"} onChange={setExtra} />
        </>
      )}
      {kind === "Lending" && (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Direction</Text>
          <Chips ctx={ctx} options={["I owe", "Owed to me"]} value={extra || "I owe"} onChange={setExtra} />
        </>
      )}
      {kind === "Expense" && (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Category</Text>
          <Chips ctx={ctx} options={expenseCats} value={extra} onChange={setExtra} />
        </>
      )}
      {kind === "Income" && (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Category</Text>
          <Chips ctx={ctx} options={incomeCats} value={extra} onChange={setExtra} />
        </>
      )}
      {kind === "Bill" && (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Recurrence</Text>
          <Chips ctx={ctx} options={["Weekly", "Monthly", "Quarterly", "Yearly"]} value={extra || "Monthly"} onChange={setExtra} />
        </>
      )}
      {kind === "Goal" && (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 4, fontWeight: "600" }]}>Goal priority</Text>
          <Chips ctx={ctx} options={["Essential", "Important", "Flexible"]} value={priority} onChange={setPriority} />
        </>
      )}

      {kind === "Transfer" && (
        <>
          {E.accounts.length < 2 ? (
            <View style={{ marginBottom: 10 }}>
              <Text style={[ctx.s.meta, { color: ctx.T.warning }]}>Transfers require two different accounts.</Text>
              <Pressable accessibilityRole="button" onPress={() => { close(); E.setTab("Activity"); E.setActivityView("accounts"); }} style={{ paddingVertical: 6 }}>
                <Text style={ctx.s.link}>Add another account →</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={[ctx.s.meta, { fontWeight: "600" }]}>From account</Text>
              <Chips ctx={ctx} options={E.accounts.map(accountLabel)} value={sourceAccount ? accountLabel(sourceAccount) : ""} onChange={(label) => { const id = E.accounts.find((a) => accountLabel(a) === label)?.id || ""; setSourceId(id); if (destinationId === id) setDestinationId(E.accounts.find((a) => a.id !== id)?.id || ""); }} />
              <Text style={[ctx.s.meta, { fontWeight: "600" }]}>To account</Text>
              <Chips ctx={ctx} options={E.accounts.filter((a) => a.id !== sourceId).map(accountLabel)} value={destinationAccount ? accountLabel(destinationAccount) : ""} onChange={(label) => setDestinationId(E.accounts.find((a) => a.id !== sourceId && accountLabel(a) === label)?.id || "")} />
              {sourceAccount && destinationAccount && sourceAccount.currency !== destinationAccount.currency && (
                <>
                  <View style={ctx.s.amountBox}><Text style={{ ...TYPOGRAPHY.monoMd, color: ctx.T.link, fontWeight: "700" }}>{destinationAccount.currency}</Text><TextInput value={receivedAmount} onChangeText={setReceivedAmount} placeholder="Amount received" keyboardType="decimal-pad" placeholderTextColor={ctx.T.outline} style={ctx.s.amountInput} /></View>
                  {!!Number(receivedAmount) && !!Number(amount) && <Text style={ctx.s.meta}>Rate: 1 {sourceAccount.currency} = {(Number(receivedAmount) / Number(amount)).toFixed(6)} {destinationAccount.currency}</Text>}
                </>
              )}
            </>
          )}
        </>
      )}

      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginVertical: 4 }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen((v) => !v)} style={{ paddingVertical: 6 }}>
          <Text style={ctx.s.link}>
            {moreOpen
              ? "Hide extra details"
              : `${kind === "Lending" || kind === "Bill" ? "Due date" : kind === "Goal" ? "Target date" : "Date"} (${ctx.fmtDate(date)}) & details`}
          </Text>
        </Pressable>
        {(kind === "Expense" || kind === "Income" || kind === "Transfer") && (
          <Pressable accessibilityRole="button" onPress={() => { E.setQuickOpen(false); E.setSubpage("Add transaction"); }} style={{ paddingVertical: 6 }}>
            <Text style={ctx.s.meta}>Full form →</Text>
          </Pressable>
        )}
      </View>

      {moreOpen && (
        <View style={{ marginTop: 4 }}>
          <DateField ctx={ctx} label={kind === "Lending" || kind === "Bill" ? "Due date" : kind === "Goal" ? "Target date" : "Date"} value={date} onChangeText={setDate} />
          {(kind === "Expense" || kind === "Income") && (
            <Field ctx={ctx} label="Merchant / payee (optional)" value={merchant} onChangeText={setMerchant} placeholder="e.g. Swiggy, Amazon" />
          )}
          {!accountBasedKind && kind !== "Transfer" && kind !== "Goal contribution" && (
            <Field
              ctx={ctx}
              label="Currency (ISO)"
              value={currency}
              onChangeText={(value) => setCurrency(value.toUpperCase().slice(0, 3))}
              maxLength={3}
              placeholder="INR"
            />
          )}
          <Field ctx={ctx} label={kind === "Lending" ? "Settlement / agreement note" : "Note (optional)"} value={note} onChangeText={setNote} placeholder="Add a brief note" />
        </View>
      )}

      <Pressable accessibilityRole="button" style={[ctx.s.save, !canSave ? { opacity: 0.52 } : null]} disabled={!canSave} onPress={save}>
        <Text style={ctx.s.saveText}>Save {kind.toLowerCase()}</Text>
        <Plus size={17} color={PURE_WHITE} />
      </Pressable>
      <View style={{ height: 8 }} />
    </>
  );

  return (
    <AdaptiveDialog
      visible={E.quickOpen}
      onClose={close}
      title="Quick Add"
      subtitle="Log anything in seconds"
      ctx={ctx}
    >
      {body}
    </AdaptiveDialog>
  );
}

function AuthGate({ E, ctx }: { E: Engine; ctx: Ctx }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(E.authEmail || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [currency, setCurrency] = useState("INR");
  const [customCurrency, setCustomCurrency] = useState("");
  const mode = E.authMode === "signup" ? "signup" : E.authMode === "reset" ? "reset" : "login";
  const signup = mode === "signup";
  const resetting = mode === "reset";

  const activeCurrency = currency === "Other" ? customCurrency.toUpperCase() : currency;

  const submit = () => {
    E.setAuthError("");
    E.setAuthInfo("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) { E.setAuthError("Enter a valid email address."); return; }
    if (resetting) { void E.resetPassword(normalizedEmail); return; }
    if (signup) {
      const normalizedPhone = phone.trim().replace(/[\s().-]/g, "");
      if (!name.trim()) { E.setAuthError("Enter your name."); return; }
      if (!/^\+?[1-9]\d{6,14}$/.test(normalizedPhone)) { E.setAuthError("Enter a valid phone number."); return; }
      if (!/^[A-Z]{3}$/.test(activeCurrency)) { E.setAuthError("Enter a valid 3-letter ISO currency code."); return; }
      if (password.length < 8) { E.setAuthError("Use a password with at least 8 characters."); return; }
      void E.signUp({ fullName: name.trim(), email: normalizedEmail, phone: phone.trim(), currency: activeCurrency }, password);
      return;
    }
    if (!password) { E.setAuthError("Enter your password."); return; }
    void E.signIn(normalizedEmail, password);
  };

  return (
    <SafeAreaView style={ctx.s.safe}>
        <StatusBar barStyle={ctx.T.name === "dark" ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={[ctx.s.bg, { alignItems: "center" }]}>
            <AmbientOrbs ctx={ctx} />
            <ScrollView style={{ width: "100%", maxWidth: 420 }} contentContainerStyle={[ctx.s.auth, { justifyContent: "center", minHeight: "100%" }]} keyboardShouldPersistTaps="handled">
              {/* Top Brand + Theme Toggle */}
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 24 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <FinsightLogo size={42} theme={E.themeName} animated />
                  <Text style={ctx.s.brand}>Finsight</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Toggle light and dark theme"
                  style={ctx.s.topButton}
                  onPress={E.toggleLocalTheme}
                >
                  {ctx.T.name === "dark" ? <Sun size={18} color={ctx.T.onSurface} /> : <Moon size={18} color={ctx.T.onSurface} />}
                </Pressable>
              </View>

              <View>
                <View style={{ marginBottom: 18 }}>
                  <Text accessibilityRole="header" style={ctx.s.h1}>
                    {signup ? "Create your account" : resetting ? "Reset password" : "Welcome back"}
                  </Text>
                  <Text style={[ctx.s.sub, { marginTop: 4 }]}>
                    {signup ? "Choose your currency and start tracking." : resetting ? "We'll send a recovery link to your email." : "Sign in to your personal finance workspace."}
                  </Text>
                </View>

                {E.deletionPending && (
                  <Glass ctx={ctx} tone="errorContainer" style={{ marginBottom: 16 }}>
                    <Text style={[ctx.s.title, { color: ctx.T.onErrorContainer }]}>Account scheduled for deletion</Text>
                    <Text style={[ctx.s.meta, { color: ctx.T.onErrorContainer, marginTop: 4 }]}>
                      Your account is inside the 7-day recovery window. Restore access now to keep your data.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={E.authBusy}
                      onPress={() => { void E.cancelAccountDeletion(); }}
                      style={[ctx.s.save, { marginTop: 12 }]}
                    >
                      <Text style={ctx.s.saveText}>{E.authBusy ? "Restoring…" : "Cancel scheduled deletion"}</Text>
                    </Pressable>
                  </Glass>
                )}

                <Glass ctx={ctx} style={{ borderRadius: RADII.lg }} contentStyle={{ padding: 20, gap: 14 }}>
                  {!resetting && (
                    <View
                      style={{
                        flexDirection: "row",
                        gap: 4,
                        padding: 4,
                        borderRadius: RADII.full,
                        backgroundColor: ctx.T.surfaceContainerLow,
                        borderWidth: 1,
                        borderColor: ctx.T.outlineVariant,
                      }}
                    >
                      {([["login", "Sign in"], ["signup", "Create account"]] as const).map(([key, label]) => {
                        const active = mode === key;
                        return (
                          <Pressable
                            key={key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => { E.setAuthError(""); E.setAuthInfo(""); E.setAuthMode(key); }}
                            style={{
                              flex: 1,
                              paddingVertical: 8,
                              borderRadius: RADII.full,
                              backgroundColor: active ? ctx.T.primary : "transparent",
                              alignItems: "center",
                            }}
                          >
                            <Text style={{ ...TYPOGRAPHY.labelSm, color: active ? ctx.T.onPrimary : ctx.T.onSurfaceVariant }}>{label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  {!E.cloud && (
                    <Text style={[ctx.s.help, { marginTop: 0 }]}>
                      Backend API URL (EXPO_PUBLIC_API_URL) is not configured.
                    </Text>
                  )}

                  {signup && (
                    <>
                      <View>
                        <Text style={[ctx.s.meta, { marginBottom: 4, color: ctx.T.onSurface, fontWeight: "600" }]}>Full name</Text>
                        <TextInput accessibilityLabel="Full name" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" textContentType="name" returnKeyType="next" placeholder="Aarav Mehta" placeholderTextColor={ctx.T.outline} style={[ctx.s.input, { marginBottom: 0 }]} />
                      </View>
                      <View>
                        <Text style={[ctx.s.meta, { marginBottom: 4, color: ctx.T.onSurface, fontWeight: "600" }]}>Phone number</Text>
                        <TextInput accessibilityLabel="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" returnKeyType="next" placeholder="+91 98765 43210" placeholderTextColor={ctx.T.outline} style={[ctx.s.input, { marginBottom: 0 }]} />
                      </View>
                    </>
                  )}

                  <View>
                    <Text style={[ctx.s.meta, { marginBottom: 4, color: ctx.T.onSurface, fontWeight: "600" }]}>Email</Text>
                    <View style={[ctx.s.input, { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 0 }]}>
                      <Mail size={17} color={ctx.T.onSurfaceVariant} />
                      <TextInput
                        accessibilityLabel="Email"
                        value={email}
                        onChangeText={setEmail}
                        autoCapitalize="none"
                        autoComplete="email"
                        keyboardType="email-address"
                        textContentType="emailAddress"
                        returnKeyType="next"
                        placeholder="you@example.com"
                        placeholderTextColor={ctx.T.outline}
                        style={{ flex: 1, color: ctx.T.onSurface, ...TYPOGRAPHY.bodyMd }}
                      />
                    </View>
                  </View>

                  {!resetting && (
                    <View>
                      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                        <Text style={[ctx.s.meta, { color: ctx.T.onSurface, fontWeight: "600" }]}>Password</Text>
                        {!signup && (
                          <Pressable accessibilityRole="button" disabled={E.authBusy} onPress={() => { E.setAuthError(""); E.setAuthInfo(""); E.setAuthMode("reset"); }}>
                            <Text style={ctx.s.link}>Forgot password?</Text>
                          </Pressable>
                        )}
                      </View>
                      <View style={[ctx.s.input, { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 0 }]}>
                        <Lock size={17} color={ctx.T.onSurfaceVariant} />
                        <TextInput
                          accessibilityLabel="Password"
                          value={password}
                          onChangeText={setPassword}
                          secureTextEntry={!showPassword}
                          autoCapitalize="none"
                          autoComplete={signup ? "new-password" : "current-password"}
                          textContentType={signup ? "newPassword" : "password"}
                          returnKeyType="done"
                          onSubmitEditing={submit}
                          placeholder={signup ? "Minimum 8 characters" : "Enter your password"}
                          placeholderTextColor={ctx.T.outline}
                          style={{ flex: 1, color: ctx.T.onSurface, ...TYPOGRAPHY.bodyMd }}
                        />
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                          accessibilityState={{ checked: showPassword }}
                          onPress={() => setShowPassword((v) => !v)}
                          hitSlop={8}
                        >
                          {showPassword ? <EyeOff size={17} color={ctx.T.onSurfaceVariant} /> : <Eye size={17} color={ctx.T.onSurfaceVariant} />}
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {signup && (
                    <View>
                      <Text style={[ctx.s.meta, { marginBottom: 2, color: ctx.T.onSurface, fontWeight: "600" }]}>Preferred currency</Text>
                      <Chips ctx={ctx} options={["INR", "USD", "EUR", "GBP", "AED", "SGD", "Other"]} value={currency} onChange={setCurrency} />
                      {currency === "Other" && (
                        <TextInput
                          accessibilityLabel="Other preferred currency code"
                          value={customCurrency}
                          onChangeText={(value) => setCustomCurrency(value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3))}
                          autoCapitalize="characters"
                          maxLength={3}
                          placeholder="3-letter ISO code (e.g. CAD)"
                          placeholderTextColor={ctx.T.outline}
                          style={[ctx.s.input, { marginBottom: 0 }]}
                        />
                      )}
                    </View>
                  )}

                  {!!E.authError && (
                    <View accessibilityRole="alert" style={{ padding: 12, borderRadius: RADII.default, borderWidth: 1, borderColor: ctx.T.error, backgroundColor: ctx.T.errorContainer }}>
                      <Text style={{ ...TYPOGRAPHY.bodySm, color: ctx.T.onErrorContainer, fontWeight: "600" }}>{E.authError}</Text>
                      {!!E.authRetryAfter && (
                        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onErrorContainer, marginTop: 4 }}>
                          Wait about {E.authRetryAfter} seconds before trying again.
                        </Text>
                      )}
                    </View>
                  )}

                  {!!E.authInfo && (
                    <View accessibilityRole="text" style={{ padding: 12, borderRadius: RADII.default, borderWidth: 1, borderColor: ctx.T.primary, backgroundColor: ctx.T.primaryContainer }}>
                      <Text style={{ ...TYPOGRAPHY.bodySm, color: ctx.T.onPrimaryContainer, fontWeight: "600" }}>{E.authInfo}</Text>
                    </View>
                  )}

                  {(E.authErrorCode === "EMAIL_NOT_VERIFIED" || E.authError.toLowerCase().includes("verify your email")) && (
                    <Pressable accessibilityRole="button" onPress={() => { void E.resendVerification(email); }} style={{ paddingVertical: 6 }}>
                      <Text style={[ctx.s.link, { textAlign: "center" }]}>Send another verification link</Text>
                    </Pressable>
                  )}

                  <Pressable
                    accessibilityRole="button"
                    style={[ctx.s.save, { marginTop: 2, opacity: E.authBusy || !E.cloud ? 0.55 : 1 }]}
                    disabled={E.authBusy || !E.cloud}
                    onPress={submit}
                  >
                    <Text style={ctx.s.saveText}>
                      {E.authBusy ? "Please wait…" : signup ? "Create account" : resetting ? "Send reset link" : "Sign in"}
                    </Text>
                  </Pressable>

                  {resetting && (
                    <GhostButton
                      ctx={ctx}
                      label="Back to sign in"
                      onPress={() => { E.setAuthError(""); E.setAuthInfo(""); setPassword(""); E.setAuthMode("login"); }}
                    />
                  )}
                </Glass>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
  );
}
