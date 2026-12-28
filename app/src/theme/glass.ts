// ============================================================
// FINSIGHT GLASS DESIGN SYSTEM — Strict 60 / 30 / 10 Palette
// Exact static color & typography tokens from Stitch specification.
// Light Mode: 60% #FFFFFF · 30% #148251 · 10% #030104
// Dark Mode:  60% #030104 · 30% #148251 · 10% #FFFFFF
// ============================================================
import { Platform, StyleSheet, TextStyle, ViewStyle } from "react-native";

export type ThemeName = "dark" | "light";

export const PALETTE = {
  emeraldPrimary: "#148251",
  obsidianInk: "#030104",
  pureWhite: "#FFFFFF",
  success: "#148251",
  onSuccess: "#FFFFFF",
  warning: "#B45309",
  onWarning: "#FFFFFF",
  darkWarning: "#FBBF24",
  darkOnWarning: "#030104",
  error: "#BA1A1A",
  onError: "#FFFFFF",
  darkError: "#FF897D",
  darkOnError: "#410002",
  errorContainer: "#FFDAD5",
  onErrorContainer: "#410002",

  lightSurface: "#FFFFFF",
  lightOnSurface: "#030104",
  lightSurfaceContainerLow: "#F5FFF4",
  lightSurfaceContainer: "#E8F4E8",
  lightSurfaceContainerHigh: "#DAE6DA",
  lightOnSurfaceVariant: "#3E4941",
  lightPrimary: "#148251",
  lightOnPrimary: "#FFFFFF",
  lightPrimaryContainer: "#C1FFD5",
  lightOnPrimaryContainer: "#002110",
  lightOutline: "#6E7A70",
  lightOutlineVariant: "#BECABF",

  darkSurface: "#030104",
  darkOnSurface: "#FFFFFF",
  darkSurfaceContainerLow: "#141E17",
  darkSurfaceContainer: "#201921",
  darkSurfaceContainerHigh: "#28332B",
  darkOnSurfaceVariant: "#BECABF",
  darkPrimary: "#148251",
  darkOnPrimary: "#FFFFFF",
  darkPrimaryContainer: "#003920",
  darkOnPrimaryContainer: "#C1FFD5",
  darkOutline: "#88948A",
  darkOutlineVariant: "#3E4941",
} as const;

export const OBSIDIAN = PALETTE.obsidianInk;
export const EMERALD = PALETTE.emeraldPrimary;
export const PURE_WHITE = PALETTE.pureWhite;

export const FONT_FAMILY = {
  display: Platform.select({ web: '"Alata", sans-serif', ios: "System", default: undefined }),
  headline: Platform.select({ web: '"Alata", sans-serif', ios: "System", default: undefined }),
  title: Platform.select({ web: '"Instrument Sans", sans-serif', ios: "System", default: undefined }),
  body: Platform.select({ web: '"Instrument Sans", sans-serif', ios: "System", default: undefined }),
  label: Platform.select({ web: '"Instrument Sans", sans-serif', ios: "System", default: undefined }),
  mono: Platform.select({
    web: '"Red Hat Mono", monospace',
    ios: "Menlo",
    android: "monospace",
    default: "monospace",
  }),
} as const;

export const TYPOGRAPHY: Record<string, TextStyle> = {
  displayLg: { fontFamily: FONT_FAMILY.display, fontSize: 40, lineHeight: 46, letterSpacing: -0.75, fontWeight: "400" },
  displayLgMobile: { fontFamily: FONT_FAMILY.display, fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontWeight: "400" },
  headlineLg: { fontFamily: FONT_FAMILY.headline, fontSize: 28, lineHeight: 34, letterSpacing: -0.4, fontWeight: "400" },
  headlineLgMobile: { fontFamily: FONT_FAMILY.headline, fontSize: 24, lineHeight: 30, letterSpacing: -0.25, fontWeight: "400" },
  headlineMd: { fontFamily: FONT_FAMILY.headline, fontSize: 20, lineHeight: 26, letterSpacing: -0.2, fontWeight: "400" },
  titleMd: { fontFamily: FONT_FAMILY.title, fontSize: 16, lineHeight: 22, letterSpacing: 0, fontWeight: "600" },
  bodyMd: { fontFamily: FONT_FAMILY.body, fontSize: 15, lineHeight: 22, letterSpacing: 0, fontWeight: "400" },
  bodySm: { fontFamily: FONT_FAMILY.body, fontSize: 13, lineHeight: 18, letterSpacing: 0, fontWeight: "400" },
  labelLg: { fontFamily: FONT_FAMILY.label, fontSize: 14, lineHeight: 20, letterSpacing: 0.1, fontWeight: "600" },
  labelSm: { fontFamily: FONT_FAMILY.label, fontSize: 12, lineHeight: 14, letterSpacing: 0.25, fontWeight: "600" },
  monoMd: { fontFamily: FONT_FAMILY.mono, fontSize: 14, lineHeight: 20, letterSpacing: 0, fontWeight: "500", fontVariant: ["tabular-nums"] },
};

export const RADII = {
  sm: 8,
  default: 14,
  md: 18,
  lg: 24,
  xl: 28,
  full: 9999,
} as const;

export const SPACING = {
  gutterXs: 4,
  gutterSm: 8,
  gutterMd: 16,
  gutterLg: 24,
  gutterXl: 32,
  section: 24,
  pageMargin: 16,
} as const;

export interface GlassTheme {
  name: ThemeName;
  bg: string;
  bgDeep: string;
  surface: string;
  onSurface: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  onSurfaceVariant: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  outline: string;
  outlineVariant: string;
  success: string;
  onSuccess: string;
  warning: string;
  onWarning: string;
  error: string;
  onError: string;
  errorContainer: string;
  onErrorContainer: string;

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
  bg: PALETTE.darkSurface,
  bgDeep: PALETTE.darkSurfaceContainerLow,
  surface: PALETTE.darkSurface,
  onSurface: PALETTE.darkOnSurface,
  surfaceContainerLow: PALETTE.darkSurfaceContainerLow,
  surfaceContainer: PALETTE.darkSurfaceContainer,
  surfaceContainerHigh: PALETTE.darkSurfaceContainerHigh,
  onSurfaceVariant: PALETTE.darkOnSurfaceVariant,
  primary: PALETTE.darkPrimary,
  onPrimary: PALETTE.darkOnPrimary,
  primaryContainer: PALETTE.darkPrimaryContainer,
  onPrimaryContainer: PALETTE.darkOnPrimaryContainer,
  outline: PALETTE.darkOutline,
  outlineVariant: PALETTE.darkOutlineVariant,
  success: PALETTE.success,
  onSuccess: PALETTE.onSuccess,
  warning: PALETTE.darkWarning,
  onWarning: PALETTE.darkOnWarning,
  error: PALETTE.darkError,
  onError: PALETTE.darkOnError,
  errorContainer: PALETTE.errorContainer,
  onErrorContainer: PALETTE.onErrorContainer,

  text: PALETTE.darkOnSurface,
  muted: PALETTE.darkOnSurfaceVariant,
  faint: PALETTE.darkOutline,
  link: PALETTE.darkOnPrimaryContainer,
  glassTint: "rgba(32, 25, 33, 0.72)",
  glassSolid: "rgba(32, 25, 33, 0.88)",
  glassEmerald: "rgba(20, 130, 81, 0.20)",
  edge: "rgba(62, 73, 65, 0.65)",
  edgeStrong: "rgba(20, 130, 81, 0.65)",
  divider: "rgba(62, 73, 65, 0.45)",
  scrim: "rgba(3, 1, 4, 0.72)",
  sheetBlurIntensity: 68,
  cardBlurIntensity: 36,
  emerald: EMERALD,
  voidInk: OBSIDIAN,
  whiteInk: PURE_WHITE,
  mint: PALETTE.darkOnPrimaryContainer,
  violet: PALETTE.darkOnPrimaryContainer,
  blue: PALETTE.darkOnPrimaryContainer,
  coral: PALETTE.errorContainer,
  gold: PALETTE.warning,
  pink: PALETTE.darkOnPrimaryContainer,
  orbA: ["rgba(0, 57, 32, 0.55)", "transparent"],
  orbB: ["rgba(20, 30, 23, 0.45)", "transparent"],
  orbC: ["rgba(20, 130, 81, 0.16)", "transparent"],
  heroGrad: [PALETTE.darkPrimary, "#0D5F3A"],
  investGrad: [PALETTE.darkPrimary, PALETTE.darkPrimaryContainer],
  billGrad: [PALETTE.darkPrimary, "#0A3A24"],
  fabGrad: [PALETTE.darkPrimary, "#0F6B42"],
  fabText: PALETTE.darkOnPrimary,
  primaryBtn: PALETTE.darkPrimary,
  primaryBtnText: PALETTE.darkOnPrimary,
  heroText: PALETTE.pureWhite,
  heroMuted: "rgba(255, 255, 255, 0.84)",
};

export const light: GlassTheme = {
  name: "light",
  bg: PALETTE.lightSurface,
  bgDeep: PALETTE.lightSurfaceContainerLow,
  surface: PALETTE.lightSurface,
  onSurface: PALETTE.lightOnSurface,
  surfaceContainerLow: PALETTE.lightSurfaceContainerLow,
  surfaceContainer: PALETTE.lightSurfaceContainer,
  surfaceContainerHigh: PALETTE.lightSurfaceContainerHigh,
  onSurfaceVariant: PALETTE.lightOnSurfaceVariant,
  primary: PALETTE.lightPrimary,
  onPrimary: PALETTE.lightOnPrimary,
  primaryContainer: PALETTE.lightPrimaryContainer,
  onPrimaryContainer: PALETTE.lightOnPrimaryContainer,
  outline: PALETTE.lightOutline,
  outlineVariant: PALETTE.lightOutlineVariant,
  success: PALETTE.success,
  onSuccess: PALETTE.onSuccess,
  warning: PALETTE.darkWarning,
  onWarning: PALETTE.darkOnWarning,
  error: PALETTE.darkError,
  onError: PALETTE.darkOnError,
  errorContainer: PALETTE.errorContainer,
  onErrorContainer: PALETTE.onErrorContainer,

  text: PALETTE.lightOnSurface,
  muted: PALETTE.lightOnSurfaceVariant,
  faint: PALETTE.lightOutline,
  link: PALETTE.lightPrimary,
  glassTint: "rgba(255, 255, 255, 0.82)",
  glassSolid: "rgba(255, 255, 255, 0.92)",
  glassEmerald: "rgba(245, 255, 244, 0.90)",
  edge: "rgba(190, 202, 191, 0.65)",
  edgeStrong: "rgba(20, 130, 81, 0.45)",
  divider: "rgba(190, 202, 191, 0.42)",
  scrim: "rgba(3, 1, 4, 0.42)",
  sheetBlurIntensity: 74,
  cardBlurIntensity: 42,
  emerald: EMERALD,
  voidInk: OBSIDIAN,
  whiteInk: PURE_WHITE,
  mint: PALETTE.lightPrimary,
  violet: PALETTE.lightPrimary,
  blue: PALETTE.lightPrimary,
  coral: PALETTE.error,
  gold: PALETTE.warning,
  pink: PALETTE.lightPrimary,
  orbA: ["rgba(193, 255, 213, 0.60)", "transparent"],
  orbB: ["rgba(232, 244, 232, 0.55)", "transparent"],
  orbC: ["rgba(20, 130, 81, 0.10)", "transparent"],
  heroGrad: [PALETTE.lightPrimary, "#0F6940"],
  investGrad: [PALETTE.lightPrimary, "#0B5836"],
  billGrad: [PALETTE.lightPrimary, "#0B4D30"],
  fabGrad: [PALETTE.lightPrimary, "#0F6B42"],
  fabText: PALETTE.lightOnPrimary,
  primaryBtn: PALETTE.lightPrimary,
  primaryBtnText: PALETTE.lightOnPrimary,
  heroText: PALETTE.pureWhite,
  heroMuted: "rgba(255, 255, 255, 0.88)",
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
  const pad = isCompact ? 12 : isDesktop ? 32 : isWide ? 24 : SPACING.pageMargin;
  return { width: safeW, height: safeH, isCompact, isTablet, isDesktop, isWide, isShort, pad };
}

export function makeGlassStyles(T: GlassTheme, width = 390, height = 844) {
  const L = getLayoutInfo(width, height);
  const isDark = T.name === "dark";
  const shellMaxWidth = L.isDesktop ? undefined : L.isTablet ? 800 : 440;
  const shadow: ViewStyle =
    Platform.OS === "ios" || Platform.OS === "web"
      ? ({
          shadowColor: isDark ? "#000000" : OBSIDIAN,
          shadowOpacity: isDark ? 0.45 : 0.08,
          shadowRadius: 20,
          shadowOffset: { width: 0, height: 8 },
        } as ViewStyle)
      : { elevation: 4 };

  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: T.surface },
    bg: {
      flex: 1,
      backgroundColor: L.isDesktop ? T.surfaceContainerLow : T.surface,
      overflow: "hidden",
      alignItems: L.isDesktop ? "stretch" : "center",
    },
    phoneShell: {
      flex: 1,
      width: "100%",
      maxWidth: shellMaxWidth,
      position: "relative",
      flexDirection: L.isDesktop ? "row" : "column",
    },
    desktopSidebar: {
      width: 256,
      flexShrink: 0,
      padding: SPACING.gutterMd,
      backgroundColor: T.glassSolid,
      borderRightWidth: 1,
      borderRightColor: T.divider,
      justifyContent: "space-between",
      gap: 16,
    },
    desktopWorkspace: {
      flex: 1,
      minWidth: 0,
      flexDirection: "column",
    },
    desktopContentWrap: {
      width: "100%",
      maxWidth: 1152,
      alignSelf: "center",
    },

    orbA: { position: "absolute", width: L.isWide ? 520 : 288, height: L.isWide ? 520 : 288, borderRadius: 260, top: -96, right: -96 },
    orbB: { position: "absolute", width: L.isWide ? 460 : 288, height: L.isWide ? 460 : 288, borderRadius: 230, top: 260, left: -120 },
    orbC: { position: "absolute", width: L.isWide ? 420 : 288, height: L.isWide ? 420 : 288, borderRadius: 210, bottom: -96, right: -80 },

    top: {
      minHeight: L.isCompact ? 54 : 62,
      paddingHorizontal: L.pad,
      paddingVertical: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: L.isCompact ? 6 : 10,
      backgroundColor: T.glassSolid,
      borderBottomWidth: 1,
      borderBottomColor: T.divider,
    },
    mark: {
      width: L.isCompact ? 32 : 36,
      height: L.isCompact ? 32 : 36,
      borderRadius: RADII.default,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: T.primary,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.22)",
      flexShrink: 0,
    },
    brand: { ...TYPOGRAPHY.headlineMd, color: T.onSurface, flexShrink: 1 },
    topButton: {
      minWidth: 38,
      minHeight: 38,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: RADII.full,
      backgroundColor: T.surfaceContainerLow,
      borderWidth: 1,
      borderColor: T.divider,
      flexShrink: 0,
    },
    avatar: {
      width: 38,
      height: 38,
      borderRadius: RADII.full,
      backgroundColor: T.primary,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255,255,255,0.28)" : "rgba(3,1,4,0.10)",
      flexShrink: 0,
    },

    content: { paddingHorizontal: L.pad, paddingTop: L.isCompact ? 12 : 18 },

    bentoRow: {
      flexDirection: L.isWide ? "row" : "column",
      gap: L.isWide ? 20 : 0,
      alignItems: L.isWide ? "stretch" : "stretch",
    },
    bentoCol: {
      flex: L.isWide ? 1 : undefined,
      minWidth: 0,
      width: L.isWide ? undefined : "100%",
    },
    bentoThreeCol: {
      flexDirection: L.isDesktop ? "row" : "column",
      gap: 16,
      alignItems: "stretch",
    },

    eyebrow: {
      ...TYPOGRAPHY.labelSm,
      color: T.link,
      letterSpacing: 1.4,
      marginBottom: 4,
      textTransform: "uppercase",
    },
    h1: {
      ...(L.isWide ? TYPOGRAPHY.headlineLg : TYPOGRAPHY.headlineLgMobile),
      color: T.onSurface,
    },
    h2: {
      ...TYPOGRAPHY.titleMd,
      color: T.onSurface,
      flexShrink: 1,
    },
    sub: { ...TYPOGRAPHY.bodySm, color: T.onSurfaceVariant, marginTop: 4 },
    meta: { ...TYPOGRAPHY.bodySm, color: T.onSurfaceVariant },
    title: { ...TYPOGRAPHY.titleMd, fontSize: 15, lineHeight: 20, color: T.onSurface },
    value: { ...TYPOGRAPHY.monoMd, color: T.onSurface },
    big: {
      ...(L.isWide ? TYPOGRAPHY.displayLg : TYPOGRAPHY.displayLgMobile),
      color: T.heroText,
      marginVertical: 8,
      fontVariant: ["tabular-nums"],
    },
    statBig: {
      ...TYPOGRAPHY.headlineMd,
      fontSize: L.isCompact ? 20 : 24,
      lineHeight: 30,
      color: T.onSurface,
      marginTop: 6,
      fontVariant: ["tabular-nums"],
    },
    statValue: {
      ...TYPOGRAPHY.headlineMd,
      fontSize: L.isCompact ? 16 : 18,
      color: T.onSurface,
      marginTop: 4,
      fontVariant: ["tabular-nums"],
    },
    help: { ...TYPOGRAPHY.bodySm, fontSize: 12, color: T.outline, marginTop: 12, paddingHorizontal: 2 },
    link: { ...TYPOGRAPHY.labelSm, color: T.link },

    header: { marginBottom: L.isCompact ? 14 : 18 },
    section: {
      marginTop: 20,
      marginBottom: 10,
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 8,
    },

    glassWrap: {
      borderRadius: RADII.lg,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: T.edge,
      backgroundColor: T.glassSolid,
      ...shadow,
    },
    glass: { padding: SPACING.gutterMd, backgroundColor: T.glassTint },
    card: { paddingVertical: 4, paddingHorizontal: SPACING.gutterMd },
    note: { padding: SPACING.gutterMd, marginTop: 12 },

    hero: {
      borderRadius: RADII.lg,
      padding: 20,
      minHeight: L.isCompact ? 136 : 152,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.24)",
      marginBottom: 12,
      ...shadow,
    },
    herotop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
    secure: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: RADII.full,
      backgroundColor: T.onPrimaryContainer,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.16)",
    },
    secureText: { ...TYPOGRAPHY.labelSm, color: T.primaryContainer, fontSize: 11 },

    stats: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    stat: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: width < 360 ? "100%" : 148,
      minWidth: width < 360 ? "100%" : 138,
      padding: SPACING.gutterMd,
      borderRadius: RADII.lg,
      minHeight: 96,
    },
    statIcon: {
      width: 34,
      height: 34,
      borderRadius: RADII.sm,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 8,
      backgroundColor: T.primary,
    },
    dues: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: width < 360 ? "100%" : 150,
      minWidth: width < 360 ? "100%" : 142,
      padding: SPACING.gutterMd,
      minHeight: 102,
    },

    cat: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: T.divider },
    bar: {
      height: 8,
      borderRadius: RADII.full,
      backgroundColor: T.surfaceContainerHigh,
      marginTop: 8,
      overflow: "hidden",
    },

    row: {
      minHeight: 60,
      paddingVertical: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomWidth: 1,
      borderBottomColor: T.divider,
    },
    rowIcon: {
      width: 40,
      height: 40,
      borderRadius: RADII.full,
      backgroundColor: T.primaryContainer,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },

    badge: {
      borderWidth: 1,
      borderRadius: RADII.full,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },

    available: { padding: SPACING.gutterMd, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
    targetIcon: {
      width: 42,
      height: 42,
      borderRadius: RADII.default,
      backgroundColor: T.primary,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    availableAmount: {
      ...TYPOGRAPHY.headlineMd,
      color: T.onSurface,
      marginTop: 2,
      fontVariant: ["tabular-nums"],
    },
    planButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: T.primary,
      borderRadius: RADII.full,
      paddingHorizontal: 16,
      paddingVertical: 10,
      minHeight: 40,
    },
    planLabel: { ...TYPOGRAPHY.labelLg, color: T.onPrimary },
    analysis: { padding: SPACING.gutterMd, marginTop: 12 },
    goal: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: T.divider, gap: 9 },

    billHero: {
      borderRadius: RADII.lg,
      padding: 20,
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
      borderRadius: RADII.full,
      backgroundColor: T.primary,
    },

    fab: {
      position: "absolute",
      bottom: L.isShort ? 78 : 88,
      right: SPACING.pageMargin,
      zIndex: 4,
      borderRadius: RADII.full,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.24)",
      ...shadow,
    },
    fabGrad: {
      minHeight: L.isCompact ? 44 : 48,
      paddingHorizontal: L.isCompact ? 14 : 18,
      paddingVertical: 10,
      gap: 7,
      flexDirection: "row",
      alignItems: "center",
    },
    fabText: { ...TYPOGRAPHY.labelLg, color: T.fabText },

    navOuter: {
      position: "absolute",
      bottom: L.isShort ? 6 : 10,
      left: L.isWide ? 0 : 12,
      right: L.isWide ? 0 : 12,
      alignItems: "center",
    },
    navWrap: {
      width: "100%",
      maxWidth: L.isWide ? 520 : undefined,
      borderRadius: RADII.xl,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: T.edge,
      ...shadow,
    },
    nav: {
      minHeight: L.isShort ? 58 : 66,
      paddingVertical: 4,
      paddingHorizontal: 8,
      backgroundColor: T.glassSolid,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
    },
    navItem: {
      minWidth: L.isCompact ? 48 : 58,
      minHeight: 46,
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: RADII.default,
    },
    navIcon: {
      width: L.isCompact ? 40 : 46,
      height: 28,
      borderRadius: RADII.full,
      alignItems: "center",
      justifyContent: "center",
    },
    activeIcon: { backgroundColor: T.primary },
    navLabel: { ...TYPOGRAPHY.labelSm, fontSize: 11, color: T.onSurfaceVariant },

    input: {
      minHeight: 46,
      borderRadius: RADII.default,
      paddingHorizontal: 14,
      paddingVertical: 10,
      color: T.onSurface,
      backgroundColor: T.surfaceContainerLow,
      borderWidth: 1,
      borderColor: T.outlineVariant,
      marginBottom: 10,
      ...TYPOGRAPHY.bodyMd,
    },
    amountBox: {
      minHeight: 54,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: RADII.default,
      paddingHorizontal: 14,
      paddingVertical: 6,
      backgroundColor: T.surfaceContainerLow,
      borderWidth: 1,
      borderColor: T.outlineVariant,
      marginBottom: 10,
    },
    amountInput: {
      ...TYPOGRAPHY.headlineMd,
      color: T.onSurface,
      flex: 1,
      fontFamily: FONT_FAMILY.mono,
      fontVariant: ["tabular-nums"],
    },
    save: {
      minHeight: 48,
      borderRadius: RADII.full,
      backgroundColor: T.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingHorizontal: SPACING.gutterLg,
      paddingVertical: 12,
      marginTop: 8,
      ...shadow,
    },
    saveText: { ...TYPOGRAPHY.labelLg, color: T.onPrimary },
    ghostBtn: {
      minHeight: 44,
      borderRadius: RADII.full,
      borderWidth: 1,
      borderColor: T.outlineVariant,
      backgroundColor: T.surfaceContainerLow,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      marginTop: 8,
      paddingHorizontal: SPACING.gutterMd,
      paddingVertical: 10,
    },
    deleteButton: {
      marginTop: 14,
      borderWidth: 1,
      borderColor: T.errorContainer,
      borderRadius: RADII.full,
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 12,
      paddingHorizontal: 18,
      backgroundColor: T.errorContainer,
    },

    kindGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 10 },
    kindTile: {
      minHeight: 36,
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: RADII.full,
      backgroundColor: T.surfaceContainerLow,
      borderWidth: 1,
      borderColor: T.outlineVariant,
      alignItems: "center",
      justifyContent: "center",
    },
    kindActive: { backgroundColor: T.primary, borderColor: T.primary },

    modalRoot: { flex: 1, justifyContent: "flex-end" },
    scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: T.scrim },
    modal: {
      maxHeight: "90%",
      padding: 20,
      paddingBottom: Platform.OS === "ios" ? 34 : 22,
      borderTopLeftRadius: RADII.xl,
      borderTopRightRadius: RADII.xl,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: T.edge,
      backgroundColor: T.surfaceContainer,
    },
    modalHandle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: T.outlineVariant,
      alignSelf: "center",
      marginBottom: 14,
    },
    modalTitle: { ...TYPOGRAPHY.headlineMd, color: T.onSurface, marginBottom: 4 },

    moreModalRoot: { flex: 1, alignItems: "flex-end", paddingTop: 56, paddingRight: 16 },
    moreScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: T.scrim },
    morePanel: {
      width: 300,
      maxHeight: "86%",
      padding: 16,
      borderRadius: RADII.lg,
      overflow: "hidden",
      backgroundColor: T.glassSolid,
      borderWidth: 1,
      borderColor: T.edge,
      ...shadow,
    },

    profileCard: { padding: 14, flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
    profileAvatar: {
      width: 44,
      height: 44,
      borderRadius: RADII.full,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: T.primary,
    },
    moreMenu: { borderRadius: RADII.md, overflow: "hidden", borderWidth: 1, borderColor: T.edge, backgroundColor: T.glassSolid },
    moreRow: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 12,
      borderBottomWidth: 1,
      borderBottomColor: T.divider,
    },
    moreIcon: {
      width: 34,
      height: 34,
      borderRadius: RADII.default,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: T.primaryContainer,
    },
    backButton: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginBottom: 14,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: RADII.full,
      borderWidth: 1,
      borderColor: T.edge,
      backgroundColor: T.surfaceContainerLow,
    },
    securityNote: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14 },

    auth: { flexGrow: 1, justifyContent: "center", padding: L.isCompact ? 14 : 22 },
    authLink: { textAlign: "center", color: T.link, ...TYPOGRAPHY.labelSm, marginTop: 14 },
  });
}

export type GlassStyles = ReturnType<typeof makeGlassStyles>;
