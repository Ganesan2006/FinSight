import React, { useId } from "react";
import { Platform, View } from "react-native";
import Svg, {
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

const F_POINTS = "162,114 366,114 346,166 218,166 218,234 322,234 304,282 218,282 218,384 162,400";
const F_PATH = "M 162 114 L 366 114 L 346 166 L 218 166 L 218 234 L 322 234 L 304 282 L 218 282 L 218 384 L 162 400 Z";

const TOKENS = {
  dark: {
    bgBase: "#05130d",
    bgGlow: "rgba(16, 185, 129, 0.22)",
    rimStroke: "rgba(52, 211, 153, 0.32)",
    fTop: "#6ee7b7",
    fMid: "#10b981",
    fBot: "#059669",
    fEdge: "rgba(167, 243, 208, 0.5)",
    waveOuter: "#00ff88",
    waveMid: "#34d399",
    arcCore: "#ecfdf5",
  },
  light: {
    bgBase: "#f6fcf9",
    bgGlow: "rgba(16, 185, 129, 0.14)",
    rimStroke: "rgba(16, 185, 129, 0.3)",
    fTop: "#10b981",
    fMid: "#059669",
    fBot: "#047857",
    fEdge: "rgba(4, 120, 87, 0.55)",
    waveOuter: "#00d97e",
    waveMid: "#059669",
    arcCore: "#a7f3d0",
  },
} as const;

export interface FinsightLogoProps {
  size?: number;
  theme?: "dark" | "light";
  animated?: boolean;
}

export function FinsightLogo({ size = 36, theme = "dark", animated = true }: FinsightLogoProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const c = TOKENS[theme];

  const bgRadialId = `fs-bgRadial-${uid}`;
  const fFillId = `fs-fFill-${uid}`;
  const shimmerGradId = `fs-shimmerGrad-${uid}`;
  const squircleClipId = `fs-squircleClip-${uid}`;
  const fClipId = `fs-fClip-${uid}`;
  const electricWaveId = `fs-electricWave-${uid}`;
  const softGlowId = `fs-softGlow-${uid}`;

  if (Platform.OS === "web") {
    const SvgTag = "svg" as any;
    const DefsTag = "defs" as any;
    const RadialGradientTag = "radialGradient" as any;
    const LinearGradientTag = "linearGradient" as any;
    const StopTag = "stop" as any;
    const ClipPathTag = "clipPath" as any;
    const FilterTag = "filter" as any;
    const FeTurbulenceTag = "feTurbulence" as any;
    const AnimateTag = "animate" as any;
    const FeDisplacementMapTag = "feDisplacementMap" as any;
    const FeGaussianBlurTag = "feGaussianBlur" as any;
    const FeMergeTag = "feMerge" as any;
    const FeMergeNodeTag = "feMergeNode" as any;
    const GTag = "g" as any;
    const RectTag = "rect" as any;
    const PolygonTag = "polygon" as any;
    const PathTag = "path" as any;
    const showWaveFilter = animated && size >= 44;

    return (
      <View style={{ width: size, height: size, flexShrink: 0 }} accessibilityRole="image" accessibilityLabel="Finsight logo">
        <SvgTag
          viewBox="0 0 512 512"
          fill="none"
          width={size}
          height={size}
          style={{ display: "block", width: size, height: size }}
          aria-hidden="true"
        >
          <DefsTag>
            <RadialGradientTag id={bgRadialId} cx="50%" cy="50%" r="55%">
              <StopTag offset="0%" stopColor={c.bgGlow} />
              <StopTag offset="100%" stopColor={c.bgBase} stopOpacity="0" />
            </RadialGradientTag>
            <LinearGradientTag id={fFillId} x1="0" y1="114" x2="0" y2="400" gradientUnits="userSpaceOnUse">
              <StopTag offset="0%" stopColor={c.fTop} />
              <StopTag offset="45%" stopColor={c.fMid} />
              <StopTag offset="100%" stopColor={c.fBot} />
            </LinearGradientTag>
            <LinearGradientTag id={shimmerGradId} x1="0" y1="0" x2="0" y2="1">
              <StopTag offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <StopTag offset="50%" stopColor="#a7f3d0" stopOpacity="0.7" />
              <StopTag offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </LinearGradientTag>
            <ClipPathTag id={squircleClipId}>
              <RectTag x="12" y="12" width="488" height="488" rx="108" />
            </ClipPathTag>
            <ClipPathTag id={fClipId}>
              <PolygonTag points={F_POINTS} />
            </ClipPathTag>
            {showWaveFilter && (
              <FilterTag id={electricWaveId} x="-20%" y="-20%" width="140%" height="140%">
                <FeTurbulenceTag type="turbulence" baseFrequency="0.032 0.045" numOctaves="2" seed="3" result="noise">
                  <AnimateTag attributeName="seed" from="1" to="30" dur="1.8s" repeatCount="indefinite" />
                </FeTurbulenceTag>
                <FeDisplacementMapTag in="SourceGraphic" in2="noise" scale="9" xChannelSelector="R" yChannelSelector="G" result="warped" />
                <FeGaussianBlurTag in="warped" stdDeviation="3.5" result="blur" />
                <FeMergeTag>
                  <FeMergeNodeTag in="blur" />
                  <FeMergeNodeTag in="warped" />
                </FeMergeTag>
              </FilterTag>
            )}
            <FilterTag id={softGlowId} x="-25%" y="-25%" width="150%" height="150%">
              <FeGaussianBlurTag stdDeviation="8" result="blur" />
              <FeMergeTag>
                <FeMergeNodeTag in="blur" />
                <FeMergeNodeTag in="SourceGraphic" />
              </FeMergeTag>
            </FilterTag>
          </DefsTag>

          <GTag clipPath={`url(#${squircleClipId})`}>
            <RectTag x="12" y="12" width="488" height="488" rx="108" fill={c.bgBase} />
            <RectTag x="12" y="12" width="488" height="488" rx="108" fill={`url(#${bgRadialId})`} />
            <RectTag x="13.25" y="13.25" width="485.5" height="485.5" rx="106.75" stroke={c.rimStroke} strokeWidth="2.5" />

            <PolygonTag points={F_POINTS} fill={c.fMid} opacity="0.28" filter={`url(#${softGlowId})`} />
            <PolygonTag points={F_POINTS} fill={`url(#${fFillId})`} stroke={c.fEdge} strokeWidth="1.5" strokeLinejoin="round" />

            {animated && (
              <GTag clipPath={`url(#${fClipId})`}>
                <RectTag className="fs-logo-shimmer" x="140" y="210" width="240" height="72" fill={`url(#${shimmerGradId})`} />
              </GTag>
            )}

            <GTag filter={showWaveFilter ? `url(#${electricWaveId})` : undefined} className={animated ? "fs-logo-aura" : undefined}>
              <PolygonTag
                points="157,109 372,109 349,171 223,171 223,229 328,229 307,287 223,287 223,388 157,407"
                stroke={c.waveOuter}
                strokeWidth="3.2"
                strokeLinejoin="round"
                fill="none"
                opacity="0.75"
              />
              <PolygonTag
                points="159,111 369,111 347,168 220,168 220,231 325,231 305,284 220,284 220,386 159,403"
                stroke={c.waveMid}
                strokeWidth="2"
                strokeLinejoin="round"
                fill="none"
                opacity="0.9"
              />
            </GTag>

            {animated && (
              <GTag filter={`url(#${softGlowId})`}>
                <PathTag
                  className="fs-logo-arc-primary"
                  d={F_PATH}
                  pathLength="1000"
                  stroke={c.arcCore}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <PathTag
                  className="fs-logo-arc-secondary"
                  d={F_PATH}
                  pathLength="1000"
                  stroke={c.waveOuter}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  opacity="0.85"
                />
              </GTag>
            )}
          </GTag>
        </SvgTag>
      </View>
    );
  }

  return (
    <View style={{ width: size, height: size, flexShrink: 0 }} accessibilityRole="image" accessibilityLabel="Finsight logo">
      <Svg viewBox="0 0 512 512" width={size} height={size}>
        <Defs>
          <RadialGradient id={bgRadialId} cx="50%" cy="50%" r="55%">
            <Stop offset="0%" stopColor={c.bgGlow} />
            <Stop offset="100%" stopColor={c.bgBase} stopOpacity="0" />
          </RadialGradient>
          <LinearGradient id={fFillId} x1="0" y1="114" x2="0" y2="400" gradientUnits="userSpaceOnUse">
            <Stop offset="0%" stopColor={c.fTop} />
            <Stop offset="45%" stopColor={c.fMid} />
            <Stop offset="100%" stopColor={c.fBot} />
          </LinearGradient>
          <ClipPath id={squircleClipId}>
            <Rect x="12" y="12" width="488" height="488" rx="108" />
          </ClipPath>
        </Defs>
        <G clipPath={`url(#${squircleClipId})`}>
          <Rect x="12" y="12" width="488" height="488" rx="108" fill={c.bgBase} />
          <Rect x="12" y="12" width="488" height="488" rx="108" fill={`url(#${bgRadialId})`} />
          <Rect x="13.25" y="13.25" width="485.5" height="485.5" rx="106.75" stroke={c.rimStroke} strokeWidth="2.5" fill="none" />
          <Polygon
            points="157,109 372,109 349,171 223,171 223,229 328,229 307,287 223,287 223,388 157,407"
            stroke={c.waveOuter}
            strokeWidth="3.5"
            strokeLinejoin="round"
            fill="none"
            opacity="0.65"
          />
          <Polygon points={F_POINTS} fill={`url(#${fFillId})`} stroke={c.fEdge} strokeWidth="1.5" strokeLinejoin="round" />
          <Path
            d="M 162 114 L 366 114 L 346 166"
            stroke={c.arcCore}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            opacity="0.85"
          />
        </G>
      </Svg>
    </View>
  );
}
