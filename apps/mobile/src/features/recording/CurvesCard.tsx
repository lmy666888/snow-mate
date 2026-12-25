import React, { memo, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from "lucide-react-native";
import {
  viewCurves,
  type CurveView,
  type Curves,
  type Point,
  type Step,
} from "@snowmate/ride-recording";
import { colors as c } from "../../theme/tokens";
import {
  AppCard,
  AppText,
  IconButton,
  Row,
  SectionHeader,
} from "../../components/ui";
import { clock } from "../coach/day/model";
import { tapPoint } from "../coach/day/tap";
import { Scrubber } from "../coach/replay/Scrubber";
import { moved, zoomed, type Span } from "./curveSpan";
const W = 320,
  H = 72,
  /** A finger that moves this far sideways reads values; up and down scrolls. */
  SIDEWAYS = 6;
type Key = "speed" | "altitude" | "push" | "turn";
const PANELS: { key: Key; title: string; least: number }[] = [
  { key: "speed", title: "Speed", least: 10 },
  { key: "altitude", title: "Altitude", least: 20 },
  { key: "push", title: "Acceleration", least: 2 },
  { key: "turn", title: "Rotation", least: 90 },
];
/** Four charts on one time axis. */
export function CurvesCard({
  curves,
  seconds,
}: {
  curves: Curves;
  seconds: number;
}) {
  const { t } = useTranslation(),
    whole = useMemo<Span>(() => [0, Math.max(1, seconds)], [seconds]),
    [span, setSpan] = useState(whole),
    [now, setNow] = useState(whole[1] / 2),
    view = useMemo(() => viewCurves(curves, ...span), [curves, span]),
    index = Math.min(
      view.steps.length - 1,
      Math.max(0, Math.floor((now - view.from) / view.width)),
    ),
    step = view.steps[index]!,
    texts = readings(step, curves.level, t),
    time = clock(now),
    zoomedIn = span[1] - span[0] < whole[1] - 0.5;
  const area = useRef<React.ComponentRef<typeof View>>(null),
    left = useRef(0),
    width = useRef(1),
    down = useRef([0, 0]);
  /** Always the middle of a step, so that the line and the numbers agree. */
  const seek = (offset: number) => {
      const i = Math.min(
        view.steps.length - 1,
        Math.max(0, Math.floor(offset / view.width)),
      );
      setNow(view.from + (i + 0.5) * view.width);
    },
    show = (next: Span) => {
      setSpan(next);
      setNow((s) => Math.min(next[1] - 0.01, Math.max(next[0], s)));
    },
    dragTo = (pageX: number) =>
      seek(((pageX - left.current) / width.current) * (span[1] - span[0]));
  if (!curves.s.length) return null;
  return (
    <>
      <SectionHeader title="Data curves" />
      <AppCard>
        <AppText variant="title" localize={false} testID="curve-time">
          {time}
        </AppText>
        {view.width > 1.5 && (
          <AppText localize={false} variant="label" style={{ color: c.muted }}>
            {t(
              "One step covers {{seconds}} s. Acceleration and rotation show its highest value and its average.",
              { seconds: Math.round(view.width) },
            )}
          </AppText>
        )}
        <View
          ref={area}
          testID="curves"
          style={{ gap: 18 }}
          onLayout={(e) => {
            width.current = Math.max(1, e.nativeEvent.layout.width);
          }}
          onStartShouldSetResponderCapture={({ nativeEvent: e }) => {
            down.current = [e.pageX, e.pageY];
            area.current?.measureInWindow((x) => {
              left.current = x;
            });
            return false;
          }}
          onMoveShouldSetResponder={({ nativeEvent: e }) => {
            const [x, y] = down.current as [number, number],
              dx = Math.abs(e.pageX - x);
            return dx > SIDEWAYS && dx > Math.abs(e.pageY - y);
          }}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => dragTo(e.nativeEvent.pageX)}
          onResponderMove={(e) => dragTo(e.nativeEvent.pageX)}
        >
          {PANELS.map((p) => (
            <Panel
              key={p.key}
              name={p.key}
              title={p.title}
              least={p.least}
              view={view}
              reading={texts[p.key]}
              share={(index + 0.5) / view.steps.length}
              onPress={(share) => seek(share * (span[1] - span[0]))}
            />
          ))}
        </View>
        <Scrubber
          value={now - view.from}
          max={span[1] - span[0]}
          step={view.width}
          onSeek={seek}
          label={t("Time in the recording")}
          text={[
            time,
            ...PANELS.map((p) => `${t(p.title)}: ${texts[p.key]}`),
          ].join(". ")}
        />
        <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <AppText localize={false} variant="label" testID="curve-span">
            {`${clock(span[0])} – ${clock(span[1])}`}
          </AppText>
          <Row style={{ flexWrap: "wrap" }}>
            <IconButton
              icon={ZoomIn}
              label="Zoom in around this moment"
              onPress={() => show(zoomed(span, whole, now, 1 / 4))}
            />
            <IconButton
              icon={ZoomOut}
              label="Zoom out"
              onPress={() => show(zoomed(span, whole, now, 4))}
            />
            {zoomedIn && (
              <>
                <IconButton
                  icon={ChevronLeft}
                  label="Earlier"
                  onPress={() => show(moved(span, whole, -0.5))}
                />
                <IconButton
                  icon={ChevronRight}
                  label="Later"
                  onPress={() => show(moved(span, whole, 0.5))}
                />
                <IconButton
                  icon={Maximize2}
                  label="Show the whole recording"
                  onPress={() => show(whole)}
                />
              </>
            )}
          </Row>
        </Row>
        <AppText variant="label" style={{ color: c.muted }}>
          Drag across the curves to read all four at one moment. Lines stop
          where data is missing.
        </AppText>
      </AppCard>
    </>
  );
}
function readings(s: Step, level: boolean, t: TFunction): Record<Key, string> {
  const both = (max: number | null, mean: number | null, digits: number) => ({
    max: max?.toFixed(digits),
    mean: mean?.toFixed(digits),
  });
  return {
    speed: s.speed === null ? t("No valid GPS") : `${s.speed.toFixed(1)} km/h`,
    altitude:
      s.altitude === null
        ? t(level ? "No data" : "No valid GPS")
        : `${Math.round(s.altitude)} m`,
    push:
      s.pushMax === null
        ? t("No data")
        : t("highest {{max}} g · average {{mean}} g", {
            ...both(s.pushMax, s.pushMean, 2),
          }),
    turn:
      s.turnMax === null
        ? t("No data")
        : t("highest {{max}}°/s · average {{mean}}°/s", {
            ...both(s.turnMax, s.turnMean, 0),
          }),
  };
}
function Panel({
  name,
  title,
  least,
  view,
  reading,
  share,
  onPress,
}: {
  name: Key;
  title: string;
  least: number;
  view: CurveView;
  reading: string;
  /** Where the finger is, from 0 to 1. */
  share: number;
  onPress: (share: number) => void;
}) {
  const { t } = useTranslation(),
    [width, setWidth] = useState(1),
    scale = useMemo(() => scaleOf(view, name, least), [view, name, least]),
    digits = name === "push" ? 1 : 0,
    range = scale
      ? `${scale.low.toFixed(digits)} – ${scale.high.toFixed(digits)} ${t(UNITS[name])}`
      : "";
  return (
    <View style={{ gap: 4 }}>
      <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <AppText style={{ fontWeight: "600" }}>{title}</AppText>
        <AppText
          localize={false}
          testID={`curve-${name}`}
          style={{ flexShrink: 1 }}
        >
          {reading}
        </AppText>
      </Row>
      <Pressable
        testID={`chart-${name}`}
        accessibilityRole="image"
        accessibilityLabel={
          scale
            ? t("{{name}} curve, {{range}}", { name: t(title), range })
            : t("{{name}} curve, nothing to draw here", { name: t(title) })
        }
        onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
        onPress={(e) => onPress(tapPoint(e)[0] / width)}
        style={{ backgroundColor: c.raised + "80", borderRadius: 8 }}
      >
        {/* The finger moves often, the drawing does not. */}
        <Drawing view={view} name={name} scale={scale} />
        <View
          pointerEvents="none"
          testID={`cursor-${name}`}
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${share * 100}%`,
            width: 2,
            marginLeft: -1,
            backgroundColor: c.coral,
          }}
        />
      </Pressable>
      <AppText localize={false} variant="caption" style={{ color: c.muted }}>
        {range}
      </AppText>
      {name === "push" && (
        <AppText variant="label" style={{ color: c.muted }}>
          At rest this is about 1 g, the pull of the earth.
        </AppText>
      )}
      {(name === "push" || name === "turn") && scale && (
        <AppText variant="caption" style={{ color: c.muted }}>
          Pale area: highest value. Dark line: average.
        </AppText>
      )}
    </View>
  );
}
const UNITS: Record<Key, string> = {
  speed: "km/h",
  altitude: "m",
  push: "g",
  turn: "°/s",
};
interface Scale {
  low: number;
  high: number;
}
/** Null when there is nothing to draw. */
function scaleOf(view: CurveView, name: Key, least: number): Scale | null {
  const values =
    name === "speed" || name === "altitude"
      ? view[name].flat().map((p) => p[1])
      : view.steps.flatMap((s) => s[`${name}Max`] ?? []);
  if (!values.length) return null;
  const top = Math.max(...values),
    // Heights have no meaningful zero, everything else does.
    low = name === "altitude" ? Math.min(...values) : 0;
  return { low, high: Math.max(top, low + least) };
}
const Drawing = memo(function Drawing({
  view,
  name,
  scale,
}: {
  view: CurveView;
  name: Key;
  scale: Scale | null;
}) {
  if (!scale)
    return (
      <View style={{ minHeight: H, justifyContent: "center", padding: 8 }}>
        <AppText variant="label" style={{ color: c.muted }}>
          {name === "speed" || name === "altitude" ? "No valid GPS" : "No data"}
        </AppText>
      </View>
    );
  const y = (v: number) =>
      H - 4 - ((v - scale.low) / (scale.high - scale.low)) * (H - 8),
    line = (points: Point[]) =>
      points
        .map(
          ([x, v], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y(v).toFixed(1)}`,
        )
        .join("") +
      // A single value is a dot and not nothing.
      (points.length === 1 ? "h0.1" : ""),
    x = (s: number) => ((s - view.from) / (view.to - view.from)) * W,
    column = W / view.steps.length;
  return (
    <Svg
      pointerEvents="none"
      width="100%"
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
    >
      {name === "speed" || name === "altitude"
        ? view[name].map((piece, i) => (
            <Path
              key={i}
              d={line(piece.map(([s, v]) => [x(s + 0.5), v]))}
              stroke={c.accent}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ))
        : view[name].map((piece, i) => (
            <React.Fragment key={i}>
              <Path
                d={`M${(piece[0]! * column).toFixed(1)} ${H - 4}${piece
                  .map((at) => {
                    const top = y(view.steps[at]![`${name}Max`] ?? 0).toFixed(
                      1,
                    );
                    return `L${(at * column).toFixed(1)} ${top}L${((at + 1) * column).toFixed(1)} ${top}`;
                  })
                  .join(
                    "",
                  )}L${((piece.at(-1)! + 1) * column).toFixed(1)} ${H - 4}Z`}
                fill={c.accent}
                fillOpacity={0.35}
              />
              <Path
                d={line(
                  piece.map((at) => [
                    (at + 0.5) * column,
                    view.steps[at]![`${name}Mean`] ?? 0,
                  ]),
                )}
                stroke={c.text}
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </React.Fragment>
          ))}
    </Svg>
  );
});
