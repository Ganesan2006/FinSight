import React, { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Ctx } from "../glass/primitives";
import { EMERALD, TYPOGRAPHY } from "../../theme/glass";

export interface TrendBarPoint {
  key: string;
  label: string;
  income: number;
  expense: number;
}

/**
 * Interactive grouped income-vs-expense trend bar chart powered by react-native-svg.
 * Tapping any bar selects that bucket to inspect exact values.
 */
export function CashflowTrendChart({
  ctx,
  data,
  height = 152,
}: {
  ctx: Ctx;
  data: TrendBarPoint[];
  height?: number;
}) {
  const [width, setWidth] = useState(320);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(data.length ? data.length - 1 : null);

  const safeData = useMemo(() => data.slice(-12), [data]);
  const maxVal = useMemo(
    () => Math.max(1, ...safeData.flatMap((d) => [d.income, d.expense])),
    [safeData],
  );
  const activePoint = selectedIdx !== null && safeData[selectedIdx] ? safeData[selectedIdx] : safeData[safeData.length - 1];

  if (!safeData.length) {
    return <Text style={ctx.s.meta}>No transactions in this period yet.</Text>;
  }

  const chartHeight = height - 28;
  const paddingX = 8;
  const plotWidth = Math.max(120, width - paddingX * 2);
  const groupWidth = plotWidth / safeData.length;
  const barWidth = Math.max(4, Math.min(16, (groupWidth - 8) / 2));

  return (
    <View onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); if (w > 80) setWidth(w); }}>
      {!!activePoint && (
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 8 }}>
          <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>Selected: {activePoint.label}</Text>
          <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: EMERALD }} />
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.link }}>Income: {ctx.money(activePoint.income)}</Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: ctx.T.error }} />
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.error }}>Expense: {ctx.money(activePoint.expense)}</Text>
            </View>
          </View>
        </View>
      )}
      <Svg width={width} height={height} accessibilityLabel="Cashflow trend chart">
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = chartHeight - ratio * (chartHeight - 10);
          return <Line key={ratio} x1={paddingX} y1={y} x2={width - paddingX} y2={y} stroke={ctx.T.divider} strokeDasharray="3 3" strokeWidth={1} />;
        })}
        {safeData.map((item, idx) => {
          const xStart = paddingX + idx * groupWidth + (groupWidth - barWidth * 2 - 3) / 2;
          const incH = Math.max(item.income > 0 ? 3 : 0, (item.income / maxVal) * (chartHeight - 14));
          const expH = Math.max(item.expense > 0 ? 3 : 0, (item.expense / maxVal) * (chartHeight - 14));
          const selected = selectedIdx === idx;
          return (
            <React.Fragment key={item.key}>
              <Rect
                x={xStart}
                y={chartHeight - incH}
                width={barWidth}
                height={incH}
                rx={3}
                fill={selected ? EMERALD : ctx.T.primaryContainer}
                stroke={ctx.T.primary}
                strokeWidth={selected ? 1.5 : 0.6}
              />
              <Rect
                x={xStart + barWidth + 3}
                y={chartHeight - expH}
                width={barWidth}
                height={expH}
                rx={3}
                fill={selected ? ctx.T.error : ctx.T.errorContainer}
                stroke={ctx.T.error}
                strokeWidth={selected ? 1.5 : 0.6}
              />
            </React.Fragment>
          );
        })}
      </Svg>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: -14 }}>
        {safeData.map((item, idx) => {
          const active = selectedIdx === idx;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={`Inspect ${item.label}: Income ${ctx.money(item.income)}, Expense ${ctx.money(item.expense)}`}
              accessibilityState={{ selected: active }}
              onPress={() => setSelectedIdx(idx)}
              style={{ flex: 1, alignItems: "center", justifyContent: "center", minHeight: 32, paddingVertical: 4 }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 11,
                  fontWeight: active ? "700" : "500",
                  color: active ? ctx.T.link : ctx.T.muted,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export interface NetWorthPoint {
  date: string;
  netWorth: number;
  assets: number;
  liabilities: number;
}

/**
 * Responsive SVG line + area trend chart for historical net worth snapshots.
 */
export function NetWorthLineChart({
  ctx,
  points,
  height = 148,
}: {
  ctx: Ctx;
  points: NetWorthPoint[];
  height?: number;
}) {
  const [width, setWidth] = useState(320);
  const [activeIdx, setActiveIdx] = useState<number>(Math.max(0, points.length - 1));

  if (!points.length) {
    return <Text style={ctx.s.meta}>Save a snapshot to start tracking net worth growth over time.</Text>;
  }

  const values = points.map((p) => p.netWorth);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const padX = 14;
  const padY = 16;
  const plotW = Math.max(100, width - padX * 2);
  const plotH = Math.max(60, height - padY * 2);

  const coords = points.map((p, idx) => {
    const x = points.length === 1 ? padX + plotW / 2 : padX + (idx / (points.length - 1)) * plotW;
    const y = points.length === 1 ? padY + plotH / 2 : padY + plotH - ((p.netWorth - min) / span) * plotH;
    return { x, y, point: p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath =
    coords.length > 1
      ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padY + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padY + plotH).toFixed(1)} Z`
      : "";

  const inspected = points[Math.min(activeIdx, points.length - 1)] || points[points.length - 1];

  return (
    <View onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); if (w > 80) setWidth(w); }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6, flexWrap: "wrap", gap: 6 }}>
        <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurface }}>{ctx.fmtDate(inspected.date)}</Text>
        <Text style={{ ...TYPOGRAPHY.labelSm, color: inspected.netWorth >= 0 ? ctx.T.link : ctx.T.error }}>
          Net Worth: {ctx.money(inspected.netWorth)}
        </Text>
      </View>
      <Svg width={width} height={height} accessibilityLabel="Net worth history chart">
        <Defs>
          <LinearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={EMERALD} stopOpacity="0.32" />
            <Stop offset="1" stopColor={EMERALD} stopOpacity="0.02" />
          </LinearGradient>
        </Defs>
        {!!areaPath && <Path d={areaPath} fill="url(#nwGrad)" />}
        {coords.length > 1 && <Path d={linePath} fill="none" stroke={EMERALD} strokeWidth={2.5} />}
        {coords.map((c, idx) => (
          <Circle
            key={c.point.date + idx}
            cx={c.x}
            cy={c.y}
            r={idx === activeIdx ? 5.5 : 3.5}
            fill={idx === activeIdx ? EMERALD : ctx.T.surface}
            stroke={EMERALD}
            strokeWidth={2}
          />
        ))}
      </Svg>
      {points.length > 1 && (
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
          {points.map((p, idx) => (
            <Pressable
              key={p.date + idx}
              accessibilityRole="button"
              accessibilityLabel={`Inspect snapshot ${ctx.fmtDate(p.date)}: Net Worth ${ctx.money(p.netWorth)}`}
              accessibilityState={{ selected: idx === activeIdx }}
              onPress={() => setActiveIdx(idx)}
              style={{ minHeight: 28, paddingHorizontal: 6, paddingVertical: 4, justifyContent: "center" }}
            >
              <Text style={{ fontSize: 11, color: idx === activeIdx ? ctx.T.link : ctx.T.muted, fontWeight: idx === activeIdx ? "700" : "500" }}>
                {p.date.slice(5)}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const ALLOCATION_COLORS = ["#148251", "#1B9E65", "#43B980", "#0E623D", "#8AD6AC", "#D97706", "#7E8E83"];

/**
 * Stacked horizontal allocation bar + clean legend rows.
 */
export function AllocationBarChart({
  ctx,
  items,
}: {
  ctx: Ctx;
  items: Array<{ key: string; label: string; amount: number; sharePct: number }>;
}) {
  if (!items.length) {
    return <Text style={ctx.s.meta}>No allocation data available yet.</Text>;
  }
  const total = Math.max(1, items.reduce((s, x) => s + Math.max(0, x.amount), 0));
  return (
    <View>
      <View style={{ height: 12, borderRadius: 999, overflow: "hidden", flexDirection: "row", backgroundColor: ctx.T.surfaceContainer, marginBottom: 12 }}>
        {items.map((item, idx) => {
          const pct = Math.max(2, (Math.max(0, item.amount) / total) * 100);
          return (
            <View
              key={item.key}
              style={{
                width: `${pct}%` as any,
                height: "100%",
                backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length],
                borderRightWidth: idx < items.length - 1 ? 1 : 0,
                borderRightColor: ctx.T.surface,
              }}
            />
          );
        })}
      </View>
      {items.map((item, idx) => (
        <View key={item.key} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 5 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length] }} />
            <Text style={ctx.s.title} numberOfLines={1}>{item.label}</Text>
          </View>
          <Text style={[ctx.s.meta, { marginRight: 10 }]}>{item.sharePct.toFixed(1)}%</Text>
          <Text style={[ctx.s.value, { color: ctx.T.onSurface }]}>{ctx.money(item.amount)}</Text>
        </View>
      ))}
    </View>
  );
}
