import React, { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle, G, Path, Rect, Text as SvgText } from "react-native-svg";
import type { RideDay, Shape } from "@snowmate/ride-track";
import { tapPoint } from "./tap";
import { colors as c, ride } from "../../../theme/tokens";
import { AppText, Row } from "../../../components/ui";
import {
  NO_SCORE,
  SCORE_STEPS,
  bestRun,
  boxOf,
  flatten,
  line,
  runAt,
  scoreColor,
} from "./model";
const viewBox = (b: ReturnType<typeof boxOf>) =>
  `${b.x} ${b.y} ${b.width} ${b.height}`;
/** Drawn from the tracks alone: no map tiles and no requests. */
export function RideMap({
  day,
  selected,
  onSelect,
  label,
}: {
  day: RideDay;
  selected: number | null;
  onSelect: (run: number) => void;
  label: string;
}) {
  const map = useMemo(() => flatten(day), [day]),
    k = map.scale,
    best = bestRun(day)?.number,
    [width, setWidth] = useState(1);
  // The chosen run is drawn last, on top of the others.
  const runs = [...map.runs].sort(
    (a, b) =>
      Number(a.run.number === selected) - Number(b.run.number === selected),
  );
  return (
    <Pressable
      testID="ride-map"
      accessibilityRole="image"
      accessibilityLabel={label}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onPress={(e) => {
        const [x, y] = tapPoint(e),
          scale = map.box.width / width,
          run = runAt(
            map,
            map.box.x + x * scale,
            map.box.y + y * scale,
            24 * scale,
          );
        if (run !== null) onSelect(run);
      }}
      style={{
        aspectRatio: map.box.width / map.box.height,
        width: "100%",
        borderRadius: 16,
        overflow: "hidden",
        backgroundColor: ride.dusk,
        borderWidth: 1,
        borderColor: ride.duskLine,
      }}
    >
      <Svg
        pointerEvents="none"
        width="100%"
        height="100%"
        viewBox={viewBox(map.box)}
      >
        {map.lifts.flat().map((piece, i) => (
          <Path
            key={i}
            d={line(piece)}
            stroke={ride.lightMuted}
            strokeOpacity={0.6}
            strokeWidth={8 * k}
            strokeDasharray={`${4 * k} ${22 * k}`}
            strokeLinecap="round"
            fill="none"
          />
        ))}
        {runs.map(({ run, pieces }) => {
          const on = run.number === selected;
          return (
            <G key={run.number} opacity={selected === null || on ? 1 : 0.4}>
              {pieces.map((piece, i) => (
                <G key={i}>
                  {on && (
                    <Path
                      d={line(piece)}
                      stroke={ride.light}
                      strokeWidth={36 * k}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  )}
                  <Path
                    d={line(piece)}
                    stroke={scoreColor(run.score.value)}
                    strokeWidth={(on ? 24 : 13) * k}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </G>
              ))}
            </G>
          );
        })}
        {map.runs.map(({ run, pieces, falls }) => (
          <G
            key={run.number}
            opacity={selected === null || selected === run.number ? 1 : 0.4}
          >
            {falls.map(([x, y], i) => (
              <Mark key={i} x={x} y={y} k={k} text="!" color={ride.fall} />
            ))}
            {run.number === best && (
              <Best
                k={k}
                pieces={pieces}
                falls={map.runs.flatMap((r) => r.falls)}
              />
            )}
          </G>
        ))}
      </Svg>
    </Pressable>
  );
}
/** Marks the best run where it covers no other mark. */
function Best({
  k,
  pieces,
  falls,
}: {
  k: number;
  pieces: Shape[];
  falls: Shape;
}) {
  const points = pieces.flat(),
    room = ([x, y]: [number, number]) =>
      Math.min(...falls.map(([a, b]) => Math.hypot(a - x, b - y)));
  const p = [0.5, 0.35, 0.65, 0.25, 0.75]
    .map((f) => points[Math.floor(points.length * f)]!)
    .filter(Boolean)
    .find((q) => room(q) > 200 * k);
  return p ? <Mark x={p[0]} y={p[1]} k={k} text="★" color={ride.best} /> : null;
}
function Mark({
  x,
  y,
  k,
  text,
  color,
}: {
  x: number;
  y: number;
  k: number;
  text: string;
  color: string;
}) {
  return (
    <G>
      <Circle
        cx={x}
        cy={y}
        r={58 * k}
        fill={color}
        stroke={ride.light}
        strokeWidth={12 * k}
      />
      <SvgText
        x={x}
        y={y + 27 * k}
        fontSize={78 * k}
        fontWeight="700"
        fill={c.ink}
        textAnchor="middle"
      >
        {text}
      </SvgText>
    </G>
  );
}
export function MapLegend({ gaps }: { gaps: boolean }) {
  const steps = [...SCORE_STEPS, { color: NO_SCORE, label: "No score" }];
  return (
    <View style={{ gap: 8 }}>
      <Row style={{ flexWrap: "wrap", rowGap: 4 }}>
        <AppText variant="caption" style={{ color: ride.lightMuted }}>
          DEMO SCORE
        </AppText>
        {steps.map((s) => (
          <Row key={s.label} style={{ gap: 5 }}>
            <View
              style={{
                width: 16,
                height: 4,
                borderRadius: 2,
                backgroundColor: s.color,
              }}
            />
            <AppText variant="caption" style={{ color: ride.lightMuted }}>
              {s.label}
            </AppText>
          </Row>
        ))}
      </Row>
      <AppText variant="caption" style={{ color: ride.lightMuted }}>
        ★ best run · ! possible fall · dotted: lift
      </AppText>
      {gaps && (
        <AppText variant="caption" style={{ color: ride.lightMuted }}>
          A break in a line means the signal was lost. Nothing is filled in.
        </AppText>
      )}
    </View>
  );
}
/** The version for pictures: shapes only. */
export function PictureMap({ runs }: { runs: Shape[][] }) {
  const flipped = runs.map((r) =>
      r.map((piece) => piece.map(([x, y]) => [x, -y] as [number, number])),
    ),
    box = boxOf(flipped.flat(), 60);
  return (
    <View
      testID="picture-map"
      style={{ width: "100%", aspectRatio: box.width / box.height }}
    >
      <Svg width="100%" height="100%" viewBox={viewBox(box)}>
        <Rect {...box} fill={c.raised} rx={60} />
        {flipped.flat().map((piece, i) => (
          <Path
            key={i}
            d={line(piece)}
            stroke={c.accent}
            strokeWidth={14}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </Svg>
    </View>
  );
}
