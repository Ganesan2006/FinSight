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

export function makeGlassStyles(T: GlassTheme) {
  const isDark = T.name === "dark";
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
    phoneShell: { flex: 1, width: "100%", maxWidth: 520, position: "relative" },

    orbA: { position: "absolute", width: 380, height: 380, borderRadius: 190, top: -180, right: -120 },
    orbB: { position: "absolute", width: 340, height: 340, borderRadius: 170, top: 260, left: -190 },
    orbC: { position: "absolute", width: 300, height: 300, borderRadius: 150, bottom: -140, right: -100 },

    top: {
      height: 60,
      paddingHorizontal: 18,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderBottomWidth: 1,
      borderBottomColor: T.divider,
    },
    mark: {
      width: 34,
      height: 34,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: EMERALD,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.25)",
    },
    brand: { fontSize: 16, fontWeight: "700", color: T.text, letterSpacing: -0.3 },
    topButton: {
      width: 38,
      height: 38,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 19,
      backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(20,130,81,0.09)",
      borderWidth: 1,
      borderColor: T.edge,
    },
    avatar: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: EMERALD,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255,255,255,0.35)" : "rgba(3,1,4,0.12)",
    },

    content: { paddingHorizontal: 18, paddingTop: 14 },

    eyebrow: { color: isDark ? PURE_WHITE : EMERALD, fontSize: 10, letterSpacing: 1.8, fontWeight: "700", marginBottom: 6, opacity: isDark ? 0.78 : 1 },
    h1: { color: T.text, fontSize: 27, fontWeight: "700", letterSpacing: -0.7 },
    h2: { fontSize: 15, color: T.text, fontWeight: "700", letterSpacing: -0.2 },
    sub: { color: T.muted, fontSize: 12, marginTop: 4 },
    meta: { color: T.muted, fontSize: 11 },
    title: { color: T.text, fontSize: 13, fontWeight: "600" },
    value: { color: T.text, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
    big: { fontSize: 36, color: T.heroText, fontWeight: "700", letterSpacing: -1.1, marginVertical: 10, fontVariant: ["tabular-nums"] },
    statBig: { fontSize: 24, color: T.text, fontWeight: "700", marginTop: 8, letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
    statValue: { color: T.text, fontSize: 15, fontWeight: "700", marginTop: 5, fontVariant: ["tabular-nums"] },
    help: { color: T.faint, fontSize: 11, lineHeight: 16, marginTop: 12, paddingHorizontal: 3 },
    link: { color: T.link, fontSize: 12, fontWeight: "600" },

    header: { marginBottom: 18 },
    section: { marginTop: 22, marginBottom: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },

    glassWrap: {
      borderRadius: 24,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: T.edge,
      backgroundColor: T.glassSolid,
      ...shadow,
    },
    glass: { padding: 16, backgroundColor: T.glassTint },
    card: { paddingVertical: 4, paddingHorizontal: 14 },
    note: { padding: 16, marginTop: 12 },

    hero: {
      borderRadius: 28,
      padding: 20,
      minHeight: 156,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.28)",
      marginBottom: 12,
      ...shadow,
    },
    herotop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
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
    secureText: { color: PURE_WHITE, fontSize: 9, letterSpacing: 1.1, fontWeight: "700" },

    stats: { flexDirection: "row", gap: 10 },
    stat: { flex: 1, padding: 14, borderRadius: 20, minHeight: 98 },
    statIcon: { width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", marginBottom: 8, backgroundColor: EMERALD },
    dues: { flex: 1, padding: 16, minHeight: 104 },

    cat: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: T.divider },
    bar: { height: 6, borderRadius: 999, backgroundColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(20,130,81,0.14)", marginTop: 8, overflow: "hidden" },

    row: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: T.divider },
    rowIcon: {
      width: 38,
      height: 38,
      borderRadius: 13,
      backgroundColor: isDark ? "rgba(20, 130, 81, 0.26)" : "rgba(20, 130, 81, 0.12)",
      borderWidth: 1,
      borderColor: isDark ? "rgba(20, 130, 81, 0.45)" : "rgba(20, 130, 81, 0.22)",
      alignItems: "center",
      justifyContent: "center",
    },

    badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },

    available: { padding: 16, flexDirection: "row", alignItems: "center", gap: 12 },
    targetIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: EMERALD, alignItems: "center", justifyContent: "center" },
    availableAmount: { color: T.text, fontSize: 19, fontWeight: "700", marginTop: 3, fontVariant: ["tabular-nums"] },
    planButton: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: EMERALD, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 },
    planLabel: { color: PURE_WHITE, fontSize: 11, fontWeight: "700" },
    analysis: { padding: 16, marginTop: 12 },
    goal: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: T.divider, gap: 9 },

    billHero: {
      borderRadius: 28,
      padding: 20,
      minHeight: 132,
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.24)",
      ...shadow,
    },
    pay: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: EMERALD,
    },

    fab: { position: "absolute", bottom: 92, right: 16, zIndex: 4, borderRadius: 999, overflow: "hidden", borderWidth: 1, borderColor: "rgba(255,255,255,0.28)", ...shadow },
    fabGrad: { height: 48, paddingHorizontal: 18, gap: 8, flexDirection: "row", alignItems: "center" },
    fabText: { fontSize: 13, color: T.fabText, fontWeight: "700" },

    navWrap: {
      position: "absolute",
      bottom: 12,
      left: 14,
      right: 14,
      borderRadius: 30,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255,255,255,0.22)" : "rgba(3,1,4,0.12)",
      ...shadow,
    },
    nav: {
      height: 68,
      paddingHorizontal: 6,
      backgroundColor: isDark ? "rgba(10, 22, 16, 0.88)" : "rgba(255, 255, 255, 0.86)",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
    },
    navItem: { minWidth: 56, alignItems: "center", gap: 3, paddingVertical: 4 },
    navIcon: { width: 46, height: 30, borderRadius: 999, alignItems: "center", justifyContent: "center" },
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
      height: 50,
      borderRadius: 16,
      backgroundColor: T.primaryBtn,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 18,
      marginTop: 8,
    },
    saveText: { fontSize: 13, color: T.primaryBtnText, fontWeight: "700" },
    ghostBtn: {
      height: 46,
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
      minWidth: "22%",
      minHeight: 42,
      paddingHorizontal: 12,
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

    auth: { flexGrow: 1, justifyContent: "center", padding: 22 },
    authLink: { textAlign: "center", color: T.link, fontSize: 12, fontWeight: "600", marginTop: 14 },
  });
}

export type GlassStyles = ReturnType<typeof makeGlassStyles>;
