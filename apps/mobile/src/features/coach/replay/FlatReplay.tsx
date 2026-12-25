import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TracePoint } from "@snowmate/ride-recording";
import { localMap, type RunSegment } from "@snowmate/ride-track";
import { ride } from "../../../theme/tokens";
import { AppCard, AppText } from "../../../components/ui";
import { TrackView, place } from "../../recording/TrackView";
import { speedAt } from "./model";
import { kmh } from "../day/model";
import { PlayBar } from "./PlayBar";
const RATES = [1, 4, 16],
  FRAME_MS = 100;
/** One run as a line and a height, for devices that cannot draw the mountain. */
export function FlatReplay({ run }: { run: RunSegment }) {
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
  const lost = !place(pieces, now),
    speed = lost ? null : speedAt(run, now);
  return (
    <AppCard style={{ backgroundColor: ride.dusk, borderColor: ride.duskLine }}>
      <TrackView
        pieces={pieces}
        at={now}
        label={t("Track of run {{number}}", { number: run.number })}
      />
      <AppText
        localize={false}
        testID="replay-now"
        style={{ color: ride.light }}
      >
        {lost
          ? t("No signal here. Nothing is filled in.")
          : speed === null
            ? "–"
            : kmh(speed)}
      </AppText>
      <AppCard style={{ backgroundColor: ride.lilac, borderColor: ride.line }}>
        <PlayBar
          now={now}
          seconds={seconds}
          playing={playing}
          rate={rate}
          rates={RATES}
          onSeek={(to) => setNow(Math.min(seconds, Math.max(0, to)))}
          onToggle={() => {
            if (!playing && now >= seconds) setNow(0);
            setPlaying(!playing);
          }}
          onRate={setRate}
        />
      </AppCard>
    </AppCard>
  );
}
