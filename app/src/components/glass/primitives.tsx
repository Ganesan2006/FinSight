// iPhone Liquid Glass UI Primitives — strict 60/30/10 White, Emerald, Obsidian.
import React from "react";
import { Modal, Platform, Pressable, ScrollView, StyleProp, Text, TextInput, View, ViewStyle } from "react-native";
import { BlurView } from "expo-blur";
import { ChevronRight, X } from "lucide-react-native";
import { EMERALD, GlassStyles, GlassTheme, LayoutInfo, PURE_WHITE } from "../../theme/glass";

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

export function Glass({ ctx, children, style, contentStyle }: { ctx: Ctx; children: React.ReactNode; style?: StyleProp<ViewStyle>; contentStyle?: StyleProp<ViewStyle> }) {
  const androidSolid = Platform.OS === "android";
  return (
    <View style={[ctx.s.glassWrap, webGlassBackdrop, style]}>
      {androidSolid ? (
        <View style={[ctx.s.glass, contentStyle]}>{children}</View>
      ) : (
        <BlurView intensity={ctx.T.cardBlurIntensity} tint={ctx.T.name as any} style={[ctx.s.glass, contentStyle]}>
          {children}
        </BlurView>
      )}
    </View>
  );
}

export function Header({ ctx, title, sub }: { ctx: Ctx; title: string; sub?: string }) {
  return (
    <View style={ctx.s.header}>
      <Text style={ctx.s.eyebrow}>FINANCE COPILOT</Text>
      <Text style={ctx.s.h1}>{title}</Text>
      {!!sub && <Text style={ctx.s.sub}>{sub}</Text>}
    </View>
  );
}

export function Section({ ctx, title, right, onPress }: { ctx: Ctx; title: string; right?: string; onPress?: () => void }) {
  return (
    <View style={ctx.s.section}>
      <Text style={ctx.s.h2}>{title}</Text>
      {!!right && (
        <Pressable accessibilityRole={onPress ? "button" : "text"} onPress={onPress} hitSlop={8}>
          <Text style={ctx.s.link}>{right}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Bar({ ctx, value, color }: { ctx: Ctx; value: number; color?: string }) {
  const pct = Math.min(100, Math.max(0, value));
  return (
    <View style={ctx.s.bar}>
      <View style={{ width: `${pct}%` as any, height: "100%", backgroundColor: color || EMERALD, borderRadius: 999 }} />
    </View>
  );
}

export function Badge({
  ctx,
  label,
  color,
  solid,
}: {
  ctx: Ctx;
  label: string;
  color?: string;
  solid?: boolean;
}) {
  const isEmerald = solid || !color || color === EMERALD;
  if (isEmerald) {
    return (
      <View style={[ctx.s.badge, { borderColor: EMERALD, backgroundColor: EMERALD }]}>
        <Text style={{ color: PURE_WHITE, fontSize: 10, fontWeight: "700" }}>{label}</Text>
      </View>
    );
  }
  return (
    <View style={[ctx.s.badge, { borderColor: color, backgroundColor: ctx.T.name === "dark" ? "rgba(255,255,255,0.10)" : "rgba(3,1,4,0.06)" }]}>
      <Text style={{ color, fontSize: 10, fontWeight: "700" }}>{label}</Text>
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
  const iconColor = ctx.T.name === "dark" ? PURE_WHITE : EMERALD;
  const amountColor =
    color && color !== EMERALD && color !== ctx.T.text
      ? color
      : color === EMERALD && ctx.T.name === "dark"
      ? PURE_WHITE
      : color || ctx.T.text;

  const body = (
    <>
      <View style={ctx.s.rowIcon}>
        {Icon ? (
          <Icon size={16} color={iconColor} />
        ) : (
          <Text style={{ color: iconColor, fontWeight: "700", fontSize: 12 }}>{title.slice(0, 1).toUpperCase()}</Text>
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
}: {
  ctx: Ctx;
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: any;
  secure?: boolean;
  multiline?: boolean;
}) {
  return (
    <>
      {!!label && <Text style={[ctx.s.meta, { marginBottom: 5, color: ctx.T.muted, fontWeight: "600" }]}>{label}</Text>}
      <TextInput
        accessibilityLabel={label || placeholder}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={ctx.T.faint}
        keyboardType={keyboardType}
        secureTextEntry={secure}
        multiline={multiline}
        autoCapitalize="none"
        style={[ctx.s.input, multiline ? { height: 82, paddingTop: 12, textAlignVertical: "top" } : null]}
      />
    </>
  );
}

export function AmountField({ ctx, symbol, value, onChangeText }: { ctx: Ctx; symbol: string; value: string; onChangeText: (v: string) => void }) {
  return (
    <View style={ctx.s.amountBox}>
      <Text style={{ color: ctx.T.name === "dark" ? PURE_WHITE : EMERALD, fontSize: 16, fontWeight: "700" }}>{symbol}</Text>
      <TextInput
        accessibilityLabel={`Amount in ${symbol}`}
        value={value}
        onChangeText={onChangeText}
        placeholder="0"
        keyboardType="decimal-pad"
        placeholderTextColor={ctx.T.faint}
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
            <Text style={{ color: active ? PURE_WHITE : ctx.T.text, fontSize: 11, fontWeight: active ? "700" : "600" }}>{o}</Text>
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
          backgroundColor: ctx.T.name === "dark" ? "rgba(255,255,255,0.08)" : "rgba(3,1,4,0.06)",
          borderWidth: 1,
          borderColor: ctx.T.text,
          justifyContent: "center",
        },
        (disabled || loading) && { opacity: 0.52 },
      ]}
    >
      <Text style={[ctx.s.saveText, danger && { color: ctx.T.text }]}>{loading ? "Please wait…" : label}</Text>
      {!danger && <ChevronRight size={17} color={PURE_WHITE} />}
    </Pressable>
  );
}

export function GhostButton({ ctx, label, icon: Icon, onPress }: { ctx: Ctx; label: string; icon?: any; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={ctx.s.ghostBtn} onPress={onPress}>
      {!!Icon && <Icon size={15} color={ctx.T.link} />}
      <Text style={{ color: ctx.T.link, fontSize: 12, fontWeight: "700" }}>{label}</Text>
    </Pressable>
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
          <X color={ctx.T.muted} size={18} />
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
