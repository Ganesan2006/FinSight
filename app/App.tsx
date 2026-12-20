// ============================================================
// FINANCE COPILOT — Personal Finance Manager (Expo SDK 51)
// iPhone Liquid Glass UI · Strict 60/30/10 White / Emerald / Obsidian
// 5 tabs: Spend · Due · Invest · Goal · Bill  (+ Quick Add FAB)
// Full supporting & system screen architecture.
// ============================================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StatusBar, Text, TextInput, useWindowDimensions, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import {
  ArrowLeftRight, Bell, ChevronLeft, CircleHelp, CreditCard, FileText, HandCoins,
  Plus, Search, Settings, ShieldCheck, Sparkles, Tags, Target, TrendingUp, Wallet, X,
} from "lucide-react-native";
import { Badge, Chips, Ctx, Glass } from "./src/components/glass/primitives";
import { AdaptiveDialog } from "./src/components/web/WebDialog";
import { WebSpinner } from "./src/components/web/WebSpinner";
import { StartupSmsPrompt } from "./src/components/sms/StartupSmsPrompt";
import { EMERALD, getLayoutInfo, makeGlassStyles, PURE_WHITE, themes } from "./src/theme/glass";
import { formatCurrency, localIsoDate } from "./src/lib/format";
import { useAppEngine, Engine, Tab } from "./src/lib/engine";
import { scheduleTask } from "./src/lib/webScheduling";
import { buildFrequentThoughts, loadQuickAddDraft, parseUserThought, saveQuickAddDraft } from "./src/lib/thoughtCatcher";
import { AccountsScreen, AddTransactionScreen, CategoriesScreen, ProviderSetupScreen, SpendTab, TransactionDetailScreen, TransactionsScreen } from "./src/screens/spend/SpendScreens";
import { DueDetailScreen, DueTab, AddDueScreen } from "./src/screens/due/DueScreens";
import { AddInvestmentScreen, InvestTab, InvestmentDetailScreen, PortfolioBreakdownScreen } from "./src/screens/invest/InvestScreens";
import { AddGoalScreen, GoalConflictScreen, GoalDetailScreen, GoalPriorityScreen, GoalScenarioScreen, GoalTab } from "./src/screens/goal/GoalScreens";
import { AddBillScreen, BillDetailScreen, BillTab } from "./src/screens/bill/BillScreens";
import { BudgetsScreen, DataScreen, ExchangeRatesScreen, HelpScreen, NotificationsScreen, ReportsScreen, SearchScreen, SettingsScreen, SubscriptionScreen } from "./src/screens/system/SystemScreens";

const iso = localIsoDate;
const fmtDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const TABS = [
  { name: "Spend", icon: Wallet },
  { name: "Due", icon: HandCoins },
  { name: "Invest", icon: TrendingUp },
  { name: "Goal", icon: Target },
  { name: "Bill", icon: CreditCard },
] as const;

const MORE_ITEMS = [
  { title: "Accounts", desc: "Balances and payment sources", icon: Wallet, tab: "Spend" },
  { title: "Transactions", desc: "Search and review activity", icon: ArrowLeftRight, tab: "Spend" },
  { title: "Categories", desc: "Where your spending goes", icon: Tags, tab: "Spend" },
  { title: "Spending pace", desc: "Income and spending this month", icon: FileText, tab: "Spend" },
  { title: "Reports", desc: "Income and spending insights", icon: TrendingUp, tab: "Spend" },
  { title: "Portfolio breakdown", desc: "Allocation by asset class", icon: Search, tab: "Invest" },
  { title: "Goal conflict analysis", desc: "Shortfall & prioritization waterfall", icon: Sparkles, tab: "Goal" },
  { title: "Goal scenario", desc: "What-if simulator", icon: TrendingUp, tab: "Goal" },
  { title: "Notifications", desc: "Alerts and reminders", icon: Bell, tab: "" },
  { title: "Search", desc: "Find anything across tabs", icon: Search, tab: "" },
  { title: "Export data", desc: "Download a JSON backup", icon: FileText, tab: "" },
  { title: "Subscription", desc: "Plans, purchase and billing", icon: CreditCard, tab: "" },
  { title: "Settings", desc: "Profile, theme, currency", icon: Settings, tab: "" },
  { title: "Help & support", desc: "How the app thinks", icon: CircleHelp, tab: "" },
];

function AmbientOrbs({ ctx }: { ctx: Ctx }) {
  if (Platform.OS === "web") {
    const webOrb = (alpha: number): any => ({
      backgroundImage: `radial-gradient(circle, rgba(20, 130, 81, ${alpha}) 0%, rgba(20, 130, 81, ${alpha * 0.28}) 44%, transparent 72%)`,
      filter: "blur(36px)",
    });
    const isDark = ctx.T.name === "dark";
    return (
      <>
        <View style={[ctx.s.orbA, webOrb(isDark ? 0.36 : 0.22)]} pointerEvents="none" />
        <View style={[ctx.s.orbB, webOrb(isDark ? 0.24 : 0.14)]} pointerEvents="none" />
        <View style={[ctx.s.orbC, webOrb(isDark ? 0.18 : 0.10)]} pointerEvents="none" />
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
  const E = useAppEngine();
  const { width, height } = useWindowDimensions();

  const ctx: Ctx = useMemo(() => {
    const T = themes[E.themeName];
    const layout = getLayoutInfo(width, height);
    return { s: makeGlassStyles(T, width, height), T, layout, money: (n: number, currency?: string) => formatCurrency(n, currency || E.currency), iso, fmtDate };
  }, [E.themeName, E.currency, width, height]);

  const [mountedTabs, setMountedTabs] = useState<Tab[]>(["Spend"]);

  // Keep HTML root color-scheme, dataset, and browser chrome synchronized on web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.theme = E.themeName;
    root.style.colorScheme = E.themeName;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", ctx.T.bg);
  }, [E.themeName, ctx.T.bg]);

  useEffect(() => {
    setMountedTabs((prev) => (prev.includes(E.tab) ? prev : [...prev, E.tab]));
  }, [E.tab]);

  // Preload remaining tab views in background after first paint on web
  useEffect(() => {
    if (Platform.OS !== "web" || !E.profileLoaded || !E.profile?.fullName) return;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
    void scheduleTask(
      () => {
        setMountedTabs(["Spend", "Due", "Invest", "Goal", "Bill"]);
      },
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
        E.setTab("Spend");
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
      if (E.tab !== "Spend") { E.setTab("Spend"); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [E.moreOpen, E.quickOpen, E.subpage, E.tab, E.goBack, E.setTab, E.setMoreOpen, E.setQuickOpen]);

  if (!E.profileLoaded) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={ctx.s.safe} edges={["top", "left", "right"]}>
          <View style={[ctx.s.bg, { justifyContent: "center", gap: 14 }]}>
            <AmbientOrbs ctx={ctx} />
            <View style={ctx.s.mark}><Sparkles size={18} color={PURE_WHITE} /></View>
            <WebSpinner label="Loading your workspace" color={EMERALD} />
            <Text style={ctx.s.sub}>Loading your workspace…</Text>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (!E.profile?.fullName) return <AuthGate E={E} ctx={ctx} />;

  const props = { E, ctx };
  const sub = E.subpage;

  const renderTabByName = (tabName: Tab) => {
    switch (tabName) {
      case "Spend": return <SpendTab {...props} />;
      case "Due": return <DueTab {...props} />;
      case "Invest": return <InvestTab {...props} />;
      case "Goal": return <GoalTab {...props} />;
      case "Bill": return <BillTab {...props} />;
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
      case "Add due": return <AddDueScreen {...props} />;
      case "Due detail": return <DueDetailScreen {...props} />;
      case "Add investment": return <AddInvestmentScreen {...props} />;
      case "Investment detail": return <InvestmentDetailScreen {...props} />;
      case "Portfolio breakdown": return <PortfolioBreakdownScreen {...props} />;
      case "Add goal": return <AddGoalScreen {...props} />;
      case "Goal detail": return <GoalDetailScreen {...props} />;
      case "Goal conflict analysis": return <GoalConflictScreen {...props} />;
      case "Goal priority": return <GoalPriorityScreen {...props} />;
      case "Goal scenario": return <GoalScenarioScreen {...props} />;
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
      case "Spending pace": return <BudgetsScreen {...props} />;
      case "Help & support": return <HelpScreen {...props} />;
      default: return null;
    }
  };

  const openMoreItem = (item: (typeof MORE_ITEMS)[number]) => {
    if (item.tab) E.setTab(item.tab as any);
    E.setSelected(null);
    E.setSubpage(item.title);
    E.setMoreOpen(false);
  };

  const navItems = TABS.map((t) => {
    const active = E.tab === t.name && !sub;
    const labelColor = active ? (ctx.T.name === "dark" ? PURE_WHITE : EMERALD) : ctx.T.faint;
    return (
      <Pressable
        key={t.name}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        style={ctx.s.navItem}
        onPress={() => { E.setTab(t.name as any); E.setSubpage(""); }}
      >
        <View style={[ctx.s.navIcon, active && ctx.s.activeIcon]}>
          <t.icon size={18} color={active ? PURE_WHITE : ctx.T.faint} />
        </View>
        <Text style={[ctx.s.navLabel, active && { color: labelColor, fontWeight: "700" }]}>{t.name}</Text>
      </Pressable>
    );
  });

  const webGlassNav: any = Platform.OS === "web" ? { backdropFilter: "blur(24px) saturate(160%)", WebkitBackdropFilter: "blur(24px) saturate(160%)" } : {};

  return (
    <SafeAreaProvider>
      <SafeAreaView style={ctx.s.safe} edges={["top", "left", "right"]}>
        <StatusBar barStyle={ctx.T.name === "dark" ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />
        <View style={ctx.s.bg}>
          {/* Atmospheric 30% emerald refraction orbs behind iPhone Liquid Glass planes */}
          <AmbientOrbs ctx={ctx} />

          <View style={ctx.s.phoneShell}>
            {/* Top Navigation Chrome */}
            <View style={ctx.s.top}>
              <View style={ctx.s.mark}><Sparkles size={16} color={PURE_WHITE} /></View>
              <Text style={ctx.s.brand} numberOfLines={1}>Finance <Text style={{ color: ctx.T.muted, fontWeight: "400" }}>Copilot</Text></Text>
              {E.syncing && !E.offline && <Badge ctx={ctx} label="Syncing" solid />}
              <View style={{ flex: 1, minWidth: 4 }} />
              <Pressable accessibilityRole="button" accessibilityLabel="Search workspace" style={ctx.s.topButton} onPress={() => { E.setTab("Spend"); E.setSubpage("Search"); }}>
                <Search size={18} color={ctx.T.text} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Notifications" style={ctx.s.topButton} onPress={() => E.setSubpage("Notifications")}>
                <Bell size={18} color={ctx.T.text} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Open menu" style={ctx.s.avatar} onPress={() => E.setMoreOpen(true)}>
                <Text style={{ color: PURE_WHITE, fontWeight: "700", fontSize: 13 }}>{E.profile?.fullName.slice(0, 1).toUpperCase()}</Text>
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={ctx.s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {E.offline && (
                <Pressable accessibilityRole="button" accessibilityLabel="Retry finance workspace sync" onPress={() => { void E.refreshCloud(); }}>
                  <Glass ctx={ctx} style={{ marginBottom: 12, borderColor: ctx.T.edgeStrong }}>
                    <Text style={ctx.s.title}>Offline snapshot · read only</Text>
                    <Text style={[ctx.s.meta, { marginTop: 3 }]}>Showing saved data from this device. Reconnect and tap here to sync before editing.</Text>
                  </Glass>
                </Pressable>
              )}
              {sub ? (
                <>
                  <Pressable accessibilityRole="button" style={ctx.s.backButton} onPress={E.goBack}>
                    <ChevronLeft size={15} color={ctx.T.link} />
                    <Text style={ctx.s.link}>Back to {E.backLabel}</Text>
                  </Pressable>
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
              <View style={{ height: ctx.layout.isShort ? 124 : 150 }} />
            </ScrollView>

            {!!E.toast && (
              <View pointerEvents="none" style={{ position: "absolute", bottom: ctx.layout.isShort ? 84 : 98, left: ctx.layout.pad, right: ctx.layout.pad, alignItems: "center" }}>
                <View style={{ backgroundColor: EMERALD, borderColor: "rgba(255,255,255,0.28)", borderWidth: 1, borderRadius: 999, paddingVertical: 11, paddingHorizontal: 18, maxWidth: 460 }}>
                  <Text style={{ color: PURE_WHITE, fontSize: 12, fontWeight: "600", textAlign: "center" }}>{E.toast}</Text>
                </View>
              </View>
            )}

            {/* Quick Add FAB — accessible from all tabs */}
            <Pressable accessibilityRole="button" accessibilityLabel="Quick Add" style={ctx.s.fab} onPress={() => E.openQuickAdd("")}>
              <LinearGradient colors={ctx.T.fabGrad as any} style={ctx.s.fabGrad}>
                <Plus size={18} color={ctx.T.fabText} />
                {!ctx.layout.isCompact && <Text style={ctx.s.fabText}>Quick Add</Text>}
              </LinearGradient>
            </Pressable>

            {/* Floating iPhone Glass 5-Tab Navigation Dock */}
            <View pointerEvents="box-none" style={ctx.s.navOuter}>
              <View style={[ctx.s.navWrap, webGlassNav]}>
                {Platform.OS === "android" ? (
                  <View style={ctx.s.nav}>{navItems}</View>
                ) : (
                  <BlurView intensity={64} tint={ctx.T.name as any} style={ctx.s.nav}>{navItems}</BlurView>
                )}
              </View>
            </View>
          </View>

          {/* More Menu Sheet / Dialog */}
          {Platform.OS === "web" ? (
            <AdaptiveDialog
              visible={E.moreOpen}
              onClose={() => E.setMoreOpen(false)}
              title="Menu"
              subtitle={E.profile?.email}
              ctx={ctx}
              maxWidth={400}
            >
              <Pressable accessibilityRole="button" onPress={() => { E.setMoreOpen(false); E.setSubpage("Settings"); }} style={[ctx.s.profileCard, { borderRadius: 18, backgroundColor: ctx.T.glassEmerald, borderWidth: 1, borderColor: ctx.T.edge }]}>
                <View style={ctx.s.profileAvatar}><Text style={{ color: PURE_WHITE, fontWeight: "700" }}>{E.profile?.fullName.slice(0, 1).toUpperCase()}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={ctx.s.title}>{E.profile?.fullName}</Text>
                  <Text style={ctx.s.meta}>{E.profile?.email}</Text>
                </View>
                <Badge ctx={ctx} label="Edit" solid />
              </Pressable>
              {MORE_ITEMS.map((item) => (
                <Pressable key={item.title} accessibilityRole="button" style={ctx.s.moreRow} onPress={() => openMoreItem(item)}>
                  <View style={ctx.s.moreIcon}><item.icon size={16} color={ctx.T.link} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={ctx.s.title}>{item.title}</Text>
                    <Text style={ctx.s.meta}>{item.desc}</Text>
                  </View>
                  <ChevronLeft size={15} color={ctx.T.faint} style={{ transform: [{ rotate: "180deg" }] }} />
                </Pressable>
              ))}
              <Pressable accessibilityRole="button" style={[ctx.s.moreRow, { borderBottomWidth: 0 }]} onPress={() => { E.setMoreOpen(false); E.logout(); }}>
                <View style={[ctx.s.moreIcon, { backgroundColor: ctx.T.name === "dark" ? "rgba(255,255,255,0.12)" : "rgba(3,1,4,0.08)" }]}><X size={16} color={ctx.T.text} /></View>
                <Text style={{ ...ctx.s.title, flex: 1 }}>Sign out</Text>
              </Pressable>
            </AdaptiveDialog>
          ) : (
            <Modal visible={E.moreOpen} transparent animationType="fade" onRequestClose={() => E.setMoreOpen(false)}>
              <View style={ctx.s.moreModalRoot}>
                <Pressable style={ctx.s.moreScrim} onPress={() => E.setMoreOpen(false)} />
                <View style={ctx.s.morePanel}>
                  <View style={[ctx.s.herotop, { marginBottom: 10 }]}>
                    <Text style={ctx.s.modalTitle}>Menu</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={() => E.setMoreOpen(false)} hitSlop={10}><X size={18} color={ctx.T.muted} /></Pressable>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => { E.setMoreOpen(false); E.setSubpage("Settings"); }} style={[ctx.s.profileCard, { borderRadius: 18, backgroundColor: ctx.T.glassEmerald, borderWidth: 1, borderColor: ctx.T.edge }]}>
                    <View style={ctx.s.profileAvatar}><Text style={{ color: PURE_WHITE, fontWeight: "700" }}>{E.profile?.fullName.slice(0, 1).toUpperCase()}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={ctx.s.title}>{E.profile?.fullName}</Text>
                      <Text style={ctx.s.meta}>{E.profile?.email}</Text>
                    </View>
                    <Badge ctx={ctx} label="Edit" solid />
                  </Pressable>
                  <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
                    {MORE_ITEMS.map((item) => (
                      <Pressable key={item.title} accessibilityRole="button" style={ctx.s.moreRow} onPress={() => openMoreItem(item)}>
                        <View style={ctx.s.moreIcon}><item.icon size={16} color={ctx.T.link} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={ctx.s.title}>{item.title}</Text>
                          <Text style={ctx.s.meta}>{item.desc}</Text>
                        </View>
                        <ChevronLeft size={15} color={ctx.T.faint} style={{ transform: [{ rotate: "180deg" }] }} />
                      </Pressable>
                    ))}
                    <Pressable accessibilityRole="button" style={[ctx.s.moreRow, { borderBottomWidth: 0 }]} onPress={() => { E.setMoreOpen(false); E.logout(); }}>
                      <View style={[ctx.s.moreIcon, { backgroundColor: ctx.T.name === "dark" ? "rgba(255,255,255,0.12)" : "rgba(3,1,4,0.08)" }]}><X size={16} color={ctx.T.text} /></View>
                      <Text style={{ ...ctx.s.title, flex: 1 }}>Sign out</Text>
                    </Pressable>
                  </ScrollView>
                </View>
              </View>
            </Modal>
          )}

          {/* Quick Add modal with live Thought Catcher */}
          <QuickAddSheet E={E} ctx={ctx} />

          {/* Startup SMS parsing prompt */}
          <StartupSmsPrompt E={E} ctx={ctx} />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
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
  const [currency, setCurrency] = useState(E.currency);
  const [receivedAmount, setReceivedAmount] = useState("");
  const [restoredDraft, setRestoredDraft] = useState(false);

  const frequentThoughts = useMemo(() => buildFrequentThoughts(E.tx), [E.tx]);
  const parsedThought = useMemo(() => parseUserThought(thought), [thought]);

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
        setKind(draft.kind || "Expense");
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
    if (!E.quickOpen) return;
    const timer = setTimeout(() => {
      void saveQuickAddDraft({ thought, kind, name, amount, currentValue, extra, priority, currency });
    }, 180);
    return () => clearTimeout(timer);
  }, [E.quickOpen, thought, kind, name, amount, currentValue, extra, priority, currency]);

  const applyThoughtText = (text: string) => {
    setThought(text);
    const parsed = parseUserThought(text);
    if (!parsed) return;
    setKind(parsed.kind);
    if (parsed.name) setName(parsed.name);
    if (parsed.amount) setAmount(parsed.amount);
    if (parsed.extra) setExtra(parsed.extra);
    if (parsed.currency) setCurrency(parsed.currency);
  };

  const clearFields = () => {
    setThought("");
    setName("");
    setAmount("");
    setCurrentValue("");
    setExtra("");
    setReceivedAmount("");
    setRestoredDraft(false);
    void saveQuickAddDraft(null);
  };

  const sourceAccount = E.accounts.find((account) => account.id === sourceId);
  const destinationAccount = E.accounts.find((account) => account.id === destinationId);
  const accountBasedKind = ["Expense", "Income", "Bill"].includes(kind);
  const amountCurrency = ["Expense", "Income", "Transfer", "Bill"].includes(kind) ? sourceAccount?.currency || E.currency : currency;
  const accountLabel = (account: (typeof E.accounts)[number]) => `${account.name} · ${account.currency} · ${account.id.slice(0, 6)}`;
  const KINDS = ["Expense", "Income", "Transfer", "Due", "Bill", "Goal", "Investment"];
  const CATS = ["Food & Dining", "Transport", "Shopping", "Bills", "Health", "Entertainment"];
  const close = () => { E.setQuickOpen(false); };
  const save = () => {
    E.quickAdd({
      kind: kind as any,
      name,
      amount: Number(amount) || 0,
      currentValue: Number(currentValue) || undefined,
      extra,
      priority: priority as any,
      accountId: sourceId,
      toAccountId: destinationId,
      toAmount: Number(receivedAmount) || undefined,
      exchangeRate: sourceAccount && destinationAccount && destinationAccount.currency !== sourceAccount.currency && Number(receivedAmount) > 0 ? Number(receivedAmount) / Number(amount) : undefined,
      currency: amountCurrency,
    });
    clearFields();
    close();
  };
  const validAmount = Number.isFinite(Number(amount)) && Number(amount) > 0;
  const transferNeedsReceivedAmount = sourceAccount && destinationAccount && sourceAccount.currency !== destinationAccount.currency;
  const canSave = Boolean(name.trim()) && validAmount
    && !(accountBasedKind && !sourceAccount)
    && (kind !== "Transfer" || Boolean(sourceAccount && destinationAccount && sourceAccount.id !== destinationAccount.id
      && (!transferNeedsReceivedAmount || (Number.isFinite(Number(receivedAmount)) && Number(receivedAmount) > 0))));

  const body = (
    <>
      <View style={{ marginBottom: 12, padding: 12, borderRadius: 18, borderWidth: 1, borderColor: ctx.T.edgeStrong, backgroundColor: ctx.T.glassEmerald }}>
        <View style={[ctx.s.herotop, { marginBottom: 8 }]}>
          <Text style={[ctx.s.meta, { color: ctx.T.link, fontWeight: "700" }]}>⚡ Thought Catcher</Text>
          {(restoredDraft || thought || name || amount) ? (
            <Pressable accessibilityRole="button" onPress={clearFields}>
              <Text style={ctx.s.link}>{restoredDraft ? "Draft restored · Clear" : "Clear"}</Text>
            </Pressable>
          ) : null}
        </View>
        <TextInput
          accessibilityLabel="Quick thought input"
          value={thought}
          onChangeText={applyThoughtText}
          autoFocus={Platform.OS === "web"}
          returnKeyType="done"
          onSubmitEditing={() => { if (canSave) save(); }}
          placeholder="Type naturally: “Coffee 180”, “Maya owes me 1500”, “Rent 18000 monthly”"
          placeholderTextColor={ctx.T.faint}
          style={[ctx.s.input, { marginBottom: parsedThought ? 6 : 0 }]}
        />
        {!!parsedThought && (
          <Text style={ctx.s.meta}>
            Detected: {parsedThought.kind}{parsedThought.extra ? ` · ${parsedThought.extra}` : ""}{parsedThought.amount ? ` · ${parsedThought.currency || amountCurrency} ${parsedThought.amount}` : ""}
          </Text>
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
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: ctx.T.edge,
                  backgroundColor: ctx.T.glassSolid,
                }}
              >
                <Text style={{ color: ctx.T.text, fontSize: 11, fontWeight: "600" }}>{chip.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <Chips ctx={ctx} options={KINDS} value={kind} onChange={(k) => { setKind(k); setExtra(""); setCurrency(E.currency); setReceivedAmount(""); }} />

      <TextInput
        accessibilityLabel="Item name or description"
        value={name}
        onChangeText={setName}
        placeholder={kind === "Due" ? "Person or loan name" : kind === "Bill" ? "Bill name (e.g. Rent)" : kind === "Goal" ? "Goal name" : kind === "Investment" ? "Asset name" : "What was it for?"}
        placeholderTextColor={ctx.T.faint}
        style={ctx.s.input}
      />
      <View style={ctx.s.amountBox}>
        <Text style={{ color: ctx.T.link, fontSize: 15, fontWeight: "700" }}>{amountCurrency}</Text>
        <TextInput accessibilityLabel="Amount" value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" placeholderTextColor={ctx.T.faint} style={ctx.s.amountInput} />
      </View>

      {accountBasedKind && (
        <>
          <Text style={[ctx.s.meta, { marginBottom: 5, fontWeight: "600" }]}>Account</Text>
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
            <Text style={ctx.s.meta}>Add an account before saving this item.</Text>
          )}
        </>
      )}

      {!accountBasedKind && (
        <TextInput
          accessibilityLabel="Currency code"
          value={currency}
          onChangeText={(value) => setCurrency(value.toUpperCase().slice(0, 3))}
          autoCapitalize="characters"
          maxLength={3}
          placeholder="Currency code, e.g. USD"
          placeholderTextColor={ctx.T.faint}
          style={ctx.s.input}
        />
      )}
      {kind === "Investment" && (
        <TextInput accessibilityLabel="Current value" value={currentValue} onChangeText={setCurrentValue} placeholder="Current value (optional)" keyboardType="decimal-pad" placeholderTextColor={ctx.T.faint} style={ctx.s.input} />
      )}
      {kind === "Due" && <Chips ctx={ctx} options={["I owe", "Owed to me"]} value={extra} onChange={setExtra} />}
      {(kind === "Expense" || kind === "Income") && <Chips ctx={ctx} options={CATS} value={extra} onChange={setExtra} />}
      {kind === "Bill" && <Chips ctx={ctx} options={["Weekly", "Monthly", "Quarterly", "Yearly"]} value={extra} onChange={setExtra} />}
      {kind === "Investment" && <Chips ctx={ctx} options={["Mutual fund", "Stocks", "Gold", "FD"]} value={extra} onChange={setExtra} />}
      {kind === "Goal" && <Chips ctx={ctx} options={["Essential", "Important", "Flexible"]} value={priority} onChange={setPriority} />}

      {kind === "Transfer" && (
        <>
          <Text style={[ctx.s.meta, { fontWeight: "600" }]}>From account</Text>
          <Chips ctx={ctx} options={E.accounts.map(accountLabel)} value={sourceAccount ? accountLabel(sourceAccount) : ""} onChange={(label) => { const id = E.accounts.find((a) => accountLabel(a) === label)?.id || ""; setSourceId(id); if (destinationId === id) setDestinationId(E.accounts.find((a) => a.id !== id)?.id || ""); }} />
          <Text style={[ctx.s.meta, { fontWeight: "600" }]}>To account</Text>
          <Chips ctx={ctx} options={E.accounts.filter((a) => a.id !== sourceId).map(accountLabel)} value={destinationAccount ? accountLabel(destinationAccount) : ""} onChange={(label) => setDestinationId(E.accounts.find((a) => a.id !== sourceId && accountLabel(a) === label)?.id || "")} />
          {sourceAccount && destinationAccount && sourceAccount.currency !== destinationAccount.currency && (
            <>
              <View style={ctx.s.amountBox}><Text style={{ color: ctx.T.link, fontSize: 15, fontWeight: "700" }}>{destinationAccount.currency}</Text><TextInput value={receivedAmount} onChangeText={setReceivedAmount} placeholder="Amount received" keyboardType="decimal-pad" placeholderTextColor={ctx.T.faint} style={ctx.s.amountInput} /></View>
              {!!Number(receivedAmount) && !!Number(amount) && <Text style={ctx.s.meta}>Rate: 1 {sourceAccount.currency} = {(Number(receivedAmount) / Number(amount)).toFixed(6)} {destinationAccount.currency}</Text>}
            </>
          )}
        </>
      )}

      {(kind === "Expense" || kind === "Income" || kind === "Transfer") && (
        <Pressable accessibilityRole="button" onPress={() => { E.setQuickOpen(false); E.setSubpage("Add transaction"); }} style={{ paddingVertical: 10 }}>
          <Text style={ctx.s.link}>Add date, note, and other details</Text>
        </Pressable>
      )}
      <Pressable accessibilityRole="button" style={[ctx.s.save, !canSave ? { opacity: 0.52 } : null]} disabled={!canSave} onPress={save}>
        <Text style={ctx.s.saveText}>Save {kind.toLowerCase()}</Text>
        <Plus size={17} color={PURE_WHITE} />
      </Pressable>
      <View style={{ height: 12 }} />
    </>
  );

  return (
    <AdaptiveDialog
      visible={E.quickOpen}
      onClose={close}
      title="Quick add"
      subtitle="Capture it while it's on your mind"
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
  const [currency, setCurrency] = useState("INR");
  const signup = E.authMode === "signup";
  const resetting = E.authMode === "reset";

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
      if (password.length < 8) { E.setAuthError("Use a password with at least 8 characters."); return; }
      void E.signUp({ fullName: name.trim(), email: normalizedEmail, phone: phone.trim(), currency }, password);
      return;
    }
    if (!password) { E.setAuthError("Enter your password."); return; }
    void E.signIn(normalizedEmail, password);
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={ctx.s.safe}>
        <StatusBar barStyle={ctx.T.name === "dark" ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={ctx.s.bg}>
            <AmbientOrbs ctx={ctx} />
            <ScrollView style={{ width: "100%", maxWidth: 460 }} contentContainerStyle={ctx.s.auth} keyboardShouldPersistTaps="handled">
              <Glass ctx={ctx} style={{ borderRadius: 30, padding: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 }}>
                  <View style={[ctx.s.mark, { width: 42, height: 42, borderRadius: 14 }]}><Sparkles size={20} color={PURE_WHITE} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={[ctx.s.brand, { fontSize: 20 }]}>Finance Copilot</Text>
                    <Text style={[ctx.s.meta, { marginTop: 2 }]}>{signup ? "Create your secure account" : resetting ? "Get a secure password reset link" : "Sign in to your account"}</Text>
                  </View>
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: ctx.T.glassEmerald, alignItems: "center", justifyContent: "center" }}>
                    <ShieldCheck size={15} color={ctx.T.link} />
                  </View>
                </View>

                {!E.cloud && <Text style={[ctx.s.help, { marginBottom: 12 }]}>Authentication is unavailable until EXPO_PUBLIC_API_URL is configured for the Supabase backed API.</Text>}

                {signup && (
                  <>
                    <TextInput value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" returnKeyType="next" placeholder="Full name" placeholderTextColor={ctx.T.faint} style={ctx.s.input} />
                    <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" returnKeyType="next" placeholder="Phone number" placeholderTextColor={ctx.T.faint} style={ctx.s.input} />
                    <Text style={[ctx.s.meta, { marginBottom: 5, fontWeight: "600" }]}>Preferred currency</Text>
                    <Chips ctx={ctx} options={["INR", "USD", "EUR", "GBP", "AED", "SGD", "Other"]} value={["INR", "USD", "EUR", "GBP", "AED", "SGD"].includes(currency) ? currency : "Other"} onChange={(value) => setCurrency(value === "Other" ? "XXX" : value)} />
                    {!(["INR", "USD", "EUR", "GBP", "AED", "SGD"].includes(currency)) && (
                      <TextInput accessibilityLabel="Other preferred currency code" value={currency} onChangeText={(value) => setCurrency(value.toUpperCase().slice(0, 3))} autoCapitalize="characters" maxLength={3} placeholder="Other currency ISO code" placeholderTextColor={ctx.T.faint} style={ctx.s.input} />
                    )}
                  </>
                )}

                <TextInput accessibilityLabel="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" returnKeyType="next" placeholder="Email" placeholderTextColor={ctx.T.faint} style={ctx.s.input} />
                {!resetting && (
                  <TextInput accessibilityLabel="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete={signup ? "new-password" : "current-password"} textContentType={signup ? "newPassword" : "password"} returnKeyType="done" onSubmitEditing={submit} placeholder={signup ? "Password (8 characters minimum)" : "Password"} placeholderTextColor={ctx.T.faint} style={ctx.s.input} />
                )}

                {!!E.authError && (
                  <View accessibilityRole="alert" style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: ctx.T.text, backgroundColor: ctx.T.name === "dark" ? "rgba(255,255,255,0.08)" : "rgba(3,1,4,0.05)", marginVertical: 6 }}>
                    <Text style={{ color: ctx.T.text, fontSize: 12, fontWeight: "600" }}>{E.authError}</Text>
                  </View>
                )}
                {!!E.authInfo && (
                  <View accessibilityRole="text" style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: EMERALD, backgroundColor: ctx.T.glassEmerald, marginVertical: 6 }}>
                    <Text style={{ color: ctx.T.link, fontSize: 12, fontWeight: "600" }}>{E.authInfo}</Text>
                  </View>
                )}

                {E.authError.toLowerCase().includes("verify your email") && (
                  <Pressable accessibilityRole="button" onPress={() => { void E.resendVerification(email); }} style={{ paddingVertical: 8 }}>
                    <Text style={[ctx.s.link, { textAlign: "center" }]}>Send another verification link</Text>
                  </Pressable>
                )}

                <Pressable accessibilityRole="button" style={[ctx.s.save, { marginTop: 12, opacity: E.authBusy || !E.cloud ? 0.55 : 1 }]} disabled={E.authBusy || !E.cloud} onPress={submit}>
                  <Text style={ctx.s.saveText}>{E.authBusy ? "Please wait…" : signup ? "Create account" : resetting ? "Send reset link" : "Sign in"}</Text>
                  <Plus size={16} color={PURE_WHITE} />
                </Pressable>

                {resetting ? (
                  <Pressable accessibilityRole="button" disabled={E.authBusy} onPress={() => { E.setAuthError(""); E.setAuthInfo(""); E.setAuthMode("login"); }} style={{ paddingVertical: 16 }}>
                    <Text style={[ctx.s.link, { textAlign: "center" }]}>Back to sign in</Text>
                  </Pressable>
                ) : (
                  <View style={{ marginTop: 8 }}>
                    {!signup && (
                      <Pressable accessibilityRole="button" disabled={E.authBusy} onPress={() => { E.setAuthError(""); E.setAuthInfo(""); E.setAuthMode("reset"); }} style={{ paddingVertical: 8 }}>
                        <Text style={[ctx.s.link, { textAlign: "center" }]}>Forgot password?</Text>
                      </Pressable>
                    )}
                    <Pressable accessibilityRole="button" disabled={E.authBusy} onPress={() => { E.setAuthError(""); E.setAuthInfo(""); setPassword(""); E.setAuthMode(signup ? "login" : "signup"); }} style={{ paddingVertical: 10 }}>
                      <Text style={[ctx.s.link, { textAlign: "center" }]}>{signup ? "Already have an account? Sign in" : "New here? Create an account"}</Text>
                    </Pressable>
                  </View>
                )}
              </Glass>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
