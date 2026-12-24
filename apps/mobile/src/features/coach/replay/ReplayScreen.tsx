import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react-native";
import { replayFrames } from "@snowmate/hud-frame";
import type { RunSegment } from "@snowmate/ride-track";
import { colors as c } from "../../../theme/tokens";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  Chip,
  IconButton,
  PageHeader,
  Row,
  ScreenContainer,
} from "../../../components/ui";
import { useReducedMotion } from "../../../hooks/useReducedMotion";
import { clock, demoDay, runsOf } from "../day/model";
import { RideMap } from "../day/RideMap";
import { RecordedReplayScreen } from "../../recording/RecordedReplay";
import { Hud } from "./Hud";
import { MapPage } from "./MapPage";
import type { MapPageHandle } from "./MapPage.types";
import { Scrubber } from "./Scrubber";
import {
  RATES,
  type Camera,
  type FromPage,
  type View as Seen,
} from "./messages";
import { loadMessage } from "./model";
/** After this the flat map is shown instead of a spinner. */
const PATIENCE_MS = 25_000;
export function ReplayScreen() {
  const { run, recording } = useLocalSearchParams<{
    run?: string;
    recording?: string;
  }>();
  return recording ? (
    <RecordedReplayScreen id={recording} run={run ?? ""} />
  ) : (
    <DemoReplay wanted={run} />
  );
}
function DemoReplay({ wanted }: { wanted?: string }) {
  const run = runsOf(demoDay).find((r) => String(r.number) === wanted),
    [attempt, setAttempt] = useState(0);
  return (
    <ScreenContainer>
      <PageHeader back badge="SIMULATED" title="Ride it again." />
      {run ? (
        <Replay
          key={`${run.number}-${attempt}`}
          run={run}
          retry={() => setAttempt((n) => n + 1)}
        />
      ) : (
        <AppText>This run was not found.</AppText>
      )}
    </ScreenContainer>
  );
}
function Replay({ run, retry }: { run: RunSegment; retry: () => void }) {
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
    [fps, setFps] = useState<number | null>(null);
  const frameAt = useMemo(() => replayFrames(run, demoDay.origin), [run]),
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
        send(loadMessage(demoDay, run.number, reduced));
        break;
      case "loaded":
        setState("ready");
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
    look = (next: Camera) => {
      setCamera(next);
      send({ type: "camera", camera: next });
    };
  const label = t("Map of run {{number}}", { number: run.number });
  if (state === "webgl" || state === "error")
    return (
      <View testID="replay-fallback" style={{ gap: 14 }}>
        <AppText variant="title" localize={false}>
          {t("Run {{number}}", { number: run.number })}
        </AppText>
        <AppText>
          {state === "webgl"
            ? "This device cannot show the 3D map (WebGL is missing). Here is the flat map."
            : "The 3D map could not be shown. Here is the flat map."}
        </AppText>
        <RideMap
          day={demoDay}
          selected={run.number}
          onSelect={() => {}}
          label={label}
        />
        <AppButton label="Try 3D again" variant="secondary" onPress={retry} />
      </View>
    );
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
          height: 400,
          borderRadius: 20,
          overflow: "hidden",
          backgroundColor: c.raised,
          borderWidth: 1,
          borderColor: c.border,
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
              backgroundColor: c.raised,
            }}
          >
            <ActivityIndicator color={c.accent} />
            <AppText style={{ color: c.muted }}>Building the mountain…</AppText>
          </View>
        )}
        {state === "ready" &&
          (view === "3d" && arrived === "3d" && camera === "first" ? (
            <Hud frame={frameAt(run.startUs + now * 1e6)} />
          ) : (
            <View
              pointerEvents="none"
              style={{ position: "absolute", top: 12, right: 12 }}
            >
              <Badge tone="gold">SIMULATED</Badge>
            </View>
          ))}
      </View>
      <AppCard>
        <Row style={{ justifyContent: "center", gap: 18 }}>
          <IconButton
            icon={RotateCcw}
            label="Back 10 seconds"
            onPress={() => seek(now - 10)}
          />
          <IconButton
            accent
            size={60}
            icon={playing ? Pause : Play}
            label={playing ? "Pause" : "Play"}
            onPress={() => {
              setSkipped(null);
              send({ type: playing ? "pause" : "play" });
            }}
          />
          <IconButton
            icon={RotateCw}
            label="Forward 10 seconds"
            onPress={() => seek(now + 10)}
          />
        </Row>
        <Scrubber
          value={now}
          max={seconds}
          onSeek={seek}
          label={t("Position in the run")}
          text={`${clock(now)} / ${clock(seconds)}`}
        />
        <Row style={{ justifyContent: "space-between" }}>
          <AppText localize={false} variant="label" testID="replay-time">
            {`${clock(now)} / ${clock(seconds)}`}
          </AppText>
          {fps !== null && playing && (
            <AppText
              localize={false}
              variant="caption"
              testID="replay-fps"
              style={{ color: c.muted }}
            >
              {`${Math.round(fps)} fps`}
            </AppText>
          )}
        </Row>
        <Row style={{ flexWrap: "wrap" }}>
          {RATES.map((r) => (
            <Chip
              key={r}
              label={`${r}×`}
              selected={rate === r}
              onPress={() => {
                setRate(r);
                send({ type: "rate", rate: r });
              }}
            />
          ))}
        </Row>
        {view === "3d" && (
          <Row style={{ flexWrap: "wrap" }}>
            <Chip
              label="Follow the rider"
              selected={camera === "third"}
              onPress={() => look("third")}
            />
            <Chip
              label="Rider's eyes"
              selected={camera === "first"}
              onPress={() => look("first")}
            />
          </Row>
        )}
        {skipped !== null && (
          <AppText style={{ color: c.muted }}>
            {t("Skipped {{seconds}} s without a signal.", { seconds: skipped })}
          </AppText>
        )}
        {reduced && (
          <AppText variant="label" style={{ color: c.muted }}>
            Less motion is on: no flight, and the camera moves in still steps.
          </AppText>
        )}
      </AppCard>
      <AppText style={{ color: c.muted }}>
        For replay only. Do not look at a HUD or a phone while you ride.
      </AppText>
      <AppText variant="label" style={{ color: c.muted }}>
        The mountain is invented and packed with the app. Nothing is loaded from
        the network. The edge angle is estimated from the track, not measured.
        Map drawing: MapLibre GL JS.
      </AppText>
    </>
  );
}
