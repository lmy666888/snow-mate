import React from "react";
import { useTranslation } from "react-i18next";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react-native";
import { AppText, Chip, IconButton, Row } from "../../../components/ui";
import { clock } from "../day/model";
import { Scrubber } from "./Scrubber";
/** The controls that the mountain and the flat replay share. */
export function PlayBar({
  now,
  seconds,
  playing,
  rate,
  rates,
  onSeek,
  onToggle,
  onRate,
  children,
}: React.PropsWithChildren<{
  now: number;
  seconds: number;
  playing: boolean;
  rate: number;
  rates: readonly number[];
  onSeek: (seconds: number) => void;
  onToggle: () => void;
  onRate: (rate: number) => void;
}>) {
  const { t } = useTranslation(),
    text = `${clock(now)} / ${clock(seconds)}`;
  return (
    <>
      <Row style={{ justifyContent: "center", gap: 18 }}>
        <IconButton
          icon={RotateCcw}
          label="Back 10 seconds"
          onPress={() => onSeek(now - 10)}
        />
        <IconButton
          accent
          size={60}
          icon={playing ? Pause : Play}
          label={playing ? "Pause" : "Play"}
          onPress={onToggle}
        />
        <IconButton
          icon={RotateCw}
          label="Forward 10 seconds"
          onPress={() => onSeek(now + 10)}
        />
      </Row>
      <Scrubber
        value={now}
        max={seconds}
        onSeek={onSeek}
        label={t("Position in the run")}
        text={text}
      />
      <Row style={{ justifyContent: "space-between" }}>
        <AppText localize={false} variant="label" testID="replay-time">
          {text}
        </AppText>
        {children}
      </Row>
      <Row style={{ flexWrap: "wrap" }}>
        {rates.map((r) => (
          <Chip
            key={r}
            label={`${r}×`}
            selected={rate === r}
            onPress={() => onRate(r)}
          />
        ))}
      </Row>
    </>
  );
}
