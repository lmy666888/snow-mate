import React, { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { CirclePlay, FolderOpen, Settings } from "lucide-react-native";
import { tr } from "../../i18n";
import { colors as c } from "../../theme/tokens";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  Row,
  go,
} from "../../components/ui";
import { clock } from "../coach/day/model";
import { useRecorder } from "./hooks";
import { SENSORS, findings, megabytes, percent, silent } from "./model";
import { recorder, type RecorderStatus } from "./native";
import { HoldToStop, RecorderPage } from "./parts";
export function RecordScreen() {
  return (
    <RecorderPage title="Record a day.">
      <Record />
    </RecorderPage>
  );
}
function Record() {
  const { status, check, setCheck, refresh } = useRecorder(),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const found = check ? findings(check) : [],
    blocked = found.some((f) => f.level === "stop");
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      refresh();
    }
  };
  const start = () =>
      attempt(async () => {
        const now = await recorder!.askPermissions();
        setCheck(now);
        // New answers can bring new reasons not to start, and they are shown.
        if (findings(now).some((f) => f.level === "stop")) return;
        await recorder!.start(
          tr("Snowmate may have stopped recording"),
          tr("Open the app to go on. The time in between stays empty."),
        );
      }),
    stop = () =>
      attempt(async () => {
        const id = status?.recording ? status.id : null;
        await recorder!.stop();
        if (id) go(`/coach/recording?id=${id}`);
      });
  if (status?.recording)
    return (
      <>
        <Running status={status} />
        <HoldToStop onStop={() => void stop()} />
        {failed && <Failed />}
        <AppText style={{ color: c.muted }}>
          You can lock the iPhone and put it away. Do not swipe Snowmate out of
          the app switcher: that ends the recording.
        </AppText>
      </>
    );
  return (
    <>
      <AppText>
        Records GPS, air pressure and movement all day, also with the screen
        locked. Everything stays on this phone until you export it.
      </AppText>
      {found.length > 0 && (
        <AppCard>
          {found.map((f) => (
            <View key={f.text} style={{ gap: 4 }}>
              <Badge tone="gold">
                {f.level === "stop" ? "FIX THIS FIRST" : "GOOD TO KNOW"}
              </Badge>
              <AppText>{f.text}</AppText>
            </View>
          ))}
          {found.some((f) => f.settings) && (
            <AppButton
              label="Open Settings"
              icon={Settings}
              variant="secondary"
              onPress={() => void recorder!.openSettings()}
            />
          )}
        </AppCard>
      )}
      <AppButton
        label="Start recording"
        icon={CirclePlay}
        disabled={busy || blocked || !check || !status}
        onPress={() => void start()}
      />
      {failed && <Failed />}
      <AppButton
        label="My recordings"
        icon={FolderOpen}
        variant="secondary"
        onPress={() => go("/coach/recordings")}
      />
      <AppText variant="label" style={{ color: c.muted }}>
        Snowmate does not call for help and cannot tell whether you are safe.
      </AppText>
    </>
  );
}
const Failed = () => (
  <AppText style={{ color: c.coral }}>
    That did not work. Please try again.
  </AppText>
);
function Running({
  status: s,
}: {
  status: Extract<RecorderStatus, { recording: true }>;
}) {
  const { t, i18n } = useTranslation();
  const line = (label: string, value: string, warn = false) => (
    <Row key={label} style={{ justifyContent: "space-between" }}>
      <AppText style={{ color: c.muted }}>{label}</AppText>
      <AppText
        localize={false}
        style={{ fontWeight: "600", color: warn ? c.coral : c.text }}
      >
        {value}
      </AppText>
    </Row>
  );
  return (
    <AppCard>
      <Badge tone="green">RECORDING</Badge>
      <AppText
        localize={false}
        testID="elapsed"
        style={{ fontSize: 44, lineHeight: 52, fontWeight: "600" }}
      >
        {clock(Math.max(0, s.nowMs - s.startedAtMs) / 1000)}
      </AppText>
      {s.problem && (
        <AppText style={{ color: c.coral }}>
          {s.problem === "disk"
            ? "The iPhone is full. Nothing new can be saved until you free some space."
            : "Snowmate may no longer use your location. Allow it in Settings."}
        </AppText>
      )}
      {line(
        "GPS accuracy",
        s.accuracyM === null ? "–" : `± ${Math.round(s.accuracyM)} m`,
        (s.accuracyM ?? 0) > 30,
      )}
      {SENSORS.map(({ key, label }) => {
        const age = s.agesS[key];
        return line(
          label,
          age === undefined
            ? t("Waiting…")
            : t("{{seconds}} s ago", { seconds: Math.round(age) }),
          silent(s, key),
        );
      })}
      {line("File", megabytes(s.bytes, i18n.language))}
      {line("Battery", percent(s.battery), (s.battery ?? 1) < 0.2)}
    </AppCard>
  );
}
