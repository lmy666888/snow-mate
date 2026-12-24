import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react-native";
import type { TracePoint } from "@snowmate/ride-recording";
import { localMap, type RunSegment } from "@snowmate/ride-track";
import { colors as c } from "../../theme/tokens";
import {
  AppCard,
  AppText,
  Badge,
  Chip,
  IconButton,
  Row,
} from "../../components/ui";
import { clock, kmh, runsOf } from "../coach/day/model";
import { Scrubber } from "../coach/replay/Scrubber";
import { RecorderPage, Waiting } from "./parts";
import { useSummary } from "./summary";
import { TrackView, place } from "./TrackView";
const RATES = [1, 4, 16],
  FRAME_MS = 100;
/** One real run, as a line and a height. Nothing is drawn on the invented mountain. */
export function RecordedReplayScreen({ id, run }: { id: string; run: string }) {
  const loading = useSummary(id),
    found =
      loading.state === "done"
        ? runsOf(loading.summary.day).find((r) => String(r.number) === run)
        : null;
  return (
    <RecorderPage title="Ride it again.">
      {loading.state !== "done" ? (
        <Waiting loading={loading} />
      ) : found ? (
        <Replay run={found} />
      ) : (
        <AppText>This run was not found.</AppText>
      )}
    </RecorderPage>
  );
}
function Replay({ run }: { run: RunSegment }) {
  const { t } = useTranslation(),
    seconds = (run.endUs - run.startUs) / 1e6,
    [now, setNow] = useState(0),
    [playing, setPlaying] = useState(false),
    [rate, setRate] = useState(4);
  const pieces = useMemo(() => {
    const first = run.track[0]?.[0];
    if (!first) return [];
    const map = localMap(first.lat, first.lon);
    return run.track.map((piece) =>
      piece.map((p): TracePoint => {
        const [x, y] = map.toXY(p.lat, p.lon);
        return [
          (p.timestampUs - run.startUs) / 1e6,
          x,
          y,
          Math.round(p.altitudeM),
        ];
      }),
    );
  }, [run]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () =>
        setNow((s) => {
          const next = s + (rate * FRAME_MS) / 1000;
          if (next < seconds) return next;
          setPlaying(false);
          return seconds;
        }),
      FRAME_MS,
    );
    return () => clearInterval(timer);
  }, [playing, rate, seconds]);
  const seek = (to: number) => setNow(Math.min(seconds, Math.max(0, to))),
    lost = !place(pieces, now),
    speed = lost
      ? null
      : run.track.flat().find((p) => p.timestampUs >= run.startUs + now * 1e6)
          ?.speedMps;
  return (
    <>
      <Row style={{ justifyContent: "space-between" }}>
        <AppText variant="title" localize={false}>
          {t("Run {{number}}", { number: run.number })}
        </AppText>
        <Badge tone="green">MY RECORDING</Badge>
      </Row>
      <AppCard>
        <TrackView
          pieces={pieces}
          at={now}
          label={t("Track of run {{number}}", { number: run.number })}
        />
        <AppText localize={false} testID="replay-now">
          {lost
            ? t("No signal here. Nothing is filled in.")
            : speed == null
              ? "–"
              : kmh(speed)}
        </AppText>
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
              if (!playing && now >= seconds) setNow(0);
              setPlaying(!playing);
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
        <AppText localize={false} variant="label" testID="replay-time">
          {`${clock(now)} / ${clock(seconds)}`}
        </AppText>
        <Row style={{ flexWrap: "wrap" }}>
          {RATES.map((r) => (
            <Chip
              key={r}
              label={`${r}×`}
              selected={rate === r}
              onPress={() => setRate(r)}
            />
          ))}
        </Row>
      </AppCard>
      <AppText variant="label" style={{ color: c.muted }}>
        There is no map of this place in the app, so only your own line is
        shown. Nothing is loaded from the network.
      </AppText>
    </>
  );
}
