// Finsight Liquid Glass UI Primitives — strict 60/30/10 White, Emerald, Obsidian.
import React, { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleProp, Text, TextInput, View, ViewStyle } from "react-native";
import { BlurView } from "expo-blur";
import { ChevronDown, ChevronRight, X } from "lucide-react-native";
import { EMERALD, FONT_FAMILY, GlassStyles, GlassTheme, LayoutInfo, PURE_WHITE, RADII, TYPOGRAPHY } from "../../theme/glass";

export interface Ctx {
  s: GlassStyles;
  T: GlassTheme;
  layout: LayoutInfo;
  money: (n: number, currency?: string) => string;
  iso: (offsetDays?: number) => string;
  fmtDate: (d: string) => string;
}

const webGlassBackdrop: any =
  Platform.OS === "web"
    ? { backdropFilter: "blur(24px) saturate(160%)", WebkitBackdropFilter: "blur(24px) saturate(160%)" }
    : {};

export function Glass({
  ctx,
  children,
  style,
  contentStyle,
  tone = "default",
}: {
  ctx: Ctx;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  tone?: "default" | "low" | "primaryContainer" | "errorContainer";
}) {
  const androidSolid = Platform.OS === "android";
  const toneWrap: ViewStyle | undefined =
    tone === "primaryContainer"
      ? { backgroundColor: ctx.T.primaryContainer, borderColor: ctx.T.primary }
      : tone === "errorContainer"
      ? { backgroundColor: ctx.T.errorContainer, borderColor: ctx.T.error }
      : tone === "low"
      ? { backgroundColor: ctx.T.surfaceContainerLow }
      : undefined;
  const toneInner: ViewStyle | undefined =
    tone === "primaryContainer" || tone === "errorContainer" ? { backgroundColor: "transparent" } : undefined;

  return (
    <View style={[ctx.s.glassWrap, webGlassBackdrop, toneWrap, style]}>
      {androidSolid || tone === "primaryContainer" || tone === "errorContainer" ? (
        <View style={[ctx.s.glass, toneInner, contentStyle]}>{children}</View>
      ) : (
        <BlurView intensity={ctx.T.cardBlurIntensity} tint={ctx.T.name as any} style={[ctx.s.glass, toneInner, contentStyle]}>
          {children}
        </BlurView>
      )}
    </View>
  );
}

export function Header({ ctx, title, sub }: { ctx: Ctx; title: string; sub?: string }) {
  return (
    <View style={ctx.s.header}>
      <Text accessibilityRole="header" style={ctx.s.h1}>{title}</Text>
      {!!sub && <Text style={ctx.s.sub}>{sub}</Text>}
    </View>
  );
}

export function Section({ ctx, title, right, onPress }: { ctx: Ctx; title: string; right?: string; onPress?: () => void }) {
  return (
    <View style={ctx.s.section}>
      <Text style={ctx.s.h2}>{title}</Text>
      {!!right && (
        onPress ? (
          <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
            <Text style={ctx.s.link}>{right}</Text>
          </Pressable>
        ) : (
          <Text style={ctx.s.link}>{right}</Text>
        )
      )}
    </View>
  );
}

export function Bar({ ctx, value, color }: { ctx: Ctx; value: number; color?: string }) {
  const pct = Math.min(100, Math.max(0, value));
  return (
    <View style={ctx.s.bar}>
      <View style={{ width: `${pct}%` as any, height: "100%", backgroundColor: color || ctx.T.primary, borderRadius: 999 }} />
    </View>
  );
}

export function Badge({
  ctx,
  label,
  color,
  solid,
  tone,
}: {
  ctx: Ctx;
  label: string;
  color?: string;
  solid?: boolean;
  tone?: "primary" | "success" | "warning" | "error" | "neutral";
}) {
  if (tone === "error") {
    return (
      <View style={[ctx.s.badge, { borderColor: ctx.T.error, backgroundColor: ctx.T.errorContainer }]}>
        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onErrorContainer }}>{label}</Text>
      </View>
    );
  }
  if (tone === "warning") {
    return (
      <View style={[ctx.s.badge, { borderColor: ctx.T.warning, backgroundColor: ctx.T.warning }]}>
        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onWarning }}>{label}</Text>
      </View>
    );
  }
  if (tone === "neutral") {
    return (
      <View style={[ctx.s.badge, { borderColor: ctx.T.outlineVariant, backgroundColor: ctx.T.surfaceContainer }]}>
        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>{label}</Text>
      </View>
    );
  }
  if (tone === "primary" || tone === "success" || solid || !color || color === EMERALD || color === ctx.T.primary) {
    return (
      <View style={[ctx.s.badge, { borderColor: ctx.T.primary, backgroundColor: solid ? ctx.T.primary : ctx.T.primaryContainer }]}>
        <Text style={{ ...TYPOGRAPHY.labelSm, color: solid ? ctx.T.onPrimary : ctx.T.onPrimaryContainer }}>{label}</Text>
      </View>
    );
  }
  return (
    <View style={[ctx.s.badge, { borderColor: ctx.T.outlineVariant, backgroundColor: ctx.T.surfaceContainerLow }]}>
      <Text style={{ ...TYPOGRAPHY.labelSm, color }}>{label}</Text>
    </View>
  );
}

export function Row({
  ctx,
  title,
  sub,
  amount,
  color,
  icon: Icon,
  onPress,
  right,
}: {
  ctx: Ctx;
  title: string;
  sub?: string;
  amount?: string;
  color?: string;
  icon?: any;
  onPress?: () => void;
  right?: React.ReactNode;
}) {
  const iconColor = ctx.T.onPrimaryContainer;
  const amountColor = color || ctx.T.onSurface;

  const body = (
    <>
      <View style={ctx.s.rowIcon}>
        {Icon ? (
          <Icon size={17} color={iconColor} />
        ) : (
          <Text style={{ color: iconColor, fontWeight: "700", fontSize: 13 }}>{title.slice(0, 1).toUpperCase()}</Text>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={ctx.s.title}>{title}</Text>
        {!!sub && <Text style={[ctx.s.meta, { marginTop: 2 }]} numberOfLines={2}>{sub}</Text>}
      </View>
      {!!amount && <Text style={[ctx.s.value, { color: amountColor, flexShrink: 0 }]}>{amount}</Text>}
      {right}
    </>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={ctx.s.row}>{body}</Pressable> : <View style={ctx.s.row}>{body}</View>;
}

export function Field({
  ctx,
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  secure,
  multiline,
  maxLength,
  autoComplete,
  textContentType,
}: {
  ctx: Ctx;
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: any;
  secure?: boolean;
  multiline?: boolean;
  maxLength?: number;
  autoComplete?: any;
  textContentType?: any;
}) {
  return (
    <>
      {!!label && <Text style={[ctx.s.meta, { marginBottom: 5, color: ctx.T.onSurface, fontWeight: "600" }]}>{label}</Text>}
      <TextInput
        accessibilityLabel={label || placeholder}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={ctx.T.outline}
        keyboardType={keyboardType}
        secureTextEntry={secure}
        multiline={multiline}
        maxLength={maxLength}
        autoComplete={autoComplete}
        textContentType={textContentType}
        autoCapitalize="none"
        style={[ctx.s.input, multiline ? { height: 88, paddingTop: 12, textAlignVertical: "top" } : null]}
      />
    </>
  );
}

export function DateField({
  ctx,
  label,
  value,
  onChangeText,
  placeholder = "YYYY-MM-DD",
}: {
  ctx: Ctx;
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
}) {
  if (Platform.OS === "web") {
    const InputTag = "input" as any;
    return (
      <View style={{ marginBottom: 10 }}>
        {!!label && <Text style={[ctx.s.meta, { marginBottom: 5, color: ctx.T.onSurface, fontWeight: "600" }]}>{label}</Text>}
        <InputTag
          type="date"
          aria-label={label || "Date"}
          value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""}
          onChange={(e: any) => onChangeText(String(e?.target?.value || ""))}
          style={{
            height: 46,
            width: "100%",
            boxSizing: "border-box",
            borderRadius: RADII.default,
            paddingLeft: 14,
            paddingRight: 14,
            color: ctx.T.onSurface,
            backgroundColor: ctx.T.surfaceContainerLow,
            border: `1px solid ${ctx.T.outlineVariant}`,
            fontFamily: FONT_FAMILY.mono,
            fontSize: 14,
            fontWeight: 500,
          }}
        />
      </View>
    );
  }
  return <Field ctx={ctx} label={label} value={value} onChangeText={onChangeText} placeholder={placeholder} />;
}

export function AmountField({ ctx, symbol, value, onChangeText, placeholder = "0" }: { ctx: Ctx; symbol: string; value: string; onChangeText: (v: string) => void; placeholder?: string }) {
  return (
    <View style={ctx.s.amountBox}>
      <Text style={{ ...TYPOGRAPHY.monoMd, color: ctx.T.link, fontWeight: "700" }}>{symbol}</Text>
      <TextInput
        accessibilityLabel={`Amount in ${symbol}`}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        keyboardType="decimal-pad"
        placeholderTextColor={ctx.T.outline}
        style={ctx.s.amountInput}
      />
    </View>
  );
}

export function Chips({ ctx, options, value, onChange }: { ctx: Ctx; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={ctx.s.kindGrid}>
      {options.map((o) => {
        const active = value === o;
        return (
          <Pressable
            key={o}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o)}
            style={[ctx.s.kindTile, active && ctx.s.kindActive]}
          >
            <Text style={{ ...TYPOGRAPHY.labelSm, color: active ? PURE_WHITE : ctx.T.onSurface }}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PrimaryButton({
  ctx,
  label,
  onPress,
  disabled,
  loading,
  danger,
}: {
  ctx: Ctx;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        ctx.s.save,
        danger && {
          backgroundColor: ctx.T.errorContainer,
          borderWidth: 1,
          borderColor: ctx.T.error,
          justifyContent: "center",
        },
        (disabled || loading) && { opacity: 0.52 },
      ]}
    >
      <Text style={[ctx.s.saveText, danger && { color: ctx.T.onErrorContainer }]}>{loading ? "Please wait…" : label}</Text>
      {!danger && <ChevronRight size={17} color={PURE_WHITE} />}
    </Pressable>
  );
}

export function GhostButton({ ctx, label, icon: Icon, onPress }: { ctx: Ctx; label: string; icon?: any; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={ctx.s.ghostBtn} onPress={onPress}>
      {!!Icon && <Icon size={15} color={ctx.T.link} />}
      <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>{label}</Text>
    </Pressable>
  );
}

export function Accordion({
  ctx,
  title,
  children,
  defaultOpen = false,
}: {
  ctx: Ctx;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Glass ctx={ctx} style={{ marginBottom: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}
      >
        <Text style={[ctx.s.title, { flex: 1 }]}>{title}</Text>
        <ChevronDown size={16} color={ctx.T.onSurfaceVariant} style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }} />
      </Pressable>
      {open && <View style={{ marginTop: 10 }}>{children}</View>}
    </Glass>
  );
}

export function GlassSheet({ ctx, visible, title, subtitle, onClose, children }: { ctx: Ctx; visible: boolean; title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  const androidSolid = Platform.OS === "android";
  const body = <SheetBody ctx={ctx} title={title} subtitle={subtitle} onClose={onClose}>{children}</SheetBody>;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={ctx.s.modalRoot}>
        <Pressable style={ctx.s.scrim} onPress={onClose} />
        {androidSolid ? (
          <View style={ctx.s.modal}>{body}</View>
        ) : (
          <BlurView intensity={ctx.T.sheetBlurIntensity} tint={ctx.T.name as any} style={ctx.s.modal}>
            {body}
          </BlurView>
        )}
      </View>
    </Modal>
  );
}

function SheetBody({ ctx, title, subtitle, onClose, children }: { ctx: Ctx; title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <View style={ctx.s.modalHandle} />
      <View style={[ctx.s.herotop, { marginBottom: 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={ctx.s.modalTitle}>{title}</Text>
          {!!subtitle && <Text style={ctx.s.meta}>{subtitle}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Close ${title}`} onPress={onClose} hitSlop={10}>
          <X color={ctx.T.onSurfaceVariant} size={18} />
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
        <View style={{ height: 10 }} />
      </ScrollView>
    </>
  );
}

export function EmptyState({ ctx, text }: { ctx: Ctx; text: string }) {
  return <Text style={[ctx.s.help, { paddingVertical: 16, textAlign: "center" }]}>{text}</Text>;
}
