import React, { useMemo } from "react";
import { View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import type { TracePoint } from "@snowmate/ride-recording";
import { ride } from "../../theme/tokens";
import { fitBox } from "../coach/day/model";
import { AppText, Row } from "../../components/ui";
const H = 90,
  W = 330;
/** The way and its height, for a dark panel: there is no map of the real place.
 * Lines stop where the signal was lost. */
export function TrackView({
  pieces,
  at,
  label,
}: {
  pieces: TracePoint[][];
  /** Seconds, on the clock of the points. Null draws no marker. */
  at: number | null;
  label: string;
}) {
  const plan = useMemo(() => {
    const all = pieces.flat(),
      box = fitBox(pieces.map((p) => p.map(([, x, y]) => [x, -y]))),
      heights = all.flatMap((p) => p[3] ?? []),
      // A flat walk must not look like a mountain.
      low = Math.min(...heights),
      high = Math.max(low + 20, ...heights),
      from = all[0]?.[0] ?? 0,
      to = Math.max(from + 1, all.at(-1)?.[0] ?? 0);
    const sx = (s: number) => ((s - from) / (to - from)) * W,
      sy = (z: number) => H - 6 - ((z - low) / (high - low)) * (H - 12),
      path = (points: [number, number][]) =>
        points
          .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
          .join("");
    return {
      box,
      sx,
      sy,
      low: heights.length ? Math.min(...heights) : null,
      high: heights.length ? Math.max(...heights) : null,
      way: pieces.map((p) => path(p.map(([, x, y]) => [x, -y]))),
      profile: pieces.map((p) =>
        path(
          p.flatMap(([s, , , z]): [number, number][] =>
            z === null ? [] : [[sx(s), sy(z)]],
          ),
        ),
      ),
    };
  }, [pieces]);
  if (!pieces.length) return null;
  const { box } = plan,
    unit = Math.max(box.width, box.height) / 100,
    now = at === null ? null : place(pieces, at);
  return (
    <View
      testID="track-view"
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ gap: 8 }}
    >
      <Svg
        width="100%"
        style={{
          aspectRatio: box.width / box.height,
          borderRadius: 14,
          backgroundColor: ride.duskRaised,
        }}
        viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      >
        {plan.way.map((d, i) => (
          <Path
            key={i}
            d={d}
            stroke={ride.way}
            strokeWidth={unit * 0.7}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
        {now && (
          <Circle
            testID="track-now"
            cx={now[1]}
            cy={-now[2]}
            r={unit * 2}
            fill={ride.marker}
            stroke={ride.dusk}
            strokeWidth={unit * 0.6}
          />
        )}
      </Svg>
      {plan.low !== null && (
        <>
          <Svg
            width="100%"
            style={{ aspectRatio: W / H }}
            viewBox={`0 0 ${W} ${H}`}
          >
            {plan.profile.map((d, i) => (
              <Path
                key={i}
                d={d}
                stroke={ride.way}
                strokeWidth={2}
                fill="none"
              />
            ))}
            {at !== null && (
              <Line
                x1={plan.sx(at)}
                x2={plan.sx(at)}
                y1={0}
                y2={H}
                stroke={ride.marker}
                strokeWidth={2}
              />
            )}
          </Svg>
          <Row style={{ justifyContent: "space-between" }}>
            <AppText variant="caption" style={{ color: ride.lightMuted }}>
              Altitude
            </AppText>
            <AppText
              localize={false}
              variant="caption"
              style={{ color: ride.lightMuted }}
            >
              {`${plan.low}–${plan.high} m`}
            </AppText>
          </Row>
        </>
      )}
    </View>
  );
}
/** Where the rider was, or null while the signal was lost. */
export function place(
  pieces: TracePoint[][],
  at: number,
): [number, number, number] | null {
  const piece = pieces.find((p) => p[0]![0] <= at && p.at(-1)![0] >= at);
  if (!piece) return null;
  const i = Math.max(
      1,
      piece.findIndex((p) => p[0] >= at),
    ),
    a = piece[i - 1]!,
    b = piece[i] ?? a,
    f = b[0] > a[0] ? (at - a[0]) / (b[0] - a[0]) : 0;
  return [at, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
