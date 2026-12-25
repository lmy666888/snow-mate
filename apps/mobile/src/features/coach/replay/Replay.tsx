import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useTranslation } from "react-i18next";
import { replayFrames } from "@snowmate/hud-frame";
import type { Look, RideDay, RunSegment } from "@snowmate/ride-track";
import { ride } from "../../../theme/tokens";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  Chip,
  Row,
} from "../../../components/ui";
import { useReducedMotion } from "../../../hooks/useReducedMotion";
import { kmh } from "../day/model";
import { RideMap } from "../day/RideMap";
import { FlatReplay } from "./FlatReplay";
import { Hud } from "./Hud";
import { MapPage } from "./MapPage";
import type { MapPageHandle } from "./MapPage.types";
import { PlayBar } from "./PlayBar";
import {
  RATES,
  type Camera,
  type FromPage,
  type View as Seen,
} from "./messages";
import { LOOKS, loadMessage, speedAt } from "./model";
/** After this the flat replay is shown instead of a spinner. */
const PATIENCE_MS = 25_000;
interface Props {
  day: RideDay;
  run: RunSegment;
  /** The recording it comes from, or null for the demo. */
  id: string | null;
  /** The look that fits the time of the ride, and that time on the phone. */
  auto: { look: Look; time: string | null };
}
/** One run on a mountain. "Try 3D again" starts with a new page. */
export function Replay(props: Props) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Attempt
      key={`${props.run.number}-${attempt}`}
      {...props}
      retry={() => setAttempt((n) => n + 1)}
    />
  );
}
function Attempt({ day, run, id, auto, retry }: Props & { retry: () => void }) {
  const { t } = useTranslation(),
    page = useRef<MapPageHandle>(null),
    reduced = useReducedMotion(),
    seconds = (run.endUs - run.startUs) / 1e6,
    first =
      ((run.track[0]?.[0]?.timestampUs ?? run.startUs) - run.startUs) / 1e6,
    [state, setState] = useState<"loading" | "ready" | "webgl" | "error">(
      "loading",
    ),
    [view, setView] = useState<Seen>("3d"),
    [arrived, setArrived] = useState<Seen>("2d"),
    [camera, setCamera] = useState<Camera>("third"),
    [playing, setPlaying] = useState(false),
    [rate, setRate] = useState<number>(1),
    [now, setNow] = useState(first),
    [skipped, setSkipped] = useState<number | null>(null),
    [fps, setFps] = useState<number | null>(null),
    [measured, setMeasured] = useState(0),
    [level, setLevel] = useState(0),
    [chosen, setChosen] = useState<Look | null>(null);
  const real = id !== null,
    look = chosen ?? auto.look,
    // Simulated glasses show the demo only.
    frameAt = useMemo(
      () => (real ? null : replayFrames(run, day.origin)),
      [real, run, day],
    ),
    send = (message: Parameters<MapPageHandle["send"]>[0]) =>
      page.current?.send(message);
  useEffect(() => {
    if (state !== "loading") return;
    const timer = setTimeout(() => setState("error"), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [state]);
  useEffect(() => {
    page.current?.send({ type: "reduced", reduced });
  }, [reduced]);
  const receive = (message: FromPage) => {
    switch (message.type) {
      case "ready":
        send(loadMessage(day, run.number, reduced, look, id));
        break;
      case "loaded":
        setState("ready");
        setMeasured(message.measured);
        // One press on the overview goes all the way into 3D.
        send({ type: "view", view: "3d" });
        break;
      case "failed":
        setState(message.reason);
        break;
      case "arrived":
        setArrived(message.view);
        break;
      case "tick":
        setNow(message.seconds);
        setPlaying(message.playing);
        break;
      case "skipped":
        setSkipped(message.seconds);
        break;
      case "fps":
        setFps(message.value);
        break;
      case "quality":
        setLevel(message.level);
        break;
    }
  };
  const seek = (to: number) => {
      const at = Math.min(seconds, Math.max(0, to));
      setSkipped(null);
      setNow(at);
      send({ type: "seek", seconds: at });
    },
    show = (next: Seen) => {
      setView(next);
      send({ type: "view", view: next });
    },
    watch = (next: Camera) => {
      setCamera(next);
      send({ type: "camera", camera: next });
    },
    paint = (next: Look | null) => {
      setChosen(next);
      send({ type: "look", look: next ?? auto.look });
    };
  const label = t("Map of run {{number}}", { number: run.number });
  const lookName = t(LOOKS.find((l) => l.look === auto.look)!.label);
  const badge = real ? (
    <Badge tone="green">MY RECORDING</Badge>
  ) : (
    <Badge tone="gold">SIMULATED</Badge>
  );
  if (state === "webgl" || state === "error")
    return (
      <View testID="replay-fallback" style={{ gap: 14 }}>
        <Row style={{ justifyContent: "space-between" }}>
          <AppText variant="title" localize={false}>
            {t("Run {{number}}", { number: run.number })}
          </AppText>
          {badge}
        </Row>
        <AppText>
          {state === "webgl"
            ? "This device cannot show the 3D mountain (WebGL is missing). Here is the flat replay."
            : "The 3D mountain could not be shown. Here is the flat replay."}
        </AppText>
        <FlatReplay run={run} />
        {!real && (
          <RideMap
            day={day}
            selected={run.number}
            onSelect={() => {}}
            label={label}
          />
        )}
        <AppButton label="Try 3D again" variant="secondary" onPress={retry} />
      </View>
    );
  const speed = real ? speedAt(run, now) : null,
    inside = view === "3d" && arrived === "3d" && camera === "first";
  return (
    <>
      <Row style={{ justifyContent: "space-between" }}>
        <AppText variant="title" localize={false}>
          {t("Run {{number}}", { number: run.number })}
        </AppText>
        <Row>
          <Chip
            label="2D"
            selected={view === "2d"}
            onPress={() => show("2d")}
          />
          <Chip
            label="3D"
            selected={view === "3d"}
            onPress={() => show("3d")}
          />
        </Row>
      </Row>
      <View
        testID="replay"
        aria-busy={state === "loading" || arrived !== view}
        style={{
          height: 440,
          borderRadius: 20,
          overflow: "hidden",
          backgroundColor: ride.dusk,
          borderWidth: 1,
          borderColor: ride.duskLine,
        }}
      >
        <MapPage ref={page} onMessage={receive} label={label} />
        {state === "loading" && (
          <View
            style={{
              position: "absolute",
              inset: 0,
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              backgroundColor: ride.dusk,
            }}
          >
            <ActivityIndicator color={ride.marker} />
            <AppText style={{ color: ride.light }}>
              Building the mountain…
            </AppText>
          </View>
        )}
        {state === "ready" &&
          (inside && frameAt ? (
            <Hud frame={frameAt(run.startUs + now * 1e6)} />
          ) : (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                inset: 12,
                justifyContent: "space-between",
                alignItems: "flex-end",
              }}
            >
              <Row>{badge}</Row>
              <View
                testID="replay-origin"
                style={{
                  alignSelf: "center",
                  borderRadius: 999,
                  paddingHorizontal: 12,
                  paddingVertical: 4,
                  backgroundColor: ride.glass,
                }}
              >
                <AppText
                  variant="caption"
                  style={{ color: ride.light, textAlign: "center" }}
                >
                  {real
                    ? "Made from your ride. Not a real map."
                    : "Invented mountain. Not a real map."}
                </AppText>
              </View>
            </View>
          ))}
      </View>
      <AppCard style={{ backgroundColor: ride.lilac, borderColor: ride.line }}>
        <PlayBar
          now={now}
          seconds={seconds}
          playing={playing}
          rate={rate}
          rates={RATES}
          onSeek={seek}
          onToggle={() => {
            setSkipped(null);
            send({ type: playing ? "pause" : "play" });
          }}
          onRate={(r) => {
            const next = RATES.find((v) => v === r) ?? 1;
            setRate(next);
            send({ type: "rate", rate: next });
          }}
        >
          {real && (
            <AppText localize={false} variant="label" testID="replay-now">
              {speed === null
                ? t("No signal here. Nothing is filled in.")
                : kmh(speed)}
            </AppText>
          )}
          {fps !== null && playing && (
            <AppText
              localize={false}
              variant="caption"
              testID="replay-fps"
              style={{ color: ride.muted }}
            >
              {`${Math.round(fps)} fps`}
            </AppText>
          )}
        </PlayBar>
        {view === "3d" && (
          <Row style={{ flexWrap: "wrap" }}>
            <Chip
              label="Follow the rider"
              selected={camera === "third"}
              onPress={() => watch("third")}
            />
            <Chip
              label="Rider's eyes"
              selected={camera === "first"}
              onPress={() => watch("first")}
            />
          </Row>
        )}
        {skipped !== null && (
          <AppText style={{ color: ride.muted }}>
            {t("Skipped {{seconds}} s without a signal.", { seconds: skipped })}
          </AppText>
        )}
        {level > 0 && (
          <AppText
            variant="label"
            testID="replay-quality"
            style={{ color: ride.muted }}
          >
            To keep the picture steady, some trees, snow and shadows are left
            out. Your track is complete.
          </AppText>
        )}
        {reduced && (
          <AppText variant="label" style={{ color: ride.muted }}>
            Less motion is on: no flight, and the camera moves in still steps.
          </AppText>
        )}
      </AppCard>
      <AppCard style={{ backgroundColor: ride.peach, borderColor: ride.line }}>
        <AppText style={{ fontWeight: "600" }}>Light</AppText>
        <Row style={{ flexWrap: "wrap" }}>
          <Chip
            label="Automatic"
            selected={chosen === null}
            onPress={() => paint(null)}
          />
          {LOOKS.map((l) => (
            <Chip
              key={l.look}
              label={l.label}
              selected={chosen === l.look}
              onPress={() => paint(l.look)}
            />
          ))}
        </Row>
        {chosen === null && (
          <AppText
            localize={false}
            variant="label"
            testID="replay-light"
            style={{ color: ride.muted }}
          >
            {auto.time
              ? t(
                  "{{look}}: this run began at {{time}} on the phone's clock, and this fits the sun at that time.",
                  { look: lookName, time: auto.time },
                )
              : t(
                  real
                    ? "{{look}}: the time of this run is not known."
                    : "{{look}}: the demo has no real time of day.",
                  { look: lookName },
                )}
          </AppText>
        )}
      </AppCard>
      <AppText style={{ color: ride.muted }}>
        For replay only. Do not look at a HUD or a phone while you ride.
      </AppText>
      <AppText localize={false} variant="label" style={{ color: ride.muted }}>
        {real
          ? t(
              "Only the snow you rode on has measured heights: {{value}}% of the land around your runs. Slopes, trees and mountains beside it are made up. Never use this to find your way.",
              { value: Math.max(1, Math.round(measured * 100)) },
            )
          : t(
              "The mountain is invented and packed with the app. The edge angle is estimated from the track, not measured. Never use this to find your way.",
            )}
      </AppText>
      <AppText variant="label" style={{ color: ride.muted }}>
        Pink with a light middle: left turn. Blue or violet arrows: right turn.
        Nothing is loaded from the network. Drawing: three.js.
      </AppText>
    </>
  );
}
