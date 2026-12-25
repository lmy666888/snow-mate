import React from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import Svg, { Circle, Line, Path } from "react-native-svg";
import type { HudFrame } from "@snowmate/hud-frame";
import { AppText } from "../../../components/ui";
import { colors, ride } from "../../../theme/tokens";
import { HUD_ACTIONS, HUD_HINTS } from "./model";
const INK = colors.ink,
  GLOW = ride.glow,
  GLASS = ride.glass;
const panel = {
  backgroundColor: GLASS,
  borderRadius: 16,
  borderWidth: 1,
  borderColor: ride.glassLine,
  paddingHorizontal: 10,
  paddingVertical: 8,
} as const;
/** Draws one HudFrame and knows nothing else about the ride. */
export function Hud({ frame }: { frame: HudFrame }) {
  const { t } = useTranslation(),
    speed =
      frame.speedMps === null ? "–" : String(Math.round(frame.speedMps * 3.6)),
    lean = (frame.edge?.degrees ?? 0) * (frame.action === "left_turn" ? -1 : 1);
  return (
    <View
      testID="hud"
      pointerEvents="none"
      accessible
      accessibilityLabel={`${t("Simulated HUD, replay only")}. ${t(HUD_ACTIONS[frame.action])}. ${speed} km/h`}
      style={{
        position: "absolute",
        inset: 0,
        padding: 8,
        justifyContent: "space-between",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "flex-start",
        }}
      >
        <View style={panel}>
          <Small>DEMO SCORE</Small>
          <Big>{frame.score ? String(frame.score.value) : "–"}</Big>
        </View>
        <View
          style={[
            panel,
            { borderRadius: 999, paddingVertical: 5, maxWidth: "68%" },
          ]}
        >
          <Small>SIMULATED HUD · REPLAY ONLY</Small>
        </View>
      </View>
      <View style={{ gap: 8 }}>
        {frame.hint && (
          <View
            testID="hud-hint"
            style={[panel, { alignSelf: "center", borderRadius: 999 }]}
          >
            <AppText style={{ color: GLOW, fontWeight: "700" }}>
              {HUD_HINTS[frame.hint]}
            </AppText>
          </View>
        )}
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-end",
            gap: 6,
          }}
        >
          <View
            testID="hud-speed"
            style={[panel, { minWidth: 64, alignItems: "center" }]}
          >
            <Big>{speed}</Big>
            <Small localize={false}>km/h</Small>
          </View>
          <View style={[panel, { alignItems: "center", flexShrink: 1 }]}>
            <Svg width={64} height={34} viewBox="0 0 64 34">
              <Path
                d="M6 30 A26 26 0 0 1 58 30"
                stroke={ride.glassScale}
                strokeWidth={3}
                strokeLinecap="round"
                fill="none"
              />
              <Line
                x1={32}
                y1={30}
                x2={32 + 22 * Math.sin((lean * Math.PI) / 180)}
                y2={30 - 22 * Math.cos((lean * Math.PI) / 180)}
                stroke={GLOW}
                strokeWidth={4}
                strokeLinecap="round"
              />
              <Circle cx={32} cy={30} r={3.5} fill={INK} />
            </Svg>
            <AppText style={{ color: INK, fontWeight: "700" }}>
              {HUD_ACTIONS[frame.action]}
            </AppText>
            <Small localize={false}>
              {frame.edge
                ? t(
                    frame.edge.source === "track_estimate"
                      ? "Edge ≈ {{value}}° (estimate)"
                      : "Edge {{value}}°",
                    { value: frame.edge.degrees },
                  )
                : t("Edge –")}
            </Small>
          </View>
          <View
            testID="hud-quality"
            style={[panel, { minWidth: 64, alignItems: "center" }]}
          >
            <Big>{`${Math.round(frame.confidence * 100)}%`}</Big>
            <Small>Data quality</Small>
          </View>
        </View>
      </View>
    </View>
  );
}
const Big = ({ children }: { children: string }) => (
  <AppText
    localize={false}
    style={{ color: INK, fontSize: 22, lineHeight: 26, fontWeight: "800" }}
  >
    {children}
  </AppText>
);
const Small = (props: React.ComponentProps<typeof AppText>) => (
  <AppText
    {...props}
    variant="caption"
    style={{ color: INK, textAlign: "center" }}
  />
);
