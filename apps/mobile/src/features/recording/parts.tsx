import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Pressable,
  View,
} from "react-native";
import { useTranslation } from "react-i18next";
import { Square } from "lucide-react-native";
import type { Summary } from "@snowmate/ride-recording";
import { tr } from "../../i18n";
import { colors as c } from "../../theme/tokens";
import {
  AppCard,
  AppText,
  EmptyState,
  PageHeader,
  Row,
  ScreenContainer,
} from "../../components/ui";
import { clock } from "../coach/day/model";
import { SENSORS } from "./model";
import { recorder } from "./native";
import type { Loading } from "./summary";
const HOLD_MS = 2000;
/** Stop takes two seconds of holding, so that a glove or a pocket cannot do it. */
export function HoldToStop({ onStop }: { onStop: () => void }) {
  useTranslation();
  const [width] = useState(() => new Animated.Value(0)),
    fired = useRef(false),
    grow = (to: number, duration: number) =>
      Animated.timing(width, {
        toValue: to,
        duration,
        useNativeDriver: false,
      }).start();
  return (
    <Pressable
      testID="hold-to-stop"
      accessibilityRole="button"
      accessibilityLabel={tr("Stop recording")}
      accessibilityHint={tr("Asks once more before it stops.")}
      // A screen reader cannot hold, so it gets a question instead.
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={() =>
        Alert.alert(tr("Stop recording?"), undefined, [
          { text: tr("Keep recording"), style: "cancel" },
          { text: tr("Stop recording"), style: "destructive", onPress: onStop },
        ])
      }
      delayLongPress={HOLD_MS}
      onPressIn={() => {
        fired.current = false;
        grow(1, HOLD_MS);
      }}
      onPressOut={() => {
        if (!fired.current) grow(0, 150);
      }}
      onLongPress={() => {
        fired.current = true;
        onStop();
      }}
      style={{
        minHeight: 64,
        borderRadius: 32,
        overflow: "hidden",
        justifyContent: "center",
        backgroundColor: c.coral,
      }}
    >
      <Animated.View
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          backgroundColor: c.text,
          width: width.interpolate({
            inputRange: [0, 1],
            outputRange: ["0%", "100%"],
          }),
        }}
      />
      <Row style={{ justifyContent: "center" }}>
        <Square size={18} color={c.ink} fill={c.ink} />
        <AppText style={{ color: c.ink, fontWeight: "700" }}>
          Hold for 2 seconds to stop
        </AppText>
      </Row>
    </Pressable>
  );
}
/** Pages that work with recordings, where recording is possible at all. */
export function RecorderPage({
  title,
  background,
  children,
}: React.PropsWithChildren<{ title: string; background?: string }>) {
  return (
    <ScreenContainer background={background}>
      <PageHeader back badge="ON THIS PHONE" title={title} />
      {recorder ? (
        children
      ) : (
        <EmptyState
          title="This needs the installed app."
          message="Recording a ride works only in the Snowmate app installed on an iPhone. The browser and Expo Go cannot record with the screen locked."
        />
      )}
    </ScreenContainer>
  );
}
/** What a tester needs to know: did everything arrive, and if not, when. */
export function SelfCheck({ check: r }: { check: Summary["check"] }) {
  const { t } = useTranslation(),
    at = (us: number) => clock(us / 1e6),
    off = r.interruptions.reduce((s, g) => s + g.endUs - g.startUs, 0);
  return (
    <View testID="self-check">
      <AppCard>
        <AppText variant="title">Self check</AppText>
        <AppText localize={false}>
          {t("Recorded for {{time}}.", { time: at(r.durationUs) })}
        </AppText>
        {SENSORS.map(({ key, label }) => {
          const s = r.streams[key];
          return (
            <View key={key} style={{ gap: 2 }}>
              <Row style={{ justifyContent: "space-between" }}>
                <AppText style={{ fontWeight: "600" }}>{label}</AppText>
                <AppText localize={false}>
                  {s.hz === null
                    ? t("No data")
                    : t("{{hz}} a second", {
                        hz: s.hz.toFixed(s.hz < 10 ? 2 : 1),
                      })}
                </AppText>
              </Row>
              <AppText
                localize={false}
                variant="label"
                style={{ color: s.lostS ? c.gold : c.muted }}
              >
                {t(
                  "Longest pause {{longest}} s · missing in total {{lost}} s",
                  {
                    longest: s.longestS.toFixed(1),
                    lost: s.lostS.toFixed(1),
                  },
                )}
              </AppText>
            </View>
          );
        })}
        {off > 0 && (
          <AppText localize={false} style={{ color: c.gold }}>
            {t(
              "Nothing at all was recorded for {{time}}, in {{count}} pauses. Those parts stay empty.",
              { time: at(off), count: r.interruptions.length },
            )}
          </AppText>
        )}
        {r.interruptions.slice(0, 5).map((g) => (
          <AppText key={g.startUs} localize={false} variant="label">
            {`${at(g.startUs)} – ${at(g.endUs)}`}
          </AppText>
        ))}
        {!r.stopped && (
          <AppText style={{ color: c.gold }}>
            This recording was not stopped with the button. Everything up to its
            end is kept.
          </AppText>
        )}
        {r.damagedStart && (
          <AppText style={{ color: c.gold }}>
            The beginning of this file is damaged. Everything intact was read.
            Where the recording comes from may be unknown.
          </AppText>
        )}
        {!r.damagedStart && (r.damagedBytes > 0 || r.missingChunks > 0) && (
          <AppText style={{ color: c.gold }}>
            A small part of the file was damaged and left out.
          </AppText>
        )}
      </AppCard>
    </View>
  );
}
export function Waiting({
  loading,
}: {
  loading: Exclude<Loading, { state: "done" }>;
}) {
  const { t } = useTranslation();
  if (loading.state === "missing")
    return <AppText>This recording was not found.</AppText>;
  if (loading.state === "broken")
    return (
      <AppText style={{ color: c.coral }}>
        Nothing in this file can be read. You can still export it.
      </AppText>
    );
  return (
    <Row>
      <ActivityIndicator color={c.accent} />
      <AppText localize={false} style={{ flex: 1 }}>
        {loading.state === "working"
          ? t("Looking for runs and lifts…")
          : t("Reading the recording… {{value}}%", {
              value: Math.round(loading.progress * 100),
            })}
      </AppText>
    </Row>
  );
}
