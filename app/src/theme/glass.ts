// ============================================================
// IPHONE LIQUID GLASS DESIGN SYSTEM — Strict 60 / 30 / 10 Palette
// Light Mode: 60% #FFFFFF · 30% rgb(20, 130, 81) · 10% rgb(3, 1, 4)
// Dark Mode:  60% rgb(3, 1, 4) · 30% rgb(20, 130, 81) · 10% #FFFFFF
// Zero off-palette hues; WCAG AA contrast >= 4.5:1 for all UI text.
// ============================================================
import { Platform, StyleSheet, ViewStyle } from "react-native";

export type ThemeName = "dark" | "light";

export const OBSIDIAN = "rgb(3, 1, 4)";
export const EMERALD = "rgb(20, 130, 81)";
export const PURE_WHITE = "#FFFFFF";

export interface GlassTheme {
  name: ThemeName;
  bg: string;
  bgDeep: string;
  text: string;
  muted: string;
  faint: string;
  link: string;
  glassTint: string;
  glassSolid: string;
  glassEmerald: string;
  edge: string;
  edgeStrong: string;
  divider: string;
  scrim: string;
  sheetBlurIntensity: number;
  cardBlurIntensity: number;
  emerald: string;
  voidInk: string;
  whiteInk: string;
  // Semantic tokens mapped strictly inside the 3-color palette
  mint: string;
  violet: string;
  blue: string;
  coral: string;
  gold: string;
  pink: string;
  orbA: [string, string];
  orbB: [string, string];
  orbC: [string, string];
  heroGrad: [string, string];
  investGrad: [string, string];
  billGrad: [string, string];
  fabGrad: [string, string];
  fabText: string;
  primaryBtn: string;
  primaryBtnText: string;
  heroText: string;
  heroMuted: string;
}

export const dark: GlassTheme = {
  name: "dark",
  bg: OBSIDIAN,
  bgDeep: OBSIDIAN,
  text: PURE_WHITE,
  muted: "rgba(255, 255, 255, 0.72)",
  faint: "rgba(255, 255, 255, 0.58)",
  link: PURE_WHITE,
  glassTint: "rgba(20, 130, 81, 0.12)",
  glassSolid: "rgba(10, 22, 16, 0.88)",
  glassEmerald: "rgba(20, 130, 81, 0.24)",
  edge: "rgba(255, 255, 255, 0.18)",
  edgeStrong: "rgba(20, 130, 81, 0.65)",
  divider: "rgba(255, 255, 255, 0.10)",
  scrim: "rgba(3, 1, 4, 0.72)",
  sheetBlurIntensity: 68,
  cardBlurIntensity: 36,
  emerald: EMERALD,
  voidInk: OBSIDIAN,
  whiteInk: PURE_WHITE,
  mint: EMERALD,
  violet: EMERALD,
  blue: EMERALD,
  coral: PURE_WHITE,
  gold: PURE_WHITE,
  pink: EMERALD,
  orbA: ["rgba(20, 130, 81, 0.36)", "transparent"],
  orbB: ["rgba(20, 130, 81, 0.24)", "transparent"],
  orbC: ["rgba(255, 255, 255, 0.08)", "transparent"],
  heroGrad: ["#148251", "#0C5A37"],
  investGrad: ["#148251", "#09472B"],
  billGrad: ["#148251", "#030104"],
  fabGrad: ["#148251", "#0E6A41"],
  fabText: PURE_WHITE,
  primaryBtn: EMERALD,
  primaryBtnText: PURE_WHITE,
  heroText: PURE_WHITE,
  heroMuted: "rgba(255, 255, 255, 0.82)",
};

export const light: GlassTheme = {
  name: "light",
  bg: PURE_WHITE,
  bgDeep: "#F4FAF7",
  text: OBSIDIAN,
  muted: "rgba(3, 1, 4, 0.70)",
  faint: "rgba(3, 1, 4, 0.56)",
  link: EMERALD,
  glassTint: "rgba(255, 255, 255, 0.78)",
  glassSolid: "rgba(255, 255, 255, 0.90)",
  glassEmerald: "rgba(20, 130, 81, 0.10)",
  edge: "rgba(3, 1, 4, 0.10)",
  edgeStrong: "rgba(20, 130, 81, 0.42)",
  divider: "rgba(3, 1, 4, 0.08)",
  scrim: "rgba(3, 1, 4, 0.36)",
  sheetBlurIntensity: 74,
  cardBlurIntensity: 42,
  emerald: EMERALD,
  voidInk: OBSIDIAN,
  whiteInk: PURE_WHITE,
  mint: EMERALD,
  violet: EMERALD,
  blue: EMERALD,
  coral: OBSIDIAN,
  gold: OBSIDIAN,
  pink: EMERALD,
  orbA: ["rgba(20, 130, 81, 0.24)", "transparent"],
  orbB: ["rgba(20, 130, 81, 0.14)", "transparent"],
  orbC: ["rgba(3, 1, 4, 0.05)", "transparent"],
  heroGrad: ["#148251", "#0E6840"],
  investGrad: ["#148251", "#0B5836"],
  billGrad: ["#148251", "#030104"],
  fabGrad: ["#148251", "#0E6840"],
  fabText: PURE_WHITE,
  primaryBtn: EMERALD,
  primaryBtnText: PURE_WHITE,
  heroText: PURE_WHITE,
  heroMuted: "rgba(255, 255, 255, 0.86)",
};

export const themes: Record<ThemeName, GlassTheme> = { dark, light };

export interface LayoutInfo {
  width: number;
  height: number;
  isCompact: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isWide: boolean;
  isShort: boolean;
  pad: number;
}

export function getLayoutInfo(width: number, height: number): LayoutInfo {
  const safeW = Math.max(320, width || 390);
  const safeH = Math.max(480, height || 844);
  const isCompact = safeW < 375;
  const isDesktop = safeW >= 1024;
  const isTablet = safeW >= 680 && safeW < 1024;
  const isWide = safeW >= 680;
  const isShort = safeH < 560;
  const pad = isCompact ? 12 : isWide ? 24 : 18;
  return { width: safeW, height: safeH, isCompact, isTablet, isDesktop, isWide, isShort, pad };
}

export function makeGlassStyles(T: GlassTheme, width = 390, height = 844) {
  const L = getLayoutInfo(width, height);
  const isDark = T.name === "dark";
  const shellMaxWidth = L.isDesktop ? 1080 : L.isTablet ? 800 : undefined;
  const shadow: ViewStyle =
    Platform.OS === "ios" || Platform.OS === "web"
      ? ({
          shadowColor: isDark ? "#000000" : OBSIDIAN,
          shadowOpacity: isDark ? 0.45 : 0.10,
          shadowRadius: 22,
          shadowOffset: { width: 0, height: 10 },
        } as ViewStyle)
      : { elevation: 6 };

  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: T.bg },
    bg: { flex: 1, backgroundColor: T.bg, overflow: "hidden", alignItems: "center" },
    phoneShell: { flex: 1, width: "100%", maxWidth: shellMaxWidth, position: "relative" },

    orbA: { position: "absolute", width: L.isWide ? 520 : 380, height: L.isWide ? 520 : 380, borderRadius: 260, top: -180, right: -120 },
    orbB: { position: "absolute", width: L.isWide ? 460 : 340, height: L.isWide ? 460 : 340, borderRadius: 230, top: 260, left: -190 },
    orbC: { position: "absolute", width: L.isWide ? 420 : 300, height: L.isWide ? 420 : 300, borderRadius: 210, bottom: -140, right: -100 },

    top: {
      minHeight: L.isCompact ? 54 : 60,
      paddingHorizontal: L.pad,
      paddingVertical: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: L.isCompact ? 6 : 10,
      borderBottomWidth: 1,
      borderBottomColor: T.divider,
    },
    mark: {
      width: L.isCompact ? 32 : 36,
      height: L.isCompact ? 32 : 36,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: EMERALD,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.25)",
      flexShrink: 0,
    },
    brand: { fontSize: L.isCompact ? 15 : 17, fontWeight: "700", color: T.text, letterSpacing: -0.3, flexShrink: 1 },
    topButton: {
      minWidth: 42,
      minHeight: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 21,
      backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(20,130,81,0.09)",
      borderWidth: 1,
      borderColor: T.edge,
      flexShrink: 0,
    },
    avatar: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: EMERALD,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255,255,255,0.35)" : "rgba(3,1,4,0.12)",
      flexShrink: 0,
    },

    content: { paddingHorizontal: L.pad, paddingTop: L.isCompact ? 10 : 14 },

    bentoRow: {
      flexDirection: L.isWide ? "row" : "column",
      gap: L.isWide ? 16 : 0,
      alignItems: L.isWide ? "flex-start" : "stretch",
    },
    bentoCol: {
      flex: L.isWide ? 1 : undefined,
      minWidth: 0,
      width: L.isWide ? undefined : "100%",
    },

    eyebrow: { color: isDark ? PURE_WHITE : EMERALD, fontSize: 10, letterSpacing: 1.8, fontWeight: "700", marginBottom: 6, opacity: isDark ? 0.78 : 1 },
    h1: { color: T.text, fontSize: L.isCompact ? 23 : L.isWide ? 30 : 27, fontWeight: "700", letterSpacing: -0.7 },
    h2: { fontSize: L.isCompact ? 14 : 16, color: T.text, fontWeight: "700", letterSpacing: -0.2, flexShrink: 1 },
    sub: { color: T.muted, fontSize: 12, marginTop: 4, lineHeight: 17 },
    meta: { color: T.muted, fontSize: L.isCompact ? 11 : 12 },
    title: { color: T.text, fontSize: L.isCompact ? 13 : 14, fontWeight: "600" },
    value: { color: T.text, fontSize: L.isCompact ? 13 : 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
    big: { fontSize: L.isCompact ? 28 : L.isWide ? 40 : 35, color: T.heroText, fontWeight: "700", letterSpacing: -1.1, marginVertical: 10, fontVariant: ["tabular-nums"] },
    statBig: { fontSize: L.isCompact ? 20 : 24, color: T.text, fontWeight: "700", marginTop: 8, letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
    statValue: { color: T.text, fontSize: L.isCompact ? 14 : 16, fontWeight: "700", marginTop: 5, fontVariant: ["tabular-nums"] },
    help: { color: T.faint, fontSize: 11, lineHeight: 17, marginTop: 12, paddingHorizontal: 3 },
    link: { color: T.link, fontSize: 12, fontWeight: "600" },

    header: { marginBottom: L.isCompact ? 14 : 18 },
    section: { marginTop: 20, marginBottom: 10, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },

    glassWrap: {
      borderRadius: L.isCompact ? 20 : 24,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: T.edge,
      backgroundColor: T.glassSolid,
      ...shadow,
    },
    glass: { padding: L.isCompact ? 13 : 16, backgroundColor: T.glassTint },
    card: { paddingVertical: 4, paddingHorizontal: L.isCompact ? 12 : 14 },
    note: { padding: L.isCompact ? 13 : 16, marginTop: 12 },

    hero: {
      borderRadius: L.isCompact ? 24 : 28,
      padding: L.isCompact ? 16 : 20,
      minHeight: L.isCompact ? 136 : 156,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.28)",
      marginBottom: 12,
      ...shadow,
    },
    herotop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
    secure: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: "rgba(255, 255, 255, 0.16)",
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.28)",
    },
    secureText: { color: PURE_WHITE, fontSize: 10, letterSpacing: 1.1, fontWeight: "700" },

    stats: { flexDirection: "row", flexWrap: "wrap", gap: L.isCompact ? 8 : 10 },
    stat: { flexGrow: 1, flexShrink: 1, flexBasis: width < 360 ? "100%" : 148, minWidth: width < 360 ? "100%" : 138, padding: L.isCompact ? 12 : 14, borderRadius: 20, minHeight: 96 },
    statIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", marginBottom: 8, backgroundColor: EMERALD },
    dues: { flexGrow: 1, flexShrink: 1, flexBasis: width < 360 ? "100%" : 150, minWidth: width < 360 ? "100%" : 142, padding: L.isCompact ? 13 : 16, minHeight: 102 },

    cat: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: T.divider },
    bar: { height: 6, borderRadius: 999, backgroundColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(20,130,81,0.14)", marginTop: 8, overflow: "hidden" },

    row: { minHeight: 60, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: L.isCompact ? 10 : 12, borderBottomWidth: 1, borderBottomColor: T.divider },
    rowIcon: {
      width: 38,
      height: 38,
      borderRadius: 13,
      backgroundColor: isDark ? "rgba(20, 130, 81, 0.26)" : "rgba(20, 130, 81, 0.12)",
      borderWidth: 1,
      borderColor: isDark ? "rgba(20, 130, 81, 0.45)" : "rgba(20, 130, 81, 0.22)",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },

    badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },

    available: { padding: L.isCompact ? 13 : 16, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
    targetIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: EMERALD, alignItems: "center", justifyContent: "center", flexShrink: 0 },
    availableAmount: { color: T.text, fontSize: L.isCompact ? 17 : 19, fontWeight: "700", marginTop: 3, fontVariant: ["tabular-nums"] },
    planButton: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: EMERALD, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, minHeight: 40 },
    planLabel: { color: PURE_WHITE, fontSize: 11, fontWeight: "700" },
    analysis: { padding: 16, marginTop: 12 },
    goal: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: T.divider, gap: 9 },

    billHero: {
      borderRadius: L.isCompact ? 24 : 28,
      padding: L.isCompact ? 16 : 20,
      minHeight: 132,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.24)",
      ...shadow,
    },
    pay: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 8,
      minHeight: 34,
      borderRadius: 999,
      backgroundColor: EMERALD,
    },

    fab: {
      position: "absolute",
      bottom: L.isShort ? 78 : 92,
      right: L.pad,
      zIndex: 4,
      borderRadius: 999,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.28)",
      ...shadow,
    },
    fabGrad: { height: L.isCompact ? 44 : 48, paddingHorizontal: L.isCompact ? 14 : 18, gap: 7, flexDirection: "row", alignItems: "center" },
    fabText: { fontSize: L.isCompact ? 12 : 13, color: T.fabText, fontWeight: "700" },

    navOuter: {
      position: "absolute",
      bottom: L.isShort ? 8 : 12,
      left: L.isWide ? 0 : L.isCompact ? 8 : 14,
      right: L.isWide ? 0 : L.isCompact ? 8 : 14,
      alignItems: "center",
    },
    navWrap: {
      width: "100%",
      maxWidth: L.isWide ? 520 : undefined,
      borderRadius: 30,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255,255,255,0.22)" : "rgba(3,1,4,0.12)",
      ...shadow,
    },
    nav: {
      height: L.isShort ? 58 : 66,
      paddingHorizontal: L.isCompact ? 4 : 8,
      backgroundColor: isDark ? "rgba(10, 22, 16, 0.88)" : "rgba(255, 255, 255, 0.86)",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
    },
    navItem: { minWidth: L.isCompact ? 48 : 58, minHeight: 44, alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: 4 },
    navIcon: { width: L.isCompact ? 40 : 46, height: 28, borderRadius: 999, alignItems: "center", justifyContent: "center" },
    activeIcon: { backgroundColor: EMERALD },
    navLabel: { fontSize: 10, color: T.muted, fontWeight: "600" },

    input: {
      height: 48,
      borderRadius: 15,
      paddingHorizontal: 14,
      color: T.text,
      backgroundColor: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(20, 130, 81, 0.05)",
      borderWidth: 1,
      borderColor: T.edge,
      marginBottom: 10,
      fontSize: 13,
    },
    amountBox: {
      height: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: 15,
      paddingHorizontal: 14,
      backgroundColor: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(20, 130, 81, 0.05)",
      borderWidth: 1,
      borderColor: T.edge,
      marginBottom: 10,
    },
    amountInput: { fontSize: 22, color: T.text, flex: 1, fontWeight: "700", fontVariant: ["tabular-nums"] },
    save: {
      minHeight: 50,
      borderRadius: 16,
      backgroundColor: T.primaryBtn,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 18,
      paddingVertical: 12,
      marginTop: 8,
    },
    saveText: { fontSize: 13, color: T.primaryBtnText, fontWeight: "700" },
    ghostBtn: {
      minHeight: 46,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: T.edgeStrong,
      backgroundColor: T.glassEmerald,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      marginTop: 8,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    deleteButton: {
      marginTop: 14,
      borderWidth: 1,
      borderColor: T.edge,
      borderRadius: 16,
      alignItems: "center",
      padding: 13,
      backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "rgba(3,1,4,0.05)",
    },

    kindGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 10 },
    kindTile: {
      minHeight: 40,
      paddingHorizontal: L.isCompact ? 11 : 13,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(3,1,4,0.04)",
      borderWidth: 1,
      borderColor: T.edge,
      alignItems: "center",
      justifyContent: "center",
    },
    kindActive: { backgroundColor: EMERALD, borderColor: EMERALD },

    modalRoot: { flex: 1, justifyContent: "flex-end" },
    scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: T.scrim },
    modal: {
      maxHeight: "90%",
      padding: 20,
      paddingBottom: Platform.OS === "ios" ? 34 : 22,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: T.edgeStrong,
      backgroundColor: isDark ? "rgba(9, 20, 14, 0.96)" : "rgba(255, 255, 255, 0.96)",
    },
    modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: isDark ? "rgba(255,255,255,0.28)" : "rgba(3,1,4,0.18)", alignSelf: "center", marginBottom: 14 },
    modalTitle: { color: T.text, fontSize: 19, fontWeight: "700", marginBottom: 4, letterSpacing: -0.3 },

    moreModalRoot: { flex: 1, alignItems: "flex-end", paddingTop: 56, paddingRight: 16 },
    moreScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: T.scrim },
    morePanel: {
      width: 286,
      maxHeight: "86%",
      padding: 16,
      borderRadius: 26,
      overflow: "hidden",
      backgroundColor: isDark ? "rgba(9, 20, 14, 0.96)" : "rgba(255, 255, 255, 0.96)",
      borderWidth: 1,
      borderColor: T.edgeStrong,
      ...shadow,
    },

    profileCard: { padding: 14, flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
    profileAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: EMERALD },
    moreMenu: { borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: T.edge, backgroundColor: T.glassSolid },
    moreRow: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: T.divider },
    moreIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: T.glassEmerald },
    backButton: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      marginBottom: 14,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: T.edge,
      backgroundColor: T.glassEmerald,
    },
    securityNote: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14 },

    auth: { flexGrow: 1, justifyContent: "center", padding: L.isCompact ? 14 : 22 },
    authLink: { textAlign: "center", color: T.link, fontSize: 12, fontWeight: "600", marginTop: 14 },
  });
}

export type GlassStyles = ReturnType<typeof makeGlassStyles>;
