import React, { useState } from "react";
import { Platform, Pressable } from "react-native";
import Svg, { Circle, Line, Path, Text as SvgText } from "react-native-svg";
import type { RunSegment } from "@snowmate/ride-track";
import { ride } from "../../../theme/tokens";
import { scoreColor } from "./model";
import { tapPoint } from "./tap";
const FONT = Platform.OS === "web" ? "system-ui, sans-serif" : undefined;
const W = 330,
  H = 150,
  LEFT = 26,
  TOP = 20,
  BOTTOM = 24;
/** One point for each run. Runs without a score leave a hole in the line. */
export function ScoreCurve({
  runs,
  selected,
  onSelect,
  label,
}: {
  runs: RunSegment[];
  selected: number | null;
  onSelect: (run: number) => void;
  label: string;
}) {
  const [width, setWidth] = useState(W),
    step = (W - LEFT - 14) / Math.max(1, runs.length - 1),
    x = (i: number) => LEFT + i * step,
    y = (v: number) => TOP + ((100 - v) / 60) * (H - TOP - BOTTOM),
    shown = (v: number) => y(Math.max(40, v)),
    top = Math.max(...runs.map((r) => r.score.value ?? 0));
  const d = runs
    .flatMap(({ score }, i) =>
      score.value === null
        ? []
        : `${i && runs[i - 1]!.score.value !== null ? "L" : "M"}${x(i)} ${shown(score.value)}`,
    )
    .join("");
  return (
    <Pressable
      testID="score-curve"
      accessibilityRole="image"
      accessibilityLabel={label}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onPress={(e) => {
        const i = Math.round(((tapPoint(e)[0] / width) * W - LEFT) / step),
          run = runs[Math.min(runs.length - 1, Math.max(0, i))];
        if (run) onSelect(run.number);
      }}
    >
      <Svg
        pointerEvents="none"
        width="100%"
        style={{ aspectRatio: W / H }}
        viewBox={`0 0 ${W} ${H}`}
      >
        {[40, 60, 80, 100].map((v) => (
          <React.Fragment key={v}>
            <Line x1={LEFT} x2={W} y1={y(v)} y2={y(v)} stroke={ride.duskLine} />
            <SvgText
              fontFamily={FONT}
              x={0}
              y={y(v) + 4}
              fontSize={10}
              fill={ride.lightMuted}
            >
              {v}
            </SvgText>
          </React.Fragment>
        ))}
        <Path d={d} stroke={ride.lightMuted} strokeWidth={2} fill="none" />
        {runs.map((r, i) => {
          const v = r.score.value,
            on = r.number === selected;
          return (
            <React.Fragment key={r.number}>
              {v !== null && (
                <Circle
                  cx={x(i)}
                  cy={shown(v)}
                  r={on ? 7 : 5}
                  fill={scoreColor(v)}
                  stroke={ride.dusk}
                  strokeWidth={2}
                />
              )}
              {v !== null && (on || (selected === null && v === top)) && (
                <SvgText
                  fontFamily={FONT}
                  x={x(i)}
                  y={shown(v) - 11}
                  fontSize={11}
                  fontWeight="700"
                  fill={ride.light}
                  textAnchor="middle"
                >
                  {v}
                </SvgText>
              )}
              <SvgText
                fontFamily={FONT}
                x={x(i)}
                y={H - 6}
                fontSize={10}
                fill={on ? ride.light : ride.lightMuted}
                fontWeight={on ? "700" : "400"}
                textAnchor="middle"
              >
                {r.number}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </Pressable>
  );
}
